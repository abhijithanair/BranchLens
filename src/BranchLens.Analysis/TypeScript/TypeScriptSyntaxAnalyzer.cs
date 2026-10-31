using System.Text.RegularExpressions;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Analysis.TypeScript;

public enum AngularRole
{
    None,
    Component,
    Service,
    Directive,
    Pipe,
    Module,
    Guard,
    Interceptor,
    Routes,
    Spec
}

public class AngularComponentMetadata
{
    public string? Selector { get; set; }
    public string? TemplateUrl { get; set; }
    public string? StyleUrl { get; set; }
    public List<string> StyleUrls { get; set; } = new();
    public List<string> ImportedComponentNames { get; set; } = new();
    public List<string> ProviderNames { get; set; } = new();
    public bool IsStandalone { get; set; } = true;
}

public class AngularHttpCall
{
    public string Method { get; set; } = "GET";
    public string Url { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class AngularMethodInfo
{
    public string Name { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
    public List<string> InvokedServiceNames { get; set; } = new();
    public List<AngularHttpCall> HttpCalls { get; set; } = new();
}

public class AngularClassInfo
{
    public string Name { get; set; } = string.Empty;
    public AngularRole Role { get; set; } = AngularRole.None;
    public int LineNumber { get; set; }
    public string? ExtendsClass { get; set; }
    public List<string> ImplementsInterfaces { get; set; } = new();
    public AngularComponentMetadata? ComponentMetadata { get; set; }
    public List<string> InjectedServiceNames { get; set; } = new();
    public Dictionary<string, string> FieldToServiceMap { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<AngularMethodInfo> Methods { get; set; } = new();
}

public class AngularRouteInfo
{
    public string Path { get; set; } = string.Empty;
    public string? ComponentName { get; set; }
    public string? LoadComponentModule { get; set; }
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
    public List<AngularClassInfo> AngularClasses { get; set; } = new();
    public List<AngularRouteInfo> AngularRoutes { get; set; } = new();
    public List<ApiEndpointInfo> Endpoints { get; set; } = new();
}

public class TypeScriptSyntaxAnalyzer
{
    // Regex for matching imports (handles single-line and multi-line)
    private static readonly Regex ImportRegex = new(
        @"import\s+(?:(?:(\*\s+as\s+\w+)|(?:\{([\s\S]*?)\})|(\w+))\s+from\s+)?['""]([^'""]+)['""]",
        RegexOptions.Compiled);

    // Regex for matching classes with optional decorators (e.g. @Component, @Injectable)
    private static readonly Regex ClassWithDecoratorRegex = new(
        @"((?:@\w+\s*\([\s\S]*?\)\s*)*)export\s+(?:default\s+)?(?:abstract\s+)?class\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([^{]+))?\s*\{",
        RegexOptions.Compiled);

    // Regex for standalone interfaces and types
    private static readonly Regex InterfaceOrTypeRegex = new(
        @"export\s+(?:interface|type|enum)\s+(\w+)",
        RegexOptions.Compiled);

    // Modern Angular 14-19+ inject(...)
    private static readonly Regex InjectCallRegex = new(
        @"(?:private|public|protected|readonly)?\s*([a-zA-Z0-9_]+)\s*=\s*inject\s*(?:<[^>]+>)?\s*\(\s*([A-Za-z0-9_]+)\s*\)",
        RegexOptions.Compiled);

    // Constructor parameter injection
    private static readonly Regex ConstructorParamRegex = new(
        @"(?:private|public|protected|readonly)?\s*([a-zA-Z0-9_]+)\s*:\s*([A-Za-z0-9_]+)",
        RegexOptions.Compiled);

    // Methods
    private static readonly Regex MethodDeclRegex = new(
        @"(?:public|private|protected|async)?\s*([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s*(?::\s*[^{]+)?\s*\{",
        RegexOptions.Compiled);

    // HttpClient calls: this.http.get('/api/orders')
    private static readonly Regex HttpCallRegex = new(
        @"this\.(?:http|httpClient)\.(get|post|put|delete|patch)(?:<[^>]+>)?\s*\(\s*['""`\s]([^'""`,\)]+)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    // Injected service method invocation: this.orderService.createOrder(...)
    private static readonly Regex ServiceCallRegex = new(
        @"this\.([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)\s*\(",
        RegexOptions.Compiled);

    // Angular Route definitions: { path: 'orders', component: OrdersComponent }
    private static readonly Regex RouteDefinitionRegex = new(
        @"path:\s*['""]([^'""]*)['""][^}]*?(?:component:\s*([A-Za-z0-9_]+)|loadComponent:\s*\(\)\s*=>\s*import\(['""]([^'""]+)['""]\))",
        RegexOptions.Compiled);

    public TypeScriptParsedFile Parse(string filePath, string content)
    {
        var result = new TypeScriptParsedFile { FilePath = filePath };
        if (string.IsNullOrWhiteSpace(content)) return result;

        var normalizedContent = content.Replace("\r\n", "\n");
        var lines = normalizedContent.Split('\n');

        // 1. Parse Imports
        var importMatches = ImportRegex.Matches(normalizedContent);
        foreach (Match match in importMatches)
        {
            var moduleSpecifier = match.Groups[4].Value;
            var importedNames = new List<string>();

            if (match.Groups[2].Success)
            {
                importedNames.AddRange(
                    match.Groups[2].Value
                        .Split(new[] { ',', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries)
                        .Select(s => s.Trim().Split(" as ")[0].Trim())
                        .Where(s => !string.IsNullOrEmpty(s))
                );
            }
            else if (match.Groups[3].Success)
            {
                importedNames.Add(match.Groups[3].Value.Trim());
            }

            var lineNum = GetLineNumber(normalizedContent, match.Index);
            result.Imports.Add(new TsImport
            {
                RawModuleSpecifier = moduleSpecifier,
                ImportedNames = importedNames,
                LineNumber = lineNum,
                CodeSnippet = match.Value.Trim()
            });
        }

        // 2. Parse Interfaces / Types / Enums
        var ifaceMatches = InterfaceOrTypeRegex.Matches(normalizedContent);
        foreach (Match match in ifaceMatches)
        {
            var name = match.Groups[1].Value;
            result.ExportedSymbols.Add(name);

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

        // 3. Parse Classes with Decorators (Components, Services, etc.)
        var classMatches = ClassWithDecoratorRegex.Matches(normalizedContent);
        foreach (Match match in classMatches)
        {
            var decoratorBlock = match.Groups[1].Value;
            var className = match.Groups[2].Value;
            var extendsClass = match.Groups[3].Success ? match.Groups[3].Value : null;
            var implementsRaw = match.Groups[4].Success ? match.Groups[4].Value : "";

            var lineNum = GetLineNumber(normalizedContent, match.Index);

            result.ExportedSymbols.Add(className);

            var angularClass = new AngularClassInfo
            {
                Name = className,
                LineNumber = lineNum,
                ExtendsClass = extendsClass,
                Role = InferAngularRole(filePath, decoratorBlock)
            };

            if (!string.IsNullOrWhiteSpace(implementsRaw))
            {
                angularClass.ImplementsInterfaces.AddRange(
                    implementsRaw.Split(',').Select(s => s.Trim()).Where(s => !string.IsNullOrEmpty(s))
                );
            }

            // Extract @Component metadata
            if (angularClass.Role == AngularRole.Component || decoratorBlock.Contains("@Component"))
            {
                angularClass.ComponentMetadata = ExtractComponentMetadata(decoratorBlock);
            }

            // Find class body span
            var classBodyStart = match.Index + match.Length;
            var classBody = ExtractClassBody(normalizedContent, classBodyStart);

            // Extract DI: Modern inject(...)
            var injectMatches = InjectCallRegex.Matches(classBody);
            foreach (Match im in injectMatches)
            {
                var fieldName = im.Groups[1].Value;
                var serviceType = im.Groups[2].Value;
                if (!angularClass.InjectedServiceNames.Contains(serviceType))
                {
                    angularClass.InjectedServiceNames.Add(serviceType);
                }
                angularClass.FieldToServiceMap[fieldName] = serviceType;
            }

            // Extract DI: Constructor parameters
            var ctorIndex = classBody.IndexOf("constructor(", StringComparison.Ordinal);
            if (ctorIndex >= 0)
            {
                var ctorEnd = classBody.IndexOf(')', ctorIndex);
                if (ctorEnd > ctorIndex)
                {
                    var paramBlock = classBody.Substring(ctorIndex + 12, ctorEnd - (ctorIndex + 12));
                    var paramMatches = ConstructorParamRegex.Matches(paramBlock);
                    foreach (Match pm in paramMatches)
                    {
                        var fieldName = pm.Groups[1].Value;
                        var serviceType = pm.Groups[2].Value;
                        if (!angularClass.InjectedServiceNames.Contains(serviceType) && !IsBuiltInTsType(serviceType))
                        {
                            angularClass.InjectedServiceNames.Add(serviceType);
                        }
                        angularClass.FieldToServiceMap[fieldName] = serviceType;
                    }
                }
            }

            // Extract Methods
            var methodMatches = MethodDeclRegex.Matches(classBody);
            foreach (Match mm in methodMatches)
            {
                var methodName = mm.Groups[1].Value;
                if (methodName is "constructor" or "if" or "for" or "switch" or "catch" or "while") continue;

                var methodLine = GetLineNumber(normalizedContent, classBodyStart + mm.Index);
                var methodBody = ExtractMethodBody(classBody, mm.Index + mm.Length);

                var methodInfo = new AngularMethodInfo
                {
                    Name = methodName,
                    LineNumber = methodLine,
                    CodeSnippet = mm.Value.Trim()
                };

                // Check for service calls
                var serviceCalls = ServiceCallRegex.Matches(methodBody);
                foreach (Match sc in serviceCalls)
                {
                    var fieldName = sc.Groups[1].Value;
                    if (angularClass.FieldToServiceMap.TryGetValue(fieldName, out var targetService))
                    {
                        if (!methodInfo.InvokedServiceNames.Contains(targetService))
                        {
                            methodInfo.InvokedServiceNames.Add(targetService);
                        }
                    }
                }

                // Check for HttpClient calls
                var httpCalls = HttpCallRegex.Matches(methodBody);
                foreach (Match hc in httpCalls)
                {
                    var httpVerb = hc.Groups[1].Value.ToUpperInvariant();
                    var url = hc.Groups[2].Value.Trim('"', '\'', '`', ' ');
                    var hcLine = GetLineNumber(normalizedContent, classBodyStart + mm.Index + hc.Index);

                    methodInfo.HttpCalls.Add(new AngularHttpCall
                    {
                        Method = httpVerb,
                        Url = url,
                        LineNumber = hcLine,
                        CodeSnippet = hc.Value.Trim()
                    });
                }

                angularClass.Methods.Add(methodInfo);

                // Add to CodeSymbols
                result.Symbols.Add(new CodeSymbol
                {
                    Id = $"{filePath}#{className}.{methodName}",
                    Name = methodName,
                    Kind = SymbolKind.Method,
                    FilePath = filePath,
                    ContainerName = className,
                    Span = new SourceSpan(methodLine, 1, methodLine, 1),
                    Signature = $"{methodName}({mm.Groups[2].Value})"
                });
            }

            result.AngularClasses.Add(angularClass);

            // Add class symbol
            result.Symbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{className}",
                Name = className,
                Kind = SymbolKind.Class,
                FilePath = filePath,
                Span = new SourceSpan(lineNum, 1, lineNum, 1),
                ChangeType = FileChangeType.Modified
            });

            // 4. Generate API Endpoints for Angular Components & Services
            GenerateAngularEndpoints(result, filePath, angularClass);
        }

        // 5. Parse Angular Routes (e.g. app.routes.ts)
        var routeMatches = RouteDefinitionRegex.Matches(normalizedContent);
        foreach (Match rm in routeMatches)
        {
            var routePath = rm.Groups[1].Value;
            var compName = rm.Groups[2].Success ? rm.Groups[2].Value : null;
            var loadModule = rm.Groups[3].Success ? rm.Groups[3].Value : null;
            var routeLine = GetLineNumber(normalizedContent, rm.Index);

            var routeInfo = new AngularRouteInfo
            {
                Path = routePath,
                ComponentName = compName,
                LoadComponentModule = loadModule,
                LineNumber = routeLine,
                CodeSnippet = rm.Value.Trim()
            };

            result.AngularRoutes.Add(routeInfo);

            // Expose Route as Endpoint for API Route Map!
            var routeEndpoint = new ApiEndpointInfo
            {
                Id = $"{filePath}#route:{routePath}",
                ControllerName = !string.IsNullOrEmpty(compName) ? compName : "AppRoutes",
                ControllerFilePath = filePath,
                ActionName = string.IsNullOrEmpty(routePath) ? "HomeRoute" : routePath,
                HttpVerb = "PAGE",
                RouteTemplate = string.IsNullOrEmpty(routePath) ? "/" : $"/{routePath.TrimStart('/')}",
                LineNumber = routeLine,
                CodeSnippet = rm.Value.Trim()
            };

            if (!string.IsNullOrEmpty(compName))
            {
                routeEndpoint.DownstreamCalls.Add(new ApiCallStep
                {
                    TargetTypeName = compName,
                    MemberName = "render",
                    LineNumber = routeLine,
                    CodeSnippet = rm.Value.Trim(),
                    Reason = $"Angular Route '/{routePath}' renders component '{compName}'",
                    StepOrder = 1,
                    StepRole = "Component"
                });
            }

            result.Endpoints.Add(routeEndpoint);
        }

        return result;
    }

    private static void GenerateAngularEndpoints(TypeScriptParsedFile result, string filePath, AngularClassInfo angularClass)
    {
        // For Components or Services, each method calling services or HTTP is an endpoint
        foreach (var method in angularClass.Methods)
        {
            if (method.Name.StartsWith("ng") && method.Name != "ngOnInit") continue; // skip technical hooks

            var downstreamCalls = new List<ApiCallStep>();
            int stepOrder = 1;

            // Injected Services called
            foreach (var sName in method.InvokedServiceNames)
            {
                downstreamCalls.Add(new ApiCallStep
                {
                    TargetTypeName = sName,
                    MemberName = "call",
                    LineNumber = method.LineNumber,
                    CodeSnippet = method.CodeSnippet,
                    Reason = $"{angularClass.Name}.{method.Name}() calls injected service '{sName}'",
                    StepOrder = stepOrder++,
                    StepRole = "Service"
                });
            }

            // HTTP Backend Calls
            var verb = "ACTION";
            var routeTemplate = $"/{angularClass.ComponentMetadata?.Selector ?? angularClass.Name.ToLowerInvariant()}/{method.Name}";

            if (method.HttpCalls.Count > 0)
            {
                var firstHttp = method.HttpCalls[0];
                verb = firstHttp.Method;
                routeTemplate = firstHttp.Url;

                foreach (var hc in method.HttpCalls)
                {
                    downstreamCalls.Add(new ApiCallStep
                    {
                        TargetTypeName = "HttpClient",
                        MemberName = hc.Method,
                        LineNumber = hc.LineNumber,
                        CodeSnippet = hc.CodeSnippet,
                        Reason = $"Sends HTTP {hc.Method} request to '{hc.Url}'",
                        StepOrder = stepOrder++,
                        StepRole = "Gateway / Client"
                    });
                }
            }

            // If component has template or standalone child imports
            if (angularClass.ComponentMetadata != null)
            {
                foreach (var childComp in angularClass.ComponentMetadata.ImportedComponentNames.Take(3))
                {
                    downstreamCalls.Add(new ApiCallStep
                    {
                        TargetTypeName = childComp,
                        MemberName = "template",
                        LineNumber = angularClass.LineNumber,
                        CodeSnippet = $"imports: [{childComp}]",
                        Reason = $"Component uses child template '{childComp}'",
                        StepOrder = stepOrder++,
                        StepRole = "Component"
                    });
                }
            }

            // Add endpoint if it has meaningful action or calls
            if (downstreamCalls.Count > 0 || angularClass.Role == AngularRole.Service || angularClass.Role == AngularRole.Component)
            {
                result.Endpoints.Add(new ApiEndpointInfo
                {
                    Id = $"{filePath}#{angularClass.Name}.{method.Name}",
                    ControllerName = angularClass.Name,
                    ControllerFilePath = filePath,
                    ActionName = method.Name,
                    HttpVerb = verb,
                    RouteTemplate = routeTemplate,
                    LineNumber = method.LineNumber,
                    CodeSnippet = method.CodeSnippet,
                    DownstreamCalls = downstreamCalls
                });
            }
        }
    }

    private static AngularComponentMetadata ExtractComponentMetadata(string decoratorBlock)
    {
        var meta = new AngularComponentMetadata();

        var selectorMatch = Regex.Match(decoratorBlock, @"selector:\s*['""]([^'""]+)['""]");
        if (selectorMatch.Success) meta.Selector = selectorMatch.Groups[1].Value;

        var templateMatch = Regex.Match(decoratorBlock, @"templateUrl:\s*['""]([^'""]+)['""]");
        if (templateMatch.Success) meta.TemplateUrl = templateMatch.Groups[1].Value;

        var styleMatch = Regex.Match(decoratorBlock, @"styleUrl:\s*['""]([^'""]+)['""]");
        if (styleMatch.Success) meta.StyleUrl = styleMatch.Groups[1].Value;

        var stylesMatch = Regex.Match(decoratorBlock, @"styleUrls:\s*\[([\s\S]*?)\]");
        if (stylesMatch.Success)
        {
            meta.StyleUrls.AddRange(
                stylesMatch.Groups[1].Value
                    .Split(new[] { ',', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim().Trim('\'', '"', ' '))
                    .Where(s => !string.IsNullOrEmpty(s))
            );
        }

        var importsMatch = Regex.Match(decoratorBlock, @"imports:\s*\[([\s\S]*?)\]");
        if (importsMatch.Success)
        {
            meta.ImportedComponentNames.AddRange(
                importsMatch.Groups[1].Value
                    .Split(new[] { ',', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim())
                    .Where(s => !string.IsNullOrEmpty(s) && char.IsUpper(s[0]) && s != "CommonModule" && s != "FormsModule")
            );
        }

        var providersMatch = Regex.Match(decoratorBlock, @"providers:\s*\[([\s\S]*?)\]");
        if (providersMatch.Success)
        {
            meta.ProviderNames.AddRange(
                providersMatch.Groups[1].Value
                    .Split(new[] { ',', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim())
                    .Where(s => !string.IsNullOrEmpty(s) && char.IsUpper(s[0]))
            );
        }

        return meta;
    }

    private static AngularRole InferAngularRole(string filePath, string decoratorBlock)
    {
        var p = filePath.ToLowerInvariant().Replace('\\', '/');
        if (p.EndsWith(".spec.ts")) return AngularRole.Spec;
        if (decoratorBlock.Contains("@Component") || p.EndsWith(".component.ts")) return AngularRole.Component;
        if (decoratorBlock.Contains("@Injectable") || p.EndsWith(".service.ts")) return AngularRole.Service;
        if (decoratorBlock.Contains("@Directive") || p.EndsWith(".directive.ts")) return AngularRole.Directive;
        if (decoratorBlock.Contains("@Pipe") || p.EndsWith(".pipe.ts")) return AngularRole.Pipe;
        if (decoratorBlock.Contains("@NgModule") || p.EndsWith(".module.ts")) return AngularRole.Module;
        if (p.EndsWith(".guard.ts")) return AngularRole.Guard;
        if (p.EndsWith(".interceptor.ts")) return AngularRole.Interceptor;
        if (p.EndsWith(".routes.ts") || p.Contains("routing")) return AngularRole.Routes;
        return AngularRole.None;
    }

    private static string ExtractClassBody(string content, int startIndex)
    {
        int depth = 1;
        int i = startIndex;
        while (i < content.Length && depth > 0)
        {
            if (content[i] == '{') depth++;
            else if (content[i] == '}') depth--;
            i++;
        }
        return content.Substring(startIndex, Math.Max(0, i - startIndex - 1));
    }

    private static string ExtractMethodBody(string classBody, int startIndex)
    {
        int depth = 1;
        int i = startIndex;
        while (i < classBody.Length && depth > 0)
        {
            if (classBody[i] == '{') depth++;
            else if (classBody[i] == '}') depth--;
            i++;
        }
        return classBody.Substring(startIndex, Math.Max(0, i - startIndex - 1));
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

    private static bool IsBuiltInTsType(string typeName)
    {
        return typeName is "string" or "number" or "boolean" or "any" or "void" or "unknown"
            or "never" or "object" or "Function" or "Array" or "Date" or "RegExp" or "Promise"
            or "Observable" or "Subject" or "BehaviorSubject" or "Signal" or "WritableSignal";
    }
}
