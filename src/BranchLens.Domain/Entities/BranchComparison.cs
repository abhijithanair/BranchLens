using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Entities;

public class BranchComparison
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string RepositoryPath { get; set; } = string.Empty;
    public ComparisonMode Mode { get; set; }
    public string BaseRef { get; set; } = string.Empty;
    public string TargetRef { get; set; } = string.Empty;
    public string? MergeBaseSha { get; set; }
    public bool IsMergedBranch { get; set; }
    public string? ForkPointRef { get; set; }
    public bool HasFullContext { get; set; }
    public int AheadCount { get; set; }
    public int BehindCount { get; set; }
    public int TotalLinesAdded { get; set; }
    public int TotalLinesDeleted { get; set; }
    public int TotalFilesChanged { get; set; }
    public int UncommittedFilesCount { get; set; }
    public List<ChangedFile> ChangedFiles { get; set; } = new();
    public List<CommitInfo> Commits { get; set; } = new();
    public List<ChangeGroup> Groups { get; set; } = new();
    public List<DependencyNode> GraphNodes { get; set; } = new();
    public List<DependencyEdge> GraphEdges { get; set; } = new();
    public List<ApiEndpointInfo> Endpoints { get; set; } = new();
    public BranchCoverageReport? CoverageReport { get; set; }
    public DateTime AnalyzedAt { get; set; } = DateTime.UtcNow;
}
