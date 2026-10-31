using System.Net;

namespace BranchLens.Api.Middleware;

public class SecurityTokenService
{
    public static string CurrentToken { get; set; } = Guid.NewGuid().ToString("N");
}

public class SecurityTokenMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<SecurityTokenMiddleware> _logger;

    public const string HeaderName = "X-BranchLens-Token";

    public SecurityTokenMiddleware(RequestDelegate next, ILogger<SecurityTokenMiddleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        // 1. Enforce Loopback connection
        var remoteIp = context.Connection.RemoteIpAddress;
        if (remoteIp != null && !IPAddress.IsLoopback(remoteIp))
        {
            _logger.LogWarning("Blocked non-loopback request from {RemoteIp}", remoteIp);
            context.Response.StatusCode = (int)HttpStatusCode.Forbidden;
            await context.Response.WriteAsync("Forbidden: BranchLens API only accepts loopback connections.");
            return;
        }

        // 2. Allow CORS pre-flight OPTIONS requests
        if (context.Request.Method.Equals("OPTIONS", StringComparison.OrdinalIgnoreCase))
        {
            await _next(context);
            return;
        }

        // 3. Allow swagger/openapi endpoints in development
        var path = context.Request.Path.Value ?? "";
        if (path.StartsWith("/swagger") || path.StartsWith("/openapi") || path == "/")
        {
            await _next(context);
            return;
        }

        // 4. Validate Security Token
        var token = context.Request.Headers[HeaderName].ToString();
        if (string.IsNullOrEmpty(token) || !string.Equals(token, SecurityTokenService.CurrentToken, StringComparison.Ordinal))
        {
            _logger.LogWarning("Unauthorized API request to {Path} missing or invalid security token", path);
            context.Response.StatusCode = (int)HttpStatusCode.Unauthorized;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync("{\"error\":\"Invalid or missing X-BranchLens-Token.\"}");
            return;
        }

        await _next(context);
    }
}
