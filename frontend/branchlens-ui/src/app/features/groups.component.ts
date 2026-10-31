import { Component, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';
import { ChangedFile } from '../core/models/models';

interface LayerGroup {
  name: string;
  badgeColor: string;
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
        <div>
          <div class="text-xs uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-1">
            Architectural Change Clustering
          </div>
          <h2 class="text-xl font-bold text-[var(--text-primary)]">
            Change Groups
          </h2>
          <p class="text-xs text-[var(--text-secondary)] mt-1">
            Changed files automatically grouped by application layer, architectural boundaries, and co-change dependency clusters.
          </p>
        </div>

        @if (state.currentComparison(); as comp) {
          
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            @for (layer of layers(); track layer.name) {
              @if (layer.files.length > 0) {
                <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 flex flex-col justify-between">
                  <div class="space-y-2">
                    <div class="flex items-center justify-between">
                      <div class="flex items-center space-x-2">
                        <span class="w-2.5 h-2.5 rounded-full" [style.backgroundColor]="layer.badgeColor"></span>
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
                        class="w-full text-left px-2.5 py-1.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-indigo-400 transition-colors flex items-center justify-between group">
                        <span class="truncate pr-2">{{ getFileName(file.path) }}</span>
                        <span class="text-[10px] shrink-0 font-semibold"
                          [class.text-emerald-400]="file.status === 'Added'"
                          [class.text-amber-400]="file.status === 'Modified'"
                          [class.text-rose-400]="file.status === 'Deleted'">
                          {{ file.status[0] }}
                        </span>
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

    const domainFiles = files.filter(f => f.path.toLowerCase().includes('/domain/') || f.path.toLowerCase().includes('\\domain\\'));
    const appFiles = files.filter(f => f.path.toLowerCase().includes('/application/') || f.path.toLowerCase().includes('\\application\\'));
    const infraFiles = files.filter(f => f.path.toLowerCase().includes('/infrastructure/') || f.path.toLowerCase().includes('\\infrastructure\\'));
    const apiFiles = files.filter(f => f.path.toLowerCase().includes('/api/') || f.path.toLowerCase().includes('\\api\\') || f.path.toLowerCase().includes('/controllers/'));
    const testFiles = files.filter(f => f.isTestFile);

    const categorized = new Set([...domainFiles, ...appFiles, ...infraFiles, ...apiFiles, ...testFiles].map(f => f.path));
    const otherFiles = files.filter(f => !categorized.has(f.path));

    return [
      {
        name: 'API & Presentation',
        badgeColor: '#38bdf8',
        description: 'HTTP controllers, API route endpoints, and user-facing models.',
        files: apiFiles
      },
      {
        name: 'Application Services',
        badgeColor: '#818cf8',
        description: 'Business logic orchestrators, DTO contracts, and service implementations.',
        files: appFiles
      },
      {
        name: 'Domain Core',
        badgeColor: '#34d399',
        description: 'Core entities, domain enums, and gateway contract interfaces.',
        files: domainFiles
      },
      {
        name: 'Infrastructure & Data',
        badgeColor: '#fbbf24',
        description: 'EF Core DbContext, third-party payment gateways, and data stores.',
        files: infraFiles
      },
      {
        name: 'Automated Tests',
        badgeColor: '#c084fc',
        description: 'Unit and integration test suites validating changed code paths.',
        files: testFiles
      },
      {
        name: 'Other / Supporting Files',
        badgeColor: '#94a3b8',
        description: 'Configuration, scripts, and auxiliary application assets.',
        files: otherFiles
      }
    ];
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
