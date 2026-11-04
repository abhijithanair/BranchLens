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
        bool includeFullContext = false,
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

                    foreach (var aClass in parsed.AngularClasses)
                    {
                        symbolNodes.Add(new DependencyNode
                        {
                            Id = $"symbol:{file.Path}#{aClass.Name}",
                            Label = aClass.Name,
                            NodeType = GraphNodeType.TypeDefinition,
                            FilePath = file.Path,
                            ParentId = file.Path,
                            ChangeStatus = file.Status,
                            Metadata = new Dictionary<string, string>
                            {
                                ["Kind"] = aClass.Role.ToString(),
                                ["Role"] = aClass.Role.ToString(),
                                ["Extends"] = aClass.ExtendsClass ?? "",
                                ["Implements"] = string.Join(", ", aClass.ImplementsInterfaces)
                            }
                        });
                    }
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
                    var target = ResolveTargetType(baseType, repoPath, typeRegistry, includeFullContext);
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
                    var target = ResolveTargetType(ev.TargetTypeName, repoPath, typeRegistry, includeFullContext);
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
                    var target = ResolveTargetType(refType, repoPath, typeRegistry, includeFullContext);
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

        // 3. Resolve TypeScript & Angular Cross-File Relationships
        foreach (var (filePath, parsed) in tsParsed)
        {
            var currentDir = Path.GetDirectoryName(filePath)?.Replace('\\', '/') ?? "";

            // A) ES Module Imports (with relative and path alias support)
            foreach (var imp in parsed.Imports)
            {
                var targetPath = ResolveTargetTsOrCompanionFile(currentDir, imp.RawModuleSpecifier, repoPath, changedFiles, includeFullContext);
                if (!string.IsNullOrEmpty(targetPath) && !string.Equals(targetPath, filePath, StringComparison.OrdinalIgnoreCase))
                {
                    AddEdge(edges, new DependencyEdge
                    {
                        Id = $"edge:ts:{filePath}->{targetPath}:IMPORTS",
                        SourceId = filePath,
                        TargetId = targetPath,
                        RelationshipType = RelationshipType.IMPORTS,
                        IsDeterministic = true,
                        Confidence = 1.0,
                        Description = $"{filePath} imports {string.Join(", ", imp.ImportedNames)} from {imp.RawModuleSpecifier}",
                        Evidence = new SourceEvidence(filePath, imp.LineNumber, imp.CodeSnippet, "TypeScript ES module import statement")
                    });
                }
            }

            // B) Angular Component Companion Files (templateUrl, styleUrl, styleUrls)
            foreach (var aClass in parsed.AngularClasses)
            {
                if (aClass.ComponentMetadata != null)
                {
                    // Template companion
                    if (!string.IsNullOrEmpty(aClass.ComponentMetadata.TemplateUrl))
                    {
                        var tPath = ResolveTargetTsOrCompanionFile(currentDir, aClass.ComponentMetadata.TemplateUrl, repoPath, changedFiles, includeFullContext);
                        if (!string.IsNullOrEmpty(tPath) && !string.Equals(tPath, filePath, StringComparison.OrdinalIgnoreCase))
                        {
                            AddEdge(edges, new DependencyEdge
                            {
                                Id = $"edge:ng:{filePath}->{tPath}:TEMPLATE",
                                SourceId = filePath,
                                TargetId = tPath,
                                RelationshipType = RelationshipType.DEPENDS_ON,
                                IsDeterministic = true,
                                Confidence = 1.0,
                                Description = $"{aClass.Name} uses template {aClass.ComponentMetadata.TemplateUrl}",
                                Evidence = new SourceEvidence(filePath, aClass.LineNumber, $"templateUrl: '{aClass.ComponentMetadata.TemplateUrl}'", $"Angular Component '{aClass.Name}' template companion")
                            });
                        }
                    }

                    // Stylesheet companion
                    var allStyles = new List<string>(aClass.ComponentMetadata.StyleUrls);
                    if (!string.IsNullOrEmpty(aClass.ComponentMetadata.StyleUrl)) allStyles.Add(aClass.ComponentMetadata.StyleUrl);

                    foreach (var sUrl in allStyles)
                    {
                        var sPath = ResolveTargetTsOrCompanionFile(currentDir, sUrl, repoPath, changedFiles, includeFullContext);
                        if (!string.IsNullOrEmpty(sPath) && !string.Equals(sPath, filePath, StringComparison.OrdinalIgnoreCase))
                        {
                            AddEdge(edges, new DependencyEdge
                            {
                                Id = $"edge:ng:{filePath}->{sPath}:STYLE",
                                SourceId = filePath,
                                TargetId = sPath,
                                RelationshipType = RelationshipType.DEPENDS_ON,
                                IsDeterministic = true,
                                Confidence = 1.0,
                                Description = $"{aClass.Name} uses stylesheet {sUrl}",
                                Evidence = new SourceEvidence(filePath, aClass.LineNumber, $"styleUrl: '{sUrl}'", $"Angular Component '{aClass.Name}' stylesheet companion")
                            });
                        }
                    }

                    // Standalone child component imports
                    foreach (var childComp in aClass.ComponentMetadata.ImportedComponentNames)
                    {
                        var childPath = ResolveAngularClassFile(childComp, tsParsed, repoPath, changedFiles, includeFullContext);
                        if (!string.IsNullOrEmpty(childPath) && !string.Equals(childPath, filePath, StringComparison.OrdinalIgnoreCase))
                        {
                            AddEdge(edges, new DependencyEdge
                            {
                                Id = $"edge:ng:{filePath}->{childPath}:COMPONENT",
                                SourceId = filePath,
                                TargetId = childPath,
                                RelationshipType = RelationshipType.CALLS,
                                IsDeterministic = true,
                                Confidence = 1.0,
                                Description = $"{aClass.Name} imports child component {childComp}",
                                Evidence = new SourceEvidence(filePath, aClass.LineNumber, $"imports: [{childComp}]", $"Component imports child component '{childComp}' in standalone imports")
                            });
                        }
                    }
                }

                // C) Angular Injected Services (inject(...) and constructor DI)
                foreach (var serviceName in aClass.InjectedServiceNames)
                {
                    var servicePath = ResolveAngularClassFile(serviceName, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(servicePath) && !string.Equals(servicePath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:ng:{filePath}->{servicePath}:DI",
                            SourceId = filePath,
                            TargetId = servicePath,
                            RelationshipType = RelationshipType.DEPENDS_ON,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{aClass.Name} injects service {serviceName}",
                            Evidence = new SourceEvidence(filePath, aClass.LineNumber, $"inject({serviceName})", $"Angular DI: Injected service '{serviceName}'")
                        });
                    }
                }
            }

            // D) Angular Routes (path -> component)
            foreach (var route in parsed.AngularRoutes)
            {
                if (!string.IsNullOrEmpty(route.ComponentName))
                {
                    var compPath = ResolveAngularClassFile(route.ComponentName, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(compPath) && !string.Equals(compPath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:ng:{filePath}->{compPath}:ROUTE",
                            SourceId = filePath,
                            TargetId = compPath,
                            RelationshipType = RelationshipType.CALLS,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"Route '/{route.Path}' loads component {route.ComponentName}",
                            Evidence = new SourceEvidence(filePath, route.LineNumber, route.CodeSnippet, $"Angular route definition loads '{route.ComponentName}'")
                        });
                    }
                }
            }
        }

        // 4. Resolve API Endpoints and multi-tier downstream route call graph
        var endpoints = new List<ApiEndpointInfo>();

        // 4A. C# API Endpoints
        foreach (var (filePath, parsed) in csharpParsed)
        {
            foreach (var ep in parsed.Endpoints)
            {
                // Resolve direct step file paths
                foreach (var step in ep.DownstreamCalls)
                {
                    var target = ResolveTargetType(step.TargetTypeName, repoPath, typeRegistry, includeFullContext);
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
                            if (CSharpSyntaxTreeAnalyzer.IsBuiltInType(ev.TargetTypeName) || IsBuiltInType(ev.TargetTypeName))
                                continue;

                            if (!directTargetTypes.Contains(ev.TargetTypeName) && !string.Equals(ev.TargetTypeName, ep.ControllerName, StringComparison.OrdinalIgnoreCase))
                            {
                                var t2Target = ResolveTargetType(ev.TargetTypeName, repoPath, typeRegistry, includeFullContext);
                                if (!t2Target.HasValue) continue;

                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = ev.TargetTypeName,
                                    TargetFilePath = t2Target.Value.FilePath,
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

        // 4B. Angular Component Actions, Services & Routes Endpoints
        foreach (var (filePath, parsed) in tsParsed)
        {
            foreach (var ep in parsed.Endpoints)
            {
                // Resolve direct step file paths
                foreach (var step in ep.DownstreamCalls)
                {
                    var targetPath = ResolveAngularClassFile(step.TargetTypeName, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(targetPath))
                    {
                        step.TargetFilePath = targetPath;
                    }
                }

                // Expand Tier 2 downstream dependencies in Angular
                var directTargetTypes = ep.DownstreamCalls.Select(s => s.TargetTypeName).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var tier2Steps = new List<ApiCallStep>();

                foreach (var directType in directTargetTypes)
                {
                    var targetClass = tsParsed.Values
                        .SelectMany(p => p.AngularClasses)
                        .FirstOrDefault(c => string.Equals(c.Name, directType, StringComparison.OrdinalIgnoreCase));

                    if (targetClass != null)
                    {
                        // Check if this service/component injects other services
                        foreach (var sName in targetClass.InjectedServiceNames)
                        {
                            if (IsBuiltInType(sName) || CSharpSyntaxTreeAnalyzer.IsBuiltInType(sName)) continue;

                            if (!directTargetTypes.Contains(sName) && !string.Equals(sName, ep.ControllerName, StringComparison.OrdinalIgnoreCase))
                            {
                                var sPath = ResolveAngularClassFile(sName, tsParsed, repoPath, changedFiles, includeFullContext);
                                if (string.IsNullOrEmpty(sPath)) continue;

                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = sName,
                                    TargetFilePath = sPath,
                                    MemberName = "inject",
                                    LineNumber = targetClass.LineNumber,
                                    CodeSnippet = $"inject({sName})",
                                    Reason = $"{targetClass.Name} injects downstream service '{sName}'",
                                    StepOrder = 2,
                                    StepRole = "Service"
                                });
                            }
                        }

                        // Check if this service makes HTTP backend calls
                        foreach (var m in targetClass.Methods)
                        {
                            foreach (var hc in m.HttpCalls)
                            {
                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = "HttpClient",
                                    MemberName = hc.Method,
                                    LineNumber = hc.LineNumber,
                                    CodeSnippet = hc.CodeSnippet,
                                    Reason = $"{targetClass.Name}.{m.Name}() sends HTTP {hc.Method} to '{hc.Url}'",
                                    StepOrder = 2,
                                    StepRole = "Gateway / Client"
                                });
                            }
                        }
                    }
                }

                var seenT2 = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var s in tier2Steps)
                {
                    if (seenT2.Add(s.TargetTypeName + s.MemberName) && ep.DownstreamCalls.All(d => !string.Equals(d.TargetTypeName, s.TargetTypeName, StringComparison.OrdinalIgnoreCase)))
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
        Dictionary<string, (string FilePath, ParsedTypeInfo TypeInfo)> typeRegistry,
        bool includeFullContext)
    {
        if (typeRegistry.TryGetValue(typeName, out var target))
        {
            return target;
        }

        if (includeFullContext && Directory.Exists(repoPath))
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

    private static string? ResolveTargetTsOrCompanionFile(
        string currentDir,
        string specifier,
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        bool includeFullContext)
    {
        if (string.IsNullOrWhiteSpace(specifier)) return null;

        var clean = specifier.Trim('\'', '"', ' ');

        // 1. Relative path resolution (./ or ../)
        if (clean.StartsWith('.'))
        {
            var resolved = NormalizeRelativePath(currentDir, clean).Replace('\\', '/');

            // Match against changed files
            var match = changedFiles.FirstOrDefault(f =>
            {
                var p = f.Path.Replace('\\', '/');
                return p.Equals(resolved, StringComparison.OrdinalIgnoreCase) ||
                       p.Equals(resolved + ".ts", StringComparison.OrdinalIgnoreCase) ||
                       p.Equals(resolved + ".tsx", StringComparison.OrdinalIgnoreCase) ||
                       p.Equals(resolved + "/index.ts", StringComparison.OrdinalIgnoreCase) ||
                       p.StartsWith(resolved + ".", StringComparison.OrdinalIgnoreCase);
            });

            if (match != null) return match.Path;

            // Match on disk in repository
            if (Directory.Exists(repoPath))
            {
                var candidatePaths = new[]
                {
                    Path.Combine(repoPath, resolved),
                    Path.Combine(repoPath, resolved + ".ts"),
                    Path.Combine(repoPath, resolved + ".tsx"),
                    Path.Combine(repoPath, resolved, "index.ts")
                };

                foreach (var cand in candidatePaths)
                {
                    if (File.Exists(cand))
                    {
                        return Path.GetRelativePath(repoPath, cand).Replace('\\', '/');
                    }
                }
            }
        }
        else
        {
            // 2. TypeScript Path Alias (e.g. @app/core/services/state.service)
            var specifierClean = clean.TrimStart('@');
            var slashIdx = specifierClean.IndexOf('/');
            var subPath = slashIdx >= 0 ? specifierClean.Substring(slashIdx + 1) : specifierClean;

            var match = changedFiles.FirstOrDefault(f =>
                f.Path.Replace('\\', '/').Contains(subPath, StringComparison.OrdinalIgnoreCase));

            if (match != null) return match.Path;

            if (includeFullContext && Directory.Exists(repoPath))
            {
                try
                {
                    var fileName = Path.GetFileName(subPath);
                    if (!fileName.EndsWith(".ts")) fileName += ".ts";

                    var found = Directory.GetFiles(repoPath, fileName, SearchOption.AllDirectories)
                        .FirstOrDefault(c => !c.Contains("\\node_modules\\") && !c.Contains("/node_modules/") && !c.Contains("\\.git\\"));

                    if (found != null)
                    {
                        return Path.GetRelativePath(repoPath, found).Replace('\\', '/');
                    }
                }
                catch { }
            }
        }

        return null;
    }

    private static string? ResolveAngularClassFile(
        string className,
        Dictionary<string, TypeScriptParsedFile> tsParsed,
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        bool includeFullContext)
    {
        if (string.IsNullOrWhiteSpace(className) || IsBuiltInType(className)) return null;

        // 1. Check in already parsed TypeScript files
        var directMatch = tsParsed.FirstOrDefault(kvp =>
            kvp.Value.ExportedSymbols.Contains(className) ||
            kvp.Value.AngularClasses.Any(c => string.Equals(c.Name, className, StringComparison.OrdinalIgnoreCase)));

        if (!string.IsNullOrEmpty(directMatch.Key))
        {
            return directMatch.Key;
        }

        // 2. Check in changed files by name convention (e.g. OrderService -> order.service.ts)
        var matchedFile = changedFiles.FirstOrDefault(f =>
        {
            var fn = Path.GetFileNameWithoutExtension(f.Path).Replace(".", "");
            return fn.Equals(className, StringComparison.OrdinalIgnoreCase);
        });

        if (matchedFile != null) return matchedFile.Path;

        // 3. Search disk for matching typescript file ONLY when full context is requested
        if (includeFullContext && Directory.Exists(repoPath))
        {
            try
            {
                var files = Directory.GetFiles(repoPath, "*.ts", SearchOption.AllDirectories);
                foreach (var f in files)
                {
                    if (f.Contains("\\node_modules\\") || f.Contains("/node_modules/") || f.Contains("\\dist\\") || f.Contains("\\.git\\"))
                    {
                        continue;
                    }

                    var fn = Path.GetFileNameWithoutExtension(f).Replace(".", "");
                    if (fn.Equals(className, StringComparison.OrdinalIgnoreCase))
                    {
                        return Path.GetRelativePath(repoPath, f).Replace('\\', '/');
                    }
                }
            }
            catch { }
        }

        return null;
    }

    private static bool IsBuiltInType(string name)
    {
        return name is "string" or "number" or "boolean" or "any" or "void" or "unknown"
            or "never" or "object" or "Function" or "Array" or "Date" or "RegExp" or "Promise"
            or "Observable" or "Subject" or "BehaviorSubject" or "ElementRef" or "ChangeDetectorRef"
            or "Renderer2" or "Router" or "ActivatedRoute" or "HttpClient" or "FormBuilder" or "CommonModule" or "FormsModule";
    }
}
