using System.Text.RegularExpressions;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Analysis.TypeScript;

public class TypeScriptParsedFile
{
    public string FilePath { get; set; } = string.Empty;
    public List<string> ExportedSymbols { get; set; } = new();
    public List<TsImport> Imports { get; set; } = new();
    public List<CodeSymbol> Symbols { get; set; } = new();
}

public class TsImport
{
    public string RawModuleSpecifier { get; set; } = string.Empty;
    public List<string> ImportedNames { get; set; } = new();
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
}

public class TypeScriptSyntaxAnalyzer
{
    private static readonly Regex ImportRegex = new(
        @"import\s+(?:(?:(\*\s+as\s+\w+)|(?:\{([^}]+)\})|(\w+))\s+from\s+)?['""]([^'""]+)['""]",
        RegexOptions.Compiled);

    private static readonly Regex ExportClassRegex = new(
        @"export\s+(?:default\s+)?(?:class|interface|type|enum)\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([^\{]+))?",
        RegexOptions.Compiled);

    private static readonly Regex MethodRegex = new(
        @"(?:public|private|protected|async)?\s*(\w+)\s*\(([^)]*)\)\s*(?::\s*([^{]+))?\s*\{",
        RegexOptions.Compiled);

    public TypeScriptParsedFile Parse(string filePath, string content)
    {
        var result = new TypeScriptParsedFile { FilePath = filePath };
        if (string.IsNullOrWhiteSpace(content)) return result;

        var lines = content.Split(new[] { '\r', '\n' }, StringSplitOptions.None);

        for (int i = 0; i < lines.Length; i++)
        {
            var line = lines[i];
            var lineNum = i + 1;

            // 1. Imports
            var importMatch = ImportRegex.Match(line);
            if (importMatch.Success)
            {
                var moduleSpecifier = importMatch.Groups[4].Value;
                var importedNames = new List<string>();

                if (importMatch.Groups[2].Success)
                {
                    importedNames.AddRange(
                        importMatch.Groups[2].Value
                            .Split(',')
                            .Select(s => s.Trim().Split(" as ")[0].Trim())
                            .Where(s => !string.IsNullOrEmpty(s))
                    );
                }
                else if (importMatch.Groups[3].Success)
                {
                    importedNames.Add(importMatch.Groups[3].Value.Trim());
                }

                result.Imports.Add(new TsImport
                {
                    RawModuleSpecifier = moduleSpecifier,
                    ImportedNames = importedNames,
                    LineNumber = lineNum,
                    CodeSnippet = line.Trim()
                });
            }

            // 2. Exported Classes / Interfaces
            var classMatch = ExportClassRegex.Match(line);
            if (classMatch.Success)
            {
                var name = classMatch.Groups[1].Value;
                result.ExportedSymbols.Add(name);

                var kind = line.Contains("interface ") ? SymbolKind.Interface :
                           line.Contains("enum ") ? SymbolKind.Enum : SymbolKind.Class;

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

        return result;
    }
}
