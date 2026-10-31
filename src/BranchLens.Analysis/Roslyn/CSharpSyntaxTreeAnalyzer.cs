using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using SymbolKind = BranchLens.Domain.Enums.SymbolKind;

namespace BranchLens.Analysis.Roslyn;

public class ParsedTypeInfo
{
    public string Name { get; set; } = string.Empty;
    public string? Namespace { get; set; }
    public SymbolKind Kind { get; set; }
    public int LineNumber { get; set; }
    public List<string> BaseAndInterfaceTypes { get; set; } = new();
    public HashSet<string> ReferencedTypeNames { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public HashSet<string> InstantiatedTypeNames { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<CodeSymbol> Members { get; set; } = new();
    public List<MemberEvidence> Evidences { get; set; } = new();
    public bool IsController { get; set; }
    public string RoutePrefix { get; set; } = string.Empty;
    public Dictionary<string, string> FieldTypeMap { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<ApiEndpointInfo> Endpoints { get; set; } = new();
}

public class MemberEvidence
{
    public string TargetTypeName { get; set; } = string.Empty;
    public RelationshipType Relationship { get; set; }
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
}

public class ParsedFileResult
{
    public string FilePath { get; set; } = string.Empty;
    public List<string> Usings { get; set; } = new();
    public List<ParsedTypeInfo> Types { get; set; } = new();
    public List<CodeSymbol> AllSymbols { get; set; } = new();
    public List<ApiEndpointInfo> Endpoints { get; set; } = new();
}

public class CSharpSyntaxTreeAnalyzer
{
    public ParsedFileResult Parse(string filePath, string sourceCode)
    {
        var result = new ParsedFileResult { FilePath = filePath };
        if (string.IsNullOrWhiteSpace(sourceCode)) return result;

        var tree = CSharpSyntaxTree.ParseText(sourceCode);
        var root = tree.GetRoot();

        var walker = new SyntaxTreeWalker(filePath);
        walker.Visit(root);

        result.Usings = walker.Usings;
        result.Types = walker.Types;

        foreach (var type in walker.Types)
        {
            result.Endpoints.AddRange(type.Endpoints);

            result.AllSymbols.Add(new CodeSymbol
            {
                Id = $"{filePath}#{type.Name}",
                Name = type.Name,
                Kind = type.Kind,
                FilePath = filePath,
                ContainerName = type.Namespace,
                Span = new SourceSpan(type.LineNumber, 1, type.LineNumber, 1),
                ChangeType = FileChangeType.Modified
            });

            foreach (var member in type.Members)
            {
                result.AllSymbols.Add(member);
            }
        }

        return result;
    }

    public static bool IsBuiltInType(string name)
    {
        return name is "string" or "int" or "bool" or "long" or "double" or "float" or "object" or "decimal"
            or "byte" or "char" or "short" or "uint" or "ulong" or "ushort" or "sbyte" or "void" or "Task"
            or "Action" or "Func" or "Nullable" or "ValueTask" or "Guid" or "DateTime" or "DateTimeOffset"
            or "TimeSpan" or "DateOnly" or "TimeOnly" or "CancellationToken" or "Console" or "Math" or "Convert"
            or "Array" or "List" or "Dictionary" or "HashSet" or "IEnumerable" or "IReadOnlyList" or "ICollection"
            or "IList" or "IDictionary" or "ISet" or "var" or "dynamic" or "Exception" or "StringBuilder"
            or "Stream" or "MemoryStream" or "JsonDocument" or "JsonElement" or "Type" or "Uri" or "Boolean"
            or "Int32" or "Int64" or "String" or "Single" or "Double" or "Decimal" or "Byte" or "Char";
    }

    private class SyntaxTreeWalker : CSharpSyntaxWalker
    {
        private readonly string _filePath;
        private string? _currentNamespace;
        private ParsedTypeInfo? _currentType;

        public List<string> Usings { get; } = new();
        public List<ParsedTypeInfo> Types { get; } = new();

        public SyntaxTreeWalker(string filePath)
        {
            _filePath = filePath;
        }

        public override void VisitUsingDirective(UsingDirectiveSyntax node)
        {
            if (node.Name != null)
            {
                Usings.Add(node.Name.ToString());
            }
            base.VisitUsingDirective(node);
        }

        public override void VisitFileScopedNamespaceDeclaration(FileScopedNamespaceDeclarationSyntax node)
        {
            _currentNamespace = node.Name.ToString();
            base.VisitFileScopedNamespaceDeclaration(node);
        }

        public override void VisitNamespaceDeclaration(NamespaceDeclarationSyntax node)
        {
            var prev = _currentNamespace;
            _currentNamespace = node.Name.ToString();
            base.VisitNamespaceDeclaration(node);
            _currentNamespace = prev;
        }

        public override void VisitClassDeclaration(ClassDeclarationSyntax node)
        {
            ProcessTypeDeclaration(node, node.Identifier.Text, SymbolKind.Class, node.BaseList);
        }

        public override void VisitInterfaceDeclaration(InterfaceDeclarationSyntax node)
        {
            ProcessTypeDeclaration(node, node.Identifier.Text, SymbolKind.Interface, node.BaseList);
        }

        public override void VisitRecordDeclaration(RecordDeclarationSyntax node)
        {
            ProcessTypeDeclaration(node, node.Identifier.Text, SymbolKind.Record, node.BaseList);
        }

        public override void VisitStructDeclaration(StructDeclarationSyntax node)
        {
            ProcessTypeDeclaration(node, node.Identifier.Text, SymbolKind.Struct, node.BaseList);
        }

        public override void VisitEnumDeclaration(EnumDeclarationSyntax node)
        {
            var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
            var enumInfo = new ParsedTypeInfo
            {
                Name = node.Identifier.Text,
                Namespace = _currentNamespace,
                Kind = SymbolKind.Enum,
                LineNumber = line
            };
            Types.Add(enumInfo);
            base.VisitEnumDeclaration(node);
        }

        private void ProcessTypeDeclaration(TypeDeclarationSyntax node, string name, SymbolKind kind, BaseListSyntax? baseList)
        {
            var prevType = _currentType;
            var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;

            var typeInfo = new ParsedTypeInfo
            {
                Name = name,
                Namespace = _currentNamespace,
                Kind = kind,
                LineNumber = line
            };

            if (kind == SymbolKind.Class)
            {
                var isController = name.EndsWith("Controller", StringComparison.OrdinalIgnoreCase)
                    || (baseList != null && baseList.Types.Any(t => t.Type.ToString().Contains("Controller")))
                    || node.AttributeLists.Any(al => al.Attributes.Any(a => a.Name.ToString().Contains("ApiController") || a.Name.ToString().Contains("Route")));

                typeInfo.IsController = isController;

                if (isController)
                {
                    var routeAttr = node.AttributeLists
                        .SelectMany(al => al.Attributes)
                        .FirstOrDefault(a => a.Name.ToString().Equals("Route", StringComparison.OrdinalIgnoreCase) || a.Name.ToString().Equals("RouteAttribute", StringComparison.OrdinalIgnoreCase));

                    var routeTemplate = "";
                    if (routeAttr?.ArgumentList != null && routeAttr.ArgumentList.Arguments.Count > 0)
                    {
                        routeTemplate = routeAttr.ArgumentList.Arguments[0].ToString().Trim('"', ' ', '@');
                    }

                    var ctrlShortName = name.EndsWith("Controller", StringComparison.OrdinalIgnoreCase)
                        ? name.Substring(0, name.Length - 10)
                        : name;

                    if (string.IsNullOrEmpty(routeTemplate))
                    {
                        routeTemplate = $"api/{ctrlShortName.ToLowerInvariant()}";
                    }
                    else
                    {
                        routeTemplate = routeTemplate.Replace("[controller]", ctrlShortName.ToLowerInvariant());
                    }

                    typeInfo.RoutePrefix = routeTemplate.Trim('/');
                }
            }

            if (baseList != null)
            {
                foreach (var baseType in baseList.Types)
                {
                    var baseTypeName = GetSimpleTypeName(baseType.Type);
                    typeInfo.BaseAndInterfaceTypes.Add(baseTypeName);

                    var rel = baseTypeName.StartsWith('I') && baseTypeName.Length > 1 && char.IsUpper(baseTypeName[1])
                        ? RelationshipType.IMPLEMENTS
                        : RelationshipType.INHERITS;

                    var lineIndex = baseType.GetLocation().GetLineSpan().StartLinePosition.Line;
                    var lineText = GetSourceLine(node.SyntaxTree, lineIndex);
                    if (string.IsNullOrWhiteSpace(lineText))
                    {
                        lineText = $"{name} : {baseTypeName}";
                    }

                    typeInfo.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = baseTypeName,
                        Relationship = rel,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = lineText,
                        Reason = rel == RelationshipType.IMPLEMENTS
                            ? $"Class '{name}' implements interface '{baseTypeName}'"
                            : $"Class '{name}' inherits base class '{baseTypeName}'"
                    });
                }
            }

            _currentType = typeInfo;
            Types.Add(typeInfo);

            DefaultVisit(node);

            _currentType = prevType;
        }

        public override void VisitFieldDeclaration(FieldDeclarationSyntax node)
        {
            if (_currentType != null)
            {
                var typeName = GetSimpleTypeName(node.Declaration.Type);
                foreach (var variable in node.Declaration.Variables)
                {
                    _currentType.FieldTypeMap[variable.Identifier.Text] = typeName;
                }
            }
            base.VisitFieldDeclaration(node);
        }

        public override void VisitConstructorDeclaration(ConstructorDeclarationSyntax node)
        {
            if (_currentType != null)
            {
                var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                _currentType.Members.Add(new CodeSymbol
                {
                    Id = $"{_filePath}#{_currentType.Name}.ctor",
                    Name = $"{_currentType.Name}()",
                    Kind = SymbolKind.Constructor,
                    FilePath = _filePath,
                    ContainerName = _currentType.Name,
                    Span = new SourceSpan(line, 1, line, 1),
                    Signature = node.ParameterList.ToString()
                });

                // DI parameter types
                foreach (var param in node.ParameterList.Parameters)
                {
                    if (param.Type != null)
                    {
                        var paramTypeName = GetSimpleTypeName(param.Type);
                        _currentType.FieldTypeMap[param.Identifier.Text] = paramTypeName;

                        if (!IsBuiltInType(paramTypeName))
                        {
                            _currentType.ReferencedTypeNames.Add(paramTypeName);

                            var paramLineIndex = param.GetLocation().GetLineSpan().StartLinePosition.Line;
                            var paramLineText = GetSourceLine(node.SyntaxTree, paramLineIndex);
                            if (string.IsNullOrWhiteSpace(paramLineText))
                            {
                                paramLineText = param.ToString();
                            }

                            _currentType.Evidences.Add(new MemberEvidence
                            {
                                TargetTypeName = paramTypeName,
                                Relationship = RelationshipType.DEPENDS_ON,
                                LineNumber = paramLineIndex + 1,
                                CodeSnippet = paramLineText,
                                Reason = $"Dependency injected via constructor parameter '{param.Identifier.Text}' ({paramTypeName})"
                            });
                        }
                    }
                }

                if (node.Body != null)
                {
                    foreach (var stmt in node.Body.DescendantNodes().OfType<AssignmentExpressionSyntax>())
                    {
                        var left = stmt.Left.ToString();
                        var right = stmt.Right.ToString();
                        if (_currentType.FieldTypeMap.TryGetValue(right, out var mappedType))
                        {
                            _currentType.FieldTypeMap[left] = mappedType;
                        }
                    }
                }
            }

            base.VisitConstructorDeclaration(node);
        }

        public override void VisitMethodDeclaration(MethodDeclarationSyntax node)
        {
            if (_currentType != null)
            {
                var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                var retType = GetSimpleTypeName(node.ReturnType);

                _currentType.Members.Add(new CodeSymbol
                {
                    Id = $"{_filePath}#{_currentType.Name}.{node.Identifier.Text}",
                    Name = node.Identifier.Text,
                    Kind = SymbolKind.Method,
                    FilePath = _filePath,
                    ContainerName = _currentType.Name,
                    Span = new SourceSpan(line, 1, line, 1),
                    Signature = $"{retType} {node.Identifier.Text}{node.ParameterList}"
                });

                _currentType.ReferencedTypeNames.Add(retType);

                var lineIndex = node.GetLocation().GetLineSpan().StartLinePosition.Line;
                var lineText = GetSourceLine(node.SyntaxTree, lineIndex);
                if (string.IsNullOrWhiteSpace(lineText))
                {
                    lineText = $"{retType} {node.Identifier.Text}{node.ParameterList}";
                }

                if (!string.IsNullOrEmpty(retType) && !IsBuiltInType(retType))
                {
                    _currentType.ReferencedTypeNames.Add(retType);
                    _currentType.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = retType,
                        Relationship = RelationshipType.DEPENDS_ON,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = lineText,
                        Reason = $"Method '{node.Identifier.Text}' return type references '{retType}'"
                    });
                }

                foreach (var param in node.ParameterList.Parameters)
                {
                    if (param.Type != null)
                    {
                        var paramTypeName = GetSimpleTypeName(param.Type);
                        if (!string.IsNullOrWhiteSpace(paramTypeName) && !IsBuiltInType(paramTypeName))
                        {
                            _currentType.ReferencedTypeNames.Add(paramTypeName);

                            var pLineIndex = param.GetLocation().GetLineSpan().StartLinePosition.Line;
                            var pLineText = GetSourceLine(node.SyntaxTree, pLineIndex);
                            _currentType.Evidences.Add(new MemberEvidence
                            {
                                TargetTypeName = paramTypeName,
                                Relationship = RelationshipType.DEPENDS_ON,
                                LineNumber = pLineIndex + 1,
                                CodeSnippet = string.IsNullOrWhiteSpace(pLineText) ? param.ToString() : pLineText,
                                Reason = $"Method '{node.Identifier.Text}' parameter '{param.Identifier.Text}' references '{paramTypeName}'"
                            });
                        }
                    }
                }

                // If current type is a Controller, extract endpoint & action call graph
                if (_currentType.IsController && node.Modifiers.Any(m => m.Text == "public") && !node.Modifiers.Any(m => m.Text == "static"))
                {
                    ExtractControllerEndpoint(node, line, lineText);
                }
            }

            base.VisitMethodDeclaration(node);
        }

