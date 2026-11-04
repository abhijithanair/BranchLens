using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Interfaces;

public interface IRepositoryService
{
    Task<Repository> OpenRepositoryAsync(string path, CancellationToken ct = default);
    Task<IReadOnlyList<Repository>> GetRecentRepositoriesAsync(CancellationToken ct = default);
    Task<BranchComparison> CompareAsync(string repoPath, string baseRef, string targetRef, ComparisonMode mode, bool includeFullContext = false, CancellationToken ct = default);
}
