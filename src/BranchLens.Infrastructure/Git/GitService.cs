using System.Globalization;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;

namespace BranchLens.Infrastructure.Git;

public class GitService : IGitService
{
    private readonly IGitCliRunner _gitRunner;

    public GitService(IGitCliRunner gitRunner)
    {
        _gitRunner = gitRunner;
    }

    public async Task<bool> IsGitRepositoryAsync(string path, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
            return false;

        var result = await _gitRunner.RunAsync(path, "rev-parse --is-inside-work-tree", ct);
        return result.Success && result.StandardOutput.Trim().Equals("true", StringComparison.OrdinalIgnoreCase);
    }

    public async Task<string> GetCurrentBranchAsync(string repoPath, CancellationToken ct = default)
    {
        var result = await _gitRunner.RunAsync(repoPath, "branch --show-current", ct);
        if (result.Success && !string.IsNullOrWhiteSpace(result.StandardOutput))
            return result.StandardOutput.Trim();

        // Fallback for detached HEAD
        var detached = await _gitRunner.RunAsync(repoPath, "rev-parse --short HEAD", ct);
        return detached.Success ? $"detached ({detached.StandardOutput.Trim()})" : "HEAD";
    }

    public async Task<IReadOnlyList<Branch>> GetBranchesAsync(string repoPath, CancellationToken ct = default)
    {
        var branches = new List<Branch>();
        var result = await _gitRunner.RunAsync(repoPath, "branch -a --format=\"%(refname:short)|%(upstream:short)|%(HEAD)|%(objectname:short)\"", ct);

        if (!result.Success || string.IsNullOrWhiteSpace(result.StandardOutput))
            return branches;

        var lines = result.StandardOutput.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in lines)
        {
            var line = rawLine.Trim().Trim('"');
            var parts = line.Split('|');
            if (parts.Length < 4) continue;

            var fullName = parts[0].Trim();
            var upstream = string.IsNullOrWhiteSpace(parts[1]) ? null : parts[1].Trim();
            var isCurrent = parts[2].Trim() == "*";
            var tipSha = parts[3].Trim();

            // Ignore symbolic HEAD pointers like origin/HEAD
            if (fullName.EndsWith("/HEAD", StringComparison.OrdinalIgnoreCase))
                continue;

            // Only branches explicitly prefixed with origin/ or remotes/ are remote branches.
            // Local branches like feature/ai-payment-pipeline must retain their full name.
            var isRemote = fullName.StartsWith("origin/", StringComparison.OrdinalIgnoreCase) ||
                           fullName.StartsWith("remotes/", StringComparison.OrdinalIgnoreCase);

            var shortName = fullName;
            if (isRemote)
            {
                if (shortName.StartsWith("remotes/origin/", StringComparison.OrdinalIgnoreCase))
                    shortName = shortName["remotes/origin/".Length..];
                else if (shortName.StartsWith("remotes/", StringComparison.OrdinalIgnoreCase))
                    shortName = shortName["remotes/".Length..];
                else if (shortName.StartsWith("origin/", StringComparison.OrdinalIgnoreCase))
                    shortName = shortName["origin/".Length..];
            }

            branches.Add(new Branch
            {
                Name = fullName,
                ShortName = shortName,
                IsRemote = isRemote,
                IsCurrent = isCurrent,
                Upstream = upstream,
                TipSha = tipSha
            });
        }

