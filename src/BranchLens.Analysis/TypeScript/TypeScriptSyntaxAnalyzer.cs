using System.Text.RegularExpressions;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Analysis.TypeScript;

public enum ReactRole
{
    None,
    Component,
    Hook,
    Context,
    Service,
    Store,
    Router,
    Page,
    Spec
}

public class ReactCallReference
{
    public string Name { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class ReactHttpCall
{
    public string Method { get; set; } = "GET";
    public string Url { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class ReactSymbolInfo
{
    public string Name { get; set; } = string.Empty;
    public ReactRole Role { get; set; } = ReactRole.None;
    public int LineNumber { get; set; }
    public int EndLineNumber { get; set; }
    public string? ExtendsClass { get; set; }
    public bool IsClass { get; set; }
    public bool IsDefaultExport { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
    public List<ReactCallReference> RenderedComponents { get; set; } = new();
    public List<ReactCallReference> UsedHooks { get; set; } = new();
    public List<ReactCallReference> UsedContexts { get; set; } = new();
    public List<ReactCallReference> InvokedImports { get; set; } = new();
    public List<ReactHttpCall> HttpCalls { get; set; } = new();
}

public class ReactRouteInfo
{
    public string Path { get; set; } = string.Empty;
    public string? ComponentName { get; set; }
    public string? LazyModule { get; set; }
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class TsImport
{
    public string RawModuleSpecifier { get; set; } = string.Empty;
    public List<string> ImportedNames { get; set; } = new();
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class TypeScriptParsedFile
{
    public string FilePath { get; set; } = string.Empty;
    public List<string> ExportedSymbols { get; set; } = new();
    public List<TsImport> Imports { get; set; } = new();
    public List<CodeSymbol> Symbols { get; set; } = new();
    public List<ReactSymbolInfo> ReactSymbols { get; set; } = new();
    public List<ReactRouteInfo> ReactRoutes { get; set; } = new();
    public List<ApiEndpointInfo> Endpoints { get; set; } = new();
}

public class TypeScriptSyntaxAnalyzer
{
    // Matches ES module imports including default, named, namespace, type-only, and side-effect CSS imports
    private static readonly Regex ImportRegex = new(
        @"import\s+(?:type\s+)?(?:(?<clause>(?:\*\s+as\s+\w+|\{[\s\S]*?\}|\w+(?:\s*,\s*(?:\{[\s\S]*?\}|\*\s+as\s+\w+))?))\s+from\s+)?['""](?<module>[^'""]+)['""]",
        RegexOptions.Compiled);

    private static readonly Regex InterfaceOrTypeRegex = new(
        @"export\s+(?:interface|type|enum)\s+(\w+)",
        RegexOptions.Compiled);

    private static readonly Regex ClassDeclRegex = new(
        @"(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+(\w+)(?:\s+extends\s+([\w.]+))?(?:\s+implements\s+([^{]+))?\s*\{",
        RegexOptions.Compiled);

    private static readonly Regex FunctionDeclRegex = new(
        @"(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_]\w*)\s*(?:<[^>{}()]*>)?\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\s*\{",
        RegexOptions.Compiled);

    // Arrow components / hooks / React.memo / React.forwardRef with block `{` or implicit JSX `(`
    private static readonly Regex ArrowVarRegex = new(
        @"(?:export\s+)?(?:const|let)\s+([A-Za-z_]\w*)(?:\s*:\s*([^=]+))?\s*=\s*(?:(?:React\.)?(memo|forwardRef)\s*\(\s*)?(?:async\s*)?(?:\([^)]*\)|[A-Za-z_]\w*)(?:\s*:\s*[^=>{]+)?\s*=>\s*([{\(])",
        RegexOptions.Compiled);

    // React Context & Redux/Zustand store declarations
    private static readonly Regex ContextOrStoreRegex = new(
        @"(?:export\s+)?(?:const|let)\s+([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=\s*(?:React\.)?(createContext|createSlice|create)\s*(?:<[^>]*>)?\s*\(",
        RegexOptions.Compiled);

    private static readonly Regex DefaultExportIdentRegex = new(
        @"export\s+default\s+([A-Za-z_]\w*)\s*;",
        RegexOptions.Compiled);

    // JSX component tag: <OrderItem ... /> or <AuthContext.Provider ...>
    private static readonly Regex JsxComponentTagRegex = new(
        @"<([A-Z][A-Za-z0-9_]*)(?:\.(?:Provider|Consumer))?(?=[\s/>])",
        RegexOptions.Compiled);

    // Custom hook invocation: useOrders(...)
    private static readonly Regex HookCallRegex = new(
        @"\b(use[A-Z][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\s*\(",
        RegexOptions.Compiled);

    // React useContext(AuthContext)
    private static readonly Regex UseContextRegex = new(
        @"\buseContext\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)",
        RegexOptions.Compiled);

    // fetch('/api/orders', { method: 'POST' }) or fetch(`/api/orders/${id}`)
    private static readonly Regex FetchCallRegex = new(
        @"\bfetch\s*\(\s*(?:['""]([^'""]+)['""]|`([^`]+)`)(?:\s*,\s*\{([\s\S]*?)\})?",
        RegexOptions.Compiled);

    // axios.get('/api/orders') / apiClient.post('/api/orders', body) / http.get(...)
    private static readonly Regex AxiosOrClientHttpRegex = new(
        @"\b(?:axios|api|apiClient|http|httpClient|client)\s*\.\s*(get|post|put|delete|patch)\s*(?:<[^>]+>)?\s*\(\s*(?:['""]([^'""]+)['""]|`([^`]+)`)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    // Imported object method call: orderApi.fetchOrders(...) or standalone imported function call
    private static readonly Regex MemberCallRegex = new(
        @"\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(",
        RegexOptions.Compiled);

    private static readonly Regex StandaloneCallRegex = new(
        @"\b([A-Za-z_][A-Za-z0-9_]*)\s*\(",
        RegexOptions.Compiled);

    // Object-based React Router config: { path: '/orders', element: <OrderList /> } or Component: OrderList or lazy: () => import('...')
    private static readonly Regex ObjectRouteRegex = new(
        @"path\s*:\s*['""]([^'""]*)['""][^}]*?(?:element\s*:\s*<\s*([A-Z][A-Za-z0-9_]*)|Component\s*:\s*([A-Z][A-Za-z0-9_]*)|component\s*:\s*([A-Z][A-Za-z0-9_]*)|lazy\s*:\s*\(\)\s*=>\s*import\s*\(\s*['""]([^'""]+)['""]\s*\))",
        RegexOptions.Compiled);

    public TypeScriptParsedFile Parse(string filePath, string content)
    {
        var result = new TypeScriptParsedFile { FilePath = filePath };
        if (string.IsNullOrWhiteSpace(content)) return result;

        var normalizedContent = content.Replace("\r\n", "\n");
        var topLevelMask = BuildTopLevelMask(normalizedContent);

        // 1. Parse Imports
        ParseImports(normalizedContent, result);

        // Build lookup of imported symbols -> module specifier (excluding external npm packages when needed)
        var importedSymbols = new HashSet<string>(
            result.Imports.SelectMany(i => i.ImportedNames),
            StringComparer.Ordinal);

        // 2. Parse Interfaces / Types / Enums
        ParseInterfacesAndTypes(filePath, normalizedContent, result);

        // 3. Parse Classes (React Class Components & Services)
        ParseClasses(filePath, normalizedContent, topLevelMask, importedSymbols, result);

        // 4. Parse Functions (Functional Components, Custom Hooks, Services/Helpers)
        ParseFunctions(filePath, normalizedContent, topLevelMask, importedSymbols, result);

        // 5. Parse Arrow Functions & Memo/ForwardRef Components & Hooks
        ParseArrowDeclarations(filePath, normalizedContent, topLevelMask, importedSymbols, result);

        // 6. Parse Contexts & Stores (createContext, createSlice, zustand create)
        ParseContextsAndStores(filePath, normalizedContent, topLevelMask, result);

        // 7. Apply `export default Foo;` markers
        foreach (Match dm in DefaultExportIdentRegex.Matches(normalizedContent))
        {
            var defaultName = dm.Groups[1].Value;
            if (!result.ExportedSymbols.Contains(defaultName))
            {
                result.ExportedSymbols.Add(defaultName);
            }

            var existingSym = result.ReactSymbols.FirstOrDefault(s => s.Name == defaultName);
            if (existingSym != null)
            {
                existingSym.IsDefaultExport = true;
            }
        }

        // 8. Parse React Router Routes (<Route ... /> and createBrowserRouter configs)
        ParseReactRoutes(filePath, normalizedContent, result);

        // 9. Generate API Route Map Endpoints for React Components, Hooks, Services & Routes
        foreach (var reactSym in result.ReactSymbols)
        {
            GenerateReactEndpoints(result, filePath, reactSym);
        }

        return result;
    }

    private static void ParseImports(string normalizedContent, TypeScriptParsedFile result)
    {
        foreach (Match match in ImportRegex.Matches(normalizedContent))
        {
            var clause = match.Groups["clause"].Value.Trim();
            var moduleSpecifier = match.Groups["module"].Value.Trim();
            var importedNames = new List<string>();

            if (!string.IsNullOrEmpty(clause))
            {
                // Named imports: { Foo, Bar as Baz, type Qux }
                var braceMatch = Regex.Match(clause, @"\{([\s\S]*?)\}");
                if (braceMatch.Success)
                {
                    var namedParts = braceMatch.Groups[1].Value
                        .Split(new[] { ',', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
                    foreach (var rawPart in namedParts)
                    {
                        var cleaned = rawPart.Trim();
                        if (cleaned.StartsWith("type ", StringComparison.Ordinal))
                        {
                            cleaned = cleaned[5..].Trim();
                        }
                        var asIdx = cleaned.IndexOf(" as ", StringComparison.Ordinal);
                        var name = asIdx >= 0 ? cleaned[..asIdx].Trim() : cleaned;
                        if (!string.IsNullOrEmpty(name))
                        {
                            importedNames.Add(name);
                        }
                    }

                    clause = clause.Remove(braceMatch.Index, braceMatch.Length);
                }

                // Remaining default or namespace import
                foreach (var part in clause.Split(',', StringSplitOptions.RemoveEmptyEntries))
                {
                    var trimmed = part.Trim();
                    if (string.IsNullOrEmpty(trimmed)) continue;

                    if (trimmed.StartsWith("* as ", StringComparison.Ordinal))
                    {
                        var ns = trimmed[5..].Trim();
                        if (!string.IsNullOrEmpty(ns)) importedNames.Add(ns);
                    }
                    else
                    {
                        importedNames.Add(trimmed);
                    }
                }
            }

            result.Imports.Add(new TsImport
            {
                RawModuleSpecifier = moduleSpecifier,
                ImportedNames = importedNames,
                LineNumber = GetLineNumber(normalizedContent, match.Index),
                CodeSnippet = match.Value.Trim()
            });
        }
    }

    private static void ParseInterfacesAndTypes(string filePath, string normalizedContent, TypeScriptParsedFile result)
    {
        foreach (Match match in InterfaceOrTypeRegex.Matches(normalizedContent))
        {
            var name = match.Groups[1].Value;
            if (!result.ExportedSymbols.Contains(name))
            {
                result.ExportedSymbols.Add(name);
            }

            var lineNum = GetLineNumber(normalizedContent, match.Index);
            var kind = match.Value.Contains("interface ") ? SymbolKind.Interface :
                       match.Value.Contains("enum ") ? SymbolKind.Enum : SymbolKind.Class;

            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{name}",
                Name = name,
                Kind = kind,
                FilePath = filePath,
                Span = new SourceSpan(lineNum, 1, lineNum, 1),
                ChangeType = FileChangeType.Modified
            });
        }
    }

    private static void ParseClasses(
        string filePath,
        string normalizedContent,
        bool[] topLevelMask,
        HashSet<string> importedSymbols,
        TypeScriptParsedFile result)
    {
        foreach (Match match in ClassDeclRegex.Matches(normalizedContent))
        {
            if (match.Index >= topLevelMask.Length || !topLevelMask[match.Index]) continue;

            var className = match.Groups[1].Value;
            var extendsClass = match.Groups[2].Success ? match.Groups[2].Value : null;
            var isExported = match.Value.TrimStart().StartsWith("export", StringComparison.Ordinal);
            var isDefault = match.Value.Contains("export default", StringComparison.Ordinal);

            var startLine = GetLineNumber(normalizedContent, match.Index);
            var bodyStart = match.Index + match.Length;
            var body = ExtractBalancedBlock(normalizedContent, bodyStart, '{', '}');
            var endLine = GetLineNumber(normalizedContent, Math.Min(normalizedContent.Length - 1, bodyStart + body.Length));

            if (isExported && !result.ExportedSymbols.Contains(className))
            {
                result.ExportedSymbols.Add(className);
            }

            var role = InferReactRole(filePath, className, extendsClass, null, body, false, false);
            var symInfo = new ReactSymbolInfo
            {
                Name = className,
                Role = role,
                LineNumber = startLine,
                EndLineNumber = Math.Max(startLine, endLine),
                ExtendsClass = extendsClass,
                IsClass = true,
                IsDefaultExport = isDefault,
                CodeSnippet = match.Value.Trim()
            };

            AnalyzeSymbolBody(body, startLine, symInfo, importedSymbols);
            result.ReactSymbols.Add(symInfo);

            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{className}",
                Name = className,
                Kind = SymbolKind.Class,
                FilePath = filePath,
                Span = new SourceSpan(startLine, 1, Math.Max(startLine, endLine), 1),
                ChangeType = FileChangeType.Modified,
                Signature = $"class {className}" + (extendsClass != null ? $" extends {extendsClass}" : "")
            });
        }
    }

    private static void ParseFunctions(
        string filePath,
        string normalizedContent,
        bool[] topLevelMask,
        HashSet<string> importedSymbols,
        TypeScriptParsedFile result)
    {
        foreach (Match match in FunctionDeclRegex.Matches(normalizedContent))
        {
            if (match.Index >= topLevelMask.Length || !topLevelMask[match.Index]) continue;

            var name = match.Groups[1].Value;
            var paramList = match.Groups[2].Value;
            var isExported = match.Value.TrimStart().StartsWith("export", StringComparison.Ordinal);
            var isDefault = match.Value.Contains("export default", StringComparison.Ordinal);

            var startLine = GetLineNumber(normalizedContent, match.Index);
            var bodyStart = match.Index + match.Length;
            var body = ExtractBalancedBlock(normalizedContent, bodyStart, '{', '}');
            var endLine = GetLineNumber(normalizedContent, Math.Min(normalizedContent.Length - 1, bodyStart + body.Length));

            var role = InferReactRole(filePath, name, null, null, body, false, false);

            // Include exported functions, components (PascalCase), custom hooks (use*), or functions with JSX/HTTP calls
            if (!isExported && role == ReactRole.None && !char.IsUpper(name[0])) continue;

            if (isExported && !result.ExportedSymbols.Contains(name))
            {
                result.ExportedSymbols.Add(name);
            }

            if (result.ReactSymbols.Any(s => s.Name == name && s.LineNumber == startLine)) continue;

            var symInfo = new ReactSymbolInfo
            {
                Name = name,
                Role = role,
                LineNumber = startLine,
                EndLineNumber = Math.Max(startLine, endLine),
                IsDefaultExport = isDefault,
                CodeSnippet = $"function {name}({paramList.Trim()})"
            };

            AnalyzeSymbolBody(body, startLine, symInfo, importedSymbols);
            result.ReactSymbols.Add(symInfo);

            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{name}",
                Name = name,
                Kind = SymbolKind.Method,
                FilePath = filePath,
                Span = new SourceSpan(startLine, 1, Math.Max(startLine, endLine), 1),
                ChangeType = FileChangeType.Modified,
                Signature = $"{name}({paramList.Trim()})"
            });
        }
    }

    private static void ParseArrowDeclarations(
        string filePath,
        string normalizedContent,
        bool[] topLevelMask,
        HashSet<string> importedSymbols,
        TypeScriptParsedFile result)
    {
        foreach (Match match in ArrowVarRegex.Matches(normalizedContent))
        {
            if (match.Index >= topLevelMask.Length || !topLevelMask[match.Index]) continue;

            var name = match.Groups[1].Value;
            var typeAnnotation = match.Groups[2].Success ? match.Groups[2].Value : null;
            var openToken = match.Groups[4].Value[0];
            var closeToken = openToken == '{' ? '}' : ')';
            var isExported = match.Value.TrimStart().StartsWith("export", StringComparison.Ordinal);

            var startLine = GetLineNumber(normalizedContent, match.Index);
            var bodyStart = match.Index + match.Length;
            var body = ExtractBalancedBlock(normalizedContent, bodyStart, openToken, closeToken);
            var endLine = GetLineNumber(normalizedContent, Math.Min(normalizedContent.Length - 1, bodyStart + body.Length));

            var role = InferReactRole(filePath, name, null, typeAnnotation, body, false, false);

            if (!isExported && role == ReactRole.None && !char.IsUpper(name[0])) continue;

            if (isExported && !result.ExportedSymbols.Contains(name))
            {
                result.ExportedSymbols.Add(name);
            }

            if (result.ReactSymbols.Any(s => s.Name == name)) continue;

            var symInfo = new ReactSymbolInfo
            {
                Name = name,
                Role = role,
                LineNumber = startLine,
                EndLineNumber = Math.Max(startLine, endLine),
                CodeSnippet = match.Value.Trim()
            };

            AnalyzeSymbolBody(body, startLine, symInfo, importedSymbols);
            result.ReactSymbols.Add(symInfo);

            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{name}",
                Name = name,
                Kind = SymbolKind.Method,
                FilePath = filePath,
                Span = new SourceSpan(startLine, 1, Math.Max(startLine, endLine), 1),
                ChangeType = FileChangeType.Modified,
                Signature = typeAnnotation != null ? $"{name}: {typeAnnotation.Trim()}" : name
            });
        }
    }

    private static void ParseContextsAndStores(
        string filePath,
        string normalizedContent,
        bool[] topLevelMask,
        TypeScriptParsedFile result)
    {
        foreach (Match match in ContextOrStoreRegex.Matches(normalizedContent))
        {
            if (match.Index >= topLevelMask.Length || !topLevelMask[match.Index]) continue;

            var name = match.Groups[1].Value;
            var factory = match.Groups[2].Value;
            var isContext = factory == "createContext";
            var isStore = factory is "createSlice" or "create";
            var isExported = match.Value.TrimStart().StartsWith("export", StringComparison.Ordinal);

            var startLine = GetLineNumber(normalizedContent, match.Index);
            var bodyStart = match.Index + match.Length;
            var body = ExtractBalancedBlock(normalizedContent, bodyStart, '(', ')');
            var endLine = GetLineNumber(normalizedContent, Math.Min(normalizedContent.Length - 1, bodyStart + body.Length));

            if (isExported && !result.ExportedSymbols.Contains(name))
            {
                result.ExportedSymbols.Add(name);
            }

            if (result.ReactSymbols.Any(s => s.Name == name)) continue;

            var role = InferReactRole(filePath, name, null, null, body, isContext, isStore);
            result.ReactSymbols.Add(new ReactSymbolInfo
            {
                Name = name,
                Role = role,
                LineNumber = startLine,
                EndLineNumber = Math.Max(startLine, endLine),
                CodeSnippet = match.Value.Trim()
            });

            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{name}",
                Name = name,
                Kind = isContext ? SymbolKind.Interface : SymbolKind.Class,
                FilePath = filePath,
                Span = new SourceSpan(startLine, 1, Math.Max(startLine, endLine), 1),
                ChangeType = FileChangeType.Modified,
                Signature = $"{name} = {factory}(...)"
            });
        }
    }

