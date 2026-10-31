namespace BranchLens.Api;

public class ApiServerHost : IAsyncDisposable
{
    private WebApplication? _app;
    private Task? _runTask;
    private readonly CancellationTokenSource _cts = new();

    public int Port { get; private set; }
    public string SecurityToken { get; private set; } = string.Empty;
    public string BaseUrl => $"http://127.0.0.1:{Port}";

    public async Task StartAsync(int port, string securityToken)
    {
        Port = port;
        SecurityToken = securityToken;
        _app = Program.CreateApp(Array.Empty<string>(), port, securityToken);
        _runTask = _app.RunAsync(_cts.Token);
        // Small delay to ensure Kestrel is listening
        await Task.Delay(100);
    }

    public async Task StopAsync()
    {
        try
        {
            _cts.Cancel();
            if (_app != null)
            {
                await _app.StopAsync();
            }
        }
        catch
        {
            // Ignore during shutdown
        }
    }

    public async ValueTask DisposeAsync()
    {
        await StopAsync();
        if (_app != null)
        {
            await _app.DisposeAsync();
            _app = null;
        }
        _cts.Dispose();
        GC.SuppressFinalize(this);
    }
}
