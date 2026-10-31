using BranchLens.Analysis.Coverage;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace BranchLens.Tests;

public class CoverageAnalysisServiceTests
{
    [Fact]
    public async Task AnalyzeCoverageAsync_ShouldIdentifyCoveredAndUncoveredCode()
    {
        var mockGit = new Mock<IGitService>();
        mockGit.Setup(g => g.GetFileDiffAsync(
            It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<bool>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync("""
            @@ -1,5 +1,8 @@
             using System;
            +public class NewPaymentMethod
            +{
            +    public void Execute() { }
            +}
            """);

        var service = new CoverageAnalysisService(mockGit.Object, NullLogger<CoverageAnalysisService>.Instance);

        var changedFiles = new List<ChangedFile>
        {
            new()
            {
                Path = "src/PaymentGateway.cs",
                Status = FileChangeType.Modified,
                LinesAdded = 10,
                LinesDeleted = 0,
                HasTests = true,
                Symbols = new List<CodeSymbol>
                {
                    new() { Name = "ProcessPayment", Kind = SymbolKind.Method, Span = new SourceSpan(1, 1, 5, 1) }
                }
            },
            new()
            {
                Path = "src/UntestedService.cs",
                Status = FileChangeType.Added,
                LinesAdded = 15,
                LinesDeleted = 0,
                HasTests = false,
                Symbols = new List<CodeSymbol>
                {
                    new() { Name = "UntestedMethod", Kind = SymbolKind.Method, Span = new SourceSpan(2, 1, 6, 1) }
                }
            },
            new()
            {
                Path = "tests/PaymentGatewayTests.cs",
                Status = FileChangeType.Modified,
                IsTestFile = true,
                LinesAdded = 20,
                LinesDeleted = 0
            }
        };

        var edges = new List<DependencyEdge>
        {
            new()
            {
                Id = "edge:test",
                SourceId = "tests/PaymentGatewayTests.cs",
                TargetId = "src/PaymentGateway.cs",
                RelationshipType = RelationshipType.TESTS
            }
        };

        var report = await service.AnalyzeCoverageAsync(
            "C:/dummy/repo",
            changedFiles,
            edges,
            "main",
            "feature"
        );

        report.Should().NotBeNull();
        report.FileReports.Should().HaveCount(2); // Only prod files

        var coveredFile = report.FileReports.First(f => f.FilePath == "src/PaymentGateway.cs");
        coveredFile.HasDirectTests.Should().BeTrue();
        coveredFile.CoveragePercentage.Should().Be(100.0);
        coveredFile.CoveredLinesCount.Should().BeGreaterThan(0);
        coveredFile.UncoveredLinesCount.Should().Be(0);

        var uncoveredFile = report.FileReports.First(f => f.FilePath == "src/UntestedService.cs");
        uncoveredFile.HasDirectTests.Should().BeFalse();
        uncoveredFile.CoveragePercentage.Should().Be(0.0);
        uncoveredFile.UncoveredLinesCount.Should().BeGreaterThan(0);
        uncoveredFile.UncoveredBlocks.Should().NotBeEmpty();
        uncoveredFile.UncoveredBlocks.First().SymbolName.Should().Be("UntestedMethod");
        uncoveredFile.UncoveredBlocks.First().Suggestion.Should().Contain("unit test");

        report.OverallCoveragePercentage.Should().BeGreaterThan(0).And.BeLessThan(100);
        report.FullyCoveredFilesCount.Should().Be(1);
        report.UncoveredFilesCount.Should().Be(1);
    }
}
