using System.Text.Json.Serialization;
using BranchLens.Api.Middleware;
using BranchLens.Domain.Interfaces;
using BranchLens.Infrastructure.Git;
using BranchLens.Infrastructure.Persistence;

namespace BranchLens.Api;

public class Program
{
    public static void Main(string[] args)
    {
        var app = CreateApp(args);
        app.Run();
    }

    public static WebApplication CreateApp(string[]? args = null, int port = 0, string? securityToken = null)
    {
        var builder = WebApplication.CreateBuilder(args ?? Array.Empty<string>());

        if (!string.IsNullOrEmpty(securityToken))
        {
            SecurityTokenService.CurrentToken = securityToken;
        }

        // Configure Kestrel strictly on 127.0.0.1 (loopback) with ephemeral port if port is 0
        builder.WebHost.ConfigureKestrel(options =>
        {
            options.Listen(System.Net.IPAddress.Loopback, port);
        });

        builder.Services.AddControllers()
            .AddApplicationPart(typeof(Program).Assembly)
            .AddJsonOptions(options =>
            {
                options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
                options.JsonSerializerOptions.PropertyNameCaseInsensitive = true;
            });

        builder.Services.AddCors(options =>
        {
            options.AddPolicy("AllowLocalFrontend", policy =>
            {
                policy.WithOrigins(
                        "https://app.branchlens.local",
                        "http://localhost:4200",
                        "http://127.0.0.1:4200")
                      .AllowAnyMethod()
                      .AllowAnyHeader()
                      .AllowCredentials();
            });
        });

        // Register Core Services
        builder.Services.AddSingleton<IGitCliRunner, GitCliRunner>();
        builder.Services.AddScoped<IGitService, GitService>();
        builder.Services.AddDbContext<AppDbContext>();
        builder.Services.AddScoped<BranchLens.Domain.Interfaces.ICodeAnalysisService, BranchLens.Analysis.Dependency.UnifiedCodeAnalysisService>();
        builder.Services.AddScoped<BranchLens.Domain.Interfaces.ICoverageAnalysisService, BranchLens.Analysis.Coverage.CoverageAnalysisService>();
        builder.Services.AddScoped<IRepositoryService, RepositoryService>();

        var app = builder.Build();

        app.UseCors("AllowLocalFrontend");
        app.UseMiddleware<SecurityTokenMiddleware>();
        app.MapControllers();

        return app;
    }
}
