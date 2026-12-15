using BranchLens.Analysis.Dependency;
using BranchLens.Analysis.Roslyn;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Infrastructure.Git;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace BranchLens.Tests;

public class RoslynAnalyzerTests
{
    [Fact]
    public void CSharpSyntaxTreeAnalyzer_ShouldExtractTypesAndMembers()
    {
        var code = """
        namespace SampleApp.Services;

        public interface IPaymentService
        {
            Task<bool> ProcessPaymentAsync(decimal amount);
        }

        public class PaymentService : IPaymentService
        {
            private readonly ILogger _logger;

            public PaymentService(ILogger logger)
            {
                _logger = logger;
            }

            public async Task<bool> ProcessPaymentAsync(decimal amount)
            {
                return true;
            }
        }
        """;

        var analyzer = new CSharpSyntaxTreeAnalyzer();
        var result = analyzer.Parse("src/Services/PaymentService.cs", code);

        result.Types.Should().HaveCount(2);

        var iface = result.Types.First(t => t.Name == "IPaymentService");
        iface.Kind.Should().Be(SymbolKind.Interface);
        iface.Members.Should().Contain(m => m.Name == "ProcessPaymentAsync");

        var impl = result.Types.First(t => t.Name == "PaymentService");
        impl.Kind.Should().Be(SymbolKind.Class);
        impl.BaseAndInterfaceTypes.Should().Contain("IPaymentService");
        impl.ReferencedTypeNames.Should().Contain("ILogger");
    }

    [Fact]
    public async Task UnifiedCodeAnalysisService_ShouldDiscoverImplementsAndDependsOnEdges()
    {
        var sampleRepo = @"F:\Projects\BranchLensSampleApp";
        if (!Directory.Exists(sampleRepo)) return;

        var gitRunner = new GitCliRunner();
        var gitService = new GitService(gitRunner);
        var analysisService = new UnifiedCodeAnalysisService(gitService, NullLogger<UnifiedCodeAnalysisService>.Instance);

        var changedFiles = await gitService.CompareBranchesAsync(
            sampleRepo,
            "main",
            "feature/ai-payment-pipeline",
            ComparisonMode.BranchMergeBase
        );

        var result = await analysisService.AnalyzeFilesAsync(
            sampleRepo,
            changedFiles,
            "main",
            "feature/ai-payment-pipeline"
        );

        result.DiscoveredEdges.Should().NotBeEmpty();

        // Check for IMPLEMENTS edge: StripePaymentGateway -> IPaymentGateway
        var implementsEdge = result.DiscoveredEdges.FirstOrDefault(e =>
            e.RelationshipType == RelationshipType.IMPLEMENTS &&
            e.IsDeterministic &&
            e.Evidence != null);

        implementsEdge.Should().NotBeNull();
        implementsEdge!.Evidence!.Reason.Should().NotBeNullOrWhiteSpace();
        implementsEdge.Evidence.CodeSnippet.Should().NotBeNullOrWhiteSpace();
        implementsEdge.Evidence.LineNumber.Should().BeGreaterThan(0);

        // Check for DEPENDS_ON edge: PaymentProcessingService -> IPaymentGateway
        var dependsEdge = result.DiscoveredEdges.FirstOrDefault(e =>
            e.RelationshipType == RelationshipType.DEPENDS_ON &&
            e.IsDeterministic &&
            e.Evidence != null);

        dependsEdge.Should().NotBeNull();
        dependsEdge!.Evidence!.Reason.Should().NotBeNullOrWhiteSpace();
        dependsEdge.Evidence.CodeSnippet.Should().NotBeNullOrWhiteSpace();

        // Check edges for OrderService (only changed files are resolved in branch analysis)
        var orderServiceEdges = result.DiscoveredEdges.Where(e => e.SourceId.Contains("OrderService.cs")).ToList();
        var targetFiles = orderServiceEdges.Select(e => e.TargetId).ToList();
        targetFiles.Should().Contain(t => t.Contains("IPaymentProcessingService.cs"));
    }

    [Fact]
    public void CSharpSyntaxTreeAnalyzer_ShouldExtractGenericMethodArgumentsAndStaticMemberAccesses()
    {
        var code = """
        namespace SampleApp.Infrastructure;

        public static class RefitClientExtension
        {
            public static void ConfigureServices(IServiceCollection services)
            {
                services.AddRefitClient<IPartsInventoryServiceApi>(ServiceUrlKeys.PartsInventoryBaseUrl);
            }
        }
        """;

        var analyzer = new CSharpSyntaxTreeAnalyzer();
        var result = analyzer.Parse("src/Infrastructure/RefitClientExtension.cs", code);

        result.Types.Should().HaveCount(1);
        var type = result.Types.First();
        type.ReferencedTypeNames.Should().Contain("IPartsInventoryServiceApi");
        type.ReferencedTypeNames.Should().Contain("ServiceUrlKeys");
        type.Evidences.Should().Contain(e => e.TargetTypeName == "IPartsInventoryServiceApi");
        type.Evidences.Should().Contain(e => e.TargetTypeName == "ServiceUrlKeys");
    }

    [Fact]
    public void CSharpSyntaxTreeAnalyzer_ShouldExtractControllerEndpointsAndDownstreamCalls()
    {
        var code = """
        namespace SampleApp.Api.Controllers;

        public class PaymentsController
        {
            private readonly IPaymentService _paymentService;

            public PaymentsController(IPaymentService paymentService)
            {
                _paymentService = paymentService;
            }

            public async Task<bool> SubmitPayment(PaymentRequest request)
            {
                return await _paymentService.ProcessOrderPaymentAsync(request);
            }
        }
        """;

        var analyzer = new CSharpSyntaxTreeAnalyzer();
        var result = analyzer.Parse("src/Api/Controllers/PaymentsController.cs", code);

        result.Endpoints.Should().NotBeEmpty();
        var endpoint = result.Endpoints.First(e => e.ActionName == "SubmitPayment");
        endpoint.HttpVerb.Should().Be("POST");
        endpoint.RouteTemplate.Should().Contain("payments");
        endpoint.DownstreamCalls.Should().NotBeEmpty();

        var call = endpoint.DownstreamCalls.First();
        call.TargetTypeName.Should().Be("IPaymentService");
        call.MemberName.Should().Be("ProcessOrderPaymentAsync");
        call.LineNumber.Should().BeGreaterThan(0);
        call.CodeSnippet.Should().Contain("_paymentService.ProcessOrderPaymentAsync");
    }
}
