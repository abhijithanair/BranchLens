using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace BranchLens.Infrastructure.Persistence;

public class RepositoryService : IRepositoryService
{
    private readonly IGitService _gitService;
    private readonly AppDbContext _dbContext;
    private readonly ICodeAnalysisService? _codeAnalysisService;
    private readonly ICoverageAnalysisService? _coverageAnalysisService;

    public RepositoryService(
        IGitService gitService, 
        AppDbContext dbContext, 
        ICodeAnalysisService? codeAnalysisService = null,
        ICoverageAnalysisService? coverageAnalysisService = null)
    {
        _gitService = gitService;
        _dbContext = dbContext;
        _codeAnalysisService = codeAnalysisService;
        _coverageAnalysisService = coverageAnalysisService;
        _dbContext.Database.EnsureCreated();
    }

    public async Task<Repository> OpenRepositoryAsync(string path, CancellationToken ct = default)
    {
        var normalizedPath = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        if (!await _gitService.IsGitRepositoryAsync(normalizedPath, ct))
        {
            throw new DirectoryNotFoundException($"The specified directory is not a valid Git repository: {path}");
        }

        var name = Path.GetFileName(normalizedPath);
        if (string.IsNullOrEmpty(name))
            name = normalizedPath;

        var currentBranch = await _gitService.GetCurrentBranchAsync(normalizedPath, ct);
        var branches = await _gitService.GetBranchesAsync(normalizedPath, ct);
        var (isClean, uncommittedCount) = await _gitService.GetWorkingTreeStatusAsync(normalizedPath, ct);

        // Update recent repositories in DB
        var existing = await _dbContext.RecentRepositories
            .FirstOrDefaultAsync(r => r.Path == normalizedPath, ct);

        if (existing != null)
        {
            existing.LastOpenedAt = DateTime.UtcNow;
            existing.CurrentBranch = currentBranch;
            existing.Name = name;
        }
        else
        {
            _dbContext.RecentRepositories.Add(new RecentRepositoryRecord
            {
                Path = normalizedPath,
                Name = name,
                CurrentBranch = currentBranch,
                LastOpenedAt = DateTime.UtcNow
            });
        }

        await _dbContext.SaveChangesAsync(ct);

        return new Repository
        {
            Name = name,
            Path = normalizedPath,
            CurrentBranch = currentBranch,
            IsClean = isClean,
            UncommittedChangesCount = uncommittedCount,
            LastOpenedAt = DateTime.UtcNow,
            Branches = branches.ToList()
        };
    }

    public async Task<IReadOnlyList<Repository>> GetRecentRepositoriesAsync(CancellationToken ct = default)
    {
        var records = await _dbContext.RecentRepositories
            .OrderByDescending(r => r.LastOpenedAt)
            .Take(15)
            .ToListAsync(ct);

        var list = new List<Repository>();
        foreach (var rec in records)
        {
            if (Directory.Exists(rec.Path))
            {
                list.Add(new Repository
                {
                    Id = rec.Id,
                    Name = rec.Name,
                    Path = rec.Path,
                    CurrentBranch = rec.CurrentBranch,
                    LastOpenedAt = rec.LastOpenedAt
                });
            }
        }

        return list;
    }

    public async Task<BranchComparison> CompareAsync(string repoPath, string baseRef, string targetRef, ComparisonMode mode, bool includeFullContext = false, CancellationToken ct = default)
    {
        var normalizedPath = Path.GetFullPath(repoPath).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

        var changedFiles = (await _gitService.CompareBranchesAsync(normalizedPath, baseRef, targetRef, mode, ct)).ToList();

        string? mergeBase = null;
        var (ahead, behind) = (0, 0);
        var commits = new List<CommitInfo>();

        var isMergedBranch = false;
        string? forkPointRef = null;

        if (mode == ComparisonMode.BranchMergeBase)
        {
            var (resolvedBase, isMerged) = await _gitService.ResolveComparisonBaseAsync(normalizedPath, baseRef, targetRef, ct);
            mergeBase = resolvedBase;
            isMergedBranch = isMerged;
            if (isMerged && !string.IsNullOrWhiteSpace(resolvedBase))
            {
                forkPointRef = resolvedBase.Length > 8 ? resolvedBase.Substring(0, 8) : resolvedBase;
            }
            (ahead, behind) = await _gitService.GetAheadBehindAsync(normalizedPath, baseRef, targetRef, ct);
            commits = (await _gitService.GetCommitsAsync(normalizedPath, mergeBase ?? baseRef, targetRef, 50, ct)).ToList();
        }
        else if (mode == ComparisonMode.CommitRange)
        {
            commits = (await _gitService.GetCommitsAsync(normalizedPath, baseRef, targetRef, 50, ct)).ToList();
        }
        else if (mode == ComparisonMode.WorkingTree)
        {
            commits = (await _gitService.GetCommitsAsync(normalizedPath, string.Empty, "HEAD", 10, ct)).ToList();
        }

        var totalAdded = changedFiles.Sum(f => f.LinesAdded);
        var totalDeleted = changedFiles.Sum(f => f.LinesDeleted);
        var uncommittedCount = changedFiles.Count(f => f.IsUncommitted);

        // Build Graph Nodes & Edges
        var nodes = new List<DependencyNode>();
        var edges = new List<DependencyEdge>();
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var file in changedFiles)
        {
            var dir = Path.GetDirectoryName(file.Path)?.Replace('\\', '/');
            string? parentId = null;

            if (!string.IsNullOrEmpty(dir))
            {
                parentId = $"folder:{dir}";
                folders.Add(dir);
            }

            nodes.Add(new DependencyNode
            {
                Id = file.Path,
                Label = Path.GetFileName(file.Path),
                NodeType = file.IsTestFile ? GraphNodeType.Test : GraphNodeType.File,
                FilePath = file.Path,
                ParentId = parentId,
                ChangeStatus = file.Status,
                LinesAdded = file.LinesAdded,
                LinesDeleted = file.LinesDeleted,
                IsTest = file.IsTestFile,
                Metadata = new Dictionary<string, string>
                {
                    ["Extension"] = file.FileExtension,
                    ["IsUncommitted"] = file.IsUncommitted.ToString()
                }
            });
        }

