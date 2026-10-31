import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { StateService } from '../core/services/state.service';

@Component({
  selector: 'app-insights',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="h-full w-full p-6 bg-[var(--bg-canvas)] overflow-y-auto">
      <div class="max-w-4xl mx-auto space-y-6">
        <div>
          <div class="text-xs uppercase tracking-wider font-semibold text-purple-400 mb-1 flex items-center space-x-1.5">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"></path>
            </svg>
            <span>AI Code Intelligence</span>
          </div>
          <h2 class="text-xl font-bold text-[var(--text-primary)]">
            AI Insights & Impact Analysis
          </h2>
          <p class="text-xs text-[var(--text-secondary)] mt-1">
            Deterministic static analysis results combined with optional local or cloud LLM reasoning.
          </p>
        </div>

        @if (state.currentComparison(); as comp) {
          
          <!-- Static Deterministic Impact Card -->
          <div class="p-5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <h3 class="text-sm font-semibold text-[var(--text-primary)] flex items-center space-x-2">
              <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>Deterministic Impact Report</span>
            </h3>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <div class="text-[10px] text-[var(--text-muted)]">Verified Edges</div>
                <div class="text-lg font-bold text-[var(--text-primary)]">
                  {{ comp.graphEdges.length }}
                </div>
                <div class="text-[10px] text-emerald-400">100% Deterministic AST</div>
              </div>

              <div class="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <div class="text-[10px] text-[var(--text-muted)]">Tested Files</div>
                <div class="text-lg font-bold text-[var(--text-primary)]">
                  {{ getTestedFilesCount() }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)]">Verified test fixtures</div>
              </div>

              <div class="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <div class="text-[10px] text-[var(--text-muted)]">Uncommitted Risk</div>
                <div class="text-lg font-bold" [class.text-amber-400]="comp.uncommittedFilesCount > 0" [class.text-emerald-400]="comp.uncommittedFilesCount === 0">
                  {{ comp.uncommittedFilesCount }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)]">
                  {{ comp.uncommittedFilesCount > 0 ? 'Uncommitted working changes' : 'Clean working tree' }}
                </div>
              </div>
            </div>

            <!-- Missing Tests Warning Check -->
            @if (getUntestedFiles().length > 0) {
              <div class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-start space-x-2">
                <svg class="w-4 h-4 shrink-0 text-amber-400 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path>
                  <line x1="12" y1="9" x2="12" y2="13"></line>
                  <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
                <div>
                  <span class="font-semibold">Review Alert:</span>
                  <span> {{ getUntestedFiles().length }} modified source files have no direct automated test file detected.</span>
                </div>
              </div>
            }
          </div>

          <!-- AI Provider Notice -->
          <div class="p-5 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-purple-300">Semantic AI Summarization</span>
              <span class="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-300">Phase 5 Target</span>
            </div>
            <p class="text-xs text-[var(--text-secondary)] leading-relaxed">
              Provider-independent LLM integration (OpenAI, Anthropic Claude, Ollama local model) will automatically analyze the AST context and generate file-level intent explanations, breaking change alerts, and PR summaries.
            </p>
          </div>

        }
      </div>
    </div>
  `
})
export class InsightsComponent {
  constructor(public state: StateService) {}

  public getTestedFilesCount(): number {
    return this.state.currentComparison()?.changedFiles.filter(f => f.hasTests).length || 0;
  }

  public getUntestedFiles() {
    return this.state.currentComparison()?.changedFiles.filter(f => !f.isTestFile && !f.hasTests) || [];
  }
}