        private void ExtractControllerEndpoint(MethodDeclarationSyntax node, int line, string lineText)
        {
            var methodName = node.Identifier.Text;
            if (methodName is "Dispose" or "ToString" or "Equals" or "GetHashCode") return;

            var httpVerb = "GET";
            var routeSuffix = "";

            var httpAttr = node.AttributeLists
                .SelectMany(al => al.Attributes)
                .FirstOrDefault(a => a.Name.ToString().StartsWith("Http", StringComparison.OrdinalIgnoreCase) || a.Name.ToString().Equals("Route", StringComparison.OrdinalIgnoreCase));

            if (httpAttr != null)
            {
                var attrName = httpAttr.Name.ToString();
                if (attrName.StartsWith("HttpPost", StringComparison.OrdinalIgnoreCase)) httpVerb = "POST";
                else if (attrName.StartsWith("HttpPut", StringComparison.OrdinalIgnoreCase)) httpVerb = "PUT";
                else if (attrName.StartsWith("HttpDelete", StringComparison.OrdinalIgnoreCase)) httpVerb = "DELETE";
                else if (attrName.StartsWith("HttpPatch", StringComparison.OrdinalIgnoreCase)) httpVerb = "PATCH";
                else if (attrName.StartsWith("HttpHead", StringComparison.OrdinalIgnoreCase)) httpVerb = "HEAD";
                else if (attrName.StartsWith("HttpOptions", StringComparison.OrdinalIgnoreCase)) httpVerb = "OPTIONS";
                else if (attrName.StartsWith("HttpGet", StringComparison.OrdinalIgnoreCase)) httpVerb = "GET";

                if (httpAttr.ArgumentList != null && httpAttr.ArgumentList.Arguments.Count > 0)
                {
                    routeSuffix = httpAttr.ArgumentList.Arguments[0].ToString().Trim('"', ' ', '@');
                }
            }
            else
            {
                if (methodName.StartsWith("Post", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Create", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Add", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Submit", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Process", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Pay", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Checkout", StringComparison.OrdinalIgnoreCase) ||
                    methodName.StartsWith("Handle", StringComparison.OrdinalIgnoreCase))
                {
                    httpVerb = "POST";
                }
                else if (methodName.StartsWith("Put", StringComparison.OrdinalIgnoreCase) ||
                         methodName.StartsWith("Update", StringComparison.OrdinalIgnoreCase) ||
                         methodName.StartsWith("Modify", StringComparison.OrdinalIgnoreCase))
                {
                    httpVerb = "PUT";
                }
                else if (methodName.StartsWith("Delete", StringComparison.OrdinalIgnoreCase) ||
                         methodName.StartsWith("Remove", StringComparison.OrdinalIgnoreCase))
                {
                    httpVerb = "DELETE";
                }
                else
                {
                    httpVerb = "GET";
                }

                routeSuffix = methodName;
            }

            var fullRoute = string.IsNullOrEmpty(routeSuffix)
                ? $"/{_currentType!.RoutePrefix}"
                : $"/{_currentType!.RoutePrefix}/{routeSuffix.TrimStart('/')}";

            var downstreamCalls = new List<ApiCallStep>();
            var body = (SyntaxNode?)node.Body ?? node.ExpressionBody;
            if (body != null)
            {
                int stepOrder = 1;
                foreach (var inv in body.DescendantNodes().OfType<InvocationExpressionSyntax>())
                {
                    if (inv.Expression is MemberAccessExpressionSyntax ma)
                    {
                        var receiver = ma.Expression.ToString();
                        var calledMethod = ma.Name.Identifier.Text;
                        string? targetType = null;

                        if (_currentType!.FieldTypeMap.TryGetValue(receiver, out var fType))
                        {
                            targetType = fType;
                        }
                        else if (receiver.Length > 0 && char.IsUpper(receiver[0]) && !IsBuiltInType(receiver))
                        {
                            targetType = receiver;
                        }

                        if (!string.IsNullOrEmpty(targetType) && !IsBuiltInType(targetType) && targetType != _currentType.Name)
                        {
                            var invLine = inv.GetLocation().GetLineSpan().StartLinePosition.Line;
                            var invText = GetSourceLine(node.SyntaxTree, invLine);
                            if (string.IsNullOrWhiteSpace(invText)) invText = inv.ToString();

                            downstreamCalls.Add(new ApiCallStep
                            {
                                TargetTypeName = targetType,
                                MemberName = calledMethod,
                                LineNumber = invLine + 1,
                                CodeSnippet = invText,
                                Reason = $"Action '{methodName}' invokes '{targetType}.{calledMethod}()'",
                                StepOrder = stepOrder++,
                                StepRole = InferRole(targetType)
                            });
                        }
                    }
                }

                foreach (var obj in body.DescendantNodes().OfType<ObjectCreationExpressionSyntax>())
                {
                    if (obj.Type != null)
                    {
                        var objTypeName = GetSimpleTypeName(obj.Type);
                        if (!string.IsNullOrEmpty(objTypeName) && !IsBuiltInType(objTypeName) && objTypeName != _currentType!.Name)
                        {
                            var objLine = obj.GetLocation().GetLineSpan().StartLinePosition.Line;
                            var objText = GetSourceLine(node.SyntaxTree, objLine);
                            if (string.IsNullOrWhiteSpace(objText)) objText = obj.ToString();

                            downstreamCalls.Add(new ApiCallStep
                            {
                                TargetTypeName = objTypeName,
                                MemberName = "new",
                                LineNumber = objLine + 1,
                                CodeSnippet = objText,
                                Reason = $"Action '{methodName}' instantiates '{objTypeName}'",
                                StepOrder = stepOrder++,
                                StepRole = InferRole(objTypeName)
                            });
                        }
                    }
                }
            }

            _currentType!.Endpoints.Add(new ApiEndpointInfo
            {
                Id = $"{_filePath}#{_currentType.Name}.{methodName}",
                ControllerName = _currentType.Name,
                ControllerFilePath = _filePath,
                ActionName = methodName,
                HttpVerb = httpVerb,
                RouteTemplate = fullRoute,
                LineNumber = line,
                CodeSnippet = lineText,
                DownstreamCalls = downstreamCalls
            });
        }

