import { Component, HostListener, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StateService, WorkspaceTab } from '../core/services/state.service';
import { WindowBridgeService } from '../core/services/window-bridge.service';

interface PaletteItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'Action' | 'Workspace' | 'File' | 'Branch';
  icon: string;
  action: () => void;
}

@Component({
  selector: 'app-command-palette',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (state.isCommandPaletteOpen()) {
      <div 
        (click)="close()"
        class="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-20 p-4">
        
        <div 
          (click)="$event.stopPropagation()"
          class="w-full max-w-xl rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] shadow-2xl overflow-hidden flex flex-col">
          
          <!-- Search Input Header -->
          <div class="p-3 border-b border-[var(--border-subtle)] flex items-center space-x-3">
            <svg class="w-4 h-4 text-[var(--text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input 
              #inputEl
              type="text"
              [(ngModel)]="query"
              placeholder="Type a command, search changed files, or switch workspace..."
              class="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none font-medium" />
            
            <kbd class="px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-muted)]">ESC</kbd>
          </div>

          <!-- Items List -->
          <div class="max-h-80 overflow-y-auto p-2 space-y-1">
            @for (item of filteredItems(); track item.id; let idx = $index) {
              <button 
                (click)="execute(item)"
                [class.bg-indigo-600]="selectedIndex() === idx"
                [class.text-white]="selectedIndex() === idx"
                [class.text-[var(--text-primary)]]="selectedIndex() !== idx"
                [class.hover:bg-[var(--bg-surface-hover)]]="selectedIndex() !== idx"
                class="w-full text-left p-2.5 rounded-lg flex items-center justify-between transition-colors text-xs">
                
                <div class="flex items-center space-x-2.5 truncate">
                  <div class="text-[var(--text-muted)] shrink-0">
                    @switch (item.category) {
                      @case ('Action') {
                        <svg class="w-4 h-4 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                      }
                      @case ('Workspace') {
                        <svg class="w-4 h-4 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
                      }
                      @case ('File') {
                        <svg class="w-4 h-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>
                      }
                      @default {
                        <svg class="w-4 h-4 text-purple-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"></circle></svg>
                      }
                    }
                  </div>
                  <div class="truncate">
                    <div class="font-medium truncate">{{ item.title }}</div>
                    @if (item.subtitle) {
                      <div class="text-[10px] opacity-70 truncate font-mono">{{ item.subtitle }}</div>
                    }
                  </div>
                </div>

                <span class="text-[10px] font-medium uppercase tracking-wider opacity-60 ml-2">
                  {{ item.category }}
                </span>
              </button>
            } @empty {
              <div class="p-6 text-center text-xs text-[var(--text-muted)]">
                No matching results found for "{{ query }}"
              </div>
            }
          </div>

        </div>

      </div>
    }
  `
})
export class CommandPaletteComponent {
  public query = '';
  public selectedIndex = signal<number>(0);

  public filteredItems = computed<PaletteItem[]>(() => {
    const q = this.query.trim().toLowerCase();
    const items: PaletteItem[] = [
      // Primary Actions
      {
        id: 'open-repo',
        title: 'Open Git Repository...',
        category: 'Action',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`,
        action: () => {
          this.close();
          this.bridge.openFolderDialog();
        }
      },
      // Workspace Switchers
      {
        id: 'nav-overview',
        title: 'Go to Overview',
        category: 'Workspace',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>`,
        action: () => { this.state.setWorkspace('overview'); this.close(); }
      },
      {
        id: 'nav-explorer',
        title: 'Go to Change Explorer',
        category: 'Workspace',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>`,
        action: () => { this.state.setWorkspace('explorer'); this.close(); }
      },
      {
        id: 'nav-graph',
        title: 'Go to Dependency Graph',
        category: 'Workspace',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle></svg>`,
        action: () => { this.state.setWorkspace('graph'); this.close(); }
      },
      {
        id: 'nav-groups',
        title: 'Go to Change Groups',
        category: 'Workspace',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon></svg>`,
        action: () => { this.state.setWorkspace('groups'); this.close(); }
      },
      {
        id: 'nav-insights',
        title: 'Go to AI Insights',
        category: 'Workspace',
        icon: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"></path></svg>`,
        action: () => { this.state.setWorkspace('insights'); this.close(); }
      }
    ];

    // Add Changed Files if comparison loaded
    const comp = this.state.currentComparison();
    if (comp) {
      for (const file of comp.changedFiles) {
        items.push({
          id: `file:${file.path}`,
          title: file.path,
          subtitle: `${file.status} (+${file.linesAdded}, -${file.linesDeleted})`,
          category: 'File',
          icon: `<svg class="w-4 h-4 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>`,
          action: () => {
            this.state.selectFile(file);
            this.state.setWorkspace('explorer');
            this.close();
          }
        });
      }
    }

    if (!q) return items;
    return items.filter(i => i.title.toLowerCase().includes(q) || i.subtitle?.toLowerCase().includes(q));
  });

  constructor(
    public state: StateService,
    private bridge: WindowBridgeService
  ) {}

  @HostListener('window:keydown', ['$event'])
  public handleKeyDown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.state.toggleCommandPalette();
    } else if (event.key === 'Escape' && this.state.isCommandPaletteOpen()) {
      this.close();
    }
  }

  public close(): void {
    this.state.isCommandPaletteOpen.set(false);
    this.query = '';
  }

  public execute(item: PaletteItem): void {
    item.action();
  }
}
