using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Interfaces;

public interface IGitService
{
    Task<bool> IsGitRepositoryAsync(string path, CancellationToken ct = default);
    Task<string> GetCurrentBranchAsync(string repoPath, CancellationToken ct = default);
    Task<IReadOnlyList<Branch>> GetBranchesAsync(string repoPath, CancellationToken ct = default);
    Task<(bool IsClean, int UncommittedCount)> GetWorkingTreeStatusAsync(string repoPath, CancellationToken ct = default);
    Task<string?> GetMergeBaseAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default);
    Task<(string ForkPoint, bool IsMerged)> ResolveComparisonBaseAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default);
    Task<(int Ahead, int Behind)> GetAheadBehindAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default);
    Task<IReadOnlyList<CommitInfo>> GetCommitsAsync(string repoPath, string fromRef, string toRef, int maxCount = 50, CancellationToken ct = default);
    Task<IReadOnlyList<ChangedFile>> CompareBranchesAsync(string repoPath, string baseRef, string targetRef, ComparisonMode mode, CancellationToken ct = default);
    Task<string> GetFileDiffAsync(string repoPath, string filePath, string baseRef, string targetRef, bool isUncommitted, CancellationToken ct = default);
    Task<string> GetFileContentAsync(string repoPath, string filePath, string gitRef, CancellationToken ct = default);
}
