using BranchLens.Application.DTOs;
using BranchLens.Domain.Entities;
using BranchLens.Domain.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace BranchLens.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class RepositoriesController : ControllerBase
{
    private readonly IRepositoryService _repositoryService;
    private readonly IGitService _gitService;
    private readonly ILogger<RepositoriesController> _logger;

    public RepositoriesController(IRepositoryService repositoryService, IGitService gitService, ILogger<RepositoriesController> logger)
    {
        _repositoryService = repositoryService;
        _gitService = gitService;
        _logger = logger;
    }

    [HttpPost("open")]
    public async Task<ActionResult<Repository>> Open([FromBody] OpenRepositoryRequest request, CancellationToken ct)
    {
        try
        {
            var repo = await _repositoryService.OpenRepositoryAsync(request.Path, ct);
            return Ok(repo);
        }
        catch (DirectoryNotFoundException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to open repository at {Path}", request.Path);
            return StatusCode(500, new { error = $"Failed to open repository: {ex.Message}" });
        }
    }

    [HttpGet("recent")]
    public async Task<ActionResult<IReadOnlyList<Repository>>> GetRecent(CancellationToken ct)
    {
        var recent = await _repositoryService.GetRecentRepositoriesAsync(ct);
        return Ok(recent);
    }

    [HttpGet("branches")]
    public async Task<ActionResult<IReadOnlyList<Branch>>> GetBranches([FromQuery] string path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path) || !await _gitService.IsGitRepositoryAsync(path, ct))
        {
            return BadRequest(new { error = "Invalid Git repository path." });
        }

        var branches = await _gitService.GetBranchesAsync(path, ct);
        return Ok(branches);
    }

    [HttpGet("status")]
    public async Task<ActionResult> GetStatus([FromQuery] string path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path) || !await _gitService.IsGitRepositoryAsync(path, ct))
        {
            return BadRequest(new { error = "Invalid Git repository path." });
        }

        var currentBranch = await _gitService.GetCurrentBranchAsync(path, ct);
        var (isClean, uncommittedCount) = await _gitService.GetWorkingTreeStatusAsync(path, ct);

        return Ok(new
        {
            currentBranch,
            isClean,
            uncommittedCount
        });
    }
}
