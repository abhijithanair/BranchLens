using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Entities;

public class ChangedFile
{
    public string Path { get; set; } = string.Empty;
    public string? OldPath { get; set; }
    public FileChangeType Status { get; set; }
    public int LinesAdded { get; set; }
    public int LinesDeleted { get; set; }
    public string? OldSha { get; set; }
    public string? NewSha { get; set; }
    public string? GroupId { get; set; }
    public string? GroupName { get; set; }
    public bool IsTestFile { get; set; }
    public bool HasTests { get; set; }
    public bool IsUncommitted { get; set; }
    public bool IsReviewed { get; set; }
    public string FileExtension { get; set; } = string.Empty;
    public List<CodeSymbol> Symbols { get; set; } = new();
    public string? DiffPatch { get; set; }
    public List<int> ChangedLineNumbers { get; set; } = new();
    public FileCoverageReport? Coverage { get; set; }
}
