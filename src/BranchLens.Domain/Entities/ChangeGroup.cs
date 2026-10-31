namespace BranchLens.Domain.Entities;

public class ChangeGroup
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public double Confidence { get; set; } = 1.0;
    public bool IsUserDefined { get; set; }
    public List<string> FilePaths { get; set; } = new();
    public int SuggestedReviewOrder { get; set; }
}
