import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StateService } from '../core/services/state.service';
import { ChangedFile, FileCoverageReport, UncoveredBlock } from '../core/models/models';

type CoverageFilter = 'all' | 'uncovered' | 'covered';

@Component({
  selector: 'app-coverage',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="h-full w-full p-6 bg-[var(--bg-canvas)] overflow-y-auto select-none">
      <div class="max-w-5xl mx-auto space-y-6">
        
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div class="text-xs uppercase tracking-wider font-semibold text-emerald-400 mb-1 flex items-center space-x-1.5">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                <polyline points="9 12 11 14 15 10"></polyline>
              </svg>
              <span>Quality & Verification</span>
            </div>
            <h2 class="text-xl font-bold text-[var(--text-primary)] tracking-tight">
              Branch Test Coverage & Uncovered Code
            </h2>
            <p class="text-xs text-[var(--text-secondary)] mt-1">
              Line-level automated test verification and uncovered method discovery for changed files.
            </p>
          </div>

          <!-- Quick Action -->
          @if (state.currentComparison(); as comp) {
            <div class="flex items-center space-x-2">
              <span class="text-xs text-[var(--text-muted)] font-mono">
                {{ comp.baseRef }} → {{ comp.targetRef }}
              </span>
            </div>
          }
        </div>

        @if (state.coverageReport(); as report) {
          
          <!-- Hero Coverage Summary Card -->
          <div class="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm space-y-5">
            
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
              
              <!-- Circular Gauge / Hero Percentage -->
              <div class="flex items-center space-x-4 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <div class="relative w-16 h-16 shrink-0 flex items-center justify-center">
                  <svg class="w-16 h-16 transform -rotate-90" viewBox="0 0 36 36">
                    <path
                      class="text-[var(--bg-surface-elevated)]"
                      stroke-width="3.5"
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                    <path
                      [class.text-emerald-400]="report.overallCoveragePercentage >= 70"
                      [class.text-amber-400]="report.overallCoveragePercentage < 70 && report.overallCoveragePercentage >= 40"
                      [class.text-rose-400]="report.overallCoveragePercentage < 40"
                      stroke-dasharray="100, 100"
                      [attr.stroke-dashoffset]="100 - report.overallCoveragePercentage"
                      stroke-width="3.5"
                      stroke-linecap="round"
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                  </svg>
                  <span class="absolute font-bold font-mono text-sm text-[var(--text-primary)]">
                    {{ report.overallCoveragePercentage }}%
                  </span>
                </div>

                <div>
                  <div class="text-[10px] uppercase font-semibold text-[var(--text-muted)] tracking-wider">
                    Branch Coverage
                  </div>
                  <div class="text-xs font-semibold mt-0.5"
                    [class.text-emerald-400]="report.overallCoveragePercentage >= 70"
                    [class.text-amber-400]="report.overallCoveragePercentage < 70 && report.overallCoveragePercentage >= 40"
                    [class.text-rose-400]="report.overallCoveragePercentage < 40">
                    {{ getCoverageStatusText(report.overallCoveragePercentage) }}
                  </div>
                </div>
              </div>

              <!-- Covered Lines -->
              <div class="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                <div class="text-[10px] text-[var(--text-muted)] font-semibold uppercase tracking-wider flex items-center space-x-1.5">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <span>Covered Lines</span>
                </div>
                <div class="text-xl font-bold font-mono text-emerald-400">
                  {{ report.totalCoveredLines }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)]">
                  Verified by test fixtures
                </div>
              </div>

              <!-- Uncovered Lines -->
              <div class="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                <div class="text-[10px] text-[var(--text-muted)] font-semibold uppercase tracking-wider flex items-center space-x-1.5">
                  <span class="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                  <span>Uncovered Lines</span>
                </div>
                <div class="text-xl font-bold font-mono text-rose-400">
                  {{ report.totalUncoveredLines }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)]">
                  Modified without tests
                </div>
              </div>

              <!-- File Status Count -->
              <div class="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                <div class="text-[10px] text-[var(--text-muted)] font-semibold uppercase tracking-wider">
                  File Breakdown
                </div>
                <div class="text-xs text-[var(--text-primary)] font-medium flex items-center justify-between pt-1">
                  <span>Fully Covered:</span>
                  <span class="font-bold text-emerald-400 font-mono">{{ report.fullyCoveredFilesCount }}</span>
                </div>
                <div class="text-xs text-[var(--text-primary)] font-medium flex items-center justify-between">
                  <span>Uncovered Files:</span>
                  <span class="font-bold text-rose-400 font-mono">{{ report.uncoveredFilesCount }}</span>
                </div>
              </div>

            </div>

            <!-- Overall Progress Bar -->
            <div class="w-full bg-[var(--bg-canvas)] rounded-full h-2 overflow-hidden border border-[var(--border-subtle)] flex">
              <div 
                class="bg-emerald-500 h-full transition-all duration-500" 
                [style.width.%]="report.overallCoveragePercentage">
              </div>
              <div 
                class="bg-rose-500/80 h-full transition-all duration-500" 
                [style.width.%]="100 - report.overallCoveragePercentage">
              </div>
            </div>

          </div>

          <!-- Uncovered Code Alert Banner -->
          @if (report.uncoveredFilesCount > 0) {
            <div class="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-start space-x-3">
              <svg class="w-5 h-5 shrink-0 text-amber-400 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path>
                <line x1="12" y1="9" x2="12" y2="13"></line>
                <line x1="12" y1="17" x2="12.01" y2="17"></line>
              </svg>
              <div class="space-y-1">
                <div class="font-bold text-sm text-amber-200">
                  {{ report.uncoveredFilesCount }} Changed Files Have Uncovered Code
                </div>
                <p class="text-amber-300/90 leading-relaxed text-[11px]">
                  These production files were added or modified in this branch without corresponding automated test coverage. Review the uncovered functions below and add test suites to prevent regressions.
                </p>
              </div>
            </div>
          }

          <!-- Filter Tabs & Search -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <div class="flex items-center space-x-2">
              <button 
                (click)="activeFilter.set('all')"
                [class.bg-indigo-600]="activeFilter() === 'all'"
                [class.text-white]="activeFilter() === 'all'"
                [class.bg-[var(--bg-surface)]]="activeFilter() !== 'all'"
                [class.text-[var(--text-secondary)]]="activeFilter() !== 'all'"
                class="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] transition-colors">
                All Files ({{ report.fileReports.length }})
              </button>

              <button 
                (click)="activeFilter.set('uncovered')"
                [class.bg-rose-600]="activeFilter() === 'uncovered'"
                [class.text-white]="activeFilter() === 'uncovered'"
                [class.bg-[var(--bg-surface)]]="activeFilter() !== 'uncovered'"
                [class.text-[var(--text-secondary)]]="activeFilter() !== 'uncovered'"
                class="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] transition-colors flex items-center space-x-1.5">
                <span>Uncovered Code</span>
                <span class="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-500/20 text-rose-300 font-mono">
                  {{ report.uncoveredFilesCount }}
                </span>
              </button>

              <button 
                (click)="activeFilter.set('covered')"
                [class.bg-emerald-600]="activeFilter() === 'covered'"
                [class.text-white]="activeFilter() === 'covered'"
                [class.bg-[var(--bg-surface)]]="activeFilter() !== 'covered'"
                [class.text-[var(--text-secondary)]]="activeFilter() !== 'covered'"
                class="px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] transition-colors">
                Fully Covered ({{ report.fullyCoveredFilesCount }})
              </button>
            </div>

            <!-- Search input -->
            <div class="relative">
              <input 
                type="text" 
                [(ngModel)]="searchQuery" 
                placeholder="Filter files..." 
                class="w-48 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500" />
            </div>
          </div>

          <!-- Files List -->
          <div class="space-y-4">
            @for (fileRep of filteredReports(); track fileRep.filePath) {
              
              <div class="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden shadow-sm transition-all">
                
                <!-- File Card Header -->
                <div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-subtle)]/60 bg-[var(--bg-surface-elevated)]/30">
                  
                  <div class="space-y-1 truncate pr-2">
                    <div class="flex items-center space-x-2">
                      <span class="font-bold text-sm text-[var(--text-primary)] font-mono truncate">
                        {{ getBasename(fileRep.filePath) }}
                      </span>
                      
                      <!-- Coverage Badge -->
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold font-mono border"
                        [class.bg-emerald-500/15]="fileRep.coveragePercentage >= 70"
                        [class.text-emerald-400]="fileRep.coveragePercentage >= 70"
                        [class.border-emerald-500/30]="fileRep.coveragePercentage >= 70"
                        [class.bg-rose-500/15]="fileRep.coveragePercentage < 40"
                        [class.text-rose-400]="fileRep.coveragePercentage < 40"
                        [class.border-rose-500/30]="fileRep.coveragePercentage < 40">
                        {{ fileRep.coveragePercentage }}% Covered
                      </span>

                      @if (fileRep.hasDirectTests) {
                        <span class="px-1.5 py-0.5 rounded text-[10px] bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center space-x-1">
                          <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                          <span>Tested</span>
                        </span>
                      } @else {
                        <span class="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Missing Test Fixture
                        </span>
                      }
                    </div>

                    <div class="text-[11px] text-[var(--text-muted)] font-mono truncate">
                      {{ fileRep.filePath }}
                    </div>
                  </div>

                  <!-- Right actions & line counts -->
                  <div class="flex items-center space-x-3 shrink-0">
                    <div class="text-right text-[11px] font-mono">
                      <span class="text-emerald-400 font-semibold">+{{ fileRep.coveredLinesCount }} covered</span>
                      @if (fileRep.uncoveredLinesCount > 0) {
                        <span class="text-rose-400 font-semibold ml-2">{{ fileRep.uncoveredLinesCount }} uncovered</span>
                      }
                    </div>

                    <button 
                      (click)="inspectInDiff(fileRep.filePath)"
                      class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center space-x-1.5 transition-colors shadow-sm cursor-pointer">
                      <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                      </svg>
                      <span>Inspect Diff</span>
                    </button>
                  </div>

                </div>

                <!-- Uncovered Code Inspector -->
                @if (fileRep.uncoveredBlocks.length > 0) {
                  <div class="p-4 space-y-3 bg-[var(--bg-canvas)]/40">
                    <div class="text-[10px] font-semibold text-rose-400 uppercase tracking-wider flex items-center space-x-1.5">
                      <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" y1="8" x2="12" y2="12"></line>
                        <line x1="12" y1="16" x2="12.01" y2="16"></line>
                      </svg>
                      <span>Uncovered Methods & Code Blocks (Missing Tests)</span>
                    </div>

                    <div class="space-y-2.5">
                      @for (block of fileRep.uncoveredBlocks; track block.symbolName + block.startLine) {
                        <div class="p-3 rounded-xl bg-[var(--bg-surface)] border border-rose-500/20 space-y-2">
                          
                          <div class="flex items-center justify-between">
                            <div class="flex items-center space-x-2">
                              <span class="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-300 font-semibold uppercase">
                                {{ block.kind }}
                              </span>
                              <span class="font-mono font-bold text-xs text-[var(--text-primary)]">
                                {{ block.symbolName }}
                              </span>
                            </div>

                            <span class="text-[10px] font-mono text-[var(--text-muted)]">
                              Lines {{ block.startLine }} - {{ block.endLine }}
                            </span>
                          </div>

                          <!-- Code Snippet -->
                          @if (block.codeSnippet) {
                            <pre class="font-mono text-[11px] p-2.5 rounded-lg bg-black/60 border border-[var(--border-subtle)] text-rose-300 overflow-x-auto whitespace-pre-wrap select-all font-medium leading-relaxed"><code>{{ block.codeSnippet }}</code></pre>
                          }

                          <!-- Actionable Test Suggestion -->
                          <div class="text-[11px] text-amber-300/90 flex items-center space-x-1.5 pt-0.5">
                            <svg class="w-3.5 h-3.5 text-amber-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                              <path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48 2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48 2.83-2.83"></path>
                            </svg>
                            <span>{{ block.suggestion }}</span>
                          </div>

                        </div>
                      }
                    </div>

                  </div>
                } @else if (fileRep.hasDirectTests) {
                  <div class="p-3 bg-[var(--bg-canvas)]/30 text-[11px] text-[var(--text-muted)] flex items-center space-x-2">
                    <svg class="w-4 h-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                      <polyline points="22 4 12 14.01 9 11.01"></polyline>
                    </svg>
                    <span>All modified lines covered by automated test suite: <code class="font-mono text-purple-300">{{ fileRep.associatedTestFilePath }}</code></span>
                  </div>
                }

              </div>

            }
          </div>

        } @else {
          <!-- Empty State -->
          <div class="p-12 text-center rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
            <svg class="w-12 h-12 text-[var(--text-muted)] mx-auto" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
            </svg>
            <h3 class="font-bold text-base text-[var(--text-primary)]">No Test Coverage Report Available</h3>
            <p class="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
              Open a repository and run a branch comparison to analyze line coverage and uncovered code.
            </p>
          </div>
        }

      </div>
    </div>
  `
})
export class CoverageComponent {
  public activeFilter = signal<CoverageFilter>('all');
  public searchQuery = '';

  constructor(public state: StateService) {}

  public filteredReports = computed(() => {
    const report = this.state.coverageReport();
    if (!report) return [];

    let list = report.fileReports;

    if (this.activeFilter() === 'uncovered') {
      list = list.filter(f => f.uncoveredLinesCount > 0);
    } else if (this.activeFilter() === 'covered') {
      list = list.filter(f => f.coveragePercentage >= 100);
    }

    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase().trim();
      list = list.filter(f => f.filePath.toLowerCase().includes(q));
    }

    return list;
  });

  public getBasename(path: string): string {
    if (!path) return '';
    return path.split(/[\/\\]/).pop() || path;
  }

  public getCoverageStatusText(pct: number): string {
    if (pct >= 80) return 'High Verification';
    if (pct >= 50) return 'Moderate Coverage';
    return 'Low / Missing Tests';
  }

  public inspectInDiff(filePath: string): void {
    const file = this.state.currentComparison()?.changedFiles.find(f => f.path === filePath);
    if (file) {
      this.state.selectFile(file);
      this.state.setWorkspace('explorer');
    }
  }
}
