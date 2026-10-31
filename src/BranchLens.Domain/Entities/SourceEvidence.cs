namespace BranchLens.Domain.Entities;

public record SourceSpan(int StartLine, int StartColumn, int EndLine, int EndColumn);

public class SourceEvidence
{
    public string? FilePath { get; set; }
    public int? LineNumber { get; set; }
    public string? CodeSnippet { get; set; }
    public string? Reason { get; set; }

    public SourceEvidence() { }

    public SourceEvidence(string filePath, int lineNumber, string? codeSnippet = null, string? reason = null)
    {
        FilePath = filePath;
        LineNumber = lineNumber;
        CodeSnippet = codeSnippet;
        Reason = reason;
    }
}
