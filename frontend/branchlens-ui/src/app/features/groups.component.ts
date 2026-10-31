import { Component, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';
import { ChangedFile } from '../core/models/models';

interface LayerGroup {
  id: string;
  name: string;
  badgeColor: string;
  icon: string;
  description: string;
  files: ChangedFile[];
}

@Component({
  selector: 'app-groups',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full p-6 bg-[var(--bg-canvas)] overflow-y-auto">
      <div class="max-w-6xl mx-auto space-y-6">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-1">
              Architectural Change Clustering
            </div>
            <h2 class="text-xl font-bold text-[var(--text-primary)]">
              Change Groups
            </h2>
            <p class="text-xs text-[var(--text-secondary)] mt-1">
              Changed files automatically organized by architectural boundaries, layer roles, and functional domains.
            </p>
          </div>
          @if (activeGroupsCount() > 0) {
            <span class="text-xs text-[var(--text-muted)] font-mono px-3 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {{ activeGroupsCount() }} active groups
            </span>
          }
        </div>

        @if (state.currentComparison(); as comp) {
          
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            @for (layer of layers(); track layer.name) {
              @if (layer.files.length > 0) {
                <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 flex flex-col justify-between hover:border-[var(--border-focus)] transition-all">
                  <div class="space-y-2">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center space-x-2">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" [style.backgroundColor]="layer.badgeColor"></span>
                        <span class="font-semibold text-xs text-[var(--text-primary)]">{{ layer.name }}</span>
                      </div>
                      <span class="text-[10px] text-[var(--text-muted)] font-mono px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                        {{ layer.files.length }} files
                      </span>
                    </div>
                    <p class="text-[11px] text-[var(--text-muted)] leading-relaxed">
                      {{ layer.description }}
                    </p>
                  </div>

                  <div class="space-y-1.5 max-h-56 overflow-y-auto pt-2">
                    @for (file of layer.files; track file.path) {
                      <button 
                        (click)="inspectFile(file)"
                        title="Open in Change Explorer"
                        class="w-full text-left px-2.5 py-1.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-indigo-400 transition-colors flex items-center justify-between group cursor-pointer">
                        <span class="truncate pr-2">{{ getFileName(file.path) }}</span>
                        <div class="flex items-center space-x-1.5 shrink-0">
                          @if (file.linesAdded > 0) {
                            <span class="text-[9px] text-emerald-400 font-mono">+{{ file.linesAdded }}</span>
                          }
                          @if (file.linesDeleted > 0) {
                            <span class="text-[9px] text-rose-400 font-mono">-{{ file.linesDeleted }}</span>
                          }
                          <span class="text-[10px] font-semibold ml-1 px-1 rounded"
                            [class.text-emerald-400]="file.status === 'Added'"
                            [class.bg-emerald-500/10]="file.status === 'Added'"
                            [class.text-amber-400]="file.status === 'Modified'"
                            [class.bg-amber-500/10]="file.status === 'Modified'"
                            [class.text-rose-400]="file.status === 'Deleted'"
                            [class.bg-rose-500/10]="file.status === 'Deleted'">
                            {{ file.status[0] }}
                          </span>
                        </div>
                      </button>
                    }
                  </div>
                </div>
              }
            }
          </div>

        } @else {
          <div class="text-xs text-[var(--text-muted)] text-center p-12">
            Open a repository and run a comparison to view architectural change groups.
          </div>
        }
      </div>
    </div>
  `
})
export class GroupsComponent {
  public layers = computed<LayerGroup[]>(() => {
    const comp = this.state.currentComparison();
    if (!comp) return [];

    const files = comp.changedFiles;

    const testFiles: ChangedFile[] = [];
    const docFiles: ChangedFile[] = [];
    const configFiles: ChangedFile[] = [];
    const frontendFiles: ChangedFile[] = [];
    const apiFiles: ChangedFile[] = [];
    const contractsFiles: ChangedFile[] = [];
    const dataFiles: ChangedFile[] = [];
    const integrationFiles: ChangedFile[] = [];
    const domainFiles: ChangedFile[] = [];
    const businessFiles: ChangedFile[] = [];
    const otherFiles: ChangedFile[] = [];

    for (const f of files) {
      const p = f.path.toLowerCase().replace(/\\/g, '/');
      const filename = p.split('/').pop() || '';
      const ext = filename.includes('.') ? filename.split('.').pop() || '' : '';

      // 1. Automated Tests
      if (
        f.isTestFile || 
        p.includes('/test/') || 
        p.includes('/tests/') || 
        p.includes('.test.') || 
        p.includes('.tests.') || 
        p.includes('.spec.') || 
        filename.endsWith('tests.cs') || 
        filename.endsWith('test.cs')
      ) {
        testFiles.push(f);
        continue;
      }

      // 2. Documentation
      if (ext === 'md' || ext === 'txt' || ext === 'pdf' || p.includes('/docs/') || p.includes('/doc/')) {
        docFiles.push(f);
        continue;
      }

      // 3. Configuration & DevOps
      if (
        filename.startsWith('appsettings') ||
        filename.startsWith('launchsettings') ||
        filename.startsWith('.env') ||
        filename === 'dockerfile' ||
        filename === 'package.json' ||
        filename === 'angular.json' ||
        filename.startsWith('tsconfig') ||
        filename === 'nx.json' ||
        ext === 'yaml' ||
        ext === 'yml' ||
        ext === 'csproj' ||
        ext === 'props' ||
        ext === 'targets' ||
        ext === 'config' ||
        p.includes('/.github/') ||
        p.includes('/scripts/') ||
        p.includes('/ci/') ||
        p.includes('/docker/')
      ) {
        configFiles.push(f);
        continue;
      }

      // 4. API, Routes & Endpoints
      if (
        filename.endsWith('controller.cs') ||
        filename.endsWith('endpoint.cs') ||
        filename.endsWith('hub.cs') ||
        filename.endsWith('middleware.cs') ||
        filename.endsWith('.routes.ts') ||
        filename.includes('-routing.module.ts') ||
        filename.endsWith('.guard.ts') ||
        p.includes('/controllers/') ||
        p.includes('/endpoints/') ||
        p.includes('/api/') ||
        p.includes('.api/') ||
        p.includes('/routes/') ||
        p.includes('/routing/') ||
        p.includes('/guards/') ||
        p.includes('/hubs/')
      ) {
        apiFiles.push(f);
        continue;
      }

      // 5. Contracts, Models & DTOs
      if (
        filename.endsWith('dto.cs') ||
        filename.endsWith('contract.cs') ||
        filename.endsWith('request.cs') ||
        filename.endsWith('response.cs') ||
        filename.endsWith('viewmodel.cs') ||
        filename.endsWith('.dto.ts') ||
        filename.endsWith('.model.ts') ||
        filename.endsWith('.interface.ts') ||
        p.includes('/dtos/') ||
        p.includes('/contracts/') ||
        p.includes('/interfaces/') ||
        p.includes('/models/') ||
        (filename.startsWith('i') && filename.length > 2 && filename[1] === filename[1].toUpperCase() && filename.endsWith('.cs'))
      ) {
        contractsFiles.push(f);
        continue;
      }

      // 6. External Integrations, Interceptors & Clients
      if (
        filename.endsWith('client.cs') ||
        filename.endsWith('consumer.cs') ||
        filename.endsWith('worker.cs') ||
        filename.endsWith('job.cs') ||
        filename.endsWith('.interceptor.ts') ||
        p.includes('refit') ||
        p.includes('/clients/') ||
        p.includes('/integrations/') ||
        p.includes('/interceptors/') ||
        p.includes('/infrastructure/') ||
        p.includes('.infrastructure/') ||
        p.includes('/messaging/') ||
        p.includes('/jobs/')
      ) {
        integrationFiles.push(f);
        continue;
      }

      // 7. Business Logic, Services & Stores
      if (
        filename.endsWith('service.cs') ||
        filename.endsWith('handler.cs') ||
        filename.endsWith('command.cs') ||
        filename.endsWith('query.cs') ||
        filename.endsWith('usecase.cs') ||
        filename.endsWith('manager.cs') ||
        filename.endsWith('.service.ts') ||
        filename.endsWith('.store.ts') ||
        filename.endsWith('.state.ts') ||
        p.includes('/services/') ||
        p.includes('/application/') ||
        p.includes('.application/') ||
        p.includes('/usecases/') ||
        p.includes('/handlers/') ||
        p.includes('/commands/') ||
        p.includes('/queries/') ||
        p.includes('/logic/') ||
        p.includes('/store/') ||
        p.includes('/state/')
      ) {
        businessFiles.push(f);
        continue;
      }

      // 8. Domain Core & Entities
      if (
        filename.endsWith('entity.cs') ||
        filename.endsWith('event.cs') ||
        filename.endsWith('aggregate.cs') ||
        filename.endsWith('enum.cs') ||
        p.includes('/domain/') ||
        p.includes('.domain/') ||
        p.includes('/core/') ||
        p.includes('.core/') ||
        p.includes('/entities/') ||
        p.includes('/events/') ||
        p.includes('/aggregates/') ||
        p.includes('/enums/')
      ) {
        domainFiles.push(f);
        continue;
      }

      // 9. Data Access & Persistence
      if (
        filename.endsWith('dbcontext.cs') ||
        filename.endsWith('repository.cs') ||
        filename.endsWith('configuration.cs') ||
        filename.endsWith('dao.cs') ||
        filename.endsWith('migrations.cs') ||
        p.includes('/dbcontext/') ||
        p.includes('/repositories/') ||
        p.includes('/persistence/') ||
        p.includes('.persistence/') ||
        p.includes('/migrations/') ||
        p.includes('/data/') ||
        p.includes('.data/')
      ) {
        dataFiles.push(f);
        continue;
      }

      // 10. UI & Frontend Components
      if (
        ext === 'razor' ||
        ext === 'cshtml' ||
        ext === 'vue' ||
        ext === 'jsx' ||
        ext === 'tsx' ||
        ext === 'html' ||
        ext === 'css' ||
        ext === 'scss' ||
        ext === 'sass' ||
        ext === 'less' ||
        filename.endsWith('.component.ts') ||
        filename.endsWith('.directive.ts') ||
        filename.endsWith('.pipe.ts') ||
        p.includes('/components/') ||
        p.includes('/pages/') ||
        p.includes('/views/') ||
        p.includes('/frontend/') ||
        p.includes('/ui/') ||
        ext === 'ts'
      ) {
        frontendFiles.push(f);
        continue;
      }

      // 11. Other Supporting Files
      otherFiles.push(f);
    }

    return [
      {
        id: 'api',
        name: 'API, Routes & Endpoints',
        badgeColor: '#38bdf8',
        icon: 'api',
        description: 'HTTP controllers, REST endpoints, Angular route declarations, navigation guards, and WebSockets.',
        files: apiFiles
      },
      {
        id: 'business',
        name: 'Business Logic, Services & Stores',
        badgeColor: '#818cf8',
        icon: 'service',
        description: 'Domain services, MediatR handlers, Angular @Injectables, Signals/RxJS stores, and business logic.',
        files: businessFiles
      },
      {
        id: 'domain',
        name: 'Domain Models & Entities',
        badgeColor: '#34d399',
        icon: 'domain',
        description: 'Core domain entities, aggregate roots, value objects, and domain events.',
        files: domainFiles
      },
      {
        id: 'data',
        name: 'Data Access & Repositories',
        badgeColor: '#f59e0b',
        icon: 'database',
        description: 'EF Core DbContext, entity type configurations, migrations, and repositories.',
        files: dataFiles
      },
      {
        id: 'integrations',
        name: 'External Integrations, Interceptors & Clients',
        badgeColor: '#06b6d4',
        icon: 'integration',
        description: 'HTTP interceptors, Refit API clients, external HTTP consumers, message queues, and jobs.',
        files: integrationFiles
      },
      {
        id: 'contracts',
        name: 'Contracts, Models & DTOs',
        badgeColor: '#a855f7',
        icon: 'contract',
        description: 'Public API DTOs, TypeScript interfaces, view models, and request/response contracts.',
        files: contractsFiles
      },
      {
        id: 'frontend',
        name: 'UI & Frontend Components',
        badgeColor: '#ec4899',
        icon: 'frontend',
        description: 'Angular components, HTML templates, SCSS styles, directives, pipes, and Razor views.',
        files: frontendFiles
      },
      {
        id: 'tests',
        name: 'Automated Tests & Fixtures',
        badgeColor: '#10b981',
        icon: 'test',
        description: 'Unit tests, integration test fixtures, assertions, and mocks.',
        files: testFiles
      },
      {
        id: 'config',
        name: 'Configuration & DevOps',
        badgeColor: '#f97316',
        icon: 'config',
        description: 'App settings, project manifests, Dockerfiles, and CI/CD automation.',
        files: configFiles
      },
      {
        id: 'docs',
        name: 'Documentation & Specs',
        badgeColor: '#64748b',
        icon: 'doc',
        description: 'Markdown documentation, architecture guides, and project specifications.',
        files: docFiles
      },
      {
        id: 'other',
        name: 'Other Supporting Files',
        badgeColor: '#94a3b8',
        icon: 'other',
        description: 'Auxiliary source assets, utilities, and uncategorized project files.',
        files: otherFiles
      }
    ];
  });

  public activeGroupsCount = computed(() => {
    return this.layers().filter(g => g.files.length > 0).length;
  });

  constructor(public state: StateService) {}

  public getFileName(path: string): string {
    const parts = path.split('/');
    return parts[parts.length - 1];
  }

  public inspectFile(file: ChangedFile): void {
    this.state.selectFile(file);
    this.state.setWorkspace('explorer');
  }
}
