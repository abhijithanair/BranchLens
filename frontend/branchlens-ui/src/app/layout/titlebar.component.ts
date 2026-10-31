import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';
import { WindowBridgeService } from '../core/services/window-bridge.service';

@Component({
  selector: 'app-titlebar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <header 
      class="h-9 w-full bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex items-center justify-between px-3 select-none app-drag-region z-50 text-xs"
      (mousedown)="onMouseDown($event)">
      
      <!-- Brand & Project -->
      <div class="flex items-center space-x-2 app-no-drag">
        <img src="assets/branchlens-icon.png" alt="BranchLens Icon" class="w-4 h-4 object-contain rounded select-none pointer-events-none" />
        <span class="font-semibold tracking-tight text-[var(--text-primary)]">BranchLens</span>
        
        @if (state.currentRepository(); as repo) {
          <span class="text-[var(--border-default)]">/</span>
          <div class="flex items-center space-x-1.5 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            <svg class="w-3 h-3 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
            </svg>
            <span class="font-medium text-[var(--text-primary)]">{{ repo.name }}</span>
            <span class="text-[var(--text-muted)]">({{ repo.currentBranch }})</span>
          </div>
        }
      </div>

      <!-- Center Title -->
      <div class="text-[var(--text-muted)] font-medium text-[11px] truncate max-w-sm hidden md:block">
        @if (state.currentComparison(); as comp) {
          <span>{{ comp.baseRef }}</span>
          <span class="mx-1 text-indigo-400">→</span>
          <span>{{ comp.targetRef }}</span>
          <span class="ml-2 px-1.5 py-0.2 rounded text-[10px] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]">
            {{ comp.mode }}
          </span>
        } @else {
          <span>Local Code Change Intelligence</span>
        }
      </div>

      <!-- Window Control Buttons (Native Window Chrome) -->
      <div class="flex items-center space-x-1 app-no-drag">
        <!-- Minimize -->
        <button 
          (click)="bridge.minimize()"
          title="Minimize"
          class="w-7 h-6 flex items-center justify-center rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
        </button>

        <!-- Maximize/Restore -->
        <button 
          (click)="bridge.maximize()"
          title="Maximize"
          class="w-7 h-6 flex items-center justify-center rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
          <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
          </svg>
        </button>

        <!-- Close -->
        <button 
          (click)="bridge.close()"
          title="Close"
          class="w-7 h-6 flex items-center justify-center rounded hover:bg-rose-600 text-[var(--text-secondary)] hover:text-white transition-colors">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

    </header>
  `
})
export class TitlebarComponent {
  constructor(
    public state: StateService,
    public bridge: WindowBridgeService
  ) {}

  public onMouseDown(event: MouseEvent): void {
    if (event.button === 0) {
      const target = event.target as HTMLElement;
      if (!target.closest('.app-no-drag')) {
        this.bridge.drag();
      }
    }
  }
}
