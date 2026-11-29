import { Component, computed, signal, effect, ChangeDetectorRef, OnInit, OnDestroy, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SafeHtml } from '@angular/platform-browser';
import { StateService } from '../core/services/state.service';
import { ChangedFile, CodeSymbol, LineQuestion } from '../core/models/models';
import { ApiService } from '../core/services/api.service';
import { SyntaxHighlightService } from '../core/services/syntax-highlight.service';
import { ThemeService } from '../core/services/theme.service';

type FilterType = 'All' | 'Modified' | 'Added' | 'Deleted' | 'Tests' | 'Uncommitted';
type ViewMode = 'unified' | 'split';

interface GapInfo {
  gapId: string;
  startOld: number;
  startNew: number;
  endNew: number;
  count: number;
  isTail?: boolean;
}

interface ParsedHunk {
  header: string;
  oldStart: number;
  newStart: number;
  oldEnd: number;
  newEnd: number;
  lines: DiffLine[];
}

interface DiffLine {
  type: 'add' | 'delete' | 'context' | 'header' | 'collapsed' | 'gap-collapse';
  oldLineNumber?: number;
  newLineNumber?: number;
  content: string;
  highlightedHtml?: SafeHtml;
  gapInfo?: GapInfo;
  gapId?: string;
  blockId?: string;
  collapsedCount?: number;
  collapsedStartLine?: number;
  collapsedEndLine?: number;
}

interface SplitDiffRow {
  left?: { lineNum: number; content: string; type: 'delete' | 'context'; highlightedHtml?: SafeHtml };
  right?: { lineNum: number; content: string; type: 'add' | 'context'; highlightedHtml?: SafeHtml };
  isHeader?: boolean;
  headerContent?: string;
  gapInfo?: GapInfo;
  isGapCollapse?: boolean;
  gapId?: string;
  gapCount?: number;
  isCollapsed?: boolean;
  blockId?: string;
  collapsedCount?: number;
  collapsedStartLine?: number;
  collapsedEndLine?: number;
}