        // Deduplicate and order (current first, then local, then remote)
        return branches
            .OrderByDescending(b => b.IsCurrent)
            .ThenBy(b => b.IsRemote)
            .ThenBy(b => b.ShortName)
            .ToList();
    }

    public async Task<(bool IsClean, int UncommittedCount)> GetWorkingTreeStatusAsync(string repoPath, CancellationToken ct = default)
    {
        var result = await _gitRunner.RunAsync(repoPath, "status --porcelain=v1 -uall", ct);
        if (!result.Success)
            return (true, 0);

        var lines = result.StandardOutput.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        return (lines.Length == 0, lines.Length);
    }

    public async Task<string?> GetMergeBaseAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default)
    {
        var result = await _gitRunner.RunAsync(repoPath, $"merge-base \"{baseRef}\" \"{targetRef}\"", ct);
        return result.Success && !string.IsNullOrWhiteSpace(result.StandardOutput)
            ? result.StandardOutput.Trim()
            : null;
    }

    public async Task<(string ForkPoint, bool IsMerged)> ResolveComparisonBaseAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default)
    {
        var mergeBase = await GetMergeBaseAsync(repoPath, baseRef, targetRef, ct);
        if (string.IsNullOrWhiteSpace(mergeBase))
        {
            return (baseRef, false);
        }

        // Check target commit SHA and base commit SHA
        var targetShaResult = await _gitRunner.RunAsync(repoPath, $"rev-parse \"{targetRef}\"", ct);
        var targetSha = targetShaResult.Success ? targetShaResult.StandardOutput.Trim() : null;

        var baseShaResult = await _gitRunner.RunAsync(repoPath, $"rev-parse \"{baseRef}\"", ct);
        var baseSha = baseShaResult.Success ? baseShaResult.StandardOutput.Trim() : null;

        // If targetRef is merged into baseRef (mergeBase == targetSha, and targetRef is distinct from baseRef):
        if (!string.IsNullOrWhiteSpace(targetSha) && !string.IsNullOrWhiteSpace(baseSha) && 
            targetSha != baseSha && string.Equals(mergeBase, targetSha, StringComparison.OrdinalIgnoreCase))
        {
            // targetRef is already merged into baseRef!
            // 1. Try finding the merge commit on baseRef where targetRef was merged:
            var mergeCommitResult = await _gitRunner.RunAsync(repoPath, $"log \"{baseRef}\" --ancestry-path \"{targetRef}..{baseRef}\" --merges --reverse --format=\"%H %P\" -n 1", ct);
            if (mergeCommitResult.Success && !string.IsNullOrWhiteSpace(mergeCommitResult.StandardOutput))
            {
                var parts = mergeCommitResult.StandardOutput.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length >= 2)
                {
                    // parts[1] is parent 1 (the base branch right before merge)
                    var parentBase = parts[1];
                    var forkPoint = await GetMergeBaseAsync(repoPath, parentBase, targetRef, ct);
                    if (!string.IsNullOrWhiteSpace(forkPoint))
                    {
                        return (forkPoint, true);
                    }
                }
            }

            // 2. Try git merge-base --fork-point
            var forkPointResult = await _gitRunner.RunAsync(repoPath, $"merge-base --fork-point \"{baseRef}\" \"{targetRef}\"", ct);
            if (forkPointResult.Success && !string.IsNullOrWhiteSpace(forkPointResult.StandardOutput))
            {
                var fp = forkPointResult.StandardOutput.Trim();
                if (!string.Equals(fp, targetSha, StringComparison.OrdinalIgnoreCase))
                {
                    return (fp, true);
                }
            }

            // 3. Fallback: find the first parent of targetRef commits that was on baseRef
            var revListResult = await _gitRunner.RunAsync(repoPath, $"rev-list \"{targetRef}\" --parents -n 25", ct);
            if (revListResult.Success && !string.IsNullOrWhiteSpace(revListResult.StandardOutput))
            {
                var lines = revListResult.StandardOutput.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var line in lines.Reverse())
                {
                    var commitParents = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    if (commitParents.Length >= 2)
                    {
                        var parentSha = commitParents[1];
                        if (!string.Equals(parentSha, targetSha, StringComparison.OrdinalIgnoreCase))
                        {
                            return (parentSha, true);
                        }
                    }
                }
            }

            // 4. Fallback to targetRef~1
            var fallbackParent = await _gitRunner.RunAsync(repoPath, $"rev-parse \"{targetRef}~1\"", ct);
            if (fallbackParent.Success && !string.IsNullOrWhiteSpace(fallbackParent.StandardOutput))
            {
                return (fallbackParent.StandardOutput.Trim(), true);
            }
        }

        return (mergeBase, false);
    }

    public async Task<(int Ahead, int Behind)> GetAheadBehindAsync(string repoPath, string baseRef, string targetRef, CancellationToken ct = default)
    {
        var result = await _gitRunner.RunAsync(repoPath, $"rev-list --left-right --count \"{baseRef}...{targetRef}\"", ct);
        if (!result.Success || string.IsNullOrWhiteSpace(result.StandardOutput))
            return (0, 0);

        var parts = result.StandardOutput.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 2 && int.TryParse(parts[0], out var behind) && int.TryParse(parts[1], out var ahead))
        {
            return (ahead, behind);
        }

        return (0, 0);
    }

    public async Task<IReadOnlyList<CommitInfo>> GetCommitsAsync(string repoPath, string fromRef, string toRef, int maxCount = 50, CancellationToken ct = default)
    {
        var commits = new List<CommitInfo>();
        var range = string.IsNullOrWhiteSpace(fromRef) ? $"-n {maxCount} \"{toRef}\"" : $"-n {maxCount} \"{fromRef}..{toRef}\"";
        var result = await _gitRunner.RunAsync(repoPath, $"log {range} --pretty=format:\"%H|%h|%s|%an|%cI\"", ct);

        if (!result.Success || string.IsNullOrWhiteSpace(result.StandardOutput))
            return commits;

        var lines = result.StandardOutput.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in lines)
        {
            var parts = rawLine.Trim().Trim('"').Split('|');
            if (parts.Length < 5) continue;

            DateTime.TryParse(parts[4].Trim(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var date);

            commits.Add(new CommitInfo
            {
                Sha = parts[0].Trim(),
                ShortSha = parts[1].Trim(),
                Message = parts[2].Trim(),
                Author = parts[3].Trim(),
                Date = date
            });
        }

        return commits;
    }

    public async Task<IReadOnlyList<ChangedFile>> CompareBranchesAsync(string repoPath, string baseRef, string targetRef, ComparisonMode mode, CancellationToken ct = default)
    {
        var changedFiles = new List<ChangedFile>();

        if (mode == ComparisonMode.WorkingTree)
        {
            // Diff against HEAD + untracked files
            var numStatResult = await _gitRunner.RunAsync(repoPath, "diff --numstat HEAD", ct);
            var numStats = GitDiffParser.ParseNumStat(numStatResult.StandardOutput);

            var diffUnifiedResult = await _gitRunner.RunAsync(repoPath, "diff -U0 HEAD", ct);
            var wtDiffsByFile = GitDiffParser.ParseUnifiedDiffByFile(diffUnifiedResult.StandardOutput);

            var statusResult = await _gitRunner.RunAsync(repoPath, "status --porcelain=v1 -uall", ct);
            var porcelainFiles = GitDiffParser.ParsePorcelainStatus(statusResult.StandardOutput);

            foreach (var file in porcelainFiles)
            {
                if (numStats.TryGetValue(file.Path, out var stats))
                {
                    file.LinesAdded = stats.Added;
                    file.LinesDeleted = stats.Deleted;
                }
                else if (file.Status == FileChangeType.Added)
                {
                    var fullPath = Path.Combine(repoPath, file.Path);
                    if (File.Exists(fullPath))
                    {
                        var untracked = await BuildUntrackedDiffAsync(fullPath, file.Path, ct);
                        file.LinesAdded = untracked.LineCount;
                        file.LinesDeleted = 0;
                        if (string.IsNullOrEmpty(file.DiffPatch))
                        {
                            file.DiffPatch = untracked.Patch;
                            file.ChangedLineNumbers = untracked.ChangedLines;
                        }
                    }
                }

                if (wtDiffsByFile.TryGetValue(file.Path, out var diffInfo))
                {
                    file.DiffPatch = diffInfo.Patch;
                    file.ChangedLineNumbers = diffInfo.ChangedLines;
                }
                else if (file.Status == FileChangeType.Added && file.LinesAdded > 0 && file.ChangedLineNumbers.Count == 0)
                {
                    file.ChangedLineNumbers = Enumerable.Range(1, file.LinesAdded).ToList();
                }

                changedFiles.Add(file);
            }

            return changedFiles;
        }

        // Branch or Commit Range comparison
        string diffSpec;
        string comparisonBase;
        if (mode == ComparisonMode.BranchMergeBase)
        {
            var (resolvedBase, isMerged) = await ResolveComparisonBaseAsync(repoPath, baseRef, targetRef, ct);
            diffSpec = $"\"{resolvedBase}\" \"{targetRef}\"";
            comparisonBase = resolvedBase;
        }
        else
        {
            diffSpec = $"\"{baseRef}..{targetRef}\"";
            comparisonBase = baseRef;
        }

        var numStat = await _gitRunner.RunAsync(repoPath, $"diff --numstat {diffSpec}", ct);
        var nameStatus = await _gitRunner.RunAsync(repoPath, $"diff --name-status {diffSpec}", ct);
        var diffUnified = await _gitRunner.RunAsync(repoPath, $"diff -U0 {diffSpec}", ct);

        var statsMap = GitDiffParser.ParseNumStat(numStat.StandardOutput);
        var parsedFiles = GitDiffParser.ParseNameStatus(nameStatus.StandardOutput, statsMap);
        var diffsByFile = GitDiffParser.ParseUnifiedDiffByFile(diffUnified.StandardOutput);

        foreach (var file in parsedFiles)
        {
            if (diffsByFile.TryGetValue(file.Path, out var diffInfo))
            {
                file.DiffPatch = diffInfo.Patch;
                file.ChangedLineNumbers = diffInfo.ChangedLines;
            }
            else if (file.Status == FileChangeType.Added && file.LinesAdded > 0)
            {
                file.ChangedLineNumbers = Enumerable.Range(1, file.LinesAdded).ToList();
            }
        }

        // Check if uncommitted changes exist and targetRef is current branch
        var currentBranch = await GetCurrentBranchAsync(repoPath, ct);
        var isCurrent = string.Equals(currentBranch, targetRef, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(targetRef, "HEAD", StringComparison.OrdinalIgnoreCase);
        if (isCurrent)
        {
            var uncommittedStatus = await _gitRunner.RunAsync(repoPath, "status --porcelain=v1 -uall", ct);
            var uncommittedFiles = GitDiffParser.ParsePorcelainStatus(uncommittedStatus.StandardOutput);

            if (uncommittedFiles.Count > 0)
            {
                // Diff comparisonBase directly against the working tree to get the exact net additions and deletions
                var baseArg = !string.IsNullOrWhiteSpace(comparisonBase) ? $"\"{comparisonBase}\"" : "HEAD";
                var wtNumStat = await _gitRunner.RunAsync(repoPath, $"diff --numstat {baseArg}", ct);
                var wtDiffUnified = await _gitRunner.RunAsync(repoPath, $"diff -U0 {baseArg}", ct);
                var wtNumStats = GitDiffParser.ParseNumStat(wtNumStat.StandardOutput);
                var wtDiffs = GitDiffParser.ParseUnifiedDiffByFile(wtDiffUnified.StandardOutput);

                foreach (var uncommitted in uncommittedFiles)
                {
                    var existing = parsedFiles.FirstOrDefault(f => f.Path.Equals(uncommitted.Path, StringComparison.OrdinalIgnoreCase));
                    var fileToUpdate = existing ?? uncommitted;

                    fileToUpdate.IsUncommitted = true;

                    if (wtNumStats.TryGetValue(fileToUpdate.Path, out var stats))
                    {
                        fileToUpdate.LinesAdded = stats.Added;
                        fileToUpdate.LinesDeleted = stats.Deleted;
                    }
                    else if (fileToUpdate.Status == FileChangeType.Added)
                    {
                        var fullPath = Path.Combine(repoPath, fileToUpdate.Path);
                        if (File.Exists(fullPath))
                        {
                            var untracked = await BuildUntrackedDiffAsync(fullPath, fileToUpdate.Path, ct);
                            fileToUpdate.LinesAdded = untracked.LineCount;
                            fileToUpdate.LinesDeleted = 0;
                            if (string.IsNullOrEmpty(fileToUpdate.DiffPatch))
                            {
                                fileToUpdate.DiffPatch = untracked.Patch;
                                fileToUpdate.ChangedLineNumbers = untracked.ChangedLines;
                            }
                        }
                    }

                    if (wtDiffs.TryGetValue(fileToUpdate.Path, out var diffInfo))
                    {
                        fileToUpdate.DiffPatch = diffInfo.Patch;
                        fileToUpdate.ChangedLineNumbers = diffInfo.ChangedLines;
                    }
                    else if (fileToUpdate.Status == FileChangeType.Added && fileToUpdate.LinesAdded > 0 && fileToUpdate.ChangedLineNumbers.Count == 0)
                    {
                        fileToUpdate.ChangedLineNumbers = Enumerable.Range(1, fileToUpdate.LinesAdded).ToList();
                    }

                    if (existing == null)
                    {
                        parsedFiles.Add(uncommitted);
                    }
                }
            }
        }

        return parsedFiles.OrderBy(f => f.Path).ToList();
    }

    public async Task<string> GetFileDiffAsync(string repoPath, string filePath, string baseRef, string targetRef, bool isUncommitted, CancellationToken ct = default)
    {
        var normalizedPath = filePath.Replace('\\', '/');

        if (isUncommitted)
        {
            // If baseRef is provided (e.g. in branch comparison), diff against baseRef to show full changeset through to working tree
            if (!string.IsNullOrWhiteSpace(baseRef))
            {
                var fullDiff = await _gitRunner.RunAsync(repoPath, $"diff -U3 \"{baseRef}\" -- \"{normalizedPath}\"", ct);
                if (!string.IsNullOrWhiteSpace(fullDiff.StandardOutput))
                    return fullDiff.StandardOutput;
            }

            var diff = await _gitRunner.RunAsync(repoPath, $"diff -U3 HEAD -- \"{normalizedPath}\"", ct);
            if (!string.IsNullOrWhiteSpace(diff.StandardOutput))
                return diff.StandardOutput;

            // Untracked file: generate a synthetic diff
            var fullPath = Path.Combine(repoPath, filePath);
            if (File.Exists(fullPath))
            {
                var untracked = await BuildUntrackedDiffAsync(fullPath, normalizedPath, ct);
                return untracked.Patch;
            }
            return string.Empty;
        }

        var bRef = string.IsNullOrWhiteSpace(baseRef) ? "HEAD~1" : baseRef;
        var tRef = string.IsNullOrWhiteSpace(targetRef) ? "HEAD" : targetRef;

        var (resolvedBase, isMerged) = await ResolveComparisonBaseAsync(repoPath, bRef, tRef, ct);
        var result = await _gitRunner.RunAsync(repoPath, $"diff -U3 \"{resolvedBase}..{tRef}\" -- \"{normalizedPath}\"", ct);
        if (string.IsNullOrWhiteSpace(result.StandardOutput))
        {
            var fallback = await _gitRunner.RunAsync(repoPath, $"diff -U3 \"{bRef}...{tRef}\" -- \"{normalizedPath}\"", ct);
            return fallback.StandardOutput;
        }
        return result.StandardOutput;
    }

    private static async Task<(string Patch, int LineCount, List<int> ChangedLines)> BuildUntrackedDiffAsync(
        string fullPath,
        string filePath,
        CancellationToken ct)
    {
        try
        {
            var normalizedPath = filePath.Replace('\\', '/');
            var lines = await File.ReadAllLinesAsync(fullPath, ct);
            if (lines.Length == 0)
            {
                return (string.Empty, 0, new List<int>());
            }

            var patch = $"--- /dev/null\n+++ b/{normalizedPath}\n@@ -0,0 +1,{lines.Length} @@\n" +
                        string.Join("\n", lines.Select(l => "+" + l));
            return (patch, lines.Length, Enumerable.Range(1, lines.Length).ToList());
        }
        catch
        {
            return (string.Empty, 0, new List<int>());
        }
    }

    public async Task<string> GetFileContentAsync(string repoPath, string filePath, string gitRef, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(gitRef) || gitRef.Equals("WORKING", StringComparison.OrdinalIgnoreCase))
        {
            var fullPath = Path.Combine(repoPath, filePath);
            return File.Exists(fullPath) ? await File.ReadAllTextAsync(fullPath, ct) : string.Empty;
        }

        var result = await _gitRunner.RunAsync(repoPath, $"show \"{gitRef}:{filePath}\"", ct);
        return result.Success ? result.StandardOutput : string.Empty;
    }
}