        // Add Folder Nodes (compound containers)
        foreach (var folder in folders)
        {
            EnsureFolderHierarchy(nodes, folder);
        }

        // Generate deterministic Test relationships (e.g. MyServiceTests.cs -> MyService.cs)
        var nonTestFiles = changedFiles.Where(f => !f.IsTestFile).ToList();
        var testFiles = changedFiles.Where(f => f.IsTestFile).ToList();

        foreach (var test in testFiles)
        {
            string normalizedTest;
            var fullFileName = Path.GetFileName(test.Path);
            if (fullFileName.EndsWith(".spec.ts", StringComparison.OrdinalIgnoreCase) ||
                fullFileName.EndsWith(".spec.js", StringComparison.OrdinalIgnoreCase))
            {
                normalizedTest = fullFileName.Substring(0, fullFileName.Length - 8);
            }
            else if (fullFileName.EndsWith(".test.ts", StringComparison.OrdinalIgnoreCase) ||
                     fullFileName.EndsWith(".test.js", StringComparison.OrdinalIgnoreCase))
            {
                normalizedTest = fullFileName.Substring(0, fullFileName.Length - 8);
            }
            else
            {
                var testFileName = Path.GetFileNameWithoutExtension(test.Path);
                normalizedTest = System.Text.RegularExpressions.Regex.Replace(
                    testFileName,
                    @"[\._]?(Tests|Test|Specs|Spec)$",
                    "",
                    System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            }

            var target = nonTestFiles.FirstOrDefault(f =>
            {
                var nameWithoutExt = Path.GetFileNameWithoutExtension(f.Path);
                return nameWithoutExt.Equals(normalizedTest, StringComparison.OrdinalIgnoreCase);
            });

            if (target != null)
            {
                test.HasTests = true;
                target.HasTests = true;

                edges.Add(new DependencyEdge
                {
                    Id = $"edge:test:{test.Path}->{target.Path}",
                    SourceId = test.Path,
                    TargetId = target.Path,
                    RelationshipType = RelationshipType.TESTS,
                    IsDeterministic = true,
                    Confidence = 1.0,
                    Description = $"{test.Path} tests {target.Path}",
                    Evidence = new SourceEvidence(test.Path, 1, null, "Matching test and target naming convention")
                });
            }
        }

        // Run Roslyn & TypeScript deterministic syntax analysis if available
        var endpoints = new List<ApiEndpointInfo>();
        if (_codeAnalysisService != null)
        {
            try
            {
                var analysis = await _codeAnalysisService.AnalyzeFilesAsync(normalizedPath, changedFiles, baseRef, targetRef, includeFullContext, ct);
                if (analysis.Endpoints != null && analysis.Endpoints.Count > 0)
                {
                    endpoints.AddRange(analysis.Endpoints);
                }

                foreach (var edge in analysis.DiscoveredEdges)
                {
                    if (!edges.Any(e => e.SourceId == edge.SourceId && e.TargetId == edge.TargetId && e.RelationshipType == edge.RelationshipType))
                    {
                        edges.Add(edge);
                    }

                    // If target file was an unchanged file in the repo, only add it to nodes if full context was requested
                    if (includeFullContext && nodes.All(n => n.Id != edge.TargetId))
                    {
                        var targetDir = Path.GetDirectoryName(edge.TargetId)?.Replace('\\', '/');
                        EnsureFolderHierarchy(nodes, targetDir);
                        nodes.Add(new DependencyNode
                        {
                            Id = edge.TargetId,
                            Label = Path.GetFileName(edge.TargetId),
                            NodeType = GraphNodeType.File,
                            FilePath = edge.TargetId,
                            ParentId = !string.IsNullOrEmpty(targetDir) ? $"folder:{targetDir}" : null,
                            ChangeStatus = FileChangeType.Unchanged
                        });
                    }
                }

                // Ensure all endpoint downstream target files and their folders exist in nodes (when includeFullContext is true)
                if (includeFullContext)
                {
                    foreach (var ep in endpoints)
                    {
                        foreach (var step in ep.DownstreamCalls)
                        {
                            if (!string.IsNullOrEmpty(step.TargetFilePath) && nodes.All(n => n.Id != step.TargetFilePath))
                            {
                                var targetDir = Path.GetDirectoryName(step.TargetFilePath)?.Replace('\\', '/');
                                EnsureFolderHierarchy(nodes, targetDir);
                                nodes.Add(new DependencyNode
                                {
                                    Id = step.TargetFilePath,
                                    Label = Path.GetFileName(step.TargetFilePath),
                                    NodeType = GraphNodeType.File,
                                    FilePath = step.TargetFilePath,
                                    ParentId = !string.IsNullOrEmpty(targetDir) ? $"folder:{targetDir}" : null,
                                    ChangeStatus = FileChangeType.Unchanged
                                });
                            }
                        }
                    }
                }
            }
            catch
            {
                // Graceful fallback to structural file/test analysis
            }
        }

        // Evaluate IsBranchChange for all edges
        var changedFilesMap = changedFiles.ToDictionary(f => f.Path, StringComparer.OrdinalIgnoreCase);

        foreach (var edge in edges)
        {
            changedFilesMap.TryGetValue(edge.SourceId, out var sourceFile);
            changedFilesMap.TryGetValue(edge.TargetId, out var targetFile);

            if (edge.RelationshipType == RelationshipType.TESTS)
            {
                // Test edge is a branch change if test file or target was added, or test file added lines
                edge.IsBranchChange = sourceFile?.Status == FileChangeType.Added || 
                                     targetFile?.Status == FileChangeType.Added || 
                                     (sourceFile != null && sourceFile.LinesAdded > 0);
                continue;
            }

            // 1. If Source or Target is an Added file, this connection was definitely introduced in this branch!
            if (sourceFile?.Status == FileChangeType.Added || targetFile?.Status == FileChangeType.Added)
            {
                edge.IsBranchChange = true;
                continue;
            }

            // 2. If Source file is Modified:
            if (sourceFile != null && sourceFile.Status == FileChangeType.Modified)
            {
                var lineNum = edge.Evidence?.LineNumber ?? 0;
                if (lineNum > 0 && sourceFile.ChangedLineNumbers != null && sourceFile.ChangedLineNumbers.Count > 0)
                {
                    // The relationship statement was touched in this branch:
                    edge.IsBranchChange = sourceFile.ChangedLineNumbers.Any(l => Math.Abs(l - lineNum) <= 2);
                }
                else
                {
                    // Connection was not on modified lines: it is a pre-existing connection!
                    edge.IsBranchChange = false;
                }
            }
            else
            {
                edge.IsBranchChange = false;
            }
        }

        // Calculate node in/out degree
        foreach (var node in nodes)
        {
            node.InDegree = edges.Count(e => e.TargetId == node.Id);
            node.OutDegree = edges.Count(e => e.SourceId == node.Id);
        }

        // Calculate test coverage report
        BranchCoverageReport? coverageReport = null;
        if (_coverageAnalysisService != null)
        {
            try
            {
                coverageReport = await _coverageAnalysisService.AnalyzeCoverageAsync(
                    normalizedPath,
                    changedFiles,
                    edges,
                    baseRef,
                    targetRef,
                    ct);
            }
            catch
            {
                // Graceful fallback
            }
        }

        return new BranchComparison
        {
            RepositoryPath = normalizedPath,
            Mode = mode,
            BaseRef = baseRef,
            TargetRef = targetRef,
            MergeBaseSha = mergeBase,
            IsMergedBranch = isMergedBranch,
            ForkPointRef = forkPointRef,
            HasFullContext = includeFullContext,
            AheadCount = ahead,
            BehindCount = behind,
            TotalLinesAdded = totalAdded,
            TotalLinesDeleted = totalDeleted,
            TotalFilesChanged = changedFiles.Count,
            UncommittedFilesCount = uncommittedCount,
            ChangedFiles = changedFiles,
            Commits = commits,
            GraphNodes = nodes,
            GraphEdges = edges,
            Endpoints = endpoints,
            CoverageReport = coverageReport,
            AnalyzedAt = DateTime.UtcNow
        };
    }

    private static void EnsureFolderHierarchy(List<DependencyNode> nodes, string? dir)
    {
        if (string.IsNullOrEmpty(dir)) return;
        var parts = dir.Split('/');
        var currentPath = "";
        for (int i = 0; i < parts.Length; i++)
        {
            var parent = string.IsNullOrEmpty(currentPath) ? null : $"folder:{currentPath}";
            currentPath = string.IsNullOrEmpty(currentPath) ? parts[i] : $"{currentPath}/{parts[i]}";
            var folderId = $"folder:{currentPath}";

            if (nodes.All(n => n.Id != folderId))
            {
                nodes.Add(new DependencyNode
                {
                    Id = folderId,
                    Label = parts[i],
                    NodeType = GraphNodeType.Folder,
                    ParentId = parent,
                    ChangeStatus = FileChangeType.Unchanged
                });
            }
        }
    }
}