@Component({
  selector: 'app-explorer',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="h-full w-full flex bg-[var(--bg-canvas)] overflow-hidden select-none">
      
      <!-- Left Panel: File List & Filters -->
      <div class="w-80 md:w-88 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        
        <!-- Search & Filter Controls -->
        <div class="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
          <!-- Search Input -->
          <div class="relative">
            <svg class="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input 
              type="text"
              [(ngModel)]="searchQuery"
              placeholder="Filter changed files..."
              class="w-full pl-8 pr-3 py-1.5 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-indigo-500 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition-colors font-mono" />
          </div>

          <!-- Status Filter Tabs -->
          <div class="flex items-center space-x-1 overflow-x-auto pb-0.5 text-[11px]">
            @for (f of filters; track f) {
              <button 
                (click)="toggleFilter(f)"
                [class.bg-indigo-600]="isFilterActive(f)"
                [class.text-white]="isFilterActive(f)"
                [class.bg-[var(--bg-canvas)]]="!isFilterActive(f)"
                [class.text-[var(--text-secondary)]]="!isFilterActive(f)"
                class="px-2 py-0.5 rounded text-[10px] font-medium border border-[var(--border-subtle)] transition-all whitespace-nowrap">
                {{ f }}
              </button>
            }
          </div>
        </div>

        <!-- File List Items -->
        <div class="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] select-text">
          @for (file of filteredFiles(); track file.path) {
            <button 
              (click)="onSelectFile(file)"
              (dblclick)="onFileDoubleClick(file)"
              title="Click to inspect diff • Double-click to open in VS Code"
              [class.bg-[var(--bg-surface-elevated)]]="state.selectedFile()?.path === file.path"
              [class.border-l-2]="state.selectedFile()?.path === file.path"
              [class.border-indigo-500]="state.selectedFile()?.path === file.path"
              class="w-full text-left p-3 hover:bg-[var(--bg-surface-hover)] transition-colors flex items-start space-x-2.5 group cursor-pointer">
              
              <!-- Status Icon Badge -->
              <span 
                [class.bg-emerald-500-15]="file.status === 'Added'"
                [class.text-emerald-400]="file.status === 'Added'"
                [class.bg-amber-500-15]="file.status === 'Modified'"
                [class.text-amber-400]="file.status === 'Modified'"
                [class.bg-rose-500-15]="file.status === 'Deleted'"
                [class.text-rose-400]="file.status === 'Deleted'"
                [class.bg-sky-500-15]="file.status === 'Renamed'"
                [class.text-sky-400]="file.status === 'Renamed'"
                class="w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center shrink-0 border border-current/20 mt-0.5">
                {{ file.status[0] }}
              </span>

              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between mb-0.5">
                  <span class="font-medium text-xs text-[var(--text-primary)] group-hover:text-indigo-400 transition-colors truncate">
                    {{ getFileName(file.path) }}
                  </span>
                  
                  <!-- Lines +/- badge -->
                  <div class="flex items-center space-x-1 text-[10px] font-mono shrink-0 ml-1">
                    @if (file.linesAdded > 0) {
                      <span class="text-emerald-400">+{{ file.linesAdded }}</span>
                    }
                    @if (file.linesDeleted > 0) {
                      <span class="text-rose-400">-{{ file.linesDeleted }}</span>
                    }
                  </div>
                </div>

                <div class="text-[10px] text-[var(--text-muted)] truncate font-mono">
                  {{ getDirectory(file.path) }}
                </div>

                <!-- Badges -->
                <div class="flex items-center space-x-1.5 mt-1.5">
                  @if (state.hasQuestions(file.path)) {
                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-amber-500/25 text-amber-300 border border-amber-500/40 font-bold flex items-center space-x-0.5">
                      <span>? Question</span>
                    </span>
                  } @else if (file.isReviewed) {
                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-medium flex items-center space-x-0.5">
                      <svg class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>Reviewed</span>
                    </span>
                  }
                  @if (file.isTestFile) {
                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-purple-500/15 text-purple-400 border border-purple-500/20 font-medium">
                      Test
                    </span>
                  }
                  @if (file.isUncommitted) {
                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-amber-500/15 text-amber-400 border border-amber-500/20 font-medium">
                      Uncommitted
                    </span>
                  }
                </div>
              </div>

            </button>
          } @empty {
            <div class="p-6 text-center text-xs space-y-3">
              <div class="text-[var(--text-muted)]">No changes found between selected branches.</div>
              @if (state.currentComparison(); as comp) {
                <div class="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-2">
                  <div>Did you mean to compare the feature branch against base?</div>
                  <button 
                    (click)="state.swapBranches()"
                    class="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs transition-colors flex items-center justify-center space-x-1.5 mx-auto">
                    <span>Swap to {{ comp.targetRef }} ← {{ comp.baseRef }}</span>
                  </button>
                </div>
              }
            </div>
          }
        </div>

      </div>

      <!-- Right Panel: Diff Viewer & Symbol Outline -->
      <div class="flex-1 h-full flex flex-col bg-[var(--bg-canvas)] overflow-hidden">
        @if (state.selectedFile(); as file) {
          
          <!-- File Details Toolbar -->
          <div class="h-12 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 flex items-center justify-between shrink-0 gap-3">
            <div class="flex items-center space-x-3 truncate min-w-0 max-w-[45%]">
              <span 
                (dblclick)="onFileDoubleClick(file)"
                class="font-mono text-xs font-semibold text-[var(--text-primary)] truncate cursor-pointer hover:text-indigo-400 transition-colors" 
                [title]="file.path + ' (Double-click to open in VS Code)'">
                {{ file.path }}
              </span>
              <span class="px-2 py-0.5 rounded text-[10px] font-medium"
                [class.bg-emerald-500-15]="file.status === 'Added'"
                [class.text-emerald-400]="file.status === 'Added'"
                [class.bg-amber-500-15]="file.status === 'Modified'"
                [class.text-amber-400]="file.status === 'Modified'"
                [class.bg-rose-500-15]="file.status === 'Deleted'"
                [class.text-rose-400]="file.status === 'Deleted'">
                {{ file.status }}
              </span>

              <div class="hidden sm:flex items-center space-x-2 text-[11px] font-mono text-[var(--text-muted)] pl-2 border-l border-[var(--border-subtle)]">
                <span class="text-emerald-400">+{{ file.linesAdded }}</span>
                <span class="text-rose-400">-{{ file.linesDeleted }}</span>
              </div>

              @if (state.currentComparison()?.isMergedBranch) {
                <span class="hidden md:inline-flex px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-sky-500/20 text-sky-300 border border-sky-500/30 items-center space-x-1" title="Branch is merged into base. Showing changes from fork point.">
                  <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
                  <span>Merged (Fork {{ state.currentComparison()?.forkPointRef }})</span>
                </span>
              }

              @if (state.targetDiffLineNumber(); as targetLine) {
                <div class="flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-medium">
                  <span class="w-2 h-2 rounded-full bg-indigo-400 animate-ping shrink-0"></span>
                  <span>Target Line: <strong class="text-white font-mono">{{ targetLine }}</strong> (Connection Evidence)</span>
                  <button 
                    (click)="scrollToTargetLine()"
                    class="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                    title="Re-scroll to line">
                    Jump
                  </button>
                  <button 
                    (click)="state.targetDiffLineNumber.set(null)"
                    class="p-0.5 hover:text-white rounded text-indigo-300 transition-colors cursor-pointer"
                    title="Dismiss line highlight">
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
              }
            </div>

            <!-- View Modes & Actions -->
            <div class="flex items-center space-x-2 shrink-0">
              
              <!-- Hide / Show Questions Toggle (Only visible if questions exist) -->
              @if (state.questions().length > 0) {
                <button 
                  (click)="toggleHideQuestions()"
                  [class.bg-amber-500-15]="!hideQuestions()"
                  [class.text-amber-300]="!hideQuestions()"
                  [class.border-amber-500-30]="!hideQuestions()"
                  [class.bg-[var(--bg-canvas)]]="hideQuestions()"
                  [class.text-[var(--text-muted)]]="hideQuestions()"
                  class="px-2.5 py-1 rounded border border-[var(--border-subtle)] text-xs font-medium flex items-center space-x-1.5 transition-colors cursor-pointer shrink-0"
                  title="{{ hideQuestions() ? 'Show added questions in code' : 'Hide added questions in code' }}">
                  @if (hideQuestions()) {
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                      <line x1="1" y1="1" x2="23" y2="23"></line>
                    </svg>
                    <span>Show Questions</span>
                  } @else {
                    <svg class="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                      <circle cx="12" cy="12" r="3"></circle>
                    </svg>
                    <span>Hide Questions</span>
                  }
                </button>
              }

              <!-- Collapse / Expand Unchanged Context Toggle -->
              <button 
                (click)="toggleCollapseContext()"
                [class.bg-indigo-600]="collapseContext()"
                [class.text-white]="collapseContext()"
                [class.border-indigo-500]="collapseContext()"
                [class.bg-[var(--bg-canvas)]]="!collapseContext()"
                [class.text-[var(--text-secondary)]]="!collapseContext()"
                class="px-2.5 py-1 rounded border border-[var(--border-subtle)] text-[11px] font-medium flex items-center space-x-1.5 transition-colors cursor-pointer shrink-0"
                title="{{ collapseContext() ? 'Show unchanged context lines around edits' : 'Collapse unchanged context lines to focus on edits' }}">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  @if (collapseContext()) {
                    <polyline points="7 13 12 18 17 13"></polyline>
                    <polyline points="7 6 12 11 17 6"></polyline>
                  } @else {
                    <polyline points="17 11 12 6 7 11"></polyline>
                    <polyline points="17 18 12 13 7 18"></polyline>
                  }
                </svg>
                <span class="hidden sm:inline">{{ collapseContext() ? 'Show Context' : 'Collapse Context' }}</span>
              </button>

              <!-- Split / Unified Toggle -->
              <div class="flex items-center bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded p-0.5 text-xs">
                <button 
                  (click)="viewMode.set('unified')"
                  [class.bg-[var(--bg-surface-elevated)]]="viewMode() === 'unified'"
                  [class.text-white]="viewMode() === 'unified'"
                  [class.text-[var(--text-muted)]]="viewMode() !== 'unified'"
                  class="px-2 py-0.5 rounded text-[11px] font-medium transition-colors">
                  Unified
                </button>
                <button 
                  (click)="viewMode.set('split')"
                  [class.bg-[var(--bg-surface-elevated)]]="viewMode() === 'split'"
                  [class.text-white]="viewMode() === 'split'"
                  [class.text-[var(--text-muted)]]="viewMode() !== 'split'"
                  class="px-2 py-0.5 rounded text-[11px] font-medium transition-colors">
                  Split
                </button>
              </div>

              <!-- Toggle Reviewed -->
              <button 
                (click)="state.toggleFileReviewed(file.path)"
                [class.bg-emerald-600]="file.isReviewed"
                [class.text-white]="file.isReviewed"
                [class.bg-[var(--bg-canvas)]]="!file.isReviewed"
                [class.text-[var(--text-secondary)]]="!file.isReviewed"
                class="px-2.5 py-1 rounded border border-[var(--border-subtle)] text-xs font-medium flex items-center space-x-1.5 transition-colors">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>{{ file.isReviewed ? 'Reviewed' : 'Mark Reviewed' }}</span>
              </button>

              <!-- Focus in Graph -->
              <button 
                (click)="state.focusFileInGraph(file.path)"
                title="Focus and zoom on this box in Dependency Graph"
                class="px-2.5 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center space-x-1.5 transition-colors cursor-pointer">
                <svg class="w-3.5 h-3.5 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="18" cy="5" r="3"></circle>
                  <circle cx="6" cy="12" r="3"></circle>
                  <circle cx="18" cy="19" r="3"></circle>
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                </svg>
                <span class="hidden md:inline">Graph</span>
              </button>
            </div>
          </div>

          <!-- Main Diff Body + Symbols Outline Drawer -->
          <div class="flex-1 flex overflow-hidden">
            
            <!-- Code Diff View -->
            <div class="flex-1 overflow-auto bg-[var(--bg-surface)] font-mono text-xs select-text">
              @if (isLoadingDiff()) {
                <div class="flex items-center justify-center h-full text-[var(--text-muted)] space-x-2">
                  <div class="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                  <span>Loading diff...</span>
                </div>
              } @else if (diffLines().length > 0) {
                
                @if (viewMode() === 'unified') {
                  <!-- UNIFIED DIFF VIEW: Single horizontal scroll container with sticky gutters -->
                  <div class="w-fit min-w-full divide-y divide-white/5">
                    @for (line of diffLines(); track $index) {
                      @if (line.type === 'header') {
                        <div class="sticky left-0 bg-indigo-950/60 text-indigo-300 font-semibold px-4 py-1.5 text-[11px] border-y border-indigo-500/20 backdrop-blur-sm z-20 w-full min-w-full flex items-center justify-between gap-4">
                          <span class="truncate">{{ line.content }}</span>
                          @if (line.gapInfo; as gap) {
                            <button 
                              (click)="expandGap(gap)"
                              [disabled]="expandingGapId() === gap.gapId"
                              class="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/30 text-indigo-200 text-[10px] font-medium flex items-center space-x-1 transition-colors cursor-pointer shrink-0 disabled:opacity-50">
                              <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="7 15 12 20 17 15"></polyline>
                                <polyline points="7 9 12 4 17 9"></polyline>
                              </svg>
                              <span>{{ expandingGapId() === gap.gapId ? 'Loading...' : (gap.isTail ? 'Expand remaining context' : 'Expand ' + gap.count + ' unchanged lines') }}</span>
                            </button>
                          }
                        </div>
                      } @else if (line.type === 'gap-collapse') {
                        <div class="sticky left-0 bg-[var(--bg-surface-elevated)]/70 text-[var(--text-muted)] px-4 py-1 text-[10px] border-y border-[var(--border-subtle)] flex items-center justify-between w-full min-w-full">
                          <span class="font-mono">Expanded {{ line.collapsedCount }} unchanged context lines</span>
                          <button 
                            (click)="collapseGap(line.gapId!)"
                            class="px-2 py-0.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] cursor-pointer transition-colors">
                            ▾ Collapse
                          </button>
                        </div>
                      } @else if (line.type === 'collapsed') {
                        <button 
                          (click)="toggleContextBlock(line.blockId!)"
                          class="sticky left-0 w-full min-w-full px-4 py-1 bg-[var(--bg-surface-elevated)]/50 hover:bg-indigo-500/15 text-[var(--text-muted)] hover:text-indigo-300 text-[10px] font-mono flex items-center space-x-2 border-y border-[var(--border-subtle)]/60 cursor-pointer transition-colors text-left">
                          <svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 18 15 12 9 6"></polyline>
                          </svg>
                          <span>{{ line.collapsedCount }} unchanged context line{{ line.collapsedCount === 1 ? '' : 's' }} (Lines {{ line.collapsedStartLine }}–{{ line.collapsedEndLine }}) — Click to expand</span>
                        </button>
                      } @else {
                        @let lineNum = line.type === 'delete' ? line.oldLineNumber : (line.newLineNumber || line.oldLineNumber);
                        @let lineSide = getLineSide(line);
                        <div class="group flex flex-col w-fit min-w-full">
                          <div 
                            [id]="line.newLineNumber ? 'diff-line-new-' + line.newLineNumber : (line.oldLineNumber ? 'diff-line-old-' + line.oldLineNumber : null)"
                            [attr.data-line-number]="lineNum"
                            [class.bg-emerald-500-10]="line.type === 'add' && !isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            [class.bg-rose-500-10]="line.type === 'delete' && !isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            [class.bg-indigo-500-25]="isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            [class.ring-2]="isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            [class.ring-indigo-400]="isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            [class.flash-line-highlight]="isTargetLine(line.newLineNumber, line.oldLineNumber)"
                            class="flex items-center hover:bg-white/[0.03] transition-colors leading-relaxed w-fit min-w-full">
                            
                            <!-- Gutter Sticky on Left -->
                            <div class="sticky left-0 flex items-center bg-[var(--bg-surface)] shrink-0 z-10 border-r border-[var(--border-subtle)] select-none">
                              <!-- Target Line Indicator -->
                              <div class="w-4 flex items-center justify-center">
                                @if (isTargetLine(line.newLineNumber, line.oldLineNumber)) {
                                  <span class="w-2.5 h-2.5 rounded-full bg-indigo-400 shrink-0 shadow-lg shadow-indigo-500/50 animate-pulse" title="Connection Evidence Line"></span>
                                }
                              </div>

                              <!-- Question Button / Badge -->
                              <div class="w-5 flex items-center justify-center">
                                @if (lineNum && hasQuestionOnLine(file.path, lineNum, lineSide)) {
                                  <button 
                                    (click)="toggleQuestionForm(lineNum, lineSide)"
                                    title="Line has questions. Click to view/add."
                                    class="w-4 h-4 rounded bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-black flex items-center justify-center cursor-pointer shadow-sm hover:scale-110 transition-transform">
                                    ?
                                  </button>
                                } @else if (lineNum) {
                                  <button 
                                    (click)="toggleQuestionForm(lineNum, lineSide)"
                                    title="Ask a question about {{ lineSide === 'old' ? 'Old ' : '' }}Line {{ lineNum }}"
                                    class="w-4 h-4 rounded text-amber-400 hover:text-white hover:bg-amber-500/30 text-[10px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                                    ?
                                  </button>
                                }
                              </div>

                              <div class="w-11 text-right pr-2 py-0.5 text-[10px] text-[var(--text-muted)] font-mono">
                                {{ line.oldLineNumber || '' }}
                              </div>
                              <div class="w-11 text-right pr-2 py-0.5 text-[10px] text-[var(--text-muted)] font-mono border-r border-[var(--border-subtle)]">
                                {{ line.newLineNumber || '' }}
                              </div>
                              <div class="w-6 text-center text-xs font-bold"
                                [class.text-emerald-400]="line.type === 'add'"
                                [class.text-rose-400]="line.type === 'delete'"
                                [class.text-[var(--text-muted)]]="line.type === 'context'">
                                {{ line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' ' }}
                              </div>
                            </div>

                            <!-- Code Line (Syntax Highlighted with Monaco, preserves whitespace-pre) -->
                            @if (line.highlightedHtml) {
                              <div class="px-3 py-0.5 whitespace-pre text-[11px] select-text diff-code-line" [innerHTML]="line.highlightedHtml"></div>
                            } @else {
                              <div class="px-3 py-0.5 whitespace-pre text-[11px] select-text"
                                [class.text-emerald-300]="line.type === 'add'"
                                [class.text-rose-300]="line.type === 'delete'"
                                [class.text-[var(--text-primary)]]="line.type === 'context'">
                                {{ line.content }}
                              </div>
                            }
                          </div>

                          <!-- Existing Questions on this Line -->
                          @if (!hideQuestions() && lineNum && getQuestionsOnLine(file.path, lineNum, lineSide); as lineQs) {
                            @for (q of lineQs; track q.id) {
                              <div class="sticky left-0 ml-14 my-1 p-2 rounded-r bg-amber-950/60 border-l-4 border-amber-500 text-xs flex items-start justify-between space-x-3 max-w-2xl shadow-sm z-10">
                                <div class="flex-1 min-w-0">
                                  <div class="flex items-center space-x-2 mb-0.5">
                                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-amber-500/20 text-amber-300 font-bold uppercase tracking-wider">{{ q.side === 'old' ? 'Old Line ' + q.lineNumber : 'Line ' + q.lineNumber }} Question</span>
                                    <span class="text-[10px] text-[var(--text-muted)]">{{ q.createdAt | date:'shortTime' }}</span>
                                  </div>
                                  <p class="text-xs text-amber-100 font-mono select-text">{{ q.question }}</p>
                                </div>
                                <button 
                                  (click)="deleteQuestion(q.id)"
                                  title="Delete question"
                                  class="text-rose-400 hover:text-rose-300 p-1 rounded hover:bg-rose-500/20 transition-colors cursor-pointer shrink-0">
                                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="3 6 5 6 21 6"></polyline>
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                  </svg>
                                </button>
                              </div>
                            }
                          }

                          <!-- Inline Question Form -->
                          @if (isQuestionFormActive(lineNum, lineSide)) {
                            <div class="sticky left-0 ml-14 my-1.5 p-3 rounded-md bg-[var(--bg-canvas)] border border-amber-500/50 shadow-lg max-w-2xl z-10 space-y-2">
                              <div class="flex items-center justify-between">
                                <span class="text-xs font-semibold text-amber-400 flex items-center space-x-1.5">
                                  <span class="w-2 h-2 rounded-full bg-amber-400"></span>
                                  <span>Add Question on {{ lineSide === 'old' ? 'Old ' : '' }}Line {{ lineNum }}</span>
                                </span>
                                <button (click)="closeQuestionForm()" class="text-xs text-[var(--text-muted)] hover:text-white cursor-pointer">✕</button>
                              </div>
                              <textarea 
                                [(ngModel)]="newQuestionText"
                                placeholder="Type your question or clarification for your coding agent (e.g. Why is this check placed before validation?)..."
                                class="w-full p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-amber-500 text-xs text-[var(--text-primary)] font-mono outline-none resize-y min-h-[60px]"></textarea>
                              <div class="flex items-center justify-end space-x-2">
                                <button 
                                  (click)="closeQuestionForm()"
                                  class="px-2.5 py-1 rounded hover:bg-white/5 text-xs text-[var(--text-muted)] cursor-pointer">
                                  Cancel
                                </button>
                                <button 
                                  (click)="submitQuestion(file.path, lineNum, lineSide)"
                                  [disabled]="!newQuestionText.trim()"
                                  class="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-medium text-xs shadow-sm transition-colors cursor-pointer">
                                  Save Question
                                </button>
                              </div>
                            </div>
                          }

                        </div>
                      }
                    }
                  </div>
                } @else {
                  <!-- SPLIT DIFF VIEW: Single horizontal scroll container -->
                  <div class="w-fit min-w-full divide-y divide-white/5">
                    @for (row of splitRows(); track $index) {
                      @if (row.isHeader) {
                        <div class="sticky left-0 bg-indigo-950/60 text-indigo-300 font-semibold px-4 py-1.5 text-[11px] border-y border-indigo-500/20 backdrop-blur-sm z-20 w-full min-w-full flex items-center justify-between gap-4">
                          <span class="truncate">{{ row.headerContent }}</span>
                          @if (row.gapInfo; as gap) {
                            <button 
                              (click)="expandGap(gap)"
                              [disabled]="expandingGapId() === gap.gapId"
                              class="px-2 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/30 text-indigo-200 text-[10px] font-medium flex items-center space-x-1 transition-colors cursor-pointer shrink-0 disabled:opacity-50">
                              <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <polyline points="7 15 12 20 17 15"></polyline>
                                <polyline points="7 9 12 4 17 9"></polyline>
                              </svg>
                              <span>{{ expandingGapId() === gap.gapId ? 'Loading...' : (gap.isTail ? 'Expand remaining context' : 'Expand ' + gap.count + ' unchanged lines') }}</span>
                            </button>
                          }
                        </div>
                      } @else if (row.isGapCollapse) {
                        <div class="sticky left-0 bg-[var(--bg-surface-elevated)]/70 text-[var(--text-muted)] px-4 py-1 text-[10px] border-y border-[var(--border-subtle)] flex items-center justify-between w-full min-w-full">
                          <span class="font-mono">Expanded {{ row.gapCount }} unchanged context lines</span>
                          <button 
                            (click)="collapseGap(row.gapId!)"
                            class="px-2 py-0.5 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] cursor-pointer transition-colors">
                            ▾ Collapse
                          </button>
                        </div>
                      } @else if (row.isCollapsed) {
                        <button 
                          (click)="toggleContextBlock(row.blockId!)"
                          class="sticky left-0 w-full min-w-full px-4 py-1 bg-[var(--bg-surface-elevated)]/50 hover:bg-indigo-500/15 text-[var(--text-muted)] hover:text-indigo-300 text-[10px] font-mono flex items-center space-x-2 border-y border-[var(--border-subtle)]/60 cursor-pointer transition-colors text-left">
                          <svg class="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 18 15 12 9 6"></polyline>
                          </svg>
                          <span>{{ row.collapsedCount }} unchanged context line{{ row.collapsedCount === 1 ? '' : 's' }} (Lines {{ row.collapsedStartLine }}–{{ row.collapsedEndLine }}) — Click to expand</span>
                        </button>
                      } @else {
                        @let rowLine = row.right?.lineNum ?? row.left?.lineNum;
                        @let rowSide = getSplitRowSide(row);
                        <div class="group flex flex-col w-fit min-w-full">
                          <div 
                            [id]="row.right?.lineNum ? 'diff-line-new-' + row.right?.lineNum : (row.left?.lineNum ? 'diff-line-old-' + row.left?.lineNum : null)"
                            [attr.data-line-number]="rowLine"
                            [class.bg-indigo-500-25]="isTargetLine(row.right?.lineNum, row.left?.lineNum)"
                            [class.ring-2]="isTargetLine(row.right?.lineNum, row.left?.lineNum)"
                            [class.ring-indigo-400]="isTargetLine(row.right?.lineNum, row.left?.lineNum)"
                            [class.flash-line-highlight]="isTargetLine(row.right?.lineNum, row.left?.lineNum)"
                            class="grid grid-cols-2 divide-x divide-[var(--border-subtle)] text-[11px] leading-relaxed w-fit min-w-full">
                            
                            <!-- Left Side (Old/Base) -->
                            <div 
                              [class.bg-rose-500-10]="row.left?.type === 'delete'"
                              class="flex items-center">
                              <div class="w-14 text-right pr-2 py-0.5 text-[10px] text-[var(--text-muted)] select-none shrink-0 font-mono border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between pl-1">
                                @if (!row.right && row.left) {
                                  @if (hasQuestionOnLine(file.path, row.left.lineNum, 'old')) {
                                    <button (click)="toggleQuestionForm(row.left.lineNum, 'old')" title="Line has question" class="w-3.5 h-3.5 rounded bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center cursor-pointer shadow-sm">?</button>
                                  } @else {
                                    <button (click)="toggleQuestionForm(row.left.lineNum, 'old')" title="Add question on old line" class="w-3.5 h-3.5 rounded text-amber-400 hover:text-white opacity-0 group-hover:opacity-100 text-[9px] font-bold flex items-center justify-center cursor-pointer">?</button>
                                  }
                                } @else {
                                  <span></span>
                                }
                                <span>{{ row.left?.lineNum || '' }}</span>
                              </div>
                              @if (row.left?.highlightedHtml) {
                                <div class="px-3 py-0.5 whitespace-pre text-[11px] diff-code-line" [innerHTML]="row.left?.highlightedHtml"></div>
                              } @else {
                                <div class="px-3 py-0.5 whitespace-pre text-[11px]"
                                  [class.text-rose-300]="row.left?.type === 'delete'"
                                  [class.text-[var(--text-primary)]]="row.left?.type === 'context'">
                                  {{ row.left?.content || '' }}
                                </div>
                              }
                            </div>

                            <!-- Right Side (New/Target) -->
                            <div 
                              [class.bg-emerald-500-10]="row.right?.type === 'add'"
                              class="flex items-center">
                              <div class="w-14 text-right pr-2 py-0.5 text-[10px] text-[var(--text-muted)] select-none shrink-0 font-mono border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between pl-1">
                                @if (row.right) {
                                  @if (hasQuestionOnLine(file.path, row.right.lineNum, 'new')) {
                                    <button (click)="toggleQuestionForm(row.right.lineNum, 'new')" title="Line has question" class="w-3.5 h-3.5 rounded bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center cursor-pointer shadow-sm">?</button>
                                  } @else {
                                    <button (click)="toggleQuestionForm(row.right.lineNum, 'new')" title="Add question" class="w-3.5 h-3.5 rounded text-amber-400 hover:text-white opacity-0 group-hover:opacity-100 text-[9px] font-bold flex items-center justify-center cursor-pointer">?</button>
                                  }
                                } @else {
                                  <span></span>
                                }
                                <span>{{ row.right?.lineNum || '' }}</span>
                              </div>
                              @if (row.right?.highlightedHtml) {
                                <div class="px-3 py-0.5 whitespace-pre text-[11px] diff-code-line" [innerHTML]="row.right?.highlightedHtml"></div>
                              } @else {
                                <div class="px-3 py-0.5 whitespace-pre text-[11px]"
                                  [class.text-emerald-300]="row.right?.type === 'add'"
                                  [class.text-[var(--text-primary)]]="row.right?.type === 'context'">
                                  {{ row.right?.content || '' }}
                                </div>
                              }
                            </div>

                          </div>

                          <!-- Existing Questions in Split View -->
                          @if (!hideQuestions() && rowLine && getQuestionsOnLine(file.path, rowLine, rowSide); as lineQs) {
                            @for (q of lineQs; track q.id) {
                              <div class="sticky left-0 ml-14 my-1 p-2 rounded-r bg-amber-950/60 border-l-4 border-amber-500 text-xs flex items-start justify-between space-x-3 max-w-2xl shadow-sm z-10">
                                <div class="flex-1 min-w-0">
                                  <div class="flex items-center space-x-2 mb-0.5">
                                    <span class="px-1.5 py-0.2 rounded text-[9px] bg-amber-500/20 text-amber-300 font-bold uppercase tracking-wider">{{ q.side === 'old' ? 'Old Line ' + q.lineNumber : 'Line ' + q.lineNumber }} Question</span>
                                    <span class="text-[10px] text-[var(--text-muted)]">{{ q.createdAt | date:'shortTime' }}</span>
                                  </div>
                                  <p class="text-xs text-amber-100 font-mono select-text">{{ q.question }}</p>
                                </div>
                                <button (click)="deleteQuestion(q.id)" class="text-rose-400 hover:text-rose-300 p-1 cursor-pointer">
                                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="3 6 5 6 21 6"></polyline>
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                  </svg>
                                </button>
                              </div>
                            }
                          }

                          <!-- Inline Form in Split View -->
                          @if (isQuestionFormActive(rowLine, rowSide)) {
                            <div class="sticky left-0 ml-14 my-1.5 p-3 rounded-md bg-[var(--bg-canvas)] border border-amber-500/50 shadow-lg max-w-2xl z-10 space-y-2">
                              <div class="flex items-center justify-between">
                                <span class="text-xs font-semibold text-amber-400 flex items-center space-x-1.5">
                                  <span class="w-2 h-2 rounded-full bg-amber-400"></span>
                                  <span>Add Question on {{ rowSide === 'old' ? 'Old ' : '' }}Line {{ rowLine }}</span>
                                </span>
                                <button (click)="closeQuestionForm()" class="text-xs text-[var(--text-muted)] hover:text-white cursor-pointer">✕</button>
                              </div>
                              <textarea 
                                [(ngModel)]="newQuestionText"
                                placeholder="Type your question or clarification for your coding agent..."
                                class="w-full p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-amber-500 text-xs text-[var(--text-primary)] font-mono outline-none resize-y min-h-[60px]"></textarea>
                              <div class="flex items-center justify-end space-x-2">
                                <button (click)="closeQuestionForm()" class="px-2.5 py-1 rounded hover:bg-white/5 text-xs text-[var(--text-muted)] cursor-pointer">Cancel</button>
                                <button (click)="submitQuestion(file.path, rowLine, rowSide)" [disabled]="!newQuestionText.trim()" class="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-medium text-xs shadow-sm cursor-pointer">Save Question</button>
                              </div>
                            </div>
                          }

                        </div>
                      }
                    }
                  </div>
                }

              } @else {
                <div class="p-8 text-center text-xs text-[var(--text-muted)]">
                  No diff changes to show for this file.
                </div>
              }
            </div>

            <!-- Code Symbols Drawer (Filtered to Changed/Added Lines Only) -->
            @if (getChangedSymbols(file).length > 0) {
              <div class="w-64 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 overflow-y-auto shrink-0 hidden lg:block">
                <div class="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2 flex items-center justify-between">
                  <span>Changed Symbols</span>
                  <span class="text-[9px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-400 font-mono">
                    {{ getChangedSymbols(file).length }}
                  </span>
                </div>

                <div class="space-y-1">
                  @for (sym of getChangedSymbols(file); track sym.id) {
                    <div 
                      (click)="onSymbolClick(file, sym)"
                      (dblclick)="onSymbolDoubleClick(file, sym, $event)"
                      class="p-1.5 rounded hover:bg-[var(--bg-surface-elevated)] transition-colors text-xs flex items-center space-x-2 group cursor-pointer"
                      title="Click to jump to line in diff • Double-click to open in VS Code">
                      <span 
                        [class.bg-amber-500-20]="sym.kind === 'Class'"
                        [class.text-amber-400]="sym.kind === 'Class'"
                        [class.bg-sky-500-20]="sym.kind === 'Interface'"
                        [class.text-sky-400]="sym.kind === 'Interface'"
                        [class.bg-purple-500-20]="sym.kind === 'Method'"
                        [class.text-purple-400]="sym.kind === 'Method'"
                        [class.bg-emerald-500-20]="sym.kind === 'Property'"
                        [class.text-emerald-400]="sym.kind === 'Property'"
                        class="w-4 h-4 rounded text-[9px] font-mono font-bold flex items-center justify-center shrink-0">
                        {{ sym.kind[0] }}
                      </span>
                      <div class="truncate flex-1">
                        <div class="text-[11px] font-mono text-[var(--text-primary)] group-hover:text-indigo-400 transition-colors truncate">
                          {{ sym.name }}
                        </div>
                        @if (sym.span) {
                          <div class="text-[9px] text-[var(--text-muted)] truncate font-mono">
                            Line {{ sym.span.startLine }}
                          </div>
                        }
                      </div>
                    </div>
                  }
                </div>
              </div>
            }

          </div>

        } @else {
          <div class="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] space-y-3 p-8 text-center">
            @if (state.currentComparison()?.totalFilesChanged === 0) {
              <div class="w-10 h-10 rounded-full bg-indigo-500/10 text-indigo-400 flex items-center justify-center mb-1">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="17 1 21 5 17 9"></polyline>
                  <path d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                  <polyline points="7 23 3 19 7 15"></polyline>
                  <path d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                </svg>
              </div>
              <div class="font-semibold text-sm text-[var(--text-primary)]">Zero Differences Detected</div>
              <p class="max-w-md text-xs text-[var(--text-muted)] leading-relaxed">
                The branch <code class="text-emerald-400 font-mono">{{ state.targetBranch() }}</code> has no commits that aren't already included in <code class="text-indigo-400 font-mono">{{ state.baseBranch() }}</code>.
              </p>
              <button 
                (click)="state.swapBranches()"
                class="mt-2 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow-sm transition-all flex items-center space-x-1.5 cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="17 1 21 5 17 9"></polyline>
                  <path d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                  <polyline points="7 23 3 19 7 15"></polyline>
                  <path d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                </svg>
                <span>Swap Base & Compare Branches</span>
              </button>
            } @else {
              <svg class="w-8 h-8 text-[var(--text-muted)] opacity-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
              </svg>
              <span>Select a file from the list to inspect its diff and symbols</span>
            }
          </div>
        }
      </div>

      <!-- Floating Toastr Notification (Preserves button layout & shape) -->
      @if (copyToastMessage(); as toast) {
        <div class="fixed bottom-6 right-6 z-50 flex items-center space-x-2.5 px-4 py-2.5 rounded-lg bg-[var(--bg-surface-elevated)] border border-emerald-500/50 text-emerald-300 text-xs font-semibold shadow-2xl backdrop-blur-md">
          <div class="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </div>
          <span>{{ toast }}</span>
        </div>
      }

    </div>
  `,
  styles: [`
    .bg-emerald-500-15 { background-color: rgba(16, 185, 129, 0.15); }
    .bg-amber-500-15 { background-color: rgba(245, 158, 11, 0.15); }
    .bg-rose-500-15 { background-color: rgba(244, 63, 94, 0.15); }
    .bg-sky-500-15 { background-color: rgba(14, 165, 233, 0.15); }

    .bg-emerald-500-10 { background-color: rgba(16, 185, 129, 0.08); }
    .bg-rose-500-10 { background-color: rgba(244, 63, 94, 0.08); }

    .bg-amber-500-20 { background-color: rgba(245, 158, 11, 0.2); }
    .bg-sky-500-20 { background-color: rgba(14, 165, 233, 0.2); }
    .bg-purple-500-20 { background-color: rgba(168, 85, 247, 0.2); }
    .bg-emerald-500-20 { background-color: rgba(168, 85, 247, 0.2); }

    .bg-indigo-500-25 { background-color: rgba(99, 102, 241, 0.28) !important; }
    @keyframes flashPulse {
      0%, 100% {
        background-color: rgba(99, 102, 241, 0.45);
        box-shadow: 0 0 16px rgba(99, 102, 241, 0.7);
      }
      50% {
        background-color: rgba(99, 102, 241, 0.15);
        box-shadow: 0 0 6px rgba(99, 102, 241, 0.3);
      }
    }
    .flash-line-highlight {
      animation: flashPulse 1.2s ease-in-out 3;
    }
  `]
})
export class ExplorerComponent implements OnInit, OnDestroy {
  public searchQuery = '';
  public activeFilters = signal<Set<FilterType>>(new Set(['All']));
  public filters: FilterType[] = ['All', 'Modified', 'Added', 'Deleted', 'Tests', 'Uncommitted'];
  public viewMode = signal<ViewMode>('unified');
  
  // Reactive Signals for Diff
  public isLoadingDiff = signal<boolean>(false);
  public diffLines = signal<DiffLine[]>([]);
  public splitRows = signal<SplitDiffRow[]>([]);
  public collapseContext = signal<boolean>(false);
  public expandingGapId = signal<string | null>(null);
  private expandedGaps = signal<Set<string>>(new Set());
  private expandedContextBlocks = signal<Set<string>>(new Set());

  // Fast Memory Cache
  private diffCache = new Map<string, string>();
  private fileContentCache = new Map<string, string[]>();
  private parsedHunks: ParsedHunk[] = [];
  private activeRequestId = 0;
  private highlightGeneration = 0;
  private currentLoadedFilePath: string | null = null;
  private currentRawDiff: string | null = null;

  // Questions State
  public activeQuestionTarget = signal<{ lineNum: number; side: 'old' | 'new' } | null>(null);
  public hideQuestions = signal<boolean>(false);
  public newQuestionText = '';
  public copyToastMessage = signal<string | null>(null);

  public toggleHideQuestions(): void {
    this.hideQuestions.update(v => !v);
  }

  ngOnInit(): void {
    // Instant check when opening explorer (continuous polling is managed globally by StateService)
    this.state.quickSyncChangedFiles();
  }

  ngOnDestroy(): void {
    // Cleanup handled globally by StateService
  }

  public getLineSide(line: DiffLine): 'old' | 'new' {
    return line.type === 'delete' ? 'old' : 'new';
  }

  public getSplitRowSide(row: SplitDiffRow): 'old' | 'new' {
    return row.right ? 'new' : 'old';
  }

  public isQuestionFormActive(lineNum: number | undefined, side: 'old' | 'new'): boolean {
    const t = this.activeQuestionTarget();
    return !!lineNum && !!t && t.lineNum === lineNum && t.side === side;
  }

  public toggleQuestionForm(lineNum: number, side: 'old' | 'new' = 'new'): void {
    const current = this.activeQuestionTarget();
    if (current && current.lineNum === lineNum && current.side === side) {
      this.activeQuestionTarget.set(null);
      this.newQuestionText = '';
    } else {
      this.activeQuestionTarget.set({ lineNum, side });
      this.newQuestionText = '';
    }
  }

  public closeQuestionForm(): void {
    this.activeQuestionTarget.set(null);
    this.newQuestionText = '';
  }

  public submitQuestion(filePath: string, lineNum: number | undefined, side: 'old' | 'new' = 'new'): void {
    const text = this.newQuestionText.trim();
    if (!text || !lineNum) return;
    this.state.addQuestion(filePath, lineNum, text, side);
    this.closeQuestionForm();
  }

  public deleteQuestion(id: string): void {
    this.state.deleteQuestion(id);
  }

  public hasQuestionOnLine(filePath: string, lineNum: number, side: 'old' | 'new'): boolean {
    return this.getQuestionsOnLine(filePath, lineNum, side).length > 0;
  }

  public getQuestionsOnLine(filePath: string, lineNum: number, side: 'old' | 'new'): LineQuestion[] {
    const norm = this.state.normalizePath(filePath);
    return this.state.questions().filter(q => {
      if (this.state.normalizePath(q.filePath) !== norm || q.lineNumber !== lineNum) {
        return false;
      }
      if (q.side) {
        return q.side === side;
      }
      // Backward compatibility for questions saved without side: show on 'new' if present, else 'old'
      const hasNewLine = this.diffLines().some(l => l.newLineNumber === lineNum);
      return hasNewLine ? side === 'new' : side === 'old';
    });
  }

  public async copyAllQuestions(): Promise<void> {
    const count = await this.state.copyAllQuestionsToClipboard();
    if (count > 0) {
      this.copyToastMessage.set(`Copied ${count} question${count > 1 ? 's' : ''} to clipboard!`);
      setTimeout(() => {
        this.copyToastMessage.set(null);
      }, 3000);
    }
  }

  public getChangedSymbols(file: ChangedFile): CodeSymbol[] {
    if (!file.symbols || file.symbols.length === 0) return [];
    if (file.status === 'Added') {
      return file.symbols;
    }

    const changedLines = file.changedLineNumbers || [];
    if (changedLines.length === 0) {
      return file.symbols;
    }

    const filtered = file.symbols.filter(sym => {
      if (!sym.span) return false;
      const isClassOrInterface = sym.kind === 'Class' || sym.kind === 'Interface' || sym.kind === 'Namespace';
      if (isClassOrInterface) {
        return changedLines.includes(sym.span.startLine);
      }
      return changedLines.some(l => l >= sym.span!.startLine && l <= sym.span!.endLine);
    });

    return filtered.length > 0 ? filtered : file.symbols;
  }

  public onSymbolClick(file: ChangedFile, sym: CodeSymbol): void {
    if (sym.span?.startLine) {
      this.scrollToLine(sym.span.startLine);
    } else {
      this.state.focusFileInGraph(file.path);
    }
  }

  public scrollToLine(lineNum: number): void {
    setTimeout(() => {
      const el = document.getElementById(`diff-line-new-${lineNum}`) || 
                 document.getElementById(`diff-line-old-${lineNum}`) ||
                 document.querySelector(`[data-line-number="${lineNum}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('flash-line-highlight');
        setTimeout(() => {
          el.classList.remove('flash-line-highlight');
        }, 3000);
      }
    }, 60);
  }

  public isFilterActive(f: FilterType): boolean {
    return this.activeFilters().has(f);
  }

  public toggleFilter(f: FilterType): void {
    if (f === 'All') {
      this.activeFilters.set(new Set(['All']));
      return;
    }

    const current = new Set(this.activeFilters());
    current.delete('All');

    if (current.has(f)) {
      current.delete(f);
    } else {
      current.add(f);
    }

    if (current.size === 0) {
      current.add('All');
    }

    this.activeFilters.set(current);
  }

  public filteredFiles = computed(() => {
    const comp = this.state.currentComparison();
    if (!comp) return [];

    let files = comp.changedFiles;
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      files = files.filter(f => f.path.toLowerCase().includes(q));
    }

    const active = this.activeFilters();
    if (active.has('All')) {
      return files;
    }

    return files.filter(f => {
      for (const filter of active) {
        if (this.matchesFilter(f, filter)) {
          return true;
        }
      }
      return false;
    });
  });

  private matchesFilter(f: ChangedFile, filter: FilterType): boolean {
    switch (filter) {
      case 'Added':
        return f.status === 'Added';
      case 'Modified':
        return f.status === 'Modified';
      case 'Deleted':
        return f.status === 'Deleted';
      case 'Tests':
        return f.isTestFile;
      case 'Uncommitted':
        return f.isUncommitted;
      default:
        return true;
    }
  }

  constructor(
    public state: StateService,
    private api: ApiService,
    private cdr: ChangeDetectorRef,
    private syntaxHighlight: SyntaxHighlightService,
    public theme: ThemeService
  ) {
    effect(() => {
      const selected = this.state.selectedFile();
      const targetLine = this.state.targetDiffLineNumber();
      const rev = this.state.diffRevision(); // Track live revision changes from quick sync
      if (selected) {
        this.loadDiff(selected, rev > 0);
      }
      if (targetLine) {
        this.scrollToTargetLine();
      }
    });

    effect(() => {
      this.theme.isDark();
      if (this.parsedHunks.length > 0) {
        untracked(() => {
          this.rebuildDiffDisplay();
        });
      }
    });
  }

  public isTargetLine(newLine?: number, oldLine?: number): boolean {
    const target = this.state.targetDiffLineNumber();
    if (!target) return false;
    return target === newLine || target === oldLine;
  }

  public scrollToTargetLine(): void {
    const targetLine = this.state.targetDiffLineNumber();
    if (!targetLine) return;

    setTimeout(() => {
      const el = document.getElementById(`diff-line-new-${targetLine}`) || 
                 document.getElementById(`diff-line-old-${targetLine}`) ||
                 document.querySelector(`[data-line-number="${targetLine}"]`);

      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('flash-line-highlight');
        setTimeout(() => {
          el.classList.remove('flash-line-highlight');
        }, 3600);
      }
    }, 120);
  }

  public onSelectFile(file: ChangedFile): void {
    if (this.state.selectedFile()?.path !== file.path) {
      this.closeQuestionForm();
    }
    this.state.selectFile(file);
  }

  public onFileDoubleClick(file: ChangedFile): void {
    if (file.status === 'Deleted') return;
    this.state.openFileInVsCode(file.path);
  }

  public onSymbolDoubleClick(file: ChangedFile, sym: CodeSymbol, event: MouseEvent): void {
    event.stopPropagation();
    if (file.status === 'Deleted') return;
    this.state.openFileInVsCode(file.path, sym.span?.startLine);
  }

  public toggleCollapseContext(): void {
    this.collapseContext.update(v => !v);
    if (!this.collapseContext()) {
      this.expandedContextBlocks.set(new Set());
    }
    this.rebuildDiffDisplay();
  }

  public toggleContextBlock(blockId: string): void {
    const next = new Set(this.expandedContextBlocks());
    if (next.has(blockId)) {
      next.delete(blockId);
    } else {
      next.add(blockId);
    }
    this.expandedContextBlocks.set(next);
    this.rebuildDiffDisplay();
  }

  public async expandGap(gap: GapInfo): Promise<void> {
    const repo = this.state.currentRepository();
    const comp = this.state.currentComparison();
    const file = this.state.selectedFile();
    if (!repo || !comp || !file) return;

    const cacheKey = `${repo.path}:${file.path}:${file.isUncommitted ? 'WORKING' : comp.targetRef}`;
    if (!this.fileContentCache.has(cacheKey)) {
      this.expandingGapId.set(gap.gapId);
      try {
        const res = await this.api.getFileContent(
          repo.path,
          file.path,
          file.isUncommitted ? 'WORKING' : comp.targetRef
        );
        const raw = (res.content || '').replace(/\r\n/g, '\n');
        const split = raw.split('\n');
        if (split.length > 0 && split[split.length - 1] === '') {
          split.pop();
        }
        this.fileContentCache.set(cacheKey, split);
      } catch {
        this.expandingGapId.set(null);
        return;
      } finally {
        this.expandingGapId.set(null);
      }
    }

    const next = new Set(this.expandedGaps());
    next.add(gap.gapId);
    this.expandedGaps.set(next);
    this.rebuildDiffDisplay();
  }

  public collapseGap(gapId: string): void {
    const next = new Set(this.expandedGaps());
    next.delete(gapId);
    this.expandedGaps.set(next);
    this.rebuildDiffDisplay();
  }

  public async loadDiff(file: ChangedFile, forceFresh: boolean = false): Promise<void> {
    const repo = this.state.currentRepository();
    const comp = this.state.currentComparison();
    if (!repo || !comp) return;

    const cacheKey = `${repo.path}:${file.path}:${comp.baseRef}:${comp.targetRef}:${file.isUncommitted}`;
    const isFileSwitch = this.currentLoadedFilePath !== file.path;

    if (isFileSwitch) {
      this.expandedGaps.set(new Set());
      this.expandedContextBlocks.set(new Set());
    }

    // Live uncommitted files or forceFresh must NEVER use stale cache
    if (!forceFresh && !file.isUncommitted && this.diffCache.has(cacheKey)) {
      this.currentLoadedFilePath = file.path;
      const cached = this.diffCache.get(cacheKey)!;
      if (this.currentRawDiff !== cached || isFileSwitch) {
        this.currentRawDiff = cached;
        this.parseDiff(cached);
      }
      this.isLoadingDiff.set(false);
      this.cdr.markForCheck();
      this.scrollToTargetLine();
      return;
    }

    const currentReq = ++this.activeRequestId;

    // ONLY show full-screen loading spinner when switching to a different file or on first render
    if (isFileSwitch || this.diffLines().length === 0) {
      this.isLoadingDiff.set(true);
    }

    try {
      const res = await this.api.getFileDiff(
        repo.path,
        file.path,
        comp.baseRef,
        comp.targetRef,
        file.isUncommitted
      );

      if (currentReq === this.activeRequestId) {
        this.currentLoadedFilePath = file.path;

        if (!file.isUncommitted) {
          this.diffCache.set(cacheKey, res.diff);
        } else {
          this.diffCache.delete(cacheKey);
        }

        // Silent background update: only re-parse if the diff content actually changed!
        if (this.currentRawDiff !== res.diff || isFileSwitch) {
          const contentKey = `${repo.path}:${file.path}:${file.isUncommitted ? 'WORKING' : comp.targetRef}`;
          this.fileContentCache.delete(contentKey);
          this.currentRawDiff = res.diff;
          this.parseDiff(res.diff);
          this.scrollToTargetLine();
        }
      }
    } catch {
      if (currentReq === this.activeRequestId) {
        if (isFileSwitch) {
          this.parsedHunks = [];
          this.diffLines.set([]);
          this.splitRows.set([]);
          this.currentRawDiff = null;
        }
      }
    } finally {
      if (currentReq === this.activeRequestId) {
        this.isLoadingDiff.set(false);
        this.cdr.markForCheck();
      }
    }
  }

  private parseDiff(rawDiff: string): void {
    this.parsedHunks = [];
    if (!rawDiff) {
      this.diffLines.set([]);
      this.splitRows.set([]);
      return;
    }

    const rawLines = rawDiff.replace(/\r\n/g, '\n').split('\n');
    let oldLine = 1;
    let newLine = 1;
    let addedCount = 0;
    let deletedCount = 0;
    let currentHunk: ParsedHunk | null = null;

    for (let idx = 0; idx < rawLines.length; idx++) {
      const raw = rawLines[idx];
      if (raw === '' && idx === rawLines.length - 1) continue;
      if (raw.startsWith('\\')) continue;

      if (raw.startsWith('@@')) {
        if (currentHunk) {
          currentHunk.oldEnd = oldLine;
          currentHunk.newEnd = newLine;
          this.parsedHunks.push(currentHunk);
        }

        const match = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
        if (match) {
          oldLine = parseInt(match[1], 10);
          newLine = parseInt(match[2], 10);
        }

        currentHunk = {
          header: raw,
          oldStart: oldLine,
          newStart: newLine,
          oldEnd: oldLine,
          newEnd: newLine,
          lines: []
        };
        continue;
      }

      // Skip Git metadata headers
      if (
        raw.startsWith('diff --git') ||
        raw.startsWith('index ') ||
        raw.startsWith('--- ') ||
        raw.startsWith('+++ ') ||
        raw.startsWith('new file mode') ||
        raw.startsWith('deleted file mode') ||
        raw.startsWith('similarity index') ||
        raw.startsWith('rename from') ||
        raw.startsWith('rename to')
      ) {
        continue;
      }

      if (!currentHunk) {
        currentHunk = {
          header: '@@ -1,0 +1,0 @@',
          oldStart: oldLine,
          newStart: newLine,
          oldEnd: oldLine,
          newEnd: newLine,
          lines: []
        };
      }

      if (raw.startsWith('+')) {
        addedCount++;
        const text = raw.substring(1);
        currentHunk.lines.push({
          type: 'add',
          newLineNumber: newLine++,
          content: text
        });
      } else if (raw.startsWith('-')) {
        deletedCount++;
        const text = raw.substring(1);
        currentHunk.lines.push({
          type: 'delete',
          oldLineNumber: oldLine++,
          content: text
        });
      } else {
        const text = raw.startsWith(' ') ? raw.substring(1) : raw;
        currentHunk.lines.push({
          type: 'context',
          oldLineNumber: oldLine++,
          newLineNumber: newLine++,
          content: text
        });
      }
    }

    if (currentHunk) {
      currentHunk.oldEnd = oldLine;
      currentHunk.newEnd = newLine;
      this.parsedHunks.push(currentHunk);
    }

    this.rebuildDiffDisplay();

    // Keep active file line counts 100% synchronized with the parsed diff lines
    const activeFile = this.state.selectedFile();
    if (activeFile) {
      if (activeFile.linesAdded !== addedCount || activeFile.linesDeleted !== deletedCount) {
        activeFile.linesAdded = addedCount;
        activeFile.linesDeleted = deletedCount;
        this.cdr.markForCheck();
      }
    }
  }

  private rebuildDiffDisplay(): void {
    const repo = this.state.currentRepository();
    const comp = this.state.currentComparison();
    const file = this.state.selectedFile();
    if (!this.parsedHunks.length) {
      this.diffLines.set([]);
      this.splitRows.set([]);
      return;
    }

    const contentKey = repo && comp && file
      ? `${repo.path}:${file.path}:${file.isUncommitted ? 'WORKING' : comp.targetRef}`
      : '';
    const fullLines = contentKey ? this.fileContentCache.get(contentKey) : undefined;
    const expanded = this.expandedGaps();
    const canExpandGaps = !!file && file.status !== 'Added' && file.status !== 'Deleted';

    const baseLines: DiffLine[] = [];

    for (let idx = 0; idx < this.parsedHunks.length; idx++) {
      const h = this.parsedHunks[idx];
      const prevNewEnd = idx === 0 ? 1 : this.parsedHunks[idx - 1].newEnd;
      const prevOldEnd = idx === 0 ? 1 : this.parsedHunks[idx - 1].oldEnd;
      const gapCount = h.newStart - prevNewEnd;

      if (canExpandGaps && gapCount > 0) {
        const gapId = idx === 0 ? 'gap-before-0' : `gap-between-${idx}`;
        const gapInfo: GapInfo = {
          gapId,
          startOld: prevOldEnd,
          startNew: prevNewEnd,
          endNew: h.newStart - 1,
          count: gapCount
        };

        if (expanded.has(gapId) && fullLines) {
          baseLines.push({
            type: 'gap-collapse',
            gapId,
            content: '',
            collapsedCount: gapCount
          });
          for (let ln = gapInfo.startNew; ln <= gapInfo.endNew; ln++) {
            baseLines.push({
              type: 'context',
              oldLineNumber: gapInfo.startOld + (ln - gapInfo.startNew),
              newLineNumber: ln,
              content: fullLines[ln - 1] ?? ''
            });
          }
          baseLines.push({ type: 'header', content: h.header });
        } else {
          baseLines.push({ type: 'header', content: h.header, gapInfo });
        }
      } else {
        baseLines.push({ type: 'header', content: h.header });
      }

      for (const l of h.lines) {
        baseLines.push({ ...l });
      }
    }

    // Trailing unchanged context after last hunk
    const lastHunk = this.parsedHunks[this.parsedHunks.length - 1];
    if (canExpandGaps && lastHunk) {
      const tailStartNew = lastHunk.newEnd;
      const tailStartOld = lastHunk.oldEnd;
      if (expanded.has('gap-tail') && fullLines) {
        if (tailStartNew <= fullLines.length) {
          const tailCount = fullLines.length - tailStartNew + 1;
          baseLines.push({
            type: 'gap-collapse',
            gapId: 'gap-tail',
            content: '',
            collapsedCount: tailCount
          });
          for (let ln = tailStartNew; ln <= fullLines.length; ln++) {
            baseLines.push({
              type: 'context',
              oldLineNumber: tailStartOld + (ln - tailStartNew),
              newLineNumber: ln,
              content: fullLines[ln - 1] ?? ''
            });
          }
        }
      } else if (!fullLines || tailStartNew <= fullLines.length) {
        const tailCount = fullLines ? fullLines.length - tailStartNew + 1 : 0;
        baseLines.push({
          type: 'header',
          content: '@@ End of diff hunks @@',
          gapInfo: {
            gapId: 'gap-tail',
            startOld: tailStartOld,
            startNew: tailStartNew,
            endNew: fullLines ? fullLines.length : tailStartNew,
            count: tailCount,
            isTail: true
          }
        });
      }
    }

    // Collapse consecutive unchanged context lines when Collapse Context is enabled
    const displayLines: DiffLine[] = [];
    if (!this.collapseContext()) {
      displayLines.push(...baseLines);
    } else {
      const filePath = file?.path ?? '';
      const activeTarget = this.activeQuestionTarget();
      const targetLine = this.state.targetDiffLineNumber();
      let contextBuffer: DiffLine[] = [];

      const flushContext = () => {
        if (contextBuffer.length === 0) return;
        const firstLine = contextBuffer[0].newLineNumber ?? contextBuffer[0].oldLineNumber ?? 0;
        const lastLine = contextBuffer[contextBuffer.length - 1].newLineNumber ?? contextBuffer[contextBuffer.length - 1].oldLineNumber ?? firstLine;
        const blockId = `ctx-${firstLine}-${lastLine}`;

        if (this.expandedContextBlocks().has(blockId)) {
          displayLines.push(...contextBuffer);
        } else {
          displayLines.push({
            type: 'collapsed',
            blockId,
            content: '',
            collapsedCount: contextBuffer.length,
            collapsedStartLine: firstLine,
            collapsedEndLine: lastLine
          });
        }
        contextBuffer = [];
      };

      for (const l of baseLines) {
        if (l.type === 'context') {
          const ln = l.newLineNumber ?? l.oldLineNumber;
          const isPinned =
            (ln !== undefined && targetLine === ln) ||
            (ln !== undefined && activeTarget?.lineNum === ln && activeTarget?.side === 'new') ||
            (ln !== undefined && !!filePath && this.hasQuestionOnLine(filePath, ln, 'new'));

          if (isPinned) {
            flushContext();
            displayLines.push(l);
          } else {
            contextBuffer.push(l);
          }
        } else {
          flushContext();
          displayLines.push(l);
        }
      }
      flushContext();
    }

    // Build SplitDiffRows in lockstep with displayLines
    const splitRows: SplitDiffRow[] = [];
    for (const l of displayLines) {
      if (l.type === 'header') {
        splitRows.push({ isHeader: true, headerContent: l.content, gapInfo: l.gapInfo });
      } else if (l.type === 'gap-collapse') {
        splitRows.push({ isGapCollapse: true, gapId: l.gapId, gapCount: l.collapsedCount });
      } else if (l.type === 'collapsed') {
        splitRows.push({
          isCollapsed: true,
          blockId: l.blockId,
          collapsedCount: l.collapsedCount,
          collapsedStartLine: l.collapsedStartLine,
          collapsedEndLine: l.collapsedEndLine
        });
      } else if (l.type === 'add') {
        splitRows.push({
          right: { lineNum: l.newLineNumber!, content: l.content, type: 'add' }
        });
      } else if (l.type === 'delete') {
        splitRows.push({
          left: { lineNum: l.oldLineNumber!, content: l.content, type: 'delete' }
        });
      } else {
        splitRows.push({
          left: { lineNum: l.oldLineNumber!, content: l.content, type: 'context' },
          right: { lineNum: l.newLineNumber!, content: l.content, type: 'context' }
        });
      }
    }

    this.diffLines.set(displayLines);
    this.splitRows.set(splitRows);

    if (file) {
      void this.applySyntaxHighlighting(displayLines, splitRows, file.path);
    }
  }

  private async applySyntaxHighlighting(
    lines: DiffLine[],
    rows: SplitDiffRow[],
    filePath: string
  ): Promise<void> {
    const gen = ++this.highlightGeneration;
    const isDark = this.theme.isDark();

    const newIndices: number[] = [];
    const newTexts: string[] = [];
    const delIndices: number[] = [];
    const delTexts: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.type === 'add' || l.type === 'context') {
        newIndices.push(i);
        newTexts.push(l.content);
      } else if (l.type === 'delete') {
        delIndices.push(i);
        delTexts.push(l.content);
      }
    }

    const [highlightedNew, highlightedDel] = await Promise.all([
      this.syntaxHighlight.highlightLines(newTexts, filePath, isDark),
      this.syntaxHighlight.highlightLines(delTexts, filePath, isDark)
    ]);

    if (gen !== this.highlightGeneration) return;

    for (let k = 0; k < newIndices.length; k++) {
      const idx = newIndices[k];
      const html = highlightedNew[k];
      lines[idx].highlightedHtml = html;
      const r = rows[idx];
      if (r?.right) r.right.highlightedHtml = html;
      if (r?.left && r.left.type === 'context') r.left.highlightedHtml = html;
    }

    for (let k = 0; k < delIndices.length; k++) {
      const idx = delIndices[k];
      const html = highlightedDel[k];
      lines[idx].highlightedHtml = html;
      const r = rows[idx];
      if (r?.left && r.left.type === 'delete') r.left.highlightedHtml = html;
    }

    this.diffLines.set([...lines]);
    this.splitRows.set([...rows]);
    this.cdr.markForCheck();
  }

  public getFileName(path: string): string {
    const parts = path.split('/');
    return parts[parts.length - 1];
  }

  public getDirectory(path: string): string {
    const parts = path.split('/');
    return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  }
}
