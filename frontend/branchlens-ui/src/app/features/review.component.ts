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
          
          <!-- Progress Bar -->
          <div class="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
            <div class="flex items-center justify-between text-xs font-medium">
              <span class="text-[var(--text-primary)]">Review Progress</span>
              <span class="text-indigo-400 font-mono">{{ getReviewedCount() }} / {{ comp.changedFiles.length }} reviewed ({{ getReviewPercentage() }}%)</span>
            </div>
            <div class="w-full h-2 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
              <div class="h-full bg-indigo-500 transition-all duration-300" [style.width.%]="getReviewPercentage()"></div>
            </div>
          </div>

          <!-- Files Checklist -->
          <div class="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            @for (file of comp.changedFiles; track file.path) {
              <div class="p-3.5 flex items-center justify-between hover:bg-[var(--bg-surface-hover)] transition-colors text-xs">
                <div class="flex items-center space-x-3 truncate">
                  <input 
                    type="checkbox"
                    [checked]="file.isReviewed"
                    (change)="toggleReview(file)"
                    class="w-4 h-4 rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer" />
                  
                  <span [class.line-through]="file.isReviewed" [class.text-[var(--text-muted)]]="file.isReviewed" class="font-mono text-xs text-[var(--text-primary)] truncate">
                    {{ file.path }}
                  </span>
                </div>

                <div class="flex items-center space-x-3 shrink-0">
                  <span class="text-[10px] font-mono text-emerald-400">+{{ file.linesAdded }}</span>
                  <span class="text-[10px] font-mono text-rose-400">-{{ file.linesDeleted }}</span>
                  <button 
                    (click)="inspectFile(file)"
                    class="px-2.5 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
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
    file.isReviewed = !file.isReviewed;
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
