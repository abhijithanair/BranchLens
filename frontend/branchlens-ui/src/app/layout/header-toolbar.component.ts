import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StateService } from '../core/services/state.service';
import { WindowBridgeService } from '../core/services/window-bridge.service';
import { ThemeService } from '../core/services/theme.service';
import { ComparisonMode } from '../core/models/models';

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

      <!-- Center: Comparison Controls -->
      @if (state.currentRepository(); as repo) {
        <div class="flex items-center space-x-3">
          
          <!-- Mode Tabs -->
          <div class="flex items-center bg-[var(--bg-canvas)] p-0.5 rounded-md border border-[var(--border-subtle)]">
            <button 
              (click)="onModeChange('BranchMergeBase')"
              [class.bg-indigo-600]="state.comparisonMode() === 'BranchMergeBase'"
              [class.text-white]="state.comparisonMode() === 'BranchMergeBase'"
              [class.text-[var(--text-secondary)]]="state.comparisonMode() !== 'BranchMergeBase'"
              class="px-2.5 py-1 rounded text-[11px] font-medium transition-all">
              Merge-Base
            </button>
            <button 
              (click)="onModeChange('CommitRange')"
              [class.bg-indigo-600]="state.comparisonMode() === 'CommitRange'"
              [class.text-white]="state.comparisonMode() === 'CommitRange'"
              [class.text-[var(--text-secondary)]]="state.comparisonMode() !== 'CommitRange'"
              class="px-2.5 py-1 rounded text-[11px] font-medium transition-all">
              Commit Range
            </button>
            <button 
              (click)="onModeChange('WorkingTree')"
              [class.bg-amber-600]="state.comparisonMode() === 'WorkingTree'"
              [class.text-white]="state.comparisonMode() === 'WorkingTree'"
              [class.text-[var(--text-secondary)]]="state.comparisonMode() !== 'WorkingTree'"
              class="px-2.5 py-1 rounded text-[11px] font-medium transition-all flex items-center space-x-1">
              <span>Working Tree</span>
              @if (repo.uncommittedChangesCount > 0) {
                <span class="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
              }
            </button>
          </div>

          <!-- Branch Dropdowns (only in Branch or Commit Range mode) -->
          @if (state.comparisonMode() !== 'WorkingTree') {
            <div class="flex items-center space-x-1.5">
              
              <!-- Base Branch (Destination / Master) -->
              <div class="flex items-center space-x-1.5 bg-[var(--bg-canvas)] px-2.5 py-1 rounded border border-[var(--border-subtle)]" title="Base branch (the baseline to compare against, e.g. main)">
                <span class="text-[10px] text-indigo-400 font-mono font-semibold">base:</span>
                <select 
                  [ngModel]="state.baseBranch()"
                  (ngModelChange)="onBaseChange($event)"
                  class="bg-transparent text-[var(--text-primary)] font-medium outline-none cursor-pointer max-w-[150px] truncate text-xs">
                  @for (b of repo.branches; track b.name) {
                    <option [value]="b.name" class="bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]">
                      {{ b.name }} {{ b.isRemote ? '(remote)' : '' }}
                    </option>
                  }
                </select>
              </div>

              <!-- Swap Button with directional indication -->
              <button 
                (click)="swapBranches()"
                title="Swap Base and Compare branches (⇄)"
                class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-indigo-400 hover:text-indigo-300 transition-colors flex items-center">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="17 1 21 5 17 9"></polyline>
                  <path d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                  <polyline points="7 23 3 19 7 15"></polyline>
                  <path d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                </svg>
              </button>

              <!-- Compare Branch (Source / Feature with new edits) -->
              <div class="flex items-center space-x-1.5 bg-[var(--bg-canvas)] px-2.5 py-1 rounded border border-[var(--border-subtle)]" title="Compare branch (your feature branch containing new commits)">
                <span class="text-[10px] text-emerald-400 font-mono font-semibold">compare:</span>
                <select 
                  [ngModel]="state.targetBranch()"
                  (ngModelChange)="onTargetChange($event)"
                  class="bg-transparent text-[var(--text-primary)] font-medium outline-none cursor-pointer max-w-[150px] truncate text-xs">
                  @for (b of repo.branches; track b.name) {
                    <option [value]="b.name" class="bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]">
                      {{ b.name }} {{ b.isCurrent ? '(current)' : '' }}
                    </option>
                  }
                </select>
              </div>

              <!-- Refresh Button -->
              <button 
                (click)="state.compare()"
                [disabled]="state.isComparing()"
                title="Refresh Comparison"
                class="p-1.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50">
                <svg [class.animate-spin]="state.isComparing()" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path>
                </svg>
              </button>

            </div>
          }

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
  constructor(
    public state: StateService,
    public bridge: WindowBridgeService,
    public theme: ThemeService
  ) {}

  public onModeChange(mode: ComparisonMode): void {
    this.state.setMode(mode);
  }

  public onBaseChange(base: string): void {
    this.state.compare(base, this.state.targetBranch());
  }

  public onTargetChange(target: string): void {
    this.state.compare(this.state.baseBranch(), target);
  }

  public swapBranches(): void {
    const b = this.state.baseBranch();
    const t = this.state.targetBranch();
    this.state.compare(t, b);
  }
}
