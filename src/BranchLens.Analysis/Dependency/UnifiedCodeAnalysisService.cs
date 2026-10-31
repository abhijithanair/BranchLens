using BranchLens.Analysis.Roslyn;
using BranchLens.Analysis.TypeScript;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using Microsoft.Extensions.Logging;

namespace BranchLens.Analysis.Dependency;

public class UnifiedCodeAnalysisService : ICodeAnalysisService
{
    private readonly IGitService _gitService;
    private readonly ILogger<UnifiedCodeAnalysisService> _logger;
    private readonly CSharpSyntaxTreeAnalyzer _csharpAnalyzer = new();
    private readonly TypeScriptSyntaxAnalyzer _tsAnalyzer = new();

    public UnifiedCodeAnalysisService(IGitService gitService, ILogger<UnifiedCodeAnalysisService> logger)
    {
        _gitService = gitService;
        _logger = logger;
    }

    public async Task<AnalysisResult> AnalyzeFilesAsync(
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        string baseRef,
        string targetRef,
        CancellationToken ct = default)
    {
        var edges = new List<DependencyEdge>();
        var symbolNodes = new List<DependencyNode>();
        var fileSymbols = new Dictionary<string, List<CodeSymbol>>(StringComparer.OrdinalIgnoreCase);

        var csharpParsed = new Dictionary<string, ParsedFileResult>(StringComparer.OrdinalIgnoreCase);
        var tsParsed = new Dictionary<string, TypeScriptParsedFile>(StringComparer.OrdinalIgnoreCase);

        // Global type lookup: TypeName -> (FilePath, ParsedTypeInfo)
        var typeRegistry = new Dictionary<string, (string FilePath, ParsedTypeInfo TypeInfo)>(StringComparer.OrdinalIgnoreCase);

        // 1. Parse each changed file
        foreach (var file in changedFiles)
        {
            try
            {
                var content = await LoadFileContentAsync(repoPath, file, targetRef, ct);
                if (string.IsNullOrEmpty(content)) continue;

                var ext = file.FileExtension.ToLowerInvariant();
                if (ext == ".cs")
                {
                    var parsed = _csharpAnalyzer.Parse(file.Path, content);
                    csharpParsed[file.Path] = parsed;
                    fileSymbols[file.Path] = parsed.AllSymbols;
                    file.Symbols = parsed.AllSymbols;

                    foreach (var type in parsed.Types)
                    {
                        typeRegistry[type.Name] = (file.Path, type);

                        // Generate symbol-level node
                        symbolNodes.Add(new DependencyNode
                        {
                            Id = $"symbol:{file.Path}#{type.Name}",
                            Label = type.Name,
                            NodeType = GraphNodeType.TypeDefinition,
                            FilePath = file.Path,
                            ParentId = file.Path,
                            ChangeStatus = file.Status,
                            Metadata = new Dictionary<string, string>
                            {
                                ["Kind"] = type.Kind.ToString(),
                                ["Namespace"] = type.Namespace ?? ""
                            }
                        });
                    }
                }
                else if (ext is ".ts" or ".tsx" or ".js" or ".jsx")
                {
                    var parsed = _tsAnalyzer.Parse(file.Path, content);
                    tsParsed[file.Path] = parsed;
                    fileSymbols[file.Path] = parsed.Symbols;
                    file.Symbols = parsed.Symbols;
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to analyze code syntax for {FilePath}", file.Path);
            }
        }

        // 2. Resolve C# AST Cross-File Relationships
        foreach (var (filePath, parsed) in csharpParsed)
        {
            foreach (var type in parsed.Types)
            {
                // A) Implements / Inherits
                foreach (var baseType in type.BaseAndInterfaceTypes)
                {
                    var target = ResolveTargetType(baseType, repoPath, typeRegistry);
                    if (target.HasValue && !string.Equals(target.Value.FilePath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        var rel = baseType.StartsWith('I') && baseType.Length > 1 && char.IsUpper(baseType[1])
                            ? RelationshipType.IMPLEMENTS
                            : RelationshipType.INHERITS;

                        var evidence = type.Evidences.FirstOrDefault(e => string.Equals(e.TargetTypeName, baseType, StringComparison.OrdinalIgnoreCase));

                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:cs:{filePath}->{target.Value.FilePath}:{rel}",
                            SourceId = filePath,
                            TargetId = target.Value.FilePath,
                            RelationshipType = rel,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{type.Name} {rel.ToString().ToLower()} {baseType}",
                            Evidence = new SourceEvidence(filePath, evidence?.LineNumber ?? type.LineNumber, evidence?.CodeSnippet, evidence?.Reason)
                        });
                    }
                }

                // B) DI Constructor Dependencies, Generic References & Instantiations
                foreach (var ev in type.Evidences)
                {
                    var target = ResolveTargetType(ev.TargetTypeName, repoPath, typeRegistry);
                    if (target.HasValue && !string.Equals(target.Value.FilePath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:cs:{filePath}->{target.Value.FilePath}:{ev.Relationship}",
                            SourceId = filePath,
                            TargetId = target.Value.FilePath,
                            RelationshipType = ev.Relationship,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{type.Name} depends on {ev.TargetTypeName}",
                            Evidence = new SourceEvidence(filePath, ev.LineNumber, ev.CodeSnippet, ev.Reason)
                        });
                    }
                }

                // C) General Referenced Types
                foreach (var refType in type.ReferencedTypeNames)
                {
                    var target = ResolveTargetType(refType, repoPath, typeRegistry);
                    if (target.HasValue && !string.Equals(target.Value.FilePath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        var evidence = type.Evidences.FirstOrDefault(e => string.Equals(e.TargetTypeName, refType, StringComparison.OrdinalIgnoreCase));
                        var rel = evidence?.Relationship ?? RelationshipType.DEPENDS_ON;

                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:cs:{filePath}->{target.Value.FilePath}:{rel}",
                            SourceId = filePath,
                            TargetId = target.Value.FilePath,
                            RelationshipType = rel,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = evidence?.Reason ?? $"{type.Name} references {refType}",
                            Evidence = new SourceEvidence(filePath, evidence?.LineNumber ?? type.LineNumber, evidence?.CodeSnippet, evidence?.Reason ?? $"Reference to type {refType}")
                        });
                    }
                }
            }
        }

        // 3. Resolve TypeScript Relative Imports & Module Specifiers
        foreach (var (filePath, parsed) in tsParsed)
        {
            var currentDir = Path.GetDirectoryName(filePath)?.Replace('\\', '/') ?? "";

            foreach (var imp in parsed.Imports)
            {
                if (imp.RawModuleSpecifier.StartsWith('.'))
                {
                    // Relative path resolution
                    var resolved = NormalizeRelativePath(currentDir, imp.RawModuleSpecifier);
                    var matchedTarget = changedFiles.FirstOrDefault(f =>
                        f.Path.Replace('\\', '/').StartsWith(resolved, StringComparison.OrdinalIgnoreCase));

                    if (matchedTarget != null && !string.Equals(matchedTarget.Path, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:ts:{filePath}->{matchedTarget.Path}:IMPORTS",
                            SourceId = filePath,
                            TargetId = matchedTarget.Path,
                            RelationshipType = RelationshipType.IMPORTS,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{filePath} imports {string.Join(", ", imp.ImportedNames)} from {imp.RawModuleSpecifier}",
                            Evidence = new SourceEvidence(filePath, imp.LineNumber, imp.CodeSnippet, "TypeScript ES module import statement")
                        });
                    }
                }
            }
        }

        // 4. Resolve API Endpoints and multi-tier downstream route call graph
        var endpoints = new List<ApiEndpointInfo>();
        foreach (var (filePath, parsed) in csharpParsed)
        {
            foreach (var ep in parsed.Endpoints)
            {
                // Resolve direct step file paths
                foreach (var step in ep.DownstreamCalls)
                {
                    var target = ResolveTargetType(step.TargetTypeName, repoPath, typeRegistry);
                    if (target.HasValue)
                    {
                        step.TargetFilePath = target.Value.FilePath;
                    }

                    // If target is an interface, check who implements it
                    var impl = typeRegistry.Values.FirstOrDefault(v => v.TypeInfo.BaseAndInterfaceTypes.Contains(step.TargetTypeName, StringComparer.OrdinalIgnoreCase));
                    if (impl != default && !string.IsNullOrEmpty(impl.FilePath))
                    {
                        step.TargetFilePath ??= impl.FilePath;
                    }
                }

                // Expand Tier 2 downstream dependencies
                var directTargetTypes = ep.DownstreamCalls.Select(s => s.TargetTypeName).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var tier2Steps = new List<ApiCallStep>();

                foreach (var directType in directTargetTypes)
                {
                    var matchedTypes = typeRegistry.Values
                        .Where(v => string.Equals(v.TypeInfo.Name, directType, StringComparison.OrdinalIgnoreCase) ||
                                    v.TypeInfo.BaseAndInterfaceTypes.Contains(directType, StringComparer.OrdinalIgnoreCase))
                        .Select(v => v.TypeInfo)
                        .ToList();

                    foreach (var mType in matchedTypes)
                    {
                        foreach (var ev in mType.Evidences)
                        {
                            if (!directTargetTypes.Contains(ev.TargetTypeName) && !string.Equals(ev.TargetTypeName, ep.ControllerName, StringComparison.OrdinalIgnoreCase))
                            {
                                var t2Target = ResolveTargetType(ev.TargetTypeName, repoPath, typeRegistry);
                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = ev.TargetTypeName,
                                    TargetFilePath = t2Target?.FilePath,
                                    MemberName = "dependency",
                                    LineNumber = ev.LineNumber,
                                    CodeSnippet = ev.CodeSnippet,
                                    Reason = $"{mType.Name} references {ev.TargetTypeName} ({ev.Reason})",
                                    StepOrder = 2,
                                    StepRole = InferStepRole(ev.TargetTypeName)
                                });
                            }
                        }
                    }
                }

                var seenT2 = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var s in tier2Steps)
                {
                    if (seenT2.Add(s.TargetTypeName) && ep.DownstreamCalls.All(d => !string.Equals(d.TargetTypeName, s.TargetTypeName, StringComparison.OrdinalIgnoreCase)))
                    {
                        ep.DownstreamCalls.Add(s);
                    }
                }

                endpoints.Add(ep);
            }
        }

        return new AnalysisResult(edges, symbolNodes, fileSymbols, endpoints);
    }

    private static void AddEdge(List<DependencyEdge> edges, DependencyEdge edge)
    {
        if (!edges.Any(e => e.SourceId == edge.SourceId && e.TargetId == edge.TargetId && e.RelationshipType == edge.RelationshipType))
        {
            edges.Add(edge);
        }
    }

    private static (string FilePath, ParsedTypeInfo TypeInfo)? ResolveTargetType(
        string typeName,
        string repoPath,
        Dictionary<string, (string FilePath, ParsedTypeInfo TypeInfo)> typeRegistry)
    {
        if (typeRegistry.TryGetValue(typeName, out var target))
        {
            return target;
        }

        if (Directory.Exists(repoPath))
        {
            try
            {
                var candidates = Directory.GetFiles(repoPath, $"{typeName}.cs", SearchOption.AllDirectories);
                foreach (var c in candidates)
                {
                    if (c.Contains("\\bin\\") || c.Contains("/bin/") ||
                        c.Contains("\\obj\\") || c.Contains("/obj/") ||
                        c.Contains("\\.git\\") || c.Contains("/.git/"))
                    {
                        continue;
                    }

                    var rel = Path.GetRelativePath(repoPath, c).Replace('\\', '/');
                    var res = (rel, new ParsedTypeInfo { Name = typeName, LineNumber = 1 });
                    typeRegistry[typeName] = res;
                    return res;
                }
            }
            catch { }
        }

        return null;
    }

    private async Task<string> LoadFileContentAsync(string repoPath, ChangedFile file, string targetRef, CancellationToken ct)
    {
        if (file.IsUncommitted)
        {
            var fullPath = Path.Combine(repoPath, file.Path);
            if (File.Exists(fullPath))
            {
                return await File.ReadAllTextAsync(fullPath, ct);
            }
        }

        return await _gitService.GetFileContentAsync(repoPath, file.Path, targetRef, ct);
    }

    private static string NormalizeRelativePath(string baseDir, string relativePath)
    {
        var combined = string.IsNullOrEmpty(baseDir) ? relativePath : $"{baseDir}/{relativePath}";
        var parts = combined.Split(new[] { '/', '\\' }, StringSplitOptions.RemoveEmptyEntries);
        var stack = new List<string>();

        foreach (var part in parts)
        {
            if (part == ".") continue;
            if (part == "..")
            {
                if (stack.Count > 0) stack.RemoveAt(stack.Count - 1);
            }
            else
            {
                stack.Add(part);
            }
        }

        return string.Join('/', stack);
    }

    private static string InferStepRole(string typeName)
    {
        if (typeName.EndsWith("Controller", StringComparison.OrdinalIgnoreCase)) return "Controller";
        if (typeName.EndsWith("Service", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Manager", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Handler", StringComparison.OrdinalIgnoreCase)) return "Service";
        if (typeName.EndsWith("Repository", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Repo", StringComparison.OrdinalIgnoreCase)) return "Repository";
        if (typeName.EndsWith("Gateway", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Client", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Adapter", StringComparison.OrdinalIgnoreCase)) return "Gateway / Client";
        if (typeName.EndsWith("DbContext", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Context", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Database", StringComparison.OrdinalIgnoreCase)) return "Database";
        if (typeName.EndsWith("Dto", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Model", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Request", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Response", StringComparison.OrdinalIgnoreCase)) return "DTO / Request";
        return "Component";
    }
}
