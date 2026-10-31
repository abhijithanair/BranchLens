import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';
import { WindowBridgeService } from '../core/services/window-bridge.service';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full flex flex-col items-center justify-center p-8 bg-[var(--bg-canvas)] select-none">
      
      <!-- Center Hero Container -->
      <div class="max-w-xl w-full flex flex-col items-center text-center">
        
        <!-- Logo Emblem -->
        <div class="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-500 via-purple-600 to-pink-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20 mb-6">
          <svg class="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="18" cy="5" r="3"></circle>
            <circle cx="6" cy="12" r="3"></circle>
            <circle cx="18" cy="19" r="3"></circle>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
          </svg>
        </div>

        <h1 class="text-2xl font-bold tracking-tight text-[var(--text-primary)] mb-2">
          Understand How Every Change Connects
        </h1>
        
        <p class="text-sm text-[var(--text-secondary)] mb-8 leading-relaxed max-w-md">
          BranchLens transforms complex multi-file Git diffs into an interactive dependency graph and architectural change map.
        </p>

        <!-- Primary Action Button -->
        <button 
          (click)="bridge.openFolderDialog()"
          class="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium shadow-md shadow-indigo-600/30 transition-all transform active:scale-95 text-sm mb-10">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>Open Git Repository</span>
        </button>

        <!-- Recent Repositories Grid -->
        @if (state.recentRepositories().length > 0) {
          <div class="w-full text-left">
            <div class="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-3">
              Recent Repositories
            </div>
            
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              @for (rec of state.recentRepositories(); track rec.path) {
                <button 
                  (click)="state.openRepository(rec.path)"
                  class="flex flex-col p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] transition-all text-left group">
                  <div class="flex items-center justify-between mb-1">
                    <span class="font-medium text-xs text-[var(--text-primary)] group-hover:text-indigo-400 transition-colors truncate">
                      {{ rec.name }}
                    </span>
                    <span class="text-[10px] text-[var(--text-muted)] font-mono">
                      {{ rec.currentBranch }}
                    </span>
                  </div>
                  <span class="text-[10px] text-[var(--text-muted)] truncate font-mono">
                    {{ rec.path }}
                  </span>
                </button>
              }
            </div>
          </div>
        }

        <!-- Feature Highlights -->
        <div class="grid grid-cols-3 gap-4 w-full mt-10 pt-6 border-t border-[var(--border-subtle)] text-left text-xs">
          <div class="flex flex-col space-y-1">
            <span class="font-medium text-[var(--text-primary)]">Interactive Graphs</span>
            <span class="text-[11px] text-[var(--text-muted)]">Cytoscape-powered multi-level visualization</span>
          </div>
          <div class="flex flex-col space-y-1">
            <span class="font-medium text-[var(--text-primary)]">Static Intelligence</span>
            <span class="text-[11px] text-[var(--text-muted)]">Roslyn & TypeScript AST symbol analysis</span>
          </div>
          <div class="flex flex-col space-y-1">
            <span class="font-medium text-[var(--text-primary)]">AI Agent Changes</span>
            <span class="text-[11px] text-[var(--text-muted)]">Track uncommitted working-tree edits live</span>
          </div>
        </div>

      </div>

    </div>
  `
})
export class EmptyStateComponent {
  constructor(
    public state: StateService,
    public bridge: WindowBridgeService
  ) {}
}
