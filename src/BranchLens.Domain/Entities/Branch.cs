namespace BranchLens.Domain.Entities;

public class Branch
{
    public string Name { get; set; } = string.Empty;
    public string ShortName { get; set; } = string.Empty;
    public bool IsRemote { get; set; }
    public bool IsCurrent { get; set; }
    public string? Upstream { get; set; }
    public string? TipSha { get; set; }
}
