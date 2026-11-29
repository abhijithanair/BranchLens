using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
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
        StateChanged += MainWindow_StateChanged;
    }

    private void MainWindow_StateChanged(object? sender, EventArgs e)
    {
        // When maximized, WindowChrome extends beyond monitor work area by 8px.
        // Padding inward by 8px completely prevents taskbar and bottom status bar cutoff.
        RootGrid.Margin = WindowState == WindowState.Maximized 
            ? new Thickness(8) 
            : new Thickness(0);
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
                        var helper = new WindowInteropHelper(this);
                        ReleaseCapture();
                        SendMessage(helper.Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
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

                    case "openFile":
                        if (root.TryGetProperty("repoPath", out var repoProp) &&
                            root.TryGetProperty("filePath", out var fileProp))
                        {
                            var rawRepo = repoProp.GetString();
                            var rawFile = fileProp.GetString();
                            int? lineNumber = root.TryGetProperty("lineNumber", out var lineProp) && lineProp.TryGetInt32(out var ln) && ln > 0
                                ? ln
                                : null;

                            if (!string.IsNullOrWhiteSpace(rawRepo) && !string.IsNullOrWhiteSpace(rawFile))
                            {
                                var repoRoot = Path.GetFullPath(rawRepo).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                                var relPath = rawFile.Replace('/', Path.DirectorySeparatorChar);
                                var targetPath = Path.GetFullPath(Path.Combine(repoRoot, relPath));
                                var prefix = repoRoot + Path.DirectorySeparatorChar;

                                if (targetPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) && File.Exists(targetPath))
                                {
                                    OpenInVsCode(targetPath, lineNumber);
                                }
                            }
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

    private static void OpenInVsCode(string targetPath, int? lineNumber)
    {
        var gotoTarget = lineNumber.HasValue && lineNumber.Value > 0
            ? $"{targetPath}:{lineNumber.Value}"
            : targetPath;

        var candidates = new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft VS Code", "Code.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Microsoft VS Code", "Code.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft VS Code", "Code.exe")
        };

        var vsCodeExe = candidates.FirstOrDefault(File.Exists);
        if (!string.IsNullOrEmpty(vsCodeExe))
        {
            var psi = new System.Diagnostics.ProcessStartInfo
            {
                FileName = vsCodeExe,
                UseShellExecute = false
            };
            psi.ArgumentList.Add("--goto");
            psi.ArgumentList.Add(gotoTarget);
            System.Diagnostics.Process.Start(psi);
            return;
        }

        // Fallback to `code` CLI in PATH
        var fallbackPsi = new System.Diagnostics.ProcessStartInfo
        {
            FileName = "cmd.exe",
            UseShellExecute = false,
            CreateNoWindow = true
        };
        fallbackPsi.ArgumentList.Add("/c");
        fallbackPsi.ArgumentList.Add("code");
        fallbackPsi.ArgumentList.Add("--goto");
        fallbackPsi.ArgumentList.Add(gotoTarget);
        System.Diagnostics.Process.Start(fallbackPsi);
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

    #region Win32 Maximized Window Work Area Clamping (Prevents bottom cutoff)

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        if (PresentationSource.FromVisual(this) is HwndSource hwndSource)
        {
            hwndSource.AddHook(HwndHook);
        }
    }

    private IntPtr HwndHook(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        const int WM_GETMINMAXINFO = 0x0024;
        if (msg == WM_GETMINMAXINFO)
        {
            WmGetMinMaxInfo(hwnd, lParam);
            handled = true;
        }
        return IntPtr.Zero;
    }

    private static void WmGetMinMaxInfo(IntPtr hwnd, IntPtr lParam)
    {
        var mmi = Marshal.PtrToStructure<MINMAXINFO>(lParam);
        const int MONITOR_DEFAULTTONEAREST = 0x00000002;
        var monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if (monitor != IntPtr.Zero)
        {
            var monitorInfo = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            if (GetMonitorInfo(monitor, ref monitorInfo))
            {
                var rcWork = monitorInfo.rcWork;
                var rcMonitor = monitorInfo.rcMonitor;
                mmi.ptMaxPosition.X = Math.Abs(rcWork.Left - rcMonitor.Left);
                mmi.ptMaxPosition.Y = Math.Abs(rcWork.Top - rcMonitor.Top);
                mmi.ptMaxSize.X = Math.Abs(rcWork.Right - rcWork.Left);
                mmi.ptMaxSize.Y = Math.Abs(rcWork.Bottom - rcWork.Top);
            }
        }
        Marshal.StructureToPtr(mmi, lParam, true);
    }

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll")]
    private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

    [DllImport("user32.dll")]
    public static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

    private const int WM_NCLBUTTONDOWN = 0xA1;
    private const int HTCAPTION = 0x2;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MINMAXINFO
    {
        public POINT ptReserved;
        public POINT ptMaxSize;
        public POINT ptMaxPosition;
        public POINT ptMinTrackSize;
        public POINT ptMaxTrackSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MONITORINFO
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
    }

    #endregion
}
