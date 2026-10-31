using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Entities;

public class CodeSymbol
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public SymbolKind Kind { get; set; }
    public string FilePath { get; set; } = string.Empty;
    public string? ContainerName { get; set; }
    public SourceSpan? Span { get; set; }
    public FileChangeType ChangeType { get; set; }
    public List<string> Modifiers { get; set; } = new();
    public string? Signature { get; set; }
}
