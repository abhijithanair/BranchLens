using System.Diagnostics;
using System.Text;

namespace BranchLens.Infrastructure.Git;

public interface IGitCliRunner
{
    Task<GitExecutionResult> RunAsync(string workingDirectory, string arguments, CancellationToken ct = default);
}

public record GitExecutionResult(int ExitCode, string StandardOutput, string StandardError, bool Success)
{
    public static GitExecutionResult Failed(string error) => new(-1, string.Empty, error, false);
}

public class GitCliRunner : IGitCliRunner
{
    private const int DefaultTimeoutMs = 30_000;

    public async Task<GitExecutionResult> RunAsync(string workingDirectory, string arguments, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(workingDirectory) || !Directory.Exists(workingDirectory))
        {
            return GitExecutionResult.Failed($"Directory does not exist: {workingDirectory}");
        }

        var startInfo = new ProcessStartInfo
        {
            FileName = "git",
            Arguments = arguments,
            WorkingDirectory = workingDirectory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        // Ensure Git doesn't prompt for credentials or open terminal pagers
        startInfo.EnvironmentVariables["GIT_TERMINAL_PROMPT"] = "0";
        startInfo.EnvironmentVariables["GIT_PAGER"] = "cat";

        using var process = new Process { StartInfo = startInfo };

        try
        {
            process.Start();

            var stdoutTask = process.StandardOutput.ReadToEndAsync(ct);
            var stderrTask = process.StandardError.ReadToEndAsync(ct);

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(DefaultTimeoutMs);

            await process.WaitForExitAsync(timeoutCts.Token);

            var stdout = await stdoutTask;
            var stderr = await stderrTask;

            return new GitExecutionResult(process.ExitCode, stdout.TrimEnd(), stderr.TrimEnd(), process.ExitCode == 0);
        }
        catch (OperationCanceledException)
        {
            try
            {
                if (!process.HasExited)
                    process.Kill(true);
            }
            catch { /* Ignore process kill errors on cleanup */ }

            return GitExecutionResult.Failed("Git command timed out or was cancelled.");
        }
        catch (Exception ex)
        {
            return GitExecutionResult.Failed($"Failed to execute git: {ex.Message}");
        }
    }
}
