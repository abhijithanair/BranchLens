using BranchLens.Application.DTOs;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Enums;
using BranchLens.Domain.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace BranchLens.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ComparisonController : ControllerBase
{
    private readonly IRepositoryService _repositoryService;
    private readonly IGitService _gitService;
    private readonly ILogger<ComparisonController> _logger;

    public ComparisonController(IRepositoryService repositoryService, IGitService gitService, ILogger<ComparisonController> logger)
    {
        _repositoryService = repositoryService;
        _gitService = gitService;
        _logger = logger;
    }

    [HttpPost]
    public async Task<ActionResult<BranchComparison>> Compare([FromBody] CompareRequest request, CancellationToken ct)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(request.RepositoryPath) || !await _gitService.IsGitRepositoryAsync(request.RepositoryPath, ct))
            {
                return BadRequest(new { error = "Invalid Git repository path." });
            }

            var comparison = await _repositoryService.CompareAsync(request.RepositoryPath, request.BaseRef, request.TargetRef, request.Mode, request.IncludeFullContext, ct);
            return Ok(comparison);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error comparing branches for {Repo}", request.RepositoryPath);
            return StatusCode(500, new { error = $"Comparison failed: {ex.Message}" });
        }
    }

    [HttpGet("quick-files")]
    public async Task<ActionResult<IReadOnlyList<ChangedFile>>> GetQuickFiles(
        [FromQuery] string repoPath,
        [FromQuery] string baseRef,
        [FromQuery] string targetRef,
        [FromQuery] ComparisonMode mode,
        CancellationToken ct)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(repoPath) || !await _gitService.IsGitRepositoryAsync(repoPath, ct))
            {
                return BadRequest(new { error = "Invalid Git repository path." });
            }

            var normalizedPath = Path.GetFullPath(repoPath).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            var files = await _gitService.CompareBranchesAsync(normalizedPath, baseRef, targetRef, mode, ct);
            return Ok(files);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting quick files for {Repo}", repoPath);
            return StatusCode(500, new { error = ex.Message });
        }
    }

    [HttpGet("diff")]
    public async Task<ActionResult> GetDiff(
        [FromQuery] string repoPath,
        [FromQuery] string filePath,
        [FromQuery] string baseRef,
        [FromQuery] string targetRef,
        [FromQuery] bool isUncommitted,
        CancellationToken ct)
    {
        try
        {
            var diff = await _gitService.GetFileDiffAsync(repoPath, filePath, baseRef, targetRef, isUncommitted, ct);
            return Ok(new { diff });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting diff for {File}", filePath);
            return StatusCode(500, new { error = $"Failed to get diff: {ex.Message}" });
        }
    }

    [HttpGet("content")]
    public async Task<ActionResult> GetContent(
        [FromQuery] string repoPath,
        [FromQuery] string filePath,
        [FromQuery] string gitRef,
        CancellationToken ct)
    {
        try
        {
            var content = await _gitService.GetFileContentAsync(repoPath, filePath, gitRef, ct);
            return Ok(new { content });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting content for {File} at ref {Ref}", filePath, gitRef);
            return StatusCode(500, new { error = $"Failed to get content: {ex.Message}" });
        }
    }
}
