namespace BranchLens.Domain.Entities;

public class ApiCallStep
{
    public string TargetTypeName { get; set; } = string.Empty;
    public string? TargetFilePath { get; set; }
    public string MemberName { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string CodeSnippet { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public int StepOrder { get; set; }
    public string StepRole { get; set; } = "Service"; // Controller, Service, Repository, Gateway, Entity
}

public class ApiEndpointInfo
{
    public string Id { get; set; } = string.Empty;
    public string ControllerName { get; set; } = string.Empty;
    public string ControllerFilePath { get; set; } = string.Empty;
    public string ActionName { get; set; } = string.Empty;
    public string HttpVerb { get; set; } = "GET";
    public string RouteTemplate { get; set; } = string.Empty;
    public int LineNumber { get; set; }
    public string? CodeSnippet { get; set; }
    public List<ApiCallStep> DownstreamCalls { get; set; } = new();
}
