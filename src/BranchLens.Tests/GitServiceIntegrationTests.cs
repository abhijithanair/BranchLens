using BranchLens.Domain.Enums;
using BranchLens.Infrastructure.Git;
using FluentAssertions;
using Xunit;

namespace BranchLens.Tests;

public class GitServiceIntegrationTests : IDisposable
{
    private readonly string _testRepoPath;
    private readonly GitCliRunner _gitRunner;
    private readonly GitService _gitService;

    public GitServiceIntegrationTests()
    {
        _testRepoPath = Path.Combine(Path.GetTempPath(), "BranchLens_TestRepo_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_testRepoPath);
        _gitRunner = new GitCliRunner();
        _gitService = new GitService(_gitRunner);
    }

    [Fact]
    public async Task GitService_ShouldDetectRepository_Branches_AndMergeBase()
    {
        // 1. Initialize Git Repo
        var initRes = await _gitRunner.RunAsync(_testRepoPath, "init -b main");
        initRes.Success.Should().BeTrue();

        await _gitRunner.RunAsync(_testRepoPath, "config user.name \"Test Runner\"");
        await _gitRunner.RunAsync(_testRepoPath, "config user.email \"test@branchlens.local\"");

        // 2. Commit initial file on main
        var initialFile = Path.Combine(_testRepoPath, "Program.cs");
        await File.WriteAllTextAsync(initialFile, "Console.WriteLine(\"Initial\");");
        await _gitRunner.RunAsync(_testRepoPath, "add .");
        await _gitRunner.RunAsync(_testRepoPath, "commit -m \"Initial commit on main\"");

        // 3. Verify repository detection & branch listing
        var isRepo = await _gitService.IsGitRepositoryAsync(_testRepoPath);
        isRepo.Should().BeTrue();

        var currentBranch = await _gitService.GetCurrentBranchAsync(_testRepoPath);
        currentBranch.Should().Be("main");

        // 4. Create a feature branch
        await _gitRunner.RunAsync(_testRepoPath, "checkout -b feature/auth");
        var featureFile = Path.Combine(_testRepoPath, "AuthService.cs");
        await File.WriteAllTextAsync(featureFile, "public class AuthService { public bool Login() => true; }");
        await _gitRunner.RunAsync(_testRepoPath, "add .");
        await _gitRunner.RunAsync(_testRepoPath, "commit -m \"Add AuthService\"");

        // 5. Test Merge-Base Branch Comparison
        var changedFiles = await _gitService.CompareBranchesAsync(
            _testRepoPath,
            "main",
            "feature/auth",
            ComparisonMode.BranchMergeBase
        );

        changedFiles.Should().HaveCount(1);
        changedFiles[0].Path.Should().Be("AuthService.cs");
        changedFiles[0].Status.Should().Be(FileChangeType.Added);
        changedFiles[0].LinesAdded.Should().BeGreaterThan(0);

        // 6. Test Uncommitted Working-Tree changes detection (including nested untracked directory)
        var uncommittedFile = Path.Combine(_testRepoPath, "ActiveAiWork.cs");
        await File.WriteAllTextAsync(uncommittedFile, "// AI coding agent in-flight edit");

        var nestedReactDir = Path.Combine(_testRepoPath, "frontend", "src");
        Directory.CreateDirectory(nestedReactDir);
        await File.WriteAllTextAsync(Path.Combine(nestedReactDir, "App.tsx"), "export function App() { return <div />; }");

        var status = await _gitService.GetWorkingTreeStatusAsync(_testRepoPath);
        status.IsClean.Should().BeFalse();
        status.UncommittedCount.Should().Be(2);

        var workingTreeFiles = await _gitService.CompareBranchesAsync(
            _testRepoPath,
            "main",
            "feature/auth",
            ComparisonMode.WorkingTree
        );

        workingTreeFiles.Should().Contain(f => f.Path == "ActiveAiWork.cs" && f.IsUncommitted);
        workingTreeFiles.Should().Contain(f => f.Path == "frontend/src/App.tsx" && f.IsUncommitted);

        var mergeBaseWithUncommitted = await _gitService.CompareBranchesAsync(
            _testRepoPath,
            "main",
            "feature/auth",
            ComparisonMode.BranchMergeBase
        );
        mergeBaseWithUncommitted.Should().Contain(f => f.Path == "frontend/src/App.tsx" && f.IsUncommitted);
    }

    public void Dispose()
    {
        try
        {
            if (Directory.Exists(_testRepoPath))
            {
                // Force delete including read-only .git directory
                foreach (var file in Directory.EnumerateFiles(_testRepoPath, "*", SearchOption.AllDirectories))
                {
                    File.SetAttributes(file, FileAttributes.Normal);
                }
                Directory.Delete(_testRepoPath, true);
            }
        }
        catch
        {
            // Ignore temp dir cleanup errors
        }
        GC.SuppressFinalize(this);
    }
}
