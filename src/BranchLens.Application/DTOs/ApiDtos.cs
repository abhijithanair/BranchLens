using BranchLens.Domain.Enums;

namespace BranchLens.Application.DTOs;

public record OpenRepositoryRequest(string Path);

public record CompareRequest(
    string RepositoryPath,
    string BaseRef,
    string TargetRef,
    ComparisonMode Mode = ComparisonMode.BranchMergeBase,
    bool IncludeFullContext = false
);

public record FileDiffRequest(
    string RepositoryPath,
    string FilePath,
    string BaseRef,
    string TargetRef,
    bool IsUncommitted = false
);

public record FileContentRequest(
    string RepositoryPath,
    string FilePath,
    string GitRef
);