    private static void AnalyzeSymbolBody(
        string body,
        int symbolStartLine,
        ReactSymbolInfo symInfo,
        HashSet<string> importedSymbols)
    {
        if (string.IsNullOrWhiteSpace(body)) return;

        // 1. JSX Child Components rendered (<OrderItem ... /> or <AuthContext.Provider>)
        var seenComponents = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match jm in JsxComponentTagRegex.Matches(body))
        {
            var compName = jm.Groups[1].Value;
            if (compName == symInfo.Name || IsBuiltInReactSymbol(compName)) continue;

            if (seenComponents.Add(compName))
            {
                var lineNum = symbolStartLine + GetLineNumber(body, jm.Index) - 1;
                symInfo.RenderedComponents.Add(new ReactCallReference
                {
                    Name = compName,
                    LineNumber = lineNum,
                    CodeSnippet = ExtractLineAt(body, jm.Index)
                });
            }
        }

        // 2. Custom Hooks called (useOrders(), useAuth(), etc.)
        var seenHooks = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match hm in HookCallRegex.Matches(body))
        {
            var hookName = hm.Groups[1].Value;
            if (hookName == symInfo.Name || IsBuiltInReactHook(hookName)) continue;

            if (seenHooks.Add(hookName))
            {
                var lineNum = symbolStartLine + GetLineNumber(body, hm.Index) - 1;
                symInfo.UsedHooks.Add(new ReactCallReference
                {
                    Name = hookName,
                    LineNumber = lineNum,
                    CodeSnippet = ExtractLineAt(body, hm.Index)
                });
            }
        }

        // 3. React Context usage: useContext(AuthContext)
        var seenContexts = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match cm in UseContextRegex.Matches(body))
        {
            var ctxName = cm.Groups[1].Value;
            if (seenContexts.Add(ctxName))
            {
                var lineNum = symbolStartLine + GetLineNumber(body, cm.Index) - 1;
                symInfo.UsedContexts.Add(new ReactCallReference
                {
                    Name = ctxName,
                    LineNumber = lineNum,
                    CodeSnippet = cm.Value.Trim()
                });
            }
        }

        // 4. HTTP Calls via fetch(...)
        foreach (Match fm in FetchCallRegex.Matches(body))
        {
            var url = fm.Groups[1].Success ? fm.Groups[1].Value : fm.Groups[2].Value;
            var options = fm.Groups[3].Success ? fm.Groups[3].Value : string.Empty;
            var verb = "GET";
            if (!string.IsNullOrWhiteSpace(options))
            {
                var methodMatch = Regex.Match(options, @"method\s*:\s*['""](GET|POST|PUT|DELETE|PATCH)['""]", RegexOptions.IgnoreCase);
                if (methodMatch.Success)
                {
                    verb = methodMatch.Groups[1].Value.ToUpperInvariant();
                }
            }

            var lineNum = symbolStartLine + GetLineNumber(body, fm.Index) - 1;
            symInfo.HttpCalls.Add(new ReactHttpCall
            {
                Method = verb,
                Url = url.Trim(),
                LineNumber = lineNum,
                CodeSnippet = ExtractLineAt(body, fm.Index)
            });
        }

        // 5. HTTP Calls via axios / apiClient / http
        foreach (Match am in AxiosOrClientHttpRegex.Matches(body))
        {
            var verb = am.Groups[1].Value.ToUpperInvariant();
            var url = am.Groups[2].Success ? am.Groups[2].Value : am.Groups[3].Value;
            var lineNum = symbolStartLine + GetLineNumber(body, am.Index) - 1;

            symInfo.HttpCalls.Add(new ReactHttpCall
            {
                Method = verb,
                Url = url.Trim(),
                LineNumber = lineNum,
                CodeSnippet = ExtractLineAt(body, am.Index)
            });
        }

        // 6. Imported service / helper calls (e.g. orderApi.getOrders() or fetchOrderById())
        var seenCalls = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match mc in MemberCallRegex.Matches(body))
        {
            var objName = mc.Groups[1].Value;
            if (importedSymbols.Contains(objName) && !IsBuiltInReactSymbol(objName) && seenCalls.Add(objName))
            {
                var lineNum = symbolStartLine + GetLineNumber(body, mc.Index) - 1;
                symInfo.InvokedImports.Add(new ReactCallReference
                {
                    Name = objName,
                    LineNumber = lineNum,
                    CodeSnippet = ExtractLineAt(body, mc.Index)
                });
            }
        }

        foreach (Match sc in StandaloneCallRegex.Matches(body))
        {
            var fnName = sc.Groups[1].Value;
            if (fnName == symInfo.Name || fnName.StartsWith("use", StringComparison.Ordinal)) continue;
            if (importedSymbols.Contains(fnName) && !IsBuiltInReactSymbol(fnName) && seenCalls.Add(fnName))
            {
                var lineNum = symbolStartLine + GetLineNumber(body, sc.Index) - 1;
                symInfo.InvokedImports.Add(new ReactCallReference
                {
                    Name = fnName,
                    LineNumber = lineNum,
                    CodeSnippet = ExtractLineAt(body, sc.Index)
                });
            }
        }
    }

    private static void ParseReactRoutes(string filePath, string normalizedContent, TypeScriptParsedFile result)
    {
        var seenRouteKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // 1. JSX <Route path="/orders" element={<OrderList />} /> (supports attributes in any order)
        var routeTagRegex = new Regex(@"<Route\b", RegexOptions.Compiled);
        foreach (Match rm in routeTagRegex.Matches(normalizedContent))
        {
            var tagText = ExtractJsxOpeningTag(normalizedContent, rm.Index);
            if (string.IsNullOrEmpty(tagText)) continue;

            var pathMatch = Regex.Match(tagText, @"\bpath\s*=\s*['""]([^'""]*)['""]");
            if (!pathMatch.Success) continue;

            var routePath = pathMatch.Groups[1].Value;
            string? compName = null;

            var elemMatch = Regex.Match(tagText, @"\belement\s*=\s*\{\s*<\s*([A-Z][A-Za-z0-9_]*)");
            if (elemMatch.Success)
            {
                compName = elemMatch.Groups[1].Value;
            }
            else
            {
                var compMatch = Regex.Match(tagText, @"\b(?:Component|component)\s*=\s*\{\s*([A-Z][A-Za-z0-9_]*)\s*\}");
                if (compMatch.Success) compName = compMatch.Groups[1].Value;
            }

            if (string.IsNullOrEmpty(compName)) continue;

            var routeLine = GetLineNumber(normalizedContent, rm.Index);
            AddReactRoute(filePath, routePath, compName, null, routeLine, tagText.Trim(), seenRouteKeys, result);
        }

        // 2. Object-based React Router (createBrowserRouter, useRoutes)
        foreach (Match om in ObjectRouteRegex.Matches(normalizedContent))
        {
            var routePath = om.Groups[1].Value;
            var compName = om.Groups[2].Success ? om.Groups[2].Value :
                           om.Groups[3].Success ? om.Groups[3].Value :
                           om.Groups[4].Success ? om.Groups[4].Value : null;
            var lazyModule = om.Groups[5].Success ? om.Groups[5].Value : null;
            var routeLine = GetLineNumber(normalizedContent, om.Index);

            AddReactRoute(filePath, routePath, compName, lazyModule, routeLine, om.Value.Trim(), seenRouteKeys, result);
        }
    }

    private static void AddReactRoute(
        string filePath,
        string routePath,
        string? compName,
        string? lazyModule,
        int routeLine,
        string snippet,
        HashSet<string> seenRouteKeys,
        TypeScriptParsedFile result)
    {
        var key = $"{routePath}|{compName}|{lazyModule}";
        if (!seenRouteKeys.Add(key)) return;

        result.ReactRoutes.Add(new ReactRouteInfo
        {
            Path = routePath,
            ComponentName = compName,
            LazyModule = lazyModule,
            LineNumber = routeLine,
            CodeSnippet = snippet
        });

        var routeEndpoint = new ApiEndpointInfo
        {
            Id = $"{filePath}#route:{routePath}:{routeLine}",
            ControllerName = !string.IsNullOrEmpty(compName) ? compName : "AppRouter",
            ControllerFilePath = filePath,
            ActionName = string.IsNullOrEmpty(routePath) ? "HomeRoute" : routePath,
            HttpVerb = "PAGE",
            RouteTemplate = string.IsNullOrEmpty(routePath) ? "/" : $"/{routePath.TrimStart('/')}",
            LineNumber = routeLine,
            CodeSnippet = snippet
        };

        if (!string.IsNullOrEmpty(compName))
        {
            routeEndpoint.DownstreamCalls.Add(new ApiCallStep
            {
                TargetTypeName = compName,
                MemberName = "render",
                LineNumber = routeLine,
                CodeSnippet = snippet,
                Reason = $"React Route '/{routePath.TrimStart('/')}' renders <{compName} />",
                StepOrder = 1,
                StepRole = "Component"
            });
        }

        result.Endpoints.Add(routeEndpoint);
    }

    private static void GenerateReactEndpoints(TypeScriptParsedFile result, string filePath, ReactSymbolInfo sym)
    {
        var downstreamCalls = new List<ApiCallStep>();
        int stepOrder = 1;

        foreach (var hook in sym.UsedHooks)
        {
            downstreamCalls.Add(new ApiCallStep
            {
                TargetTypeName = hook.Name,
                MemberName = "hook",
                LineNumber = hook.LineNumber,
                CodeSnippet = hook.CodeSnippet,
                Reason = $"{sym.Name} invokes custom hook {hook.Name}()",
                StepOrder = stepOrder++,
                StepRole = "Hook"
            });
        }

        foreach (var ctx in sym.UsedContexts)
        {
            downstreamCalls.Add(new ApiCallStep
            {
                TargetTypeName = ctx.Name,
                MemberName = "useContext",
                LineNumber = ctx.LineNumber,
                CodeSnippet = ctx.CodeSnippet,
                Reason = $"{sym.Name} consumes React Context '{ctx.Name}'",
                StepOrder = stepOrder++,
                StepRole = "Context"
            });
        }

        foreach (var inv in sym.InvokedImports)
        {
            downstreamCalls.Add(new ApiCallStep
            {
                TargetTypeName = inv.Name,
                MemberName = "call",
                LineNumber = inv.LineNumber,
                CodeSnippet = inv.CodeSnippet,
                Reason = $"{sym.Name} calls imported module/service '{inv.Name}'",
                StepOrder = stepOrder++,
                StepRole = "Service"
            });
        }

        foreach (var child in sym.RenderedComponents.Take(5))
        {
            downstreamCalls.Add(new ApiCallStep
            {
                TargetTypeName = child.Name,
                MemberName = "render",
                LineNumber = child.LineNumber,
                CodeSnippet = child.CodeSnippet,
                Reason = $"{sym.Name} renders child component <{child.Name} />",
                StepOrder = stepOrder++,
                StepRole = "Component"
            });
        }

        var verb = "ACTION";
        var routeTemplate = $"/{sym.Name.ToLowerInvariant()}";

        if (sym.HttpCalls.Count > 0)
        {
            var firstHttp = sym.HttpCalls[0];
            verb = firstHttp.Method;
            routeTemplate = firstHttp.Url;

            foreach (var hc in sym.HttpCalls)
            {
                downstreamCalls.Add(new ApiCallStep
                {
                    TargetTypeName = "Fetch / HTTP",
                    MemberName = hc.Method,
                    LineNumber = hc.LineNumber,
                    CodeSnippet = hc.CodeSnippet,
                    Reason = $"Sends HTTP {hc.Method} request to '{hc.Url}'",
                    StepOrder = stepOrder++,
                    StepRole = "Gateway / Client"
                });
            }
        }

        if (downstreamCalls.Count > 0 || sym.Role is ReactRole.Component or ReactRole.Hook or ReactRole.Page or ReactRole.Service)
        {
            result.Endpoints.Add(new ApiEndpointInfo
            {
                Id = $"{filePath}#{sym.Name}",
                ControllerName = sym.Name,
                ControllerFilePath = filePath,
                ActionName = sym.Role == ReactRole.Hook ? "hook" : "render",
                HttpVerb = verb,
                RouteTemplate = routeTemplate,
                LineNumber = sym.LineNumber,
                CodeSnippet = sym.CodeSnippet,
                DownstreamCalls = downstreamCalls
            });
        }
    }

    private static ReactRole InferReactRole(
        string filePath,
        string symbolName,
        string? extendsClass,
        string? typeAnnotation,
        string body,
        bool isContext,
        bool isStore)
    {
        var p = filePath.ToLowerInvariant().Replace('\\', '/');
        if (p.EndsWith(".spec.ts") || p.EndsWith(".spec.tsx") || p.EndsWith(".spec.js") || p.EndsWith(".spec.jsx") ||
            p.EndsWith(".test.ts") || p.EndsWith(".test.tsx") || p.EndsWith(".test.js") || p.EndsWith(".test.jsx"))
        {
            return ReactRole.Spec;
        }

        if (isContext || symbolName.EndsWith("Context", StringComparison.Ordinal) || symbolName.EndsWith("Provider", StringComparison.Ordinal) ||
            p.Contains("/context/") || p.Contains("/contexts/"))
        {
            return ReactRole.Context;
        }

        if (isStore || symbolName.EndsWith("Store", StringComparison.Ordinal) || symbolName.EndsWith("Slice", StringComparison.Ordinal) ||
            p.Contains("/store/") || p.Contains("/stores/") || p.Contains("/slices/") || p.Contains("/redux/"))
        {
            return ReactRole.Store;
        }

        if (symbolName.StartsWith("use", StringComparison.Ordinal) && symbolName.Length > 3 && char.IsUpper(symbolName[3]))
        {
            return ReactRole.Hook;
        }

        if (p.Contains("/routes/") || p.Contains("/router/") || body.Contains("createBrowserRouter(") || Regex.IsMatch(body, @"<Routes\b|<Route\b"))
        {
            return ReactRole.Router;
        }

        if (p.Contains("/pages/") || p.Contains("/views/") || p.EndsWith("/page.tsx") || p.EndsWith("/page.jsx"))
        {
            return ReactRole.Page;
        }

        var hasJsx = Regex.IsMatch(body, @"<[A-Za-z][A-Za-z0-9_.]*[\s/>]|<>|React\.createElement\(");
        var hasReactType = typeAnnotation != null && (typeAnnotation.Contains("FC") || typeAnnotation.Contains("FunctionComponent") || typeAnnotation.Contains("ReactNode") || typeAnnotation.Contains("JSX.Element"));
        var extendsReactComponent = extendsClass != null && (extendsClass.EndsWith("Component", StringComparison.Ordinal) || extendsClass.EndsWith("PureComponent", StringComparison.Ordinal));

        if (extendsReactComponent || hasJsx || hasReactType || p.Contains("/components/") || ((p.EndsWith(".tsx") || p.EndsWith(".jsx")) && char.IsUpper(symbolName[0])))
        {
            return ReactRole.Component;
        }

        if (p.Contains("/services/") || p.Contains("/api/") || p.Contains("/clients/") || symbolName.EndsWith("Service", StringComparison.Ordinal) || symbolName.EndsWith("Client", StringComparison.Ordinal) || symbolName.EndsWith("Api", StringComparison.Ordinal))
        {
            return ReactRole.Service;
        }

        return ReactRole.None;
    }

    /// <summary>
    /// Marks indices in normalizedContent that are at brace depth 0 (outside blocks, strings, and comments).
    /// </summary>
    private static bool[] BuildTopLevelMask(string content)
    {
        var mask = new bool[content.Length];
        int depth = 0;
        bool inSingle = false, inDouble = false, inTemplate = false, inLineComment = false, inBlockComment = false;

        for (int i = 0; i < content.Length; i++)
        {
            char c = content[i];
            char next = i + 1 < content.Length ? content[i + 1] : '\0';

            if (inLineComment)
            {
                if (c == '\n') inLineComment = false;
                continue;
            }
            if (inBlockComment)
            {
                if (c == '*' && next == '/')
                {
                    inBlockComment = false;
                    i++;
                }
                continue;
            }
            if (inSingle)
            {
                if (c == '\\') { i++; continue; }
                if (c == '\'') inSingle = false;
                continue;
            }
            if (inDouble)
            {
                if (c == '\\') { i++; continue; }
                if (c == '"') inDouble = false;
                continue;
            }
            if (inTemplate)
            {
                if (c == '\\') { i++; continue; }
                if (c == '`') inTemplate = false;
                continue;
            }

            if (c == '/' && next == '/') { inLineComment = true; i++; continue; }
            if (c == '/' && next == '*') { inBlockComment = true; i++; continue; }
            if (c == '\'') { inSingle = true; continue; }
            if (c == '"') { inDouble = true; continue; }
            if (c == '`') { inTemplate = true; continue; }

            mask[i] = depth == 0;
            if (c == '{') depth++;
            else if (c == '}' && depth > 0) depth--;
        }

        return mask;
    }

    private static string ExtractBalancedBlock(string content, int startIndex, char openChar, char closeChar)
    {
        int depth = 1;
        int i = startIndex;
        bool inSingle = false, inDouble = false, inTemplate = false, inLineComment = false, inBlockComment = false;

        while (i < content.Length && depth > 0)
        {
            char c = content[i];
            char next = i + 1 < content.Length ? content[i + 1] : '\0';

            if (inLineComment)
            {
                if (c == '\n') inLineComment = false;
                i++;
                continue;
            }
            if (inBlockComment)
            {
                if (c == '*' && next == '/') { inBlockComment = false; i += 2; continue; }
                i++;
                continue;
            }
            if (inSingle)
            {
                if (c == '\\') { i += 2; continue; }
                if (c == '\'') inSingle = false;
                i++;
                continue;
            }
            if (inDouble)
            {
                if (c == '\\') { i += 2; continue; }
                if (c == '"') inDouble = false;
                i++;
                continue;
            }
            if (inTemplate)
            {
                if (c == '\\') { i += 2; continue; }
                if (c == '`') inTemplate = false;
                i++;
                continue;
            }

            if (c == '/' && next == '/') { inLineComment = true; i += 2; continue; }
            if (c == '/' && next == '*') { inBlockComment = true; i += 2; continue; }
            if (c == '\'') { inSingle = true; i++; continue; }
            if (c == '"') { inDouble = true; i++; continue; }
            if (c == '`') { inTemplate = true; i++; continue; }

            if (c == openChar) depth++;
            else if (c == closeChar) depth--;
            i++;
        }

        return content.Substring(startIndex, Math.Max(0, i - startIndex - 1));
    }

    private static string ExtractJsxOpeningTag(string content, int startIndex)
    {
        int braceDepth = 0;
        bool inSingle = false, inDouble = false;
        for (int i = startIndex; i < content.Length; i++)
        {
            char c = content[i];
            if (inSingle) { if (c == '\\') i++; else if (c == '\'') inSingle = false; continue; }
            if (inDouble) { if (c == '\\') i++; else if (c == '"') inDouble = false; continue; }
            if (c == '\'') { inSingle = true; continue; }
            if (c == '"') { inDouble = true; continue; }
            if (c == '{') { braceDepth++; continue; }
            if (c == '}' && braceDepth > 0) { braceDepth--; continue; }
            if (c == '>' && braceDepth == 0)
            {
                return content.Substring(startIndex, i - startIndex + 1);
            }
        }
        return string.Empty;
    }

    private static string ExtractLineAt(string content, int index)
    {
        int start = content.LastIndexOf('\n', Math.Max(0, index - 1));
        start = start < 0 ? 0 : start + 1;
        int end = content.IndexOf('\n', index);
        if (end < 0) end = content.Length;
        return content.Substring(start, end - start).Trim();
    }

    private static int GetLineNumber(string content, int charIndex)
    {
        int line = 1;
        for (int i = 0; i < charIndex && i < content.Length; i++)
        {
            if (content[i] == '\n') line++;
        }
        return line;
    }

    public static bool IsBuiltInReactHook(string name)
    {
        return name is "useState" or "useEffect" or "useContext" or "useReducer" or "useCallback"
            or "useMemo" or "useRef" or "useImperativeHandle" or "useLayoutEffect" or "useDebugValue"
            or "useDeferredValue" or "useTransition" or "useId" or "useSyncExternalStore"
            or "useInsertionEffect" or "useOptimistic" or "useFormStatus" or "useActionState"
            or "useNavigate" or "useParams" or "useLocation" or "useSearchParams" or "useMatch"
            or "useRoutes" or "useSelector" or "useDispatch" or "useStore" or "useQuery" or "useMutation";
    }

    public static bool IsBuiltInReactSymbol(string name)
    {
        return name is "React" or "Fragment" or "StrictMode" or "Suspense" or "Profiler"
            or "BrowserRouter" or "HashRouter" or "MemoryRouter" or "Routes" or "Route"
            or "Link" or "NavLink" or "Outlet" or "Navigate" or "Switch" or "Redirect"
            or "ErrorBoundary" or "Provider" or "Consumer"
            or "string" or "number" or "boolean" or "any" or "void" or "unknown"
            or "never" or "object" or "Function" or "Array" or "Date" or "RegExp" or "Promise"
            or "Map" or "Set" or "Record" or "Partial" or "Pick" or "Omit" or "Readonly"
            or "FC" or "ReactNode" or "ReactElement" or "JSX" or "MouseEvent" or "ChangeEvent" or "FormEvent";
    }
}
