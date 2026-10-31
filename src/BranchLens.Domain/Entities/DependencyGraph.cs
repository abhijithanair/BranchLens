using BranchLens.Domain.Enums;

namespace BranchLens.Domain.Entities;

public class DependencyNode
{
    public string Id { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public GraphNodeType NodeType { get; set; }
    public string? FilePath { get; set; }
    public string? ParentId { get; set; }
    public FileChangeType ChangeStatus { get; set; }
    public SourceSpan? Location { get; set; }
    public int LinesAdded { get; set; }
    public int LinesDeleted { get; set; }
    public string? GroupId { get; set; }
    public bool IsTest { get; set; }
    public int InDegree { get; set; }
    public int OutDegree { get; set; }
    public Dictionary<string, string> Metadata { get; set; } = new();
}

public class DependencyEdge
{
    public string Id { get; set; } = string.Empty;
    public string SourceId { get; set; } = string.Empty;
    public string TargetId { get; set; } = string.Empty;
    public RelationshipType RelationshipType { get; set; }
    public bool IsDeterministic { get; set; }
    public double? Confidence { get; set; }
    public SourceEvidence? Evidence { get; set; }
    public string? Description { get; set; }
    public bool IsBranchChange { get; set; } = true;
}
