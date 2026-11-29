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

                    foreach (var rSym in parsed.ReactSymbols)
                    {
                        symbolNodes.Add(new DependencyNode
                        {
                            Id = $"symbol:{file.Path}#{rSym.Name}",
                            Label = rSym.Name,
                            NodeType = GraphNodeType.TypeDefinition,
                            FilePath = file.Path,
                            ParentId = file.Path,
                            ChangeStatus = file.Status,
                            Metadata = new Dictionary<string, string>
                            {
                                ["Kind"] = rSym.Role.ToString(),
                                ["Role"] = rSym.Role.ToString(),
                                ["Extends"] = rSym.ExtendsClass ?? ""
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

        // 3. Resolve TypeScript & React Cross-File Relationships
        foreach (var (filePath, parsed) in tsParsed)
        {
            var currentDir = Path.GetDirectoryName(filePath)?.Replace('\\', '/') ?? "";

            // A) ES Module Imports (relative, CSS/style modules, and path alias support)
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
                        Description = imp.ImportedNames.Count > 0
                            ? $"{filePath} imports {string.Join(", ", imp.ImportedNames)} from {imp.RawModuleSpecifier}"
                            : $"{filePath} imports {imp.RawModuleSpecifier}",
                        Evidence = new SourceEvidence(filePath, imp.LineNumber, imp.CodeSnippet, "ES/TypeScript module import statement")
                    });
                }
            }

            // B) React JSX Component Rendering, Custom Hooks, Contexts & Imported Calls
            foreach (var rSym in parsed.ReactSymbols)
            {
                // Rendered JSX child components (<ChildComponent />)
                foreach (var child in rSym.RenderedComponents)
                {
                    var childPath = ResolveReactSymbolFile(child.Name, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(childPath) && !string.Equals(childPath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:react:{filePath}->{childPath}:CALLS",
                            SourceId = filePath,
                            TargetId = childPath,
                            RelationshipType = RelationshipType.CALLS,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{rSym.Name} renders component <{child.Name} />",
                            Evidence = new SourceEvidence(filePath, child.LineNumber, child.CodeSnippet, $"React JSX: '{rSym.Name}' renders child component '<{child.Name} />'")
                        });
                    }
                }

                // Custom Hooks (useOrders(), useAuth())
                foreach (var hook in rSym.UsedHooks)
                {
                    var hookPath = ResolveReactSymbolFile(hook.Name, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(hookPath) && !string.Equals(hookPath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:react:{filePath}->{hookPath}:HOOK",
                            SourceId = filePath,
                            TargetId = hookPath,
                            RelationshipType = RelationshipType.DEPENDS_ON,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{rSym.Name} uses hook {hook.Name}()",
                            Evidence = new SourceEvidence(filePath, hook.LineNumber, hook.CodeSnippet, $"React Hook: '{rSym.Name}' invokes custom hook '{hook.Name}()'")
                        });
                    }
                }

                // React Context consumption (useContext(AuthContext))
                foreach (var ctx in rSym.UsedContexts)
                {
                    var ctxPath = ResolveReactSymbolFile(ctx.Name, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(ctxPath) && !string.Equals(ctxPath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:react:{filePath}->{ctxPath}:CONTEXT",
                            SourceId = filePath,
                            TargetId = ctxPath,
                            RelationshipType = RelationshipType.DEPENDS_ON,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{rSym.Name} consumes context {ctx.Name}",
                            Evidence = new SourceEvidence(filePath, ctx.LineNumber, ctx.CodeSnippet, $"React Context: '{rSym.Name}' consumes '{ctx.Name}' via useContext")
                        });
                    }
                }

                // Imported services / API clients called inside components or hooks
                foreach (var inv in rSym.InvokedImports)
                {
                    var invPath = ResolveReactSymbolFile(inv.Name, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(invPath) && !string.Equals(invPath, filePath, StringComparison.OrdinalIgnoreCase))
                    {
                        AddEdge(edges, new DependencyEdge
                        {
                            Id = $"edge:react:{filePath}->{invPath}:CALLS",
                            SourceId = filePath,
                            TargetId = invPath,
                            RelationshipType = RelationshipType.CALLS,
                            IsDeterministic = true,
                            Confidence = 1.0,
                            Description = $"{rSym.Name} invokes {inv.Name}",
                            Evidence = new SourceEvidence(filePath, inv.LineNumber, inv.CodeSnippet, $"React '{rSym.Name}' invokes imported '{inv.Name}'")
                        });
                    }
                }
            }

            // C) React Router Routes (path -> component / lazy module)
            foreach (var route in parsed.ReactRoutes)
            {
                string? compPath = null;
                if (!string.IsNullOrEmpty(route.ComponentName))
                {
                    compPath = ResolveReactSymbolFile(route.ComponentName, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                }
                else if (!string.IsNullOrEmpty(route.LazyModule))
                {
                    compPath = ResolveTargetTsOrCompanionFile(currentDir, route.LazyModule, repoPath, changedFiles, includeFullContext);
                }

                if (!string.IsNullOrEmpty(compPath) && !string.Equals(compPath, filePath, StringComparison.OrdinalIgnoreCase))
                {
                    var label = route.ComponentName ?? route.LazyModule ?? route.Path;
                    AddEdge(edges, new DependencyEdge
                    {
                        Id = $"edge:react:{filePath}->{compPath}:ROUTE",
                        SourceId = filePath,
                        TargetId = compPath,
                        RelationshipType = RelationshipType.CALLS,
                        IsDeterministic = true,
                        Confidence = 1.0,
                        Description = $"Route '/{route.Path.TrimStart('/')}' renders {label}",
                        Evidence = new SourceEvidence(filePath, route.LineNumber, route.CodeSnippet, $"React Router route '/{route.Path.TrimStart('/')}' renders '{label}'")
                    });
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

        // 4B. React Route Map, Components, Custom Hooks & API Calls
        foreach (var (filePath, parsed) in tsParsed)
        {
            foreach (var ep in parsed.Endpoints)
            {
                // Resolve direct step file paths
                foreach (var step in ep.DownstreamCalls)
                {
                    var targetPath = ResolveReactSymbolFile(step.TargetTypeName, parsed, tsParsed, repoPath, changedFiles, includeFullContext);
                    if (!string.IsNullOrEmpty(targetPath))
                    {
                        step.TargetFilePath = targetPath;
                    }
                }

                // Expand Tier 2 downstream dependencies in React (Route -> Component -> Hook/Context/HTTP)
                var directTargetTypes = ep.DownstreamCalls.Select(s => s.TargetTypeName).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var tier2Steps = new List<ApiCallStep>();

                foreach (var directType in directTargetTypes)
                {
                    var targetSym = tsParsed.Values
                        .SelectMany(p => p.ReactSymbols)
                        .FirstOrDefault(c => string.Equals(c.Name, directType, StringComparison.OrdinalIgnoreCase));

                    if (targetSym != null)
                    {
                        var targetSymParsed = tsParsed.Values.FirstOrDefault(p => p.ReactSymbols.Contains(targetSym));

                        // Downstream custom hooks
                        foreach (var hook in targetSym.UsedHooks)
                        {
                            if (IsBuiltInType(hook.Name) || CSharpSyntaxTreeAnalyzer.IsBuiltInType(hook.Name)) continue;
                            if (!directTargetTypes.Contains(hook.Name) && !string.Equals(hook.Name, ep.ControllerName, StringComparison.OrdinalIgnoreCase))
                            {
                                var hPath = ResolveReactSymbolFile(hook.Name, targetSymParsed, tsParsed, repoPath, changedFiles, includeFullContext);
                                if (string.IsNullOrEmpty(hPath)) continue;

                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = hook.Name,
                                    TargetFilePath = hPath,
                                    MemberName = "hook",
                                    LineNumber = hook.LineNumber,
                                    CodeSnippet = hook.CodeSnippet,
                                    Reason = $"{targetSym.Name} invokes custom hook {hook.Name}()",
                                    StepOrder = 2,
                                    StepRole = "Hook"
                                });
                            }
                        }

                        // Downstream contexts
                        foreach (var ctx in targetSym.UsedContexts)
                        {
                            if (IsBuiltInType(ctx.Name)) continue;
                            if (!directTargetTypes.Contains(ctx.Name) && !string.Equals(ctx.Name, ep.ControllerName, StringComparison.OrdinalIgnoreCase))
                            {
                                var cPath = ResolveReactSymbolFile(ctx.Name, targetSymParsed, tsParsed, repoPath, changedFiles, includeFullContext);
                                if (string.IsNullOrEmpty(cPath)) continue;

                                tier2Steps.Add(new ApiCallStep
                                {
                                    TargetTypeName = ctx.Name,
                                    TargetFilePath = cPath,
                                    MemberName = "useContext",
                                    LineNumber = ctx.LineNumber,
                                    CodeSnippet = ctx.CodeSnippet,
                                    Reason = $"{targetSym.Name} consumes React Context '{ctx.Name}'",
                                    StepOrder = 2,
                                    StepRole = "Context"
                                });
                            }
                        }

                        // Downstream HTTP calls (fetch / axios)
                        foreach (var hc in targetSym.HttpCalls)
                        {
                            tier2Steps.Add(new ApiCallStep
                            {
                                TargetTypeName = "Fetch / HTTP",
                                MemberName = hc.Method,
                                LineNumber = hc.LineNumber,
                                CodeSnippet = hc.CodeSnippet,
                                Reason = $"{targetSym.Name} sends HTTP {hc.Method} to '{hc.Url}'",
                                StepOrder = 2,
                                StepRole = "Gateway / Client"
                            });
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
        var tsExtensions = new[] { "", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts", "/index.jsx", "/index.js" };

        // 1. Relative path resolution (./ or ../)
        if (clean.StartsWith('.'))
        {
            var resolved = NormalizeRelativePath(currentDir, clean).Replace('\\', '/');

            var match = changedFiles.FirstOrDefault(f =>
            {
                var p = f.Path.Replace('\\', '/');
                return tsExtensions.Any(ext => p.Equals(resolved + ext, StringComparison.OrdinalIgnoreCase));
            });

            if (match != null) return match.Path;

            if (Directory.Exists(repoPath))
            {
                foreach (var ext in tsExtensions)
                {
                    var cand = Path.Combine(repoPath, resolved.TrimEnd('/') + ext);
                    if (File.Exists(cand))
                    {
                        return Path.GetRelativePath(repoPath, cand).Replace('\\', '/');
                    }
                }
            }
        }
        else if (clean.StartsWith("@/") || clean.StartsWith("~/") || (clean.StartsWith('@') && clean.Contains('/') && !clean.StartsWith("@types/")))
        {
            // 2. React / TypeScript Path Alias (e.g. @/components/OrderList, ~/hooks/useOrders, @app/...)
            var subPath = clean.StartsWith("@/") || clean.StartsWith("~/")
                ? clean.Substring(2)
                : clean.Substring(clean.IndexOf('/') + 1);

            if (string.IsNullOrWhiteSpace(subPath)) return null;

            var match = changedFiles.FirstOrDefault(f =>
            {
                var p = f.Path.Replace('\\', '/');
                return tsExtensions.Any(ext =>
                    p.Equals(subPath + ext, StringComparison.OrdinalIgnoreCase) ||
                    p.EndsWith("/" + subPath + ext, StringComparison.OrdinalIgnoreCase));
            });

            if (match != null) return match.Path;

            if (includeFullContext && Directory.Exists(repoPath))
            {
                try
                {
                    var baseName = Path.GetFileName(subPath);
                    var candidateNames = Path.HasExtension(baseName)
                        ? new[] { baseName }
                        : new[] { baseName + ".tsx", baseName + ".ts", baseName + ".jsx", baseName + ".js" };

                    foreach (var fileName in candidateNames)
                    {
                        var found = Directory.GetFiles(repoPath, fileName, SearchOption.AllDirectories)
                            .FirstOrDefault(c =>
                            {
                                var norm = c.Replace('\\', '/');
                                return !norm.Contains("/node_modules/") && !norm.Contains("/.git/") && !norm.Contains("/dist/") &&
                                       (norm.EndsWith("/" + subPath + Path.GetExtension(fileName), StringComparison.OrdinalIgnoreCase) ||
                                        norm.EndsWith("/" + subPath, StringComparison.OrdinalIgnoreCase));
                            });

                        if (found != null)
                        {
                            return Path.GetRelativePath(repoPath, found).Replace('\\', '/');
                        }
                    }
                }
                catch { }
            }
        }

        return null;
    }

    private static string? ResolveReactSymbolFile(
        string symbolName,
        TypeScriptParsedFile? sourceParsed,
        Dictionary<string, TypeScriptParsedFile> tsParsed,
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        bool includeFullContext)
    {
        if (string.IsNullOrWhiteSpace(symbolName) || IsBuiltInType(symbolName)) return null;

        // 1. Prefer explicit ES import from the source file
        if (sourceParsed != null)
        {
            var matchingImport = sourceParsed.Imports.FirstOrDefault(imp =>
                imp.ImportedNames.Contains(symbolName, StringComparer.Ordinal));
            if (matchingImport != null)
            {
                var sourceDir = Path.GetDirectoryName(sourceParsed.FilePath)?.Replace('\\', '/') ?? "";
                var importedPath = ResolveTargetTsOrCompanionFile(sourceDir, matchingImport.RawModuleSpecifier, repoPath, changedFiles, includeFullContext);
                if (!string.IsNullOrEmpty(importedPath))
                {
                    return importedPath;
                }
            }
        }

        // 2. Check in already parsed TypeScript / React files
        var directMatch = tsParsed.FirstOrDefault(kvp =>
            kvp.Value.ExportedSymbols.Contains(symbolName) ||
            kvp.Value.ReactSymbols.Any(c => string.Equals(c.Name, symbolName, StringComparison.OrdinalIgnoreCase)));

        if (!string.IsNullOrEmpty(directMatch.Key))
        {
            return directMatch.Key;
        }

        // 3. Check in changed files by name convention (e.g. OrderList -> OrderList.tsx / order-list.tsx)
        var matchedFile = changedFiles.FirstOrDefault(f =>
        {
            var fn = Path.GetFileNameWithoutExtension(f.Path).Replace("-", "").Replace("_", "").Replace(".", "");
            return fn.Equals(symbolName, StringComparison.OrdinalIgnoreCase);
        });

        if (matchedFile != null) return matchedFile.Path;

        // 4. Search disk for matching React/TypeScript/JS file ONLY when full context is requested
        if (includeFullContext && Directory.Exists(repoPath))
        {
            try
            {
                var patterns = new[] { "*.tsx", "*.ts", "*.jsx", "*.js" };
                foreach (var pattern in patterns)
                {
                    var files = Directory.GetFiles(repoPath, pattern, SearchOption.AllDirectories);
                    foreach (var f in files)
                    {
                        var norm = f.Replace('\\', '/');
                        if (norm.Contains("/node_modules/") || norm.Contains("/dist/") || norm.Contains("/build/") || norm.Contains("/.git/"))
                        {
                            continue;
                        }

                        var fn = Path.GetFileNameWithoutExtension(f).Replace("-", "").Replace("_", "").Replace(".", "");
                        if (fn.Equals(symbolName, StringComparison.OrdinalIgnoreCase))
                        {
                            return Path.GetRelativePath(repoPath, f).Replace('\\', '/');
                        }
                    }
                }
            }
            catch { }
        }

        return null;
    }

    private static bool IsBuiltInType(string name)
    {
        return TypeScriptSyntaxAnalyzer.IsBuiltInReactSymbol(name) ||
               TypeScriptSyntaxAnalyzer.IsBuiltInReactHook(name) ||
               name is "Fetch / HTTP" or "fetch" or "axios";
    }
}
