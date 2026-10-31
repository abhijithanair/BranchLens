namespace BranchLens.Domain.Entities;

public class BranchCoverageReport
{
    public double OverallCoveragePercentage { get; set; }
    public int TotalCoveredLines { get; set; }
    public int TotalUncoveredLines { get; set; }
    public int TotalCoverableLines { get; set; }
    public int FullyCoveredFilesCount { get; set; }
    public int PartiallyCoveredFilesCount { get; set; }
    public int UncoveredFilesCount { get; set; }
    public List<FileCoverageReport> FileReports { get; set; } = new();
}

public class FileCoverageReport
{
    public string FilePath { get; set; } = string.Empty;
    public double CoveragePercentage { get; set; }
    public int LinesAdded { get; set; }
    public int LinesDeleted { get; set; }
    public int CoveredLinesCount { get; set; }
    public int UncoveredLinesCount { get; set; }
    public bool HasDirectTests { get; set; }
    public string? AssociatedTestFilePath { get; set; }
    public List<int> CoveredLineNumbers { get; set; } = new();
    public List<int> UncoveredLineNumbers { get; set; } = new();
    public List<UncoveredBlock> UncoveredBlocks { get; set; } = new();
}

public class UncoveredBlock
{
    public string SymbolName { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public int StartLine { get; set; }
    public int EndLine { get; set; }
    public string? CodeSnippet { get; set; }
    public string Suggestion { get; set; } = string.Empty;
}