        private static string InferRole(string typeName)
        {
            if (typeName.EndsWith("Controller", StringComparison.OrdinalIgnoreCase)) return "Controller";
            if (typeName.EndsWith("Service", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Manager", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Handler", StringComparison.OrdinalIgnoreCase)) return "Service";
            if (typeName.EndsWith("Repository", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Repo", StringComparison.OrdinalIgnoreCase)) return "Repository";
            if (typeName.EndsWith("Gateway", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Client", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Adapter", StringComparison.OrdinalIgnoreCase)) return "Gateway / Client";
            if (typeName.EndsWith("DbContext", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Context", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Database", StringComparison.OrdinalIgnoreCase)) return "Database";
            if (typeName.EndsWith("Dto", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Model", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Request", StringComparison.OrdinalIgnoreCase) || typeName.EndsWith("Response", StringComparison.OrdinalIgnoreCase)) return "DTO / Request";
            return "Component";
        }

        public override void VisitPropertyDeclaration(PropertyDeclarationSyntax node)
        {
            if (_currentType != null)
            {
                var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                var propTypeName = GetSimpleTypeName(node.Type);

                _currentType.Members.Add(new CodeSymbol
                {
                    Id = $"{_filePath}#{_currentType.Name}.{node.Identifier.Text}",
                    Name = node.Identifier.Text,
                    Kind = SymbolKind.Property,
                    FilePath = _filePath,
                    ContainerName = _currentType.Name,
                    Span = new SourceSpan(line, 1, line, 1),
                    Signature = $"{propTypeName} {node.Identifier.Text}"
                });

                if (!string.IsNullOrWhiteSpace(propTypeName) && !IsBuiltInType(propTypeName))
                {
                    _currentType.ReferencedTypeNames.Add(propTypeName);

                    var lineIndex = node.GetLocation().GetLineSpan().StartLinePosition.Line;
                    var lineText = GetSourceLine(node.SyntaxTree, lineIndex);
                    _currentType.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = propTypeName,
                        Relationship = RelationshipType.DEPENDS_ON,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = string.IsNullOrWhiteSpace(lineText) ? $"{propTypeName} {node.Identifier.Text}" : lineText,
                        Reason = $"Property '{node.Identifier.Text}' references type '{propTypeName}'"
                    });
                }
            }

            base.VisitPropertyDeclaration(node);
        }

