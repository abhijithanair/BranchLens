using BranchLens.Domain.Entities;

namespace BranchLens.Domain.Interfaces;

public interface ICoverageAnalysisService
{
    Task<BranchCoverageReport> AnalyzeCoverageAsync(
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        IReadOnlyList<DependencyEdge> edges,
        string baseRef,
        string targetRef,
        CancellationToken ct = default);
}
