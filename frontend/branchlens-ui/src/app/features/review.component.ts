import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';
import { ChangedFile } from '../core/models/models';

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full p-6 bg-[var(--bg-canvas)] overflow-y-auto">
      <div class="max-w-5xl mx-auto space-y-6">
        <div>
          <div class="text-xs uppercase tracking-wider font-semibold text-[var(--text-muted)] mb-1">
            Sign-Off & Tracking
          </div>
          <h2 class="text-xl font-bold text-[var(--text-primary)]">
            Review Workspace
          </h2>
          <p class="text-xs text-[var(--text-secondary)] mt-1">
            Track file review progress, sign off on inspected changes, and export review notes.
          </p>
        </div>

        @if (state.currentComparison(); as comp) {
          
          <!-- Progress & Status Cards -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- Review Progress -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div class="flex items-center justify-between text-xs font-medium">
                <span class="text-[var(--text-primary)]">Review Progress</span>
                <span class="text-indigo-400 font-mono">{{ getReviewedCount() }} / {{ comp.changedFiles.length }} reviewed ({{ getReviewPercentage() }}%)</span>
              </div>
              <div class="w-full h-2 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                <div class="h-full bg-indigo-500 transition-all duration-300" [style.width.%]="getReviewPercentage()"></div>
              </div>
            </div>

            <!-- Questions Summary -->
            <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <div class="text-xs font-medium text-[var(--text-muted)]">Open Review Questions</div>
                <div class="text-xl font-bold text-amber-400 mt-1 flex items-center space-x-2">
                  <span>{{ state.questions().length }}</span>
                  <span class="text-xs font-normal text-[var(--text-secondary)]">
                    across {{ getFilesWithQuestionsCount() }} file{{ getFilesWithQuestionsCount() === 1 ? '' : 's' }}
                  </span>
                </div>
              </div>
              @if (state.questions().length > 0) {
                <button 
                  (click)="copyAllQuestions()"
                  class="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-medium flex items-center space-x-1.5 transition-colors cursor-pointer">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                  <span>Copy Questions</span>
                </button>
              }
            </div>
          </div>

          <!-- Files Checklist -->
          <div class="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            @for (file of comp.changedFiles; track file.path) {
              <div class="p-3.5 flex items-center justify-between hover:bg-[var(--bg-surface-hover)] transition-colors text-xs gap-3">
                <div class="flex items-center space-x-3 truncate min-w-0">
                  <input 
                    type="checkbox"
                    [checked]="file.isReviewed"
                    (change)="toggleReview(file)"
                    class="w-4 h-4 rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer shrink-0" />
                  
                  <span [class.line-through]="file.isReviewed" [class.text-[var(--text-muted)]]="file.isReviewed" class="font-mono text-xs text-[var(--text-primary)] truncate">
                    {{ file.path }}
                  </span>
                </div>

                <div class="flex items-center space-x-3 shrink-0">
                  <!-- File Question Badge -->
                  @if (getQuestionsCount(file.path); as qCount) {
                    <button 
                      (click)="inspectFile(file)"
                      class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center space-x-1 hover:bg-amber-500/25 transition-colors cursor-pointer"
                      title="{{ qCount }} open question{{ qCount > 1 ? 's' : '' }} on this file (click to inspect)">
                      <svg class="w-3 h-3 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <circle cx="12" cy="12" r="10"></circle>
                        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                        <line x1="12" y1="17" x2="12.01" y2="17"></line>
                      </svg>
                      <span>{{ qCount }} question{{ qCount > 1 ? 's' : '' }}</span>
                    </button>
                  } @else if (file.isReviewed) {
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center space-x-1">
                      <span>✓ Reviewed</span>
                    </span>
                  }

                  <span class="text-[10px] font-mono text-emerald-400">+{{ file.linesAdded }}</span>
                  <span class="text-[10px] font-mono text-rose-400">-{{ file.linesDeleted }}</span>
                  <button 
                    (click)="inspectFile(file)"
                    class="px-2.5 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer">
                    Inspect
                  </button>
                </div>
              </div>
            }
          </div>

        }
      </div>
    </div>
  `
})
export class ReviewComponent {
  constructor(public state: StateService) {}

  public toggleReview(file: ChangedFile): void {
    this.state.toggleFileReviewed(file.path);
  }

  public getQuestionsCount(filePath: string): number {
    return this.state.getQuestionsForFile(filePath).length;
  }

  public getFilesWithQuestionsCount(): number {
    const files = new Set(this.state.questions().map(q => this.state.normalizePath(q.filePath)));
    return files.size;
  }

  public async copyAllQuestions(): Promise<void> {
    await this.state.copyAllQuestionsToClipboard();
  }

  public getReviewedCount(): number {
    return this.state.currentComparison()?.changedFiles.filter(f => f.isReviewed).length || 0;
  }

  public getReviewPercentage(): number {
    const total = this.state.currentComparison()?.changedFiles.length || 0;
    if (total === 0) return 0;
    return Math.round((this.getReviewedCount() / total) * 100);
  }

  public inspectFile(file: ChangedFile): void {
    this.state.selectFile(file);
    this.state.setWorkspace('explorer');
  }
}
