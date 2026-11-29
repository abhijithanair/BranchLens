import { Component, ElementRef, HostListener, ViewChild, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StateService } from '../core/services/state.service';
import { WindowBridgeService } from '../core/services/window-bridge.service';
import { ThemeService } from '../core/services/theme.service';
import { Branch } from '../core/models/models';

type BranchPickerKind = 'base' | 'target';

@Component({
  selector: 'app-header-toolbar',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="h-12 w-full bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 flex items-center justify-between gap-3 text-xs">
      
      <!-- Left: Open Repo & Repo Switcher -->
      <div class="flex items-center space-x-2">
        <button 
          (click)="bridge.openFolderDialog()"
          class="flex items-center space-x-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium shadow-sm transition-all active:scale-95">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Open Repository</span>
        </button>

        @if (state.recentRepositories().length > 0) {
          <div class="relative group">
            <button class="px-2.5 py-1.5 rounded-md bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center space-x-1 transition-colors">
              <span class="max-w-[130px] truncate">{{ state.currentRepository()?.name || 'Recent...' }}</span>
              <svg class="w-3 h-3 text-[var(--text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
            
            <div class="absolute left-0 mt-1 w-64 rounded-md bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] shadow-xl py-1 z-50 hidden group-hover:block group-focus-within:block">
              <div class="px-3 py-1.5 text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                Recent Repositories
              </div>
              @for (rec of state.recentRepositories(); track rec.path) {
                <button 
                  (click)="state.openRepository(rec.path)"
                  class="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-surface-hover)] flex flex-col transition-colors">
                  <span class="font-medium text-[var(--text-primary)] truncate">{{ rec.name }}</span>
                  <span class="text-[10px] text-[var(--text-muted)] truncate">{{ rec.path }}</span>
                </button>
              }
            </div>
          </div>
        }
      </div>

      <!-- Center: Searchable Base & Target Branch Pickers -->
      @if (state.currentRepository(); as repo) {
        <div class="flex items-center space-x-2">
          
          @for (kind of pickerKinds; track kind) {
            @let isBase = kind === 'base';
            @let selectedBranch = isBase ? state.baseBranch() : state.targetBranch();
            <div class="relative" (click)="$event.stopPropagation()">
              <button
                type="button"
                (click)="togglePicker(kind)"
                [class.border-indigo-500]="openPicker() === kind"
                [title]="isBase ? 'Base branch (baseline to compare against)' : 'Target branch (feature branch to compare)'"
                class="flex items-center space-x-1.5 bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] px-2.5 py-1 rounded border border-[var(--border-subtle)] transition-colors cursor-pointer">
                <span
                  [class.text-indigo-400]="isBase"
                  [class.text-emerald-400]="!isBase"
                  class="text-[10px] font-mono font-semibold">
                  {{ isBase ? 'base:' : 'target:' }}
                </span>
                <span class="text-[var(--text-primary)] font-medium max-w-[160px] truncate text-xs">
                  {{ selectedBranch }}
                </span>
                <svg class="w-3 h-3 text-[var(--text-muted)] shrink-0 transition-transform" [class.rotate-180]="openPicker() === kind" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>

              @if (openPicker() === kind) {
                <div class="absolute left-0 mt-1.5 w-76 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] shadow-2xl z-50 overflow-hidden">
                  <!-- Search Input -->
                  <div class="p-2 border-b border-[var(--border-subtle)] flex items-center space-x-2 bg-[var(--bg-surface)]">
                    <svg class="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <circle cx="11" cy="11" r="8"></circle>
                      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <input
                      #branchSearchInput
                      type="text"
                      [ngModel]="branchQuery()"
                      (ngModelChange)="onQueryChange($event)"
                      (keydown)="onPickerKeyDown($event, kind)"
                      [placeholder]="isBase ? 'Search base branch or ref...' : 'Search target branch or ref...'"
                      class="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none font-mono" />
                    @if (branchQuery()) {
                      <button
                        type="button"
                        (click)="onQueryChange('')"
                        class="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1 cursor-pointer">
                        ✕
                      </button>
                    }
                  </div>

                  <!-- Branch Options -->
                  <div class="max-h-64 overflow-y-auto p-1 space-y-0.5">
                    @for (b of filteredBranches(); track b.name; let idx = $index) {
                      @let isSelected = b.name === selectedBranch;
                      <button
                        type="button"
                        (click)="selectBranch(kind, b.name)"
                        [class.bg-indigo-600]="highlightedIndex() === idx"
                        [class.text-white]="highlightedIndex() === idx"
                        [class.bg-[var(--bg-surface)]]="isSelected && highlightedIndex() !== idx"
                        [class.hover:bg-[var(--bg-surface-hover)]]="highlightedIndex() !== idx"
                        class="w-full text-left px-2.5 py-1.5 rounded flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer">
                        <div class="flex items-center space-x-2 min-w-0">
                          <span class="w-3 text-[11px] shrink-0 text-center" [class.text-emerald-400]="isSelected && highlightedIndex() !== idx">
                            {{ isSelected ? '✓' : '' }}
                          </span>
                          <span class="font-mono truncate">{{ b.name }}</span>
                        </div>
                        <div class="flex items-center space-x-1 shrink-0 text-[9px] font-medium">
                          @if (b.isCurrent) {
                            <span class="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">current</span>
                          }
                          @if (b.isRemote) {
                            <span class="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/25">remote</span>
                          }
                          @if (b.tipSha) {
                            <span class="font-mono opacity-60">{{ b.tipSha }}</span>
                          }
                        </div>
                      </button>
                    } @empty {
                      <div class="px-3 py-3 text-center text-[11px] text-[var(--text-muted)] space-y-2">
                        <div>No matching branches for "{{ branchQuery() }}"</div>
                        @if (branchQuery().trim()) {
                          <button
                            type="button"
                            (click)="selectBranch(kind, branchQuery().trim())"
                            class="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-[10px] cursor-pointer">
                            Compare ref "{{ branchQuery().trim() }}"
                          </button>
                        }
                      </div>
                    }
                  </div>
                </div>
              }
            </div>

            @if (isBase) {
              <!-- Swap Button between Base and Target -->
              <button 
                (click)="swapBranches()"
                title="Swap Base and Target branches (⇄)"
                class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-indigo-400 hover:text-indigo-300 transition-colors flex items-center cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="17 1 21 5 17 9"></polyline>
                  <path d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                  <polyline points="7 23 3 19 7 15"></polyline>
                  <path d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                </svg>
              </button>
            }
          }

          <!-- Refresh Button -->
          <button 
            (click)="state.compare()"
            [disabled]="state.isComparing()"
            title="Refresh Comparison"
            class="p-1.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50 cursor-pointer">
            <svg [class.animate-spin]="state.isComparing()" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path>
            </svg>
          </button>

        </div>
      }

      <!-- Right: Search Command Palette & Theme -->
      <div class="flex items-center space-x-2">
        
        <!-- Command Palette Trigger -->
        <button 
          (click)="state.toggleCommandPalette()"
          class="flex items-center space-x-2 px-2.5 py-1.5 rounded-md bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <span class="text-[11px] font-medium hidden sm:inline">Search...</span>
          <kbd class="px-1.5 py-0.5 rounded text-[9px] font-mono bg-[var(--bg-surface-elevated)] border border-[var(--border-default)]">Ctrl+K</kbd>
        </button>

        <!-- Theme Toggle -->
        <button 
          (click)="theme.toggle()"
          [title]="theme.isDark() ? 'Switch to Light Theme' : 'Switch to Dark Theme'"
          class="p-1.5 rounded-md bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
          @if (theme.isDark()) {
            <!-- Sun -->
            <svg class="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="5"></circle>
              <line x1="12" y1="1" x2="12" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="23"></line>
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
              <line x1="1" y1="12" x2="3" y2="12"></line>
              <line x1="21" y1="12" x2="23" y2="12"></line>
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
            </svg>
          } @else {
            <!-- Moon -->
            <svg class="w-3.5 h-3.5 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            </svg>
          }
        </button>

      </div>

    </div>
  `
})
export class HeaderToolbarComponent {
  @ViewChild('branchSearchInput') private branchSearchInput?: ElementRef<HTMLInputElement>;

  public readonly pickerKinds: BranchPickerKind[] = ['base', 'target'];
  public openPicker = signal<BranchPickerKind | null>(null);
  public branchQuery = signal<string>('');
  public highlightedIndex = signal<number>(0);

  public filteredBranches = computed<Branch[]>(() => {
    const branches = this.state.currentRepository()?.branches ?? [];
    const q = this.branchQuery().trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      b => b.name.toLowerCase().includes(q) || b.shortName.toLowerCase().includes(q)
    );
  });

  constructor(
    public state: StateService,
    public bridge: WindowBridgeService,
    public theme: ThemeService
  ) {}

  @HostListener('document:click')
  public onDocumentClick(): void {
    if (this.openPicker() !== null) {
      this.closePicker();
    }
  }

  public togglePicker(kind: BranchPickerKind): void {
    if (this.openPicker() === kind) {
      this.closePicker();
      return;
    }

    this.openPicker.set(kind);
    this.branchQuery.set('');
    this.highlightedIndex.set(0);

    setTimeout(() => {
      this.branchSearchInput?.nativeElement?.focus();
    }, 0);
  }

  public closePicker(): void {
    this.openPicker.set(null);
    this.branchQuery.set('');
    this.highlightedIndex.set(0);
  }

  public onQueryChange(value: string): void {
    this.branchQuery.set(value);
    this.highlightedIndex.set(0);
  }

  public onPickerKeyDown(event: KeyboardEvent, kind: BranchPickerKind): void {
    const list = this.filteredBranches();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closePicker();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (list.length > 0) {
        this.highlightedIndex.update(i => (i + 1) % list.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.length > 0) {
        this.highlightedIndex.update(i => (i - 1 + list.length) % list.length);
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (list.length > 0) {
        const chosen = list[this.highlightedIndex()] ?? list[0];
        this.selectBranch(kind, chosen.name);
      } else if (this.branchQuery().trim()) {
        this.selectBranch(kind, this.branchQuery().trim());
      }
    }
  }

  public selectBranch(kind: BranchPickerKind, branchName: string): void {
    this.closePicker();
    if (kind === 'base') {
      this.onBaseChange(branchName);
    } else {
      this.onTargetChange(branchName);
    }
  }

  public onBaseChange(base: string): void {
    this.state.compare(base, this.state.targetBranch());
  }

  public onTargetChange(target: string): void {
    this.state.compare(this.state.baseBranch(), target);
  }

  public swapBranches(): void {
    this.closePicker();
    const b = this.state.baseBranch();
    const t = this.state.targetBranch();
    this.state.compare(t, b);
  }
}
