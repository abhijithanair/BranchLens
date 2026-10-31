import { Component, ElementRef, OnInit, OnDestroy, ViewChild, effect, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import cytoscape, { Core, EventObject } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import fcose from 'cytoscape-fcose';
import { StateService } from '../core/services/state.service';
import { DependencyNode, DependencyEdge, RelationshipType, SourceEvidence, ChangedFile } from '../core/models/models';

cytoscape.use(dagre);
cytoscape.use(fcose);

export interface HoveredEdgeInfo {
  id: string;
  sourceId: string;
  sourceLabel: string;
  targetId: string;
  targetLabel: string;
  relationshipType: RelationshipType;
  isDeterministic: boolean;
  confidence?: number;
  description?: string;
  evidence?: SourceEvidence;
  sourceFile?: ChangedFile;
  targetFile?: ChangedFile;
}

@Component({
  selector: 'app-graph',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="h-full w-full flex bg-[var(--bg-canvas)] overflow-hidden relative select-none">
      
      <!-- Graph Canvas Container -->
      <div class="flex-1 h-full relative flex flex-col">
        
        <!-- Graph Floating Toolbar -->
        <div class="absolute top-3 left-3 z-20 flex items-center space-x-2 bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] p-1.5 rounded-lg shadow-xl text-xs backdrop-blur-sm">
          
          <!-- Layout Selector -->
          <div class="flex items-center space-x-1 border-r border-[var(--border-subtle)] pr-2">
            <span class="text-[10px] text-[var(--text-muted)] font-medium">Layout:</span>
            <select 
              [(ngModel)]="currentLayout" 
              (ngModelChange)="applyLayout()"
              class="bg-transparent text-[var(--text-primary)] font-medium outline-none cursor-pointer text-xs">
              <option value="dagre" class="bg-[var(--bg-surface)]">Hierarchical (Dagre)</option>
              <option value="fcose" class="bg-[var(--bg-surface)]">Clustered (fCoSE)</option>
              <option value="concentric" class="bg-[var(--bg-surface)]">Concentric</option>
            </select>
          </div>

          <!-- Zoom Controls -->
          <button 
            (click)="zoomIn()" 
            title="Zoom In"
            class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="11" y1="8" x2="11" y2="14"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>

          <button 
            (click)="zoomOut()" 
            title="Zoom Out"
            class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>

          <button 
            (click)="fitGraph()" 
            title="Fit to Screen"
            class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>
            </svg>
          </button>

          <!-- Search Node Input -->
          <div class="relative ml-2">
            <input 
              type="text"
              [(ngModel)]="filterQuery"
              (ngModelChange)="onFilterNodes()"
              placeholder="Find node..."
              class="w-32 px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] outline-none" />
          </div>

        </div>

        <!-- Cytoscape Canvas Container -->
        <div #cyContainer class="w-full h-full flex-1"></div>

        <!-- Floating Connection Hover Card (Tooltip) -->
        @if (hoveredEdge(); as hEdge) {
          <div 
            class="absolute z-30 pointer-events-none transition-all duration-75 ease-out"
            [style.left.px]="tooltipPos().x"
            [style.top.px]="tooltipPos().y">
            
            <div class="w-96 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] shadow-2xl backdrop-blur-md p-3.5 text-xs text-[var(--text-primary)] space-y-2.5 pointer-events-auto">
              
              <!-- Card Header: Type Badge & AST Determinism -->
              <div class="flex items-center justify-between">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase border"
                  [ngClass]="getRelationshipBadgeClass(hEdge.relationshipType)">
                  {{ hEdge.relationshipType }}
                </span>

                <div class="flex items-center space-x-1 text-[10px] text-emerald-400 font-medium">
                  <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                  <span>100% Deterministic AST</span>
                </div>
              </div>

              <!-- Connection Trajectory (Source -> Target) -->
              <div class="flex items-center space-x-2 py-1 px-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[11px]">
                <div class="truncate max-w-[130px] font-medium text-[var(--text-primary)]" [title]="hEdge.sourceId">
                  {{ hEdge.sourceLabel }}
                </div>
                <div class="text-indigo-400 font-bold shrink-0">→</div>
                <div class="truncate max-w-[130px] font-medium text-[var(--text-secondary)]" [title]="hEdge.targetId">
                  {{ hEdge.targetLabel }}
                </div>
              </div>

              <!-- How Connection Was Established -->
              <div class="space-y-1">
                <div class="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider flex items-center space-x-1">
                  <svg class="w-3 h-3 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                  </svg>
                  <span>Connection Mechanism</span>
                </div>
                <p class="text-[11px] text-[var(--text-secondary)] leading-relaxed bg-[var(--bg-surface)] p-2 rounded border border-[var(--border-subtle)]">
                  {{ hEdge.evidence?.reason || hEdge.description || 'Static code reference' }}
                </p>
              </div>

              <!-- Connected Code Snippet -->
              <div class="space-y-1">
                <div class="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span class="font-semibold uppercase tracking-wider">Connected Code in Source</span>
                  @if (hEdge.evidence?.lineNumber) {
                    <span class="font-mono text-indigo-400">Line {{ hEdge.evidence?.lineNumber }}</span>
                  }
                </div>

                @if (hEdge.evidence?.codeSnippet) {
                  <pre class="font-mono text-[11px] p-2 rounded bg-black/60 border border-[var(--border-subtle)] text-emerald-300 overflow-x-auto whitespace-pre-wrap select-all font-medium leading-tight"><code>{{ hEdge.evidence?.codeSnippet }}</code></pre>
                } @else {
                  <div class="font-mono text-[10px] p-2 rounded bg-black/40 border border-[var(--border-subtle)] text-[var(--text-muted)] italic">
                    Referenced directly via syntax token in {{ hEdge.sourceLabel }}
                  </div>
                }
              </div>

              <!-- Quick Action Button -->
              <button 
                (click)="inspectEdgeInDiff(hEdge, 'source')"
                class="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-colors shadow-sm cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span>Inspect in Diff Viewer</span>
              </button>

            </div>
          </div>
        }

        <!-- Legend Overlay with Hint -->
        <div class="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 bg-[var(--bg-surface-elevated)]/90 border border-[var(--border-subtle)] px-3 py-1.5 rounded-md text-[10px] text-[var(--text-secondary)] backdrop-blur-sm">
          <div class="flex items-center space-x-1.5">
            <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span>Added</span>
          </div>
          <div class="flex items-center space-x-1.5">
            <span class="w-2 h-2 rounded-full bg-amber-400"></span>
            <span>Modified</span>
          </div>
          <div class="flex items-center space-x-1.5">
            <span class="w-2 h-2 rounded-full bg-rose-400"></span>
            <span>Deleted</span>
          </div>
          <div class="flex items-center space-x-1.5">
            <span class="w-2 h-2 rounded-full bg-purple-400"></span>
            <span>Test</span>
          </div>
          <span class="text-[var(--border-default)]">|</span>
          <div class="flex items-center space-x-1 text-indigo-400 font-medium">
            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
            <span>Hover connection to view code link</span>
          </div>
        </div>

      </div>

      <!-- Right Inspector Panel (Selected Node OR Selected Edge Details) -->
      @if (state.selectedNode(); as node) {
        <div class="w-80 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between shrink-0 overflow-y-auto">
          
          <div class="space-y-4">
            <!-- Header -->
            <div class="flex items-start justify-between pb-3 border-b border-[var(--border-subtle)]">
              <div class="truncate pr-2">
                <div class="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  {{ node.nodeType }}
                </div>
                <h3 class="font-bold text-sm text-[var(--text-primary)] truncate font-mono">
                  {{ node.label }}
                </h3>
              </div>

              <button 
                (click)="state.selectNode(null)"
                class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            <!-- Path & Change Status -->
            <div class="space-y-2 text-xs">
              @if (node.filePath) {
                <div>
                  <div class="text-[10px] text-[var(--text-muted)] mb-0.5">File Path</div>
                  <div class="font-mono text-[11px] text-[var(--text-secondary)] break-all bg-[var(--bg-canvas)] p-2 rounded border border-[var(--border-subtle)]">
                    {{ node.filePath }}
                  </div>
                </div>
              }

              <!-- Status & Churn -->
              <div class="grid grid-cols-2 gap-2 pt-1">
                <div class="bg-[var(--bg-canvas)] p-2 rounded border border-[var(--border-subtle)]">
                  <div class="text-[10px] text-[var(--text-muted)]">Status</div>
                  <div class="font-semibold text-[11px]" 
                    [class.text-emerald-400]="node.changeStatus === 'Added'"
                    [class.text-amber-400]="node.changeStatus === 'Modified'"
                    [class.text-rose-400]="node.changeStatus === 'Deleted'">
                    {{ node.changeStatus }}
                  </div>
                </div>

                <div class="bg-[var(--bg-canvas)] p-2 rounded border border-[var(--border-subtle)]">
                  <div class="text-[10px] text-[var(--text-muted)]">Lines +/-</div>
                  <div class="font-mono font-semibold text-[11px]">
                    <span class="text-emerald-400">+{{ node.linesAdded }}</span>
                    <span class="text-rose-400 ml-1">-{{ node.linesDeleted }}</span>
                  </div>
                </div>
              </div>

              <!-- Degree Metrics -->
              <div class="grid grid-cols-2 gap-2">
                <div class="bg-[var(--bg-canvas)] p-2 rounded border border-[var(--border-subtle)]">
                  <div class="text-[10px] text-[var(--text-muted)]">Dependents (In)</div>
                  <div class="font-bold text-sm text-[var(--text-primary)]">{{ node.inDegree }}</div>
                </div>
                <div class="bg-[var(--bg-canvas)] p-2 rounded border border-[var(--border-subtle)]">
                  <div class="text-[10px] text-[var(--text-muted)]">Dependencies (Out)</div>
                  <div class="font-bold text-sm text-[var(--text-primary)]">{{ node.outDegree }}</div>
                </div>
              </div>

              <!-- Related Test info -->
              @if (node.isTest) {
                <div class="p-2.5 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-300 text-[11px]">
                  Validates implementation code as an automated test fixture.
                </div>
              }
            </div>

          </div>

          <!-- Bottom Action: Open Diff in Explorer -->
          @if (node.filePath) {
            <button 
              (click)="openDiffForNode(node)"
              class="w-full mt-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-colors shadow-sm cursor-pointer">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
              </svg>
              <span>Inspect Diff in Explorer</span>
            </button>
          }

        </div>
      } @else if (selectedEdge(); as edge) {
        <!-- Selected Edge Persistent Details Panel -->
        <div class="w-84 md:w-92 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between shrink-0 overflow-y-auto">
          
          <div class="space-y-4">
            <!-- Header -->
            <div class="flex items-start justify-between pb-3 border-b border-[var(--border-subtle)]">
              <div>
                <div class="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Connection Link
                </div>
                <div class="flex items-center space-x-2">
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase border"
                    [ngClass]="getRelationshipBadgeClass(edge.relationshipType)">
                    {{ edge.relationshipType }}
                  </span>
                </div>
              </div>

              <button 
                (click)="selectedEdge.set(null); clearHighlight()"
                class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            <!-- Connected Endpoints -->
            <div class="space-y-2">
              <div class="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">Connected Files</div>
              
              <!-- Source -->
              <div class="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                <div class="flex items-center justify-between text-[10px]">
                  <span class="text-indigo-400 font-semibold uppercase">Source File</span>
                  @if (edge.evidence?.lineNumber) {
                    <span class="font-mono text-[var(--text-muted)]">Line {{ edge.evidence?.lineNumber }}</span>
                  }
                </div>
                <div class="font-mono text-xs font-semibold text-[var(--text-primary)] break-all">
                  {{ edge.sourceLabel }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)] break-all font-mono">
                  {{ edge.sourceId }}
                </div>
                <button 
                  (click)="inspectEdgeInDiff(edge, 'source')"
                  class="mt-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-medium flex items-center space-x-1 cursor-pointer">
                  <span>Open in Diff</span>
                  <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
              </div>

              <!-- Target -->
              <div class="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                <div class="flex items-center justify-between text-[10px]">
                  <span class="text-emerald-400 font-semibold uppercase">Target File</span>
                </div>
                <div class="font-mono text-xs font-semibold text-[var(--text-primary)] break-all">
                  {{ edge.targetLabel }}
                </div>
                <div class="text-[10px] text-[var(--text-muted)] break-all font-mono">
                  {{ edge.targetId }}
                </div>
                <button 
                  (click)="inspectEdgeInDiff(edge, 'target')"
                  class="mt-1 text-[11px] text-emerald-400 hover:text-emerald-300 font-medium flex items-center space-x-1 cursor-pointer">
                  <span>Open in Diff</span>
                  <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
              </div>
            </div>

            <!-- Connection Mechanism -->
            <div class="space-y-1.5">
              <div class="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">How Connection Was Established</div>
              <div class="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] leading-relaxed">
                {{ edge.evidence?.reason || edge.description || 'Static code relationship identified via syntax tree' }}
              </div>
            </div>

            <!-- Code Snippet -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span class="font-semibold uppercase tracking-wider">Connected Code Snippet</span>
                @if (edge.evidence?.lineNumber) {
                  <span class="font-mono text-indigo-400">Line {{ edge.evidence?.lineNumber }}</span>
                }
              </div>

              @if (edge.evidence?.codeSnippet) {
                <pre class="font-mono text-[11px] p-2.5 rounded-lg bg-black/60 border border-[var(--border-subtle)] text-emerald-300 overflow-x-auto whitespace-pre-wrap select-all font-medium leading-normal"><code>{{ edge.evidence?.codeSnippet }}</code></pre>
              } @else {
                <div class="font-mono text-[11px] p-2.5 rounded-lg bg-black/40 border border-[var(--border-subtle)] text-[var(--text-muted)] italic">
                  Dependency declared in file structure.
                </div>
              }
            </div>

          </div>

          <!-- Bottom Action -->
          <button 
            (click)="inspectEdgeInDiff(edge, 'source')"
            class="w-full mt-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-colors shadow-sm cursor-pointer">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
            </svg>
            <span>Inspect Source in Diff Viewer</span>
          </button>

        </div>
      }

    </div>
  `
})
export class GraphComponent implements OnInit, OnDestroy {
  @ViewChild('cyContainer', { static: true }) cyContainer!: ElementRef;

  private cy?: Core;
  public currentLayout = 'dagre';
  public filterQuery = '';

  public hoveredEdge = signal<HoveredEdgeInfo | null>(null);
  public tooltipPos = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  public selectedEdge = signal<HoveredEdgeInfo | null>(null);

  constructor(public state: StateService) {
    // Re-render graph whenever currentComparison updates
    effect(() => {
      const comp = this.state.currentComparison();
      if (comp && this.cy) {
        this.renderGraph();
      }
    });
  }

  ngOnInit(): void {
    this.initCytoscape();
    if (this.state.currentComparison()) {
      this.renderGraph();
    }
  }

  ngOnDestroy(): void {
    this.cy?.destroy();
  }

  private initCytoscape(): void {
    this.cy = cytoscape({
      container: this.cyContainer.nativeElement,
      boxSelectionEnabled: false,
      autounselectify: false,
      style: [
        // Default Node
        {
          selector: 'node',
          style: {
            'label': 'data(label)',
            'color': '#f8fafc',
            'font-size': '11px',
            'font-family': 'Inter, sans-serif',
            'text-valign': 'center',
            'text-halign': 'center',
            'background-color': '#12151f',
            'border-width': 1.5,
            'border-color': '#2b334d',
            'width': 'label',
            'height': 34,
            'padding': '10px',
            'shape': 'roundrectangle'
          }
        },
        // Compound Folder Containers
        {
          selector: 'node[nodeType = "Folder"]',
          style: {
            'background-color': '#0b0d13',
            'background-opacity': 0.7,
            'border-width': 1.5,
            'border-color': '#283149',
            'border-style': 'dashed',
            'font-size': '10px',
            'color': '#94a3b8',
            'text-valign': 'top',
            'text-halign': 'center',
            'padding': '16px',
            'opacity': 1.0
          }
        },
        // Added File
        {
          selector: 'node[changeStatus = "Added"]',
          style: {
            'border-color': '#10b981',
            'background-color': '#06281e'
          }
        },
        // Modified File
        {
          selector: 'node[changeStatus = "Modified"]',
          style: {
            'border-color': '#f59e0b',
            'background-color': '#291d06'
          }
        },
        // Deleted File
        {
          selector: 'node[changeStatus = "Deleted"]',
          style: {
            'border-color': '#f43f5e',
            'background-color': '#290b12'
          }
        },
        // Test Node
        {
          selector: 'node[isTest = "true"]',
          style: {
            'border-color': '#a855f7',
            'background-color': '#1f0d33'
          }
        },
        // Selected Node Highlight
        {
          selector: 'node:selected',
          style: {
            'border-color': '#6366f1',
            'border-width': 3,
            'opacity': 1
          }
        },
        // Connected Hover on Source/Target Nodes
        {
          selector: 'node.connected-hover',
          style: {
            'border-color': '#38bdf8',
            'border-width': 2.5
          }
        },
        // Edges base
        {
          selector: 'edge',
          style: {
            'width': 2,
            'line-color': '#475569',
            'target-arrow-color': '#475569',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'arrow-scale': 0.85,
            'opacity': 0.8,
            'underlay-color': '#38bdf8',
            'underlay-padding': 6,
            'underlay-opacity': 0
          }
        },
        // Implements / Inherits Edge
        {
          selector: 'edge[relation = "IMPLEMENTS"], edge[relation = "INHERITS"]',
          style: {
            'line-color': '#10b981',
            'target-arrow-color': '#10b981'
          }
        },
        // Depends On / Calls Edge
        {
          selector: 'edge[relation = "DEPENDS_ON"], edge[relation = "CALLS"]',
          style: {
            'line-color': '#f59e0b',
            'target-arrow-color': '#f59e0b'
          }
        },
        // Imports Edge
        {
          selector: 'edge[relation = "IMPORTS"]',
          style: {
            'line-color': '#6366f1',
            'target-arrow-color': '#6366f1'
          }
        },
        // Tests Edge
        {
          selector: 'edge[relation = "TESTS"]',
          style: {
            'line-color': '#a855f7',
            'target-arrow-color': '#a855f7',
            'line-style': 'dashed',
            'width': 2,
            'opacity': 0.95
          }
        },
        // Hovered Edge Effect
        {
          selector: 'edge.edge-hovered',
          style: {
            'line-color': '#38bdf8',
            'target-arrow-color': '#38bdf8',
            'width': 3.5,
            'opacity': 1.0,
            'arrow-scale': 1.1,
            'z-index': 9999,
            'underlay-opacity': 0.2
          }
        },
        // Highlighted Neighborhood
        {
          selector: 'node.highlighted',
          style: {
            'border-color': '#818cf8',
            'border-width': 3,
            'opacity': 1
          }
        },
        {
          selector: 'edge.highlighted',
          style: {
            'line-color': '#818cf8',
            'target-arrow-color': '#818cf8',
            'width': 3,
            'opacity': 1
          }
        },
        // Dimmed Elements (leaves only, never folders!)
        {
          selector: 'node.dimmed:not([nodeType = "Folder"])',
          style: {
            'opacity': 0.2
          }
        },
        {
          selector: 'edge.dimmed',
          style: {
            'opacity': 0.08
          }
        }
      ]
    });

    // Node Selection Handler
    this.cy.on('tap', 'node', (evt: EventObject) => {
      const node = evt.target;
      const data = node.data();
      const depNode = this.state.currentComparison()?.graphNodes.find(n => n.id === data.id);
      this.selectedEdge.set(null);
      this.state.selectNode(depNode || null);
      this.highlightNeighborhood(node);
    });

    // Edge Hover Handlers
    this.cy.on('mouseover', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeHover(edge, evt);
    });

    this.cy.on('mousemove', 'edge', (evt: EventObject) => {
      this.updateTooltipPosition(evt);
    });

    this.cy.on('mouseout', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeMouseOut(edge);
    });

    // Edge Tap (Click) Handler
    this.cy.on('tap', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeTap(edge);
    });

    // Canvas Background Click -> Deselect All
    this.cy.on('tap', (evt: EventObject) => {
      if (evt.target === this.cy) {
        this.clearHighlight();
        this.state.selectNode(null);
        this.selectedEdge.set(null);
        this.hoveredEdge.set(null);
      }
    });
  }

  private renderGraph(): void {
    if (!this.cy) return;
    const comp = this.state.currentComparison();
    if (!comp) return;

    this.cy.elements().remove();

    const elements: cytoscape.ElementDefinition[] = [];

    // Add nodes
    for (const node of comp.graphNodes) {
      elements.push({
        group: 'nodes',
        data: {
          id: node.id,
          label: node.label,
          parent: node.parentId || undefined,
          changeStatus: node.changeStatus,
          nodeType: node.nodeType,
          isTest: node.isTest ? 'true' : 'false'
        }
      });
    }

    // Add Edges with rich edgeModel
    for (const edge of comp.graphEdges) {
      elements.push({
        group: 'edges',
        data: {
          id: edge.id,
          source: edge.sourceId,
          target: edge.targetId,
          relation: edge.relationshipType,
          edgeModel: edge
        }
      });
    }

    this.cy.add(elements);
    this.applyLayout();
  }

  private handleEdgeHover(edge: any, evt: EventObject): void {
    edge.addClass('edge-hovered');
    edge.source().addClass('connected-hover');
    edge.target().addClass('connected-hover');

    const edgeModel: DependencyEdge = edge.data('edgeModel');
    if (!edgeModel) return;

    const comp = this.state.currentComparison();
    const sourceFile = comp?.changedFiles.find(f => f.path === edgeModel.sourceId);
    const targetFile = comp?.changedFiles.find(f => f.path === edgeModel.targetId);

    const info: HoveredEdgeInfo = {
      id: edgeModel.id,
      sourceId: edgeModel.sourceId,
      sourceLabel: this.getBasename(edgeModel.sourceId),
      targetId: edgeModel.targetId,
      targetLabel: this.getBasename(edgeModel.targetId),
      relationshipType: edgeModel.relationshipType,
      isDeterministic: edgeModel.isDeterministic,
      confidence: edgeModel.confidence,
      description: edgeModel.description,
      evidence: edgeModel.evidence,
      sourceFile,
      targetFile
    };

    this.hoveredEdge.set(info);
    this.updateTooltipPosition(evt);
  }

  private handleEdgeMouseOut(edge: any): void {
    edge.removeClass('edge-hovered');
    edge.source().removeClass('connected-hover');
    edge.target().removeClass('connected-hover');
    this.hoveredEdge.set(null);
  }

  private handleEdgeTap(edge: any): void {
    const edgeModel: DependencyEdge = edge.data('edgeModel');
    if (!edgeModel) return;

    const comp = this.state.currentComparison();
    const sourceFile = comp?.changedFiles.find(f => f.path === edgeModel.sourceId);
    const targetFile = comp?.changedFiles.find(f => f.path === edgeModel.targetId);

    const info: HoveredEdgeInfo = {
      id: edgeModel.id,
      sourceId: edgeModel.sourceId,
      sourceLabel: this.getBasename(edgeModel.sourceId),
      targetId: edgeModel.targetId,
      targetLabel: this.getBasename(edgeModel.targetId),
      relationshipType: edgeModel.relationshipType,
      isDeterministic: edgeModel.isDeterministic,
      confidence: edgeModel.confidence,
      description: edgeModel.description,
      evidence: edgeModel.evidence,
      sourceFile,
      targetFile
    };

    this.selectedEdge.set(info);
    this.state.selectNode(null);
    this.highlightEdgeNeighborhood(edge);
  }

  private updateTooltipPosition(evt: EventObject): void {
    const renderedPos = evt.renderedPosition;
    if (!renderedPos) return;

    const container = this.cyContainer?.nativeElement;
    const containerWidth = container ? container.clientWidth : 800;
    const containerHeight = container ? container.clientHeight : 600;

    const tooltipWidth = 384;
    const tooltipHeight = 260;

    let x = renderedPos.x + 16;
    let y = renderedPos.y + 16;

    // Flip to left if near right edge
    if (x + tooltipWidth > containerWidth - 20) {
      x = renderedPos.x - tooltipWidth - 16;
    }
    // Flip upwards if near bottom edge
    if (y + tooltipHeight > containerHeight - 20) {
      y = renderedPos.y - tooltipHeight - 16;
    }

    if (x < 15) x = 15;
    if (y < 15) y = 15;

    this.tooltipPos.set({ x, y });
  }

  public applyLayout(): void {
    if (!this.cy) return;

    let layoutOptions: cytoscape.LayoutOptions;

    if (this.currentLayout === 'dagre') {
      layoutOptions = {
        name: 'dagre',
        rankDir: 'TB',
        nodeDimensionsIncludeLabels: true,
        rankSep: 60,
        nodeSep: 40
      } as any;
    } else if (this.currentLayout === 'fcose') {
      layoutOptions = {
        name: 'fcose',
        quality: 'default',
        randomize: false,
        animate: false,
        nodeDimensionsIncludeLabels: true,
        nodeSeparation: 60
      } as any;
    } else {
      layoutOptions = {
        name: 'concentric',
        concentric: (node: any) => node.degree(),
        levelWidth: () => 2
      } as any;
    }

    this.cy.layout(layoutOptions).run();
    this.cy.fit(undefined, 40);
  }

  public zoomIn(): void {
    if (!this.cy) return;
    this.cy.zoom(this.cy.zoom() * 1.25);
  }

  public zoomOut(): void {
    if (!this.cy) return;
    this.cy.zoom(this.cy.zoom() * 0.8);
  }

  public fitGraph(): void {
    if (!this.cy) return;
    this.cy.fit(undefined, 40);
  }

  public onFilterNodes(): void {
    if (!this.cy) return;
    const q = this.filterQuery.trim().toLowerCase();
    if (!q) {
      this.clearHighlight();
      return;
    }

    const matched = this.cy.nodes('node:not([nodeType = "Folder"])').filter((node: any) => {
      const label = node.data('label') || '';
      return label.toLowerCase().includes(q);
    });

    this.clearHighlight();

    if (matched.length > 0) {
      const activeWithAncestors = matched.add(matched.ancestors());
      this.cy.elements().not(activeWithAncestors).filter('node:not([nodeType = "Folder"]), edge').addClass('dimmed');
      matched.addClass('highlighted');
    }
  }

  private highlightNeighborhood(node: any): void {
    if (!this.cy) return;
    this.clearHighlight();

    // If folder compound node was clicked, highlight it and its immediate children
    if (node.data('nodeType') === 'Folder' || node.isParent()) {
      const descendants = node.descendants();
      const active = node.add(descendants).add(node.ancestors());
      this.cy.elements().not(active).filter('node:not([nodeType = "Folder"]), edge').addClass('dimmed');
      node.addClass('highlighted');
      return;
    }

    const connectedEdges = node.connectedEdges();
    const connectedNeighbors = connectedEdges.connectedNodes();
    
    const activeElements = node
      .add(connectedEdges)
      .add(connectedNeighbors);

    const activeWithAncestors = activeElements.add(activeElements.ancestors());

    this.cy.elements().not(activeWithAncestors).filter('node:not([nodeType = "Folder"]), edge').addClass('dimmed');
    activeElements.addClass('highlighted');
    node.select();
  }

  private highlightEdgeNeighborhood(edge: any): void {
    if (!this.cy) return;
    this.clearHighlight();

    const sourceNode = edge.source();
    const targetNode = edge.target();
    const active = edge.add(sourceNode).add(targetNode);
    const activeWithAncestors = active.add(sourceNode.ancestors()).add(targetNode.ancestors());

    this.cy.elements().not(activeWithAncestors).filter('node:not([nodeType = "Folder"]), edge').addClass('dimmed');
    edge.addClass('highlighted');
    sourceNode.addClass('highlighted');
    targetNode.addClass('highlighted');
  }

  public clearHighlight(): void {
    if (!this.cy) return;
    this.cy.elements().removeClass('highlighted dimmed edge-hovered connected-hover');
  }

  public openDiffForNode(node: DependencyNode): void {
    if (!node.filePath) return;
    const file = this.state.currentComparison()?.changedFiles.find(f => f.path === node.filePath);
    if (file) {
      this.state.selectFile(file);
      this.state.setWorkspace('explorer');
    }
  }

  public inspectEdgeInDiff(edgeInfo: HoveredEdgeInfo, target: 'source' | 'target' = 'source'): void {
    const targetPath = target === 'source' ? edgeInfo.sourceId : edgeInfo.targetId;
    const file = this.state.currentComparison()?.changedFiles.find(f => f.path === targetPath);
    if (file) {
      this.state.selectFile(file);
      this.state.setWorkspace('explorer');
    }
  }

  public getBasename(path: string): string {
    if (!path) return '';
    return path.split(/[\/\\]/).pop() || path;
  }

  public getRelationshipBadgeClass(rel: RelationshipType): string {
    switch (rel) {
      case 'IMPLEMENTS':
      case 'INHERITS':
        return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'DEPENDS_ON':
      case 'CALLS':
        return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
      case 'IMPORTS':
        return 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30';
      case 'TESTS':
        return 'bg-purple-500/15 text-purple-400 border-purple-500/30';
      default:
        return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
    }
  }
}
