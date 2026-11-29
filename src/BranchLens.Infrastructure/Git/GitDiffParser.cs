using System.Text.RegularExpressions;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;

namespace BranchLens.Infrastructure.Git;

public static class GitDiffParser
{
    private static readonly Regex NumStatRegex = new(@"^(\d+|-)\t(\d+|-)\t(.+)$", RegexOptions.Compiled);
    private static readonly Regex NameStatusRegex = new(@"^([AMDRCU\?])\s+(.+)$", RegexOptions.Compiled);
    private static readonly Regex RenameRegex = new(@"^R\d*\s+(.+)\t(.+)$", RegexOptions.Compiled);

    public static Dictionary<string, (int Added, int Deleted)> ParseNumStat(string output)
    {
        var result = new Dictionary<string, (int Added, int Deleted)>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(output)) return result;

        var lines = output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var line in lines)
        {
            var match = NumStatRegex.Match(line.Trim());
            if (match.Success)
            {
                var addedStr = match.Groups[1].Value;
                var deletedStr = match.Groups[2].Value;
                var path = match.Groups[3].Value.Trim();

                int added = int.TryParse(addedStr, out var a) ? a : 0;
                int deleted = int.TryParse(deletedStr, out var d) ? d : 0;

                // Handle Git rename paths in numstat format like: path/{old => new}/file
                path = NormalizeGitRenamePath(path);
                result[path] = (added, deleted);
            }
        }

        return result;
    }

    public static List<ChangedFile> ParseNameStatus(string output, Dictionary<string, (int Added, int Deleted)> numStats, bool isUncommitted = false)
    {
        var files = new List<ChangedFile>();
        if (string.IsNullOrWhiteSpace(output)) return files;

        var lines = output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in lines)
        {
            var line = rawLine.Trim();
            if (string.IsNullOrWhiteSpace(line)) continue;

            // Handle rename: R100\toldPath\tnewPath
            var renameMatch = RenameRegex.Match(line);
            if (renameMatch.Success)
            {
                var oldPath = renameMatch.Groups[1].Value.Trim();
                var newPath = renameMatch.Groups[2].Value.Trim();

                numStats.TryGetValue(newPath, out var stats);

                files.Add(new ChangedFile
                {
                    Path = newPath,
                    OldPath = oldPath,
                    Status = FileChangeType.Renamed,
                    LinesAdded = stats.Added,
                    LinesDeleted = stats.Deleted,
                    IsTestFile = IsTestPath(newPath),
                    IsUncommitted = isUncommitted,
                    FileExtension = Path.GetExtension(newPath).ToLowerInvariant()
                });
                continue;
            }

            var parts = line.Split('\t', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2)
            {
                // Try splitting by space
                var spaceParts = line.Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
                if (spaceParts.Length == 2)
                    parts = spaceParts;
                else
                    continue;
            }

            var statusChar = parts[0].Trim().ToUpperInvariant();
            var path = parts[1].Trim();

            var status = statusChar switch
            {
                var s when s.StartsWith('A') => FileChangeType.Added,
                var s when s.StartsWith('M') => FileChangeType.Modified,
                var s when s.StartsWith('D') => FileChangeType.Deleted,
                var s when s.StartsWith('R') => FileChangeType.Renamed,
                "?" or "??" => FileChangeType.Added,
                _ => FileChangeType.Modified
            };

            numStats.TryGetValue(path, out var fileStats);

            files.Add(new ChangedFile
            {
                Path = path,
                Status = status,
                LinesAdded = fileStats.Added,
                LinesDeleted = fileStats.Deleted,
                IsTestFile = IsTestPath(path),
                IsUncommitted = isUncommitted,
                FileExtension = Path.GetExtension(path).ToLowerInvariant()
            });
        }

        return files;
    }

    public static List<ChangedFile> ParsePorcelainStatus(string output)
    {
        var files = new List<ChangedFile>();
        if (string.IsNullOrWhiteSpace(output)) return files;

        var lines = output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in lines)
        {
            if (string.IsNullOrWhiteSpace(rawLine) || rawLine.Length < 3) continue;

            char indexStatus = ' ';
            char workTreeStatus = ' ';
            string path;

            if (rawLine.Length >= 3 && rawLine[2] == ' ')
            {
                indexStatus = rawLine[0];
                workTreeStatus = rawLine[1];
                path = rawLine[3..].Trim();
            }
            else
            {
                var match = Regex.Match(rawLine, @"^([ MADRCU\?]{1,2})\s+(.+)$");
                if (match.Success)
                {
                    var statusPart = match.Groups[1].Value;
                    indexStatus = statusPart.Length > 0 ? statusPart[0] : ' ';
                    workTreeStatus = statusPart.Length > 1 ? statusPart[1] : (statusPart.Length == 1 ? statusPart[0] : ' ');
                    path = match.Groups[2].Value.Trim();
                }
                else
                {
                    continue;
                }
            }

            path = path.Trim('"').Replace('\\', '/');

            // Handle rename in porcelain status: "R  old -> new"
            string? oldPath = null;
            if (path.Contains(" -> "))
            {
                var renameParts = path.Split(" -> ");
                oldPath = renameParts[0].Trim().Trim('"').Replace('\\', '/');
                path = renameParts[1].Trim().Trim('"').Replace('\\', '/');
            }

            if (string.IsNullOrWhiteSpace(path) || path.EndsWith('/')) continue;

            var status = FileChangeType.Modified;
            if (indexStatus == 'A' || workTreeStatus == 'A' || (indexStatus == '?' && workTreeStatus == '?'))
                status = FileChangeType.Added;
            else if (indexStatus == 'D' || workTreeStatus == 'D')
                status = FileChangeType.Deleted;
            else if (indexStatus == 'R' || workTreeStatus == 'R')
                status = FileChangeType.Renamed;

            files.Add(new ChangedFile
            {
                Path = path,
                OldPath = oldPath,
                Status = status,
                IsTestFile = IsTestPath(path),
                IsUncommitted = true,
                FileExtension = Path.GetExtension(path).ToLowerInvariant()
            });
        }

        return files;
    }

    private static bool IsTestPath(string path)
    {
        var lower = path.ToLowerInvariant();
        return lower.Contains("test") || lower.Contains("spec") || lower.Contains("tests");
    }

    public static List<int> ExtractChangedLineNumbersFromPatch(string patch)
    {
        var lineNumbers = new List<int>();
        if (string.IsNullOrWhiteSpace(patch)) return lineNumbers;

        var lines = patch.Split(new[] { '\r', '\n' }, StringSplitOptions.None);
        int currentNewLine = 0;
        bool inHunk = false;

        foreach (var line in lines)
        {
            if (line.StartsWith("@@"))
            {
                var match = Regex.Match(line, @"\+(\d+)");
                if (match.Success && int.TryParse(match.Groups[1].Value, out var start))
                {
                    currentNewLine = start;
                    inHunk = true;
                }
                continue;
            }

            if (!inHunk) continue;

            if (line.StartsWith("+") && !line.StartsWith("+++"))
            {
                lineNumbers.Add(currentNewLine);
                currentNewLine++;
            }
            else if (line.StartsWith("-") && !line.StartsWith("---"))
            {
                // Deletion line
            }
            else
            {
                currentNewLine++;
            }
        }

        return lineNumbers;
    }

    public static Dictionary<string, (string Patch, List<int> ChangedLines)> ParseUnifiedDiffByFile(string output)
    {
        var result = new Dictionary<string, (string Patch, List<int> ChangedLines)>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(output)) return result;

        var fileChunks = Regex.Split(output, @"(?=^diff --git )", RegexOptions.Multiline);
        foreach (var chunk in fileChunks)
        {
            if (string.IsNullOrWhiteSpace(chunk)) continue;

            // Extract target file path after b/
            var match = Regex.Match(chunk, @"^\s*diff --git\s+a/.+?\s+b/(.+?)$", RegexOptions.Multiline);
            if (!match.Success) continue;

            var rawPath = match.Groups[1].Value.Trim().Trim('"').Replace('\\', '/');
            var changedLines = ExtractChangedLineNumbersFromPatch(chunk);
            result[rawPath] = (chunk, changedLines);
        }

        return result;
    }

    private static string NormalizeGitRenamePath(string path)
    {
        if (!path.Contains(" => ")) return path;

        // Handles pattern: prefix/{old => new}/suffix or {old => new}/suffix or prefix/{old => new}
        var match = Regex.Match(path, @"^(.*)\{(.*)\s*=>\s*(.*)\}(.*)$");
        if (match.Success)
        {
            var prefix = match.Groups[1].Value;
            var newPart = match.Groups[3].Value;
            var suffix = match.Groups[4].Value;
            return (prefix + newPart + suffix).Replace("//", "/");
        }

        var directParts = path.Split(" => ");
        return directParts.Length == 2 ? directParts[1].Trim() : path;
    }
}
