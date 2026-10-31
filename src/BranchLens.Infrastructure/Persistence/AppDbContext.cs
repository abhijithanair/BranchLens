using Microsoft.EntityFrameworkCore;

namespace BranchLens.Infrastructure.Persistence;

public class RecentRepositoryRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Path { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string CurrentBranch { get; set; } = string.Empty;
    public DateTime LastOpenedAt { get; set; } = DateTime.UtcNow;
}

public class UserSettingsRecord
{
    public string Key { get; set; } = string.Empty;
    public string Value { get; set; } = string.Empty;
}

public class AppDbContext : DbContext
{
    public DbSet<RecentRepositoryRecord> RecentRepositories => Set<RecentRepositoryRecord>();
    public DbSet<UserSettingsRecord> UserSettings => Set<UserSettingsRecord>();

    private readonly string _dbPath;

    public AppDbContext(string? dbPath = null)
    {
        if (!string.IsNullOrWhiteSpace(dbPath))
        {
            _dbPath = dbPath;
        }
        else
        {
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var folder = Path.Combine(appData, "BranchLens");
            Directory.CreateDirectory(folder);
            _dbPath = Path.Combine(folder, "branchlens.db");
        }
    }

    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
    {
        if (!optionsBuilder.IsConfigured)
        {
            optionsBuilder.UseSqlite($"Data Source={_dbPath}");
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<RecentRepositoryRecord>(b =>
        {
            b.HasKey(r => r.Id);
            b.HasIndex(r => r.Path).IsUnique();
        });

        modelBuilder.Entity<UserSettingsRecord>(b =>
        {
            b.HasKey(s => s.Key);
        });
    }
}
