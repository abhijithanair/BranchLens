import { Component, HostListener, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService, WorkspaceTab } from '../core/services/state.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <aside 
      [class.w-56]="isExpanded()"
      [class.w-14]="!isExpanded()"
      class="h-full bg-[var(--bg-canvas)] border-r border-[var(--border-subtle)] flex flex-col justify-between py-3 select-none z-30 transition-all duration-200 ease-in-out shrink-0">
      
      <!-- Top Section -->
      <div class="flex flex-col space-y-1 w-full px-2">
        
        <!-- Section Header -->
        @if (isExpanded()) {
          <div class="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-between">
            <span>Workspaces</span>
            <button 
              (click)="toggleCollapse()"
              title="Collapse Sidebar (Ctrl+B)"
              class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
          </div>
        } @else {
          <div class="flex justify-center pb-1">
            <button 
              (click)="toggleCollapse()"
              title="Expand Sidebar (Ctrl+B)"
              class="p-1.5 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>
        }

        <!-- 1. Overview -->
        <button 
          (click)="state.setWorkspace('overview')"
          [title]="!isExpanded() ? 'Overview' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'overview'"
          [class.text-white]="state.activeWorkspace() === 'overview'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'overview'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'overview'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'overview'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7"></rect>
            <rect x="14" y="3" width="7" height="7"></rect>
            <rect x="14" y="14" width="7" height="7"></rect>
            <rect x="3" y="14" width="7" height="7"></rect>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">Overview</span>
          }
        </button>

        <!-- 2. Change Explorer -->
        <button 
          (click)="state.setWorkspace('explorer')"
          [title]="!isExpanded() ? 'Change Explorer' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'explorer'"
          [class.text-white]="state.activeWorkspace() === 'explorer'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'explorer'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'explorer'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'explorer'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 justify-between transition-colors text-xs font-medium group">
          <div class="flex items-center space-x-3 truncate">
            <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
            @if (isExpanded()) {
              <span class="truncate">Change Explorer</span>
            }
          </div>
          @if (state.totalFilesCount() > 0) {
            <span 
              [class.bg-indigo-500]="state.activeWorkspace() === 'explorer'"
              [class.bg-[var(--bg-surface-elevated)]]="state.activeWorkspace() !== 'explorer'"
              class="px-1.5 py-0.2 rounded-full text-[10px] font-mono shrink-0 ml-1">
              {{ state.totalFilesCount() }}
            </span>
          }
        </button>

        <!-- 3. Dependency Graph -->
        <button 
          (click)="state.setWorkspace('graph')"
          [title]="!isExpanded() ? 'Dependency Graph' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'graph'"
          [class.text-white]="state.activeWorkspace() === 'graph'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'graph'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'graph'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'graph'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="18" cy="5" r="3"></circle>
            <circle cx="6" cy="12" r="3"></circle>
            <circle cx="18" cy="19" r="3"></circle>
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">Dependency Graph</span>
          }
        </button>

        <!-- 4. Test Coverage -->
        <button 
          (click)="state.setWorkspace('coverage')"
          [title]="!isExpanded() ? 'Test Coverage' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'coverage'"
          [class.text-white]="state.activeWorkspace() === 'coverage'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'coverage'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'coverage'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'coverage'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 justify-between transition-colors text-xs font-medium group">
          <div class="flex items-center space-x-3 truncate">
            <svg class="w-4 h-4 shrink-0 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
              <polyline points="9 12 11 14 15 10"></polyline>
            </svg>
            @if (isExpanded()) {
              <span class="truncate">Test Coverage</span>
            }
          </div>
          @if (state.coverageReport(); as rep) {
            <span 
              [class.bg-emerald-500/20]="rep.overallCoveragePercentage >= 70"
              [class.text-emerald-400]="rep.overallCoveragePercentage >= 70"
              [class.bg-amber-500/20]="rep.overallCoveragePercentage < 70 && rep.overallCoveragePercentage >= 40"
              [class.text-amber-400]="rep.overallCoveragePercentage < 70 && rep.overallCoveragePercentage >= 40"
              [class.bg-rose-500/20]="rep.overallCoveragePercentage < 40"
              [class.text-rose-400]="rep.overallCoveragePercentage < 40"
              class="px-1.5 py-0.2 rounded-full text-[10px] font-mono shrink-0 ml-1 font-semibold">
              {{ rep.overallCoveragePercentage }}%
            </span>
          }
        </button>

        <!-- 5. Change Groups -->
        <button 
          (click)="state.setWorkspace('groups')"
          [title]="!isExpanded() ? 'Change Groups' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'groups'"
          [class.text-white]="state.activeWorkspace() === 'groups'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'groups'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'groups'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'groups'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 17 12 22 22 17"></polyline>
            <polyline points="2 12 12 17 22 12"></polyline>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">Change Groups</span>
          }
        </button>

        <!-- 5. AI Insights -->
        <button 
          (click)="state.setWorkspace('insights')"
          [title]="!isExpanded() ? 'AI Insights' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'insights'"
          [class.text-white]="state.activeWorkspace() === 'insights'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'insights'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'insights'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'insights'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0 text-purple-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"></path>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">AI Insights</span>
          }
        </button>

        <!-- 6. Review History -->
        <button 
          (click)="state.setWorkspace('review')"
          [title]="!isExpanded() ? 'Review History' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'review'"
          [class.text-white]="state.activeWorkspace() === 'review'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'review'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'review'"
          [class.hover:text-[var(--text-primary)]]="state.activeWorkspace() !== 'review'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 11l3 3L22 4"></path>
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">Review History</span>
          }
        </button>

      </div>

      <!-- Bottom Section: Settings & Toggle -->
      <div class="flex flex-col space-y-1 w-full px-2 pt-2 border-t border-[var(--border-subtle)]">
        <button 
          (click)="state.setWorkspace('settings')"
          [title]="!isExpanded() ? 'Settings' : ''"
          [class.bg-indigo-600]="state.activeWorkspace() === 'settings'"
          [class.text-white]="state.activeWorkspace() === 'settings'"
          [class.text-[var(--text-secondary)]]="state.activeWorkspace() !== 'settings'"
          [class.hover:bg-[var(--bg-surface-hover)]]="state.activeWorkspace() !== 'settings'"
          class="w-full h-9 rounded-lg flex items-center px-2.5 space-x-3 transition-colors text-xs font-medium group">
          <svg class="w-4 h-4 shrink-0 text-[var(--text-secondary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
          @if (isExpanded()) {
            <span class="truncate">Settings</span>
          }
        </button>
      </div>

    </aside>
  `
})
export class SidebarComponent {
  public isExpanded = signal<boolean>(true);

  constructor(public state: StateService) {}

  @HostListener('window:keydown', ['$event'])
  public handleKey(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
      event.preventDefault();
      this.toggleCollapse();
    }
  }

  public toggleCollapse(): void {
    this.isExpanded.update(v => !v);
  }
}
