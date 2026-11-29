import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';

@Component({
  selector: 'app-status-bar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <footer class="h-7 min-h-[28px] py-1 w-full bg-[var(--bg-canvas)] border-t border-[var(--border-subtle)] px-3 flex items-center justify-between text-[11px] text-[var(--text-muted)] select-none z-30">
      
      <!-- Left: Repository Info -->
      <div class="flex items-center space-x-3 truncate">
        @if (state.currentRepository(); as repo) {
          <div class="flex items-center space-x-1.5 text-[var(--text-secondary)]">
            <svg class="w-3 h-3 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="6" y1="3" x2="6" y2="15"></line>
              <circle cx="18" cy="6" r="3"></circle>
              <circle cx="6" cy="18" r="3"></circle>
              <path d="M18 9a9 9 0 0 1-9 9"></path>
            </svg>
            <span class="font-medium text-[var(--text-primary)]">{{ repo.currentBranch }}</span>
          </div>

          <span class="text-[var(--border-default)]">|</span>

          <span class="truncate max-w-xs text-[var(--text-muted)]" [title]="repo.path">
            {{ repo.path }}
          </span>

          @if (repo.uncommittedChangesCount > 0) {
            <span class="px-1.5 py-0.2 rounded text-[10px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center space-x-1">
              <span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
              <span>{{ repo.uncommittedChangesCount }} uncommitted</span>
            </span>
          }
        } @else {
          <span>No repository selected</span>
        }
      </div>

      <!-- Right: Diff stats and API status -->
      <div class="flex items-center space-x-3">
        @if (state.currentComparison(); as comp) {
          <div class="flex items-center space-x-2 font-mono text-[10px]">
            <span class="text-emerald-400">+{{ comp.totalLinesAdded }}</span>
            <span class="text-rose-400">-{{ comp.totalLinesDeleted }}</span>
            <span class="text-[var(--text-secondary)] font-sans">({{ comp.totalFilesChanged }} files)</span>
          </div>
          <span class="text-[var(--border-default)]">|</span>
        }

        @if (state.isReanalyzingGraph()) {
          <div class="flex items-center space-x-1.5 text-indigo-400">
            <span class="w-2.5 h-2.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></span>
            <span>Re-analyzing graph &amp; symbols...</span>
          </div>
          <span class="text-[var(--border-default)]">|</span>
        }

        <!-- API Status -->
        <div class="flex items-center space-x-1.5">
          <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span class="text-[var(--text-secondary)]">Local API Connected</span>
        </div>
      </div>

    </footer>
  `
})
export class StatusBarComponent {
  constructor(public state: StateService) {}
}