        public override void VisitObjectCreationExpression(ObjectCreationExpressionSyntax node)
        {
            if (_currentType != null && node.Type != null)
            {
                var instantiatedName = GetSimpleTypeName(node.Type);
                if (!string.IsNullOrWhiteSpace(instantiatedName) && !IsBuiltInType(instantiatedName))
                {
                    _currentType.InstantiatedTypeNames.Add(instantiatedName);

                    var lineIndex = node.GetLocation().GetLineSpan().StartLinePosition.Line;
                    var lineText = GetSourceLine(node.SyntaxTree, lineIndex);

                    _currentType.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = instantiatedName,
                        Relationship = RelationshipType.CALLS,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = string.IsNullOrWhiteSpace(lineText) ? node.ToString() : lineText,
                        Reason = $"Instantiates object of type '{instantiatedName}'"
                    });
                }
            }

            base.VisitObjectCreationExpression(node);
        }

        public override void VisitGenericName(GenericNameSyntax node)
        {
            if (_currentType != null && node.TypeArgumentList != null)
            {
                foreach (var arg in node.TypeArgumentList.Arguments)
                {
                    var typeName = GetSimpleTypeName(arg);
                    if (!string.IsNullOrWhiteSpace(typeName) && !IsBuiltInType(typeName))
                    {
                        _currentType.ReferencedTypeNames.Add(typeName);

                        var lineIndex = arg.GetLocation().GetLineSpan().StartLinePosition.Line;
                        var lineText = GetSourceLine(node.SyntaxTree, lineIndex);

                        _currentType.Evidences.Add(new MemberEvidence
                        {
                            TargetTypeName = typeName,
                            Relationship = RelationshipType.DEPENDS_ON,
                            LineNumber = lineIndex + 1,
                            CodeSnippet = string.IsNullOrWhiteSpace(lineText) ? node.ToString() : lineText,
                            Reason = $"Generic type argument references '{typeName}'"
                        });
                    }
                }
            }

            base.VisitGenericName(node);
        }

        public override void VisitMemberAccessExpression(MemberAccessExpressionSyntax node)
        {
            if (_currentType != null && node.Expression is IdentifierNameSyntax idSyntax)
            {
                var idText = idSyntax.Identifier.Text;
                if (!string.IsNullOrEmpty(idText) && char.IsUpper(idText[0]) && !IsBuiltInType(idText) && idText != _currentType.Name)
                {
                    _currentType.ReferencedTypeNames.Add(idText);

                    var lineIndex = node.GetLocation().GetLineSpan().StartLinePosition.Line;
                    var lineText = GetSourceLine(node.SyntaxTree, lineIndex);

                    _currentType.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = idText,
                        Relationship = RelationshipType.DEPENDS_ON,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = string.IsNullOrWhiteSpace(lineText) ? node.ToString() : lineText,
                        Reason = $"Static member access references type/class '{idText}'"
                    });
                }
            }

            base.VisitMemberAccessExpression(node);
        }

        public override void VisitTypeOfExpression(TypeOfExpressionSyntax node)
        {
            if (_currentType != null && node.Type != null)
            {
                var typeName = GetSimpleTypeName(node.Type);
                if (!string.IsNullOrWhiteSpace(typeName) && !IsBuiltInType(typeName))
                {
                    _currentType.ReferencedTypeNames.Add(typeName);

                    var lineIndex = node.GetLocation().GetLineSpan().StartLinePosition.Line;
                    var lineText = GetSourceLine(node.SyntaxTree, lineIndex);

                    _currentType.Evidences.Add(new MemberEvidence
                    {
                        TargetTypeName = typeName,
                        Relationship = RelationshipType.DEPENDS_ON,
                        LineNumber = lineIndex + 1,
                        CodeSnippet = string.IsNullOrWhiteSpace(lineText) ? node.ToString() : lineText,
                        Reason = $"typeof() expression references '{typeName}'"
                    });
                }
            }

            base.VisitTypeOfExpression(node);
        }

        public static bool IsBuiltInType(string name)
        {
            return name is "string" or "int" or "bool" or "long" or "double" or "float" or "object" or "decimal"
                or "byte" or "char" or "short" or "uint" or "ulong" or "ushort" or "sbyte" or "void" or "Task"
                or "Action" or "Func" or "Nullable" or "ValueTask" or "Guid" or "DateTime" or "DateTimeOffset"
                or "TimeSpan" or "DateOnly" or "TimeOnly" or "CancellationToken" or "Console" or "Math" or "Convert"
                or "Array" or "List" or "Dictionary" or "HashSet" or "IEnumerable" or "IReadOnlyList" or "ICollection"
                or "IList" or "IDictionary" or "ISet" or "var" or "dynamic" or "Exception" or "StringBuilder"
                or "Stream" or "MemoryStream" or "JsonDocument" or "JsonElement" or "Type" or "Uri" or "Boolean"
                or "Int32" or "Int64" or "String" or "Single" or "Double" or "Decimal" or "Byte" or "Char";
        }

        private static string GetSourceLine(SyntaxTree tree, int zeroBasedLine)
        {
            try
            {
                var text = tree.GetText();
                if (zeroBasedLine >= 0 && zeroBasedLine < text.Lines.Count)
                {
                    return text.Lines[zeroBasedLine].ToString().Trim();
                }
            }
            catch { }
            return string.Empty;
        }

        private static string GetSimpleTypeName(TypeSyntax typeSyntax)
        {
            if (typeSyntax is GenericNameSyntax generic)
            {
                // If Task<OrderDto> or List<Payment>, extract the inner arg if relevant or simple name
                var args = string.Join(", ", generic.TypeArgumentList.Arguments.Select(GetSimpleTypeName));
                return generic.Identifier.Text;
            }

            if (typeSyntax is NullableTypeSyntax nullable)
            {
                return GetSimpleTypeName(nullable.ElementType);
            }

            var text = typeSyntax.ToString();
            var lastDot = text.LastIndexOf('.');
            if (lastDot >= 0 && lastDot < text.Length - 1)
            {
                text = text.Substring(lastDot + 1);
            }

            var angle = text.IndexOf('<');
            if (angle > 0)
            {
                text = text.Substring(0, angle);
            }

            return text.Trim('?');
        }
    }
}
