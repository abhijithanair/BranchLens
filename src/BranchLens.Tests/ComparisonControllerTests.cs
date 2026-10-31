using System.Text.Json;
using System.Text.Json.Serialization;
using BranchLens.Api.Controllers;
using BranchLens.Application.DTOs;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using BranchLens.Infrastructure.Git;
using BranchLens.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace BranchLens.Tests;

public class ComparisonControllerTests
{
    [Fact]
    public void CompareRequest_ShouldDeserializeFromStringEnumMode()
    {
        var json = """
        {
            "repositoryPath": "F:\\Projects\\BranchLensSampleApp",
            "baseRef": "main",
            "targetRef": "feature/ai-payment-pipeline",
            "mode": "BranchMergeBase"
        }
        """;

        var options = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };
        options.Converters.Add(new JsonStringEnumConverter());

        var req = JsonSerializer.Deserialize<CompareRequest>(json, options);

        req.Should().NotBeNull();
        req!.RepositoryPath.Should().Be(@"F:\Projects\BranchLensSampleApp");
        req.BaseRef.Should().Be("main");
        req.TargetRef.Should().Be("feature/ai-payment-pipeline");
        req.Mode.Should().Be(ComparisonMode.BranchMergeBase);
    }

    [Fact]
    public async Task Compare_WithSampleApp_ShouldReturnNodesEdgesAndFiles()
    {
        var sampleRepo = @"F:\Projects\BranchLensSampleApp";
        if (!Directory.Exists(sampleRepo))
        {
            // Skip if directory does not exist on this machine
            return;
        }

        var gitRunner = new GitCliRunner();
        var gitService = new GitService(gitRunner);
        var db = new AppDbContext();
        var repoService = new RepositoryService(gitService, db);
        var controller = new ComparisonController(repoService, gitService, NullLogger<ComparisonController>.Instance);

        var request = new CompareRequest(
            RepositoryPath: sampleRepo,
            BaseRef: "main",
            TargetRef: "feature/ai-payment-pipeline",
            Mode: ComparisonMode.BranchMergeBase
        );

        var result = await controller.Compare(request, CancellationToken.None);

        var okResult = result.Result as OkObjectResult;
        okResult.Should().NotBeNull();

        var comparison = okResult!.Value as BranchComparison;
        comparison.Should().NotBeNull();
        comparison!.ChangedFiles.Should().NotBeEmpty();
        comparison.GraphNodes.Should().NotBeEmpty();
        comparison.GraphEdges.Should().NotBeEmpty();
        comparison.GraphNodes.Should().Contain(n => n.Label.Contains("OrderService") || n.Label.Contains("PaymentsController"));
    }

    [Fact]
    public async Task GetDiff_ShouldReturnDiffQuickly()
    {
        var sampleRepo = @"F:\Projects\BranchLensSampleApp";
        if (!Directory.Exists(sampleRepo)) return;

        var gitRunner = new GitCliRunner();
        var gitService = new GitService(gitRunner);
        var db = new AppDbContext();
        var repoService = new RepositoryService(gitService, db);
        var controller = new ComparisonController(repoService, gitService, NullLogger<ComparisonController>.Instance);

        var sw = System.Diagnostics.Stopwatch.StartNew();
        var actionResult = await controller.GetDiff(
            sampleRepo,
            "src/Domain/Enums/PaymentStatus.cs",
            "main",
            "feature/ai-payment-pipeline",
            false,
            CancellationToken.None
        );
        sw.Stop();

        sw.ElapsedMilliseconds.Should().BeLessThan(3000);
        var okResult = actionResult as OkObjectResult;
        okResult.Should().NotBeNull();
    }
}
