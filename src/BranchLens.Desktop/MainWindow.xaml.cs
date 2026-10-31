using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using BranchLens.Api;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace BranchLens.Desktop;

public partial class MainWindow : Window
{
    private ApiServerHost? _apiHost;

    public MainWindow()
    {
        InitializeComponent();
        Loaded += MainWindow_Loaded;
        Closing += MainWindow_Closing;
    }

    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            // 1. Find a free ephemeral port for Kestrel loopback server
            var port = GetFreePort();
            BranchLensSession.ApiPort = port;
            BranchLensSession.SecurityToken = Guid.NewGuid().ToString("N");

            // 2. Start Kestrel via ApiServerHost
            _apiHost = new ApiServerHost();
            await _apiHost.StartAsync(port, BranchLensSession.SecurityToken);

            // 3. Initialize WebView2
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var userDataFolder = Path.Combine(localAppData, "BranchLens", "WebView2Cache");
            Directory.CreateDirectory(userDataFolder);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
            await WebViewControl.EnsureCoreWebView2Async(env);

            WebViewControl.CoreWebView2.Settings.IsStatusBarEnabled = false;
            WebViewControl.CoreWebView2.Settings.AreDevToolsEnabled = true;

            // 4. Resolve frontend assets directory
            var appDir = AppDomain.CurrentDomain.BaseDirectory;
            var candidates = new[]
            {
                Path.GetFullPath(Path.Combine(appDir, "../../../../../frontend/branchlens-ui/dist/branchlens-ui/browser")),
                Path.GetFullPath(Path.Combine(appDir, "../../../../frontend/branchlens-ui/dist/branchlens-ui/browser")),
                Path.GetFullPath(Path.Combine(appDir, "dist/browser")),
                Path.GetFullPath(Path.Combine(appDir, "wwwroot"))
            };

            var distPath = candidates.FirstOrDefault(Directory.Exists) ?? candidates[0];

            if (Directory.Exists(distPath))
            {
                WebViewControl.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "app.branchlens.local",
                    distPath,
                    CoreWebView2HostResourceAccessKind.Allow);
            }

            // 5. Inject config script so Angular immediately knows API URL and Security Token
            var initScript = $@"
                window.__BRANCHLENS__ = {{
                    apiBaseUrl: '{BranchLensSession.ApiBaseUrl}',
                    securityToken: '{BranchLensSession.SecurityToken}',
                    platform: 'desktop'
                }};
            ";
            await WebViewControl.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(initScript);

            // 6. Handle Native Window Messages from Angular
            WebViewControl.CoreWebView2.WebMessageReceived += CoreWebView2_WebMessageReceived;

            // 7. Check if Angular dev server is running on localhost:4200 (for live HMR development)
            var devServerAvailable = await IsServerAvailableAsync("http://localhost:4200");
            if (devServerAvailable)
            {
                WebViewControl.CoreWebView2.Navigate("http://localhost:4200");
            }
            else
            {
                WebViewControl.CoreWebView2.Navigate("https://app.branchlens.local/index.html");
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Failed to initialize BranchLens shell: {ex.Message}", "BranchLens Initialization Error", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void CoreWebView2_WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            var rawJson = e.WebMessageAsJson;
            using var doc = JsonDocument.Parse(rawJson);
            var root = doc.RootElement;

            if (!root.TryGetProperty("action", out var actionProp)) return;
            var action = actionProp.GetString();

            Dispatcher.Invoke(() =>
            {
                switch (action)
                {
                    case "minimize":
                        WindowState = WindowState.Minimized;
                        break;

                    case "maximize":
                        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                        break;

                    case "close":
                        Close();
                        break;

                    case "drag":
                        if (Mouse.LeftButton == MouseButtonState.Pressed)
                        {
                            DragMove();
                        }
                        break;

                    case "openFolderDialog":
                        var dialog = new OpenFolderDialog
                        {
                            Title = "Select Git Repository Directory"
                        };

                        if (dialog.ShowDialog() == true)
                        {
                            var response = new
                            {
                                type = "folderSelected",
                                path = dialog.FolderName
                            };
                            WebViewControl.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(response));
                        }
                        break;
                }
            });
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Error processing WebMessage: {ex.Message}");
        }
    }

    private static int GetFreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static async Task<bool> IsServerAvailableAsync(string url)
    {
        try
        {
            using var client = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromMilliseconds(500) };
            var response = await client.GetAsync(url);
            return response.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    private async void MainWindow_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (_apiHost != null)
        {
            await _apiHost.DisposeAsync();
            _apiHost = null;
        }
    }
}
