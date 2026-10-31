namespace BranchLens.Desktop;

public static class BranchLensSession
{
    public static string SecurityToken { get; set; } = Guid.NewGuid().ToString("N");
    public static int ApiPort { get; set; } = 5173;
    public static string ApiBaseUrl => $"http://127.0.0.1:{ApiPort}";
}
