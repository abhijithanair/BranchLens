import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';

@Component({
  selector: 'app-overview',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full overflow-y-auto p-6 bg-[var(--bg-canvas)]">
      @if (state.currentComparison(); as comp) {
        <div class="max-w-6xl mx-auto space-y-6">
          
          <!-- Header Banner -->
          <div class="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <div class="text-xs uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-1">
                Branch Comparison Overview
              </div>
              <h2 class="text-xl font-bold text-[var(--text-primary)] flex items-center space-x-2">
                <span>{{ comp.baseRef }}</span>
                <span class="text-indigo-400 font-normal">→</span>
                <span>{{ comp.targetRef }}</span>
              </h2>
            </div>

            <!-- Quick Action Shortcuts -->
            <div class="flex items-center space-x-2">
              <button 
                (click)="state.setWorkspace('explorer')"
                class="px-3 py-1.5 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center space-x-1.5 transition-colors">
                <svg class="w-3.5 h-3.5 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span>Change Explorer</span>
              </button>

              <button 
                (click)="state.setWorkspace('graph')"
                class="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white flex items-center space-x-1.5 shadow-sm transition-all">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="18" cy="5" r="3"></circle>
                  <circle cx="6" cy="12" r="3"></circle>
                  <circle cx="18" cy="19" r="3"></circle>
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                </svg>
                <span>Interactive Graph</span>
              </button>
            </div>
          </div>

          <!-- Metric Cards Grid -->
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            
            <!-- Files Changed Card -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
              <div class="text-xs font-medium text-[var(--text-muted)]">Files Changed</div>
              <div class="text-3xl font-bold text-[var(--text-primary)] my-2">
                {{ comp.totalFilesChanged }}
              </div>
              <div class="flex items-center space-x-2 text-[11px] text-[var(--text-muted)]">
                <span class="text-emerald-400">{{ getStatusCount('Added') }} added</span>
                <span>•</span>
                <span class="text-amber-400">{{ getStatusCount('Modified') }} modified</span>
                <span>•</span>
                <span class="text-rose-400">{{ getStatusCount('Deleted') }} deleted</span>
              </div>
            </div>

            <!-- Lines Added / Deleted Card -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
              <div class="text-xs font-medium text-[var(--text-muted)]">Code Churn</div>
              <div class="flex items-baseline space-x-3 my-2 font-mono">
                <span class="text-2xl font-bold text-emerald-400">+{{ comp.totalLinesAdded }}</span>
                <span class="text-2xl font-bold text-rose-400">-{{ comp.totalLinesDeleted }}</span>
              </div>
              <div class="text-[11px] text-[var(--text-muted)]">
                Net {{ comp.totalLinesAdded - comp.totalLinesDeleted }} lines
              </div>
            </div>

            <!-- Ahead / Behind Card -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
              <div class="text-xs font-medium text-[var(--text-muted)]">Branch Divergence</div>
              <div class="flex items-baseline space-x-2 my-2">
                <span class="text-3xl font-bold text-[var(--text-primary)]">{{ comp.aheadCount }}</span>
                <span class="text-xs text-[var(--text-muted)]">ahead</span>
                <span class="text-xl font-semibold text-[var(--text-muted)]">/ {{ comp.behindCount }}</span>
                <span class="text-xs text-[var(--text-muted)]">behind</span>
              </div>
              <div class="text-[11px] text-[var(--text-muted)] font-mono truncate">
                base: {{ comp.mergeBaseSha?.substring(0, 8) || 'direct' }}
              </div>
            </div>

            <!-- Uncommitted Changes Card -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
              <div class="text-xs font-medium text-[var(--text-muted)]">Working Tree Edits</div>
              <div class="flex items-center space-x-2 my-2">
                <span class="text-3xl font-bold" [class.text-amber-400]="comp.uncommittedFilesCount > 0" [class.text-[var(--text-primary)]]="comp.uncommittedFilesCount === 0">
                  {{ comp.uncommittedFilesCount }}
                </span>
                @if (comp.uncommittedFilesCount > 0) {
                  <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/20 animate-pulse">
                    Active AI / Local Edits
                  </span>
                }
              </div>
              <div class="text-[11px] text-[var(--text-muted)]">
                {{ comp.uncommittedFilesCount === 0 ? 'Working tree clean' : 'Uncommitted file modifications' }}
              </div>
            </div>

          </div>

          <!-- Test Coverage Banner Card -->
          @if (comp.coverageReport; as cov) {
            <div 
              (click)="state.setWorkspace('coverage')"
              class="p-4 rounded-xl bg-gradient-to-r from-[var(--bg-surface)] to-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] hover:border-emerald-500/40 transition-all cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              
              <div class="flex items-center space-x-3">
                <div class="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                  <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                    <polyline points="9 12 11 14 15 10"></polyline>
                  </svg>
                </div>
                <div>
                  <div class="text-xs font-semibold text-[var(--text-primary)] flex items-center space-x-2">
                    <span>Test Coverage Analysis</span>
                    <span class="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold"
                      [class.bg-emerald-500/20]="cov.overallCoveragePercentage >= 70"
                      [class.text-emerald-400]="cov.overallCoveragePercentage >= 70"
                      [class.bg-rose-500/20]="cov.overallCoveragePercentage < 40"
                      [class.text-rose-400]="cov.overallCoveragePercentage < 40">
                      {{ cov.overallCoveragePercentage }}% Covered
                    </span>
                  </div>
                  <div class="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {{ cov.totalCoveredLines }} covered lines • {{ cov.totalUncoveredLines }} uncovered lines in this branch
                  </div>
                </div>
              </div>

              <div class="flex items-center space-x-3">
                <div class="w-32 bg-[var(--bg-canvas)] rounded-full h-2 overflow-hidden border border-[var(--border-subtle)] flex">
                  <div class="bg-emerald-500 h-full" [style.width.%]="cov.overallCoveragePercentage"></div>
                  <div class="bg-rose-500/70 h-full" [style.width.%]="100 - cov.overallCoveragePercentage"></div>
                </div>
                <span class="text-xs text-indigo-400 font-medium group-hover:translate-x-0.5 transition-transform flex items-center space-x-1">
                  <span>View Details</span>
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </span>
              </div>

            </div>
          }

          <!-- Commit Timeline -->
          @if (comp.commits.length > 0) {
            <div class="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
              <div class="flex items-center justify-between mb-4">
                <h3 class="text-sm font-semibold text-[var(--text-primary)] flex items-center space-x-2">
                  <svg class="w-4 h-4 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="4"></circle>
                    <line x1="1.05" y1="12" x2="7" y2="12"></line>
                    <line x1="17.01" y1="12" x2="22.96" y2="12"></line>
                  </svg>
                  <span>Branch Commits ({{ comp.commits.length }})</span>
                </h3>
              </div>

              <div class="space-y-2.5">
                @for (c of comp.commits; track c.sha) {
                  <div class="flex items-center justify-between p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] transition-colors text-xs">
                    <div class="flex items-center space-x-3 truncate">
                      <span class="font-mono text-[11px] text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                        {{ c.shortSha }}
                      </span>
                      <span class="font-medium text-[var(--text-primary)] truncate">
                        {{ c.message }}
                      </span>
                    </div>

                    <div class="flex items-center space-x-4 text-[11px] text-[var(--text-muted)] shrink-0 font-mono">
                      <span>{{ c.author }}</span>
                      <span>{{ c.date | date:'MMM d, HH:mm' }}</span>
                    </div>
                  </div>
                }
              </div>
            </div>
          }

        </div>
      }
    </div>
  `
})
export class OverviewComponent {
  constructor(public state: StateService) {}

  public getStatusCount(status: string): number {
    return this.state.currentComparison()?.changedFiles.filter(f => f.status === status).length || 0;
  }
}
