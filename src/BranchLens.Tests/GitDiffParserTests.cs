using BranchLens.Domain.Enums;
using BranchLens.Infrastructure.Git;
using FluentAssertions;
using Xunit;

namespace BranchLens.Tests;

public class GitDiffParserTests
{
    [Fact]
    public void ParseNumStat_ShouldExtractLinesAddedAndDeleted()
    {
        // Arrange
        var output = "45\t12\tsrc/Services/AuthService.cs\r\n" +
                     "18\t0\tsrc/Models/UserDto.cs\r\n" +
                     "-\t-\tassets/logo.png\r\n";

        // Act
        var result = GitDiffParser.ParseNumStat(output);

        // Assert
        result.Should().HaveCount(3);
        result["src/Services/AuthService.cs"].Should().Be((45, 12));
        result["src/Models/UserDto.cs"].Should().Be((18, 0));
        result["assets/logo.png"].Should().Be((0, 0));
    }

    [Fact]
    public void ParseNameStatus_ShouldCorrectlyMapStatuses()
    {
        // Arrange
        var output = "M\tsrc/Controllers/AuthController.cs\r\n" +
                     "A\tsrc/Interfaces/IAuthService.cs\r\n" +
                     "D\tsrc/OldLegacyService.cs\r\n" +
                     "R100\tsrc/OldConfig.cs\tsrc/NewConfig.cs\r\n";

        var numStats = new Dictionary<string, (int Added, int Deleted)>
        {
            ["src/Controllers/AuthController.cs"] = (30, 5),
            ["src/Interfaces/IAuthService.cs"] = (25, 0),
            ["src/OldLegacyService.cs"] = (0, 100),
            ["src/NewConfig.cs"] = (5, 2)
        };

        // Act
        var files = GitDiffParser.ParseNameStatus(output, numStats);

        // Assert
        files.Should().HaveCount(4);

        var modified = files.First(f => f.Path == "src/Controllers/AuthController.cs");
        modified.Status.Should().Be(FileChangeType.Modified);
        modified.LinesAdded.Should().Be(30);
        modified.LinesDeleted.Should().Be(5);
        modified.IsTestFile.Should().BeFalse();

        var added = files.First(f => f.Path == "src/Interfaces/IAuthService.cs");
        added.Status.Should().Be(FileChangeType.Added);
        added.LinesAdded.Should().Be(25);

        var deleted = files.First(f => f.Path == "src/OldLegacyService.cs");
        deleted.Status.Should().Be(FileChangeType.Deleted);

        var renamed = files.First(f => f.Path == "src/NewConfig.cs");
        renamed.Status.Should().Be(FileChangeType.Renamed);
        renamed.OldPath.Should().Be("src/OldConfig.cs");
    }

    [Fact]
    public void ParsePorcelainStatus_ShouldDetectUncommittedChanges()
    {
        // Arrange
        var output = " M src/ActiveEdit.cs\r\n" +
                     "?? src/NewUntrackedFile.cs\r\n" +
                     " D src/DeletedLocal.cs\r\n";

        // Act
        var files = GitDiffParser.ParsePorcelainStatus(output);

        // Assert
        files.Should().HaveCount(3);
        files.Should().AllSatisfy(f => f.IsUncommitted.Should().BeTrue());

        files.First(f => f.Path == "src/ActiveEdit.cs").Status.Should().Be(FileChangeType.Modified);
        files.First(f => f.Path == "src/NewUntrackedFile.cs").Status.Should().Be(FileChangeType.Added);
        files.First(f => f.Path == "src/DeletedLocal.cs").Status.Should().Be(FileChangeType.Deleted);
    }

    [Fact]
    public void ParseNameStatus_ShouldFlagTestFilesCorrectly()
    {
        // Arrange
        var output = "A\ttests/AuthServiceTests.cs\r\n" +
                     "M\tsrc/client/auth.spec.ts\r\n" +
                     "M\tsrc/NormalFile.cs\r\n";

        // Act
        var files = GitDiffParser.ParseNameStatus(output, new());

        // Assert
        files.First(f => f.Path.Contains("AuthServiceTests")).IsTestFile.Should().BeTrue();
        files.First(f => f.Path.Contains("auth.spec.ts")).IsTestFile.Should().BeTrue();
        files.First(f => f.Path.Contains("NormalFile")).IsTestFile.Should().BeFalse();
    }

    [Fact]
    public void ParseUnifiedDiffByFile_ShouldExtractChangedLinesPerFile()
    {
        // Arrange
        var diff = "diff --git a/src/OrderService.cs b/src/OrderService.cs\n" +
                   "index 111..222 100644\n" +
                   "--- a/src/OrderService.cs\n" +
                   "+++ b/src/OrderService.cs\n" +
                   "@@ -10,0 +15,2 @@\n" +
                   "+var x = 1;\n" +
                   "+var y = 2;\n" +
                   "diff --git a/src/PaymentService.cs b/src/PaymentService.cs\n" +
                   "index 333..444 100644\n" +
                   "--- a/src/PaymentService.cs\n" +
                   "+++ b/src/PaymentService.cs\n" +
                   "@@ -40,0 +45,1 @@\n" +
                   "+var z = 3;\n";

        // Act
        var result = GitDiffParser.ParseUnifiedDiffByFile(diff);

        // Assert
        result.Should().HaveCount(2);
        result.Should().ContainKey("src/OrderService.cs");
        result["src/OrderService.cs"].ChangedLines.Should().BeEquivalentTo(new[] { 15, 16 });

        result.Should().ContainKey("src/PaymentService.cs");
        result["src/PaymentService.cs"].ChangedLines.Should().BeEquivalentTo(new[] { 45 });
    }
}
