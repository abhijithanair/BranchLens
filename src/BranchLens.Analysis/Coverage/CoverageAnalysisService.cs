using System.Text.RegularExpressions;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using Microsoft.Extensions.Logging;

namespace BranchLens.Analysis.Coverage;

public class CoverageAnalysisService : ICoverageAnalysisService
{
    private readonly IGitService _gitService;
    private readonly ILogger<CoverageAnalysisService> _logger;

    public CoverageAnalysisService(IGitService gitService, ILogger<CoverageAnalysisService> logger)
    {
        _gitService = gitService;
        _logger = logger;
    }

    public async Task<BranchCoverageReport> AnalyzeCoverageAsync(
        string repoPath,
        IReadOnlyList<ChangedFile> changedFiles,
        IReadOnlyList<DependencyEdge> edges,
        string baseRef,
        string targetRef,
        CancellationToken ct = default)
    {
        var report = new BranchCoverageReport();
        var fileReports = new List<FileCoverageReport>();

        // Production files only (exclude test files themselves from denominator)
        var prodFiles = changedFiles.Where(f => !f.IsTestFile && f.Status != FileChangeType.Deleted).ToList();
        var testFiles = changedFiles.Where(f => f.IsTestFile).ToList();

        foreach (var file in prodFiles)
        {
            try
            {
                var fileReport = await AnalyzeFileCoverageAsync(repoPath, file, testFiles, edges, baseRef, targetRef, ct);
                file.Coverage = fileReport;
                fileReports.Add(fileReport);

                report.TotalCoveredLines += fileReport.CoveredLinesCount;
                report.TotalUncoveredLines += fileReport.UncoveredLinesCount;

                if (fileReport.CoveredLinesCount > 0 && fileReport.UncoveredLinesCount == 0)
                {
                    report.FullyCoveredFilesCount++;
                }
                else if (fileReport.CoveredLinesCount > 0 && fileReport.UncoveredLinesCount > 0)
                {
                    report.PartiallyCoveredFilesCount++;
                }
                else if (fileReport.UncoveredLinesCount > 0)
                {
                    report.UncoveredFilesCount++;
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to calculate coverage for {FilePath}", file.Path);
            }
        }

        report.FileReports = fileReports;
        report.TotalCoverableLines = report.TotalCoveredLines + report.TotalUncoveredLines;

        if (report.TotalCoverableLines > 0)
        {
            report.OverallCoveragePercentage = Math.Round((double)report.TotalCoveredLines / report.TotalCoverableLines * 100.0, 1);
        }
        else
        {
            report.OverallCoveragePercentage = prodFiles.All(f => f.HasTests) ? 100.0 : 0.0;
        }

        return report;
    }

    private async Task<FileCoverageReport> AnalyzeFileCoverageAsync(
        string repoPath,
        ChangedFile file,
        IReadOnlyList<ChangedFile> testFiles,
        IReadOnlyList<DependencyEdge> edges,
        string baseRef,
        string targetRef,
        CancellationToken ct)
    {
        var fileReport = new FileCoverageReport
        {
            FilePath = file.Path,
            LinesAdded = file.LinesAdded,
            LinesDeleted = file.LinesDeleted
        };

        // 1. Identify associated test file
        var testEdge = edges.FirstOrDefault(e =>
            (e.RelationshipType == RelationshipType.TESTS && string.Equals(e.TargetId, file.Path, StringComparison.OrdinalIgnoreCase)) ||
            (string.Equals(e.TargetId, file.Path, StringComparison.OrdinalIgnoreCase) && e.SourceId.Contains("Test", StringComparison.OrdinalIgnoreCase)));

        if (testEdge != null)
        {
            fileReport.HasDirectTests = true;
            fileReport.AssociatedTestFilePath = testEdge.SourceId;
        }
        else
        {
            var matchedTest = testFiles.FirstOrDefault(t =>
            {
                var testBase = Path.GetFileNameWithoutExtension(t.Path);
                var prodBase = Path.GetFileNameWithoutExtension(file.Path);
                return testBase.Contains(prodBase, StringComparison.OrdinalIgnoreCase);
            });

            if (matchedTest != null)
            {
                fileReport.HasDirectTests = true;
                fileReport.AssociatedTestFilePath = matchedTest.Path;
            }
        }

        // 2. Extract changed line numbers from diff patch
        var patch = file.DiffPatch;
        if (string.IsNullOrWhiteSpace(patch))
        {
            try
            {
                patch = await _gitService.GetFileDiffAsync(repoPath, file.Path, baseRef, targetRef, file.IsUncommitted, ct);
                file.DiffPatch = patch;
            }
            catch { }
        }

        var changedLines = ExtractChangedLines(patch);
        if (changedLines.Count == 0 && file.LinesAdded > 0)
        {
            // Fallback: 1..LinesAdded
            changedLines = Enumerable.Range(1, file.LinesAdded).ToList();
        }

        // 3. Determine covered vs uncovered lines
        if (fileReport.HasDirectTests)
        {
            // File is verified by automated test suite
            fileReport.CoveredLineNumbers = new List<int>(changedLines);
            fileReport.CoveredLinesCount = changedLines.Count;
            fileReport.UncoveredLinesCount = 0;
            fileReport.CoveragePercentage = 100.0;
        }
        else
        {
            // File has NO automated test fixture
            fileReport.UncoveredLineNumbers = new List<int>(changedLines);
            fileReport.UncoveredLinesCount = changedLines.Count;
            fileReport.CoveredLinesCount = 0;
            fileReport.CoveragePercentage = 0.0;

            // Generate UncoveredBlocks from symbols
            var symbols = file.Symbols ?? new List<CodeSymbol>();
            var fileName = Path.GetFileName(file.Path);
            var ext = Path.GetExtension(file.Path);
            var baseName = Path.GetFileNameWithoutExtension(file.Path);
            var suggestedTestName = ext.ToLowerInvariant() is ".ts" or ".tsx" or ".js" or ".jsx"
                ? $"{baseName}.test{ext}"
                : $"{baseName}Tests{ext}";

            if (symbols.Count > 0)
            {
                foreach (var sym in symbols.Where(s => s.Kind == SymbolKind.Method || s.Kind == SymbolKind.Constructor || s.Kind == SymbolKind.Class))
                {
                    var startLine = sym.Span?.StartLine ?? 1;
                    var endLine = sym.Span?.EndLine ?? (startLine + 10);

                    // If symbol overlaps with changed lines
                    var overlaps = changedLines.Any(line => line >= startLine && line <= Math.Max(startLine, endLine));
                    if (overlaps || sym.Kind == SymbolKind.Class)
                    {
                        fileReport.UncoveredBlocks.Add(new UncoveredBlock
                        {
                            SymbolName = sym.Name,
                            Kind = sym.Kind.ToString(),
                            StartLine = startLine,
                            EndLine = Math.Max(startLine, endLine),
                            CodeSnippet = sym.Signature ?? sym.Name,
                            Suggestion = $"Create unit test in {suggestedTestName} validating {sym.Name}"
                        });
                    }
                }
            }

            if (fileReport.UncoveredBlocks.Count == 0 && changedLines.Count > 0)
            {
                fileReport.UncoveredBlocks.Add(new UncoveredBlock
                {
                    SymbolName = fileName,
                    Kind = "File",
                    StartLine = changedLines.First(),
                    EndLine = changedLines.Last(),
                    CodeSnippet = $"// {fileName} (Lines {changedLines.First()}-{changedLines.Last()})",
                    Suggestion = $"Add automated test coverage suite: {suggestedTestName}"
                });
            }
        }

        return fileReport;
    }

    private static List<int> ExtractChangedLines(string? patch)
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
}
