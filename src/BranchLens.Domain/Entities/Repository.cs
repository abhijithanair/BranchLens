namespace BranchLens.Domain.Entities;

public class Repository
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public string CurrentBranch { get; set; } = string.Empty;
    public bool IsClean { get; set; } = true;
    public int UncommittedChangesCount { get; set; }
    public DateTime LastOpenedAt { get; set; } = DateTime.UtcNow;
    public List<Branch> Branches { get; set; } = new();
}
