using BranchLens.Domain.Entities;

namespace BranchLens.Domain.Interfaces;

public record AnalysisResult(
    List<DependencyEdge> DiscoveredEdges,
    List<DependencyNode> SymbolNodes,
    Dictionary<string, List<CodeSymbol>> FileSymbols,
    List<ApiEndpointInfo>? Endpoints = null
);

public interface ICodeAnalysisService
{
    Task<AnalysisResult> AnalyzeFilesAsync(
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        string baseRef,
        string targetRef,
        bool includeFullContext = false,
        CancellationToken ct = default);
}
