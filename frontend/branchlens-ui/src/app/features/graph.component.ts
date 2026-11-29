import { Component, ElementRef, OnInit, OnDestroy, ViewChild, effect, untracked, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import cytoscape, { Core, EventObject } from 'cytoscape';
import dagre from 'cytoscape-dagre';
import fcose from 'cytoscape-fcose';
import { StateService } from '../core/services/state.service';
import { ThemeService } from '../core/services/theme.service';
import { 
  DependencyNode, 
  DependencyEdge, 
  RelationshipType, 
  SourceEvidence, 
  ChangedFile, 
  ApiEndpointInfo, 
  ApiCallStep 
} from '../core/models/models';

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
        <div 
          (mousedown)="$event.stopPropagation()"
          (pointerdown)="$event.stopPropagation()"
          (click)="$event.stopPropagation()"
          class="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] p-1.5 rounded-lg shadow-xl text-xs backdrop-blur-md max-w-[calc(100%-24px)]">
          
          <!-- View Mode Toggle: Dependency Graph vs API Route Map -->
          <div class="flex items-center bg-[var(--bg-canvas)] rounded-md p-0.5 border border-[var(--border-subtle)] border-r border-[var(--border-subtle)] pr-0.5">
            <button 
              (click)="setViewMode('dependency')"
              [class.bg-[var(--bg-surface-hover)]]="graphViewMode() === 'dependency'"
              [class.text-indigo-400]="graphViewMode() === 'dependency'"
              [class.font-semibold]="graphViewMode() === 'dependency'"
              [class.text-[var(--text-muted)]]="graphViewMode() !== 'dependency'"
              class="flex items-center space-x-1 px-2 py-1 rounded text-[11px] transition-colors cursor-pointer"
              title="Full structural dependency graph">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="18" cy="5" r="3"></circle>
                <circle cx="6" cy="12" r="3"></circle>
                <circle cx="18" cy="19" r="3"></circle>
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
              </svg>
              <span>Dependency Graph</span>
            </button>

            <button 
              (click)="setViewMode('routemap')"
              [class.bg-indigo-600]="graphViewMode() === 'routemap'"
              [class.text-white]="graphViewMode() === 'routemap'"
              [class.font-semibold]="graphViewMode() === 'routemap'"
              [class.text-[var(--text-muted)]]="graphViewMode() !== 'routemap'"
              class="flex items-center space-x-1 px-2 py-1 rounded text-[11px] transition-colors cursor-pointer"
              title="API Route Map: Select an API Controller & endpoint to see its downstream invocation chain">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="6" cy="19" r="3"></circle>
                <path d="M9 19h8.5a4.5 4.5 0 0 0 0-9H5a3 3 0 0 1 0-6h14"></path>
                <polyline points="16 1 19 4 16 7"></polyline>
              </svg>
              <span>API Route Map</span>
            </button>
          </div>

          <!-- CONTROLS FOR DEPENDENCY GRAPH MODE -->
          @if (graphViewMode() === 'dependency') {
            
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

            <!-- Graph Scope Toggle (Branch Changes vs Full Context) -->
            <div class="flex items-center bg-[var(--bg-canvas)] rounded-md p-0.5 border border-[var(--border-subtle)] border-r border-[var(--border-subtle)] pr-0.5">
              <button 
                (click)="setGraphScope('branch')"
                [class.bg-[var(--bg-surface-hover)]]="graphScope() === 'branch'"
                [class.text-indigo-400]="graphScope() === 'branch'"
                [class.font-semibold]="graphScope() === 'branch'"
                [class.text-[var(--text-muted)]]="graphScope() !== 'branch'"
                class="flex items-center space-x-1 px-2 py-1 rounded text-[11px] transition-colors cursor-pointer"
                title="Default: Show only files modified or added in this branch">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="6" y1="3" x2="6" y2="15"></line>
                  <circle cx="18" cy="6" r="3"></circle>
                  <circle cx="6" cy="18" r="3"></circle>
                  <path d="M18 9a9 9 0 0 1-9 9"></path>
                </svg>
                <span>Branch Changes</span>
              </button>
              <button 
                (click)="setGraphScope('full')"
                [disabled]="state.isFullContextLoading()"
                [class.bg-[var(--bg-surface-hover)]]="graphScope() === 'full'"
                [class.text-cyan-400]="graphScope() === 'full'"
                [class.font-semibold]="graphScope() === 'full'"
                [class.text-[var(--text-muted)]]="graphScope() !== 'full'"
                class="flex items-center space-x-1.5 px-2 py-1 rounded text-[11px] transition-colors cursor-pointer disabled:opacity-60"
                title="Show branch changes plus connected unchanged base repository files">
                @if (state.isFullContextLoading()) {
                  <svg class="w-3.5 h-3.5 animate-spin text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path>
                  </svg>
                  <span>Loading Context...</span>
                } @else {
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="2" y1="12" x2="22" y2="12"></line>
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1 4-10z"></path>
                  </svg>
                  <span>Full Context</span>
                }
              </button>
            </div>

            <!-- Relations Filter Dropdown (All on by default, can turn off individually) -->
            <div class="relative border-r border-[var(--border-subtle)] pr-2">
              <button 
                (click)="toggleRelationsMenu()"
                [class.bg-[var(--bg-surface-hover)]]="isRelationsMenuOpen()"
                class="flex items-center space-x-1.5 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                title="Filter relationship lines in the graph (All enabled by default)">
                <span class="w-2 h-2 rounded-full" [ngClass]="activeRelationKeys().size > 0 ? 'bg-indigo-400' : 'bg-slate-500'"></span>
                <span>Relations ({{ activeRelationKeys().size }}/5)</span>
                <svg class="w-3 h-3 text-[var(--text-muted)] transition-transform" [class.rotate-180]="isRelationsMenuOpen()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>

              <!-- Floating Relations Filter Popover -->
              @if (isRelationsMenuOpen()) {
                <div 
                  (mousedown)="$event.stopPropagation()"
                  (pointerdown)="$event.stopPropagation()"
                  (click)="$event.stopPropagation()"
                  class="absolute top-8 left-0 z-40 w-72 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] p-3 shadow-2xl backdrop-blur-md space-y-2.5 text-xs text-[var(--text-primary)] ring-1 ring-white/10 animate-in fade-in zoom-in-95 duration-100">
                  
                  <div class="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span class="font-semibold text-[11px] text-[var(--text-muted)] uppercase tracking-wider">Edge Relationships</span>
                    <div class="flex items-center space-x-2 text-[10px]">
                      <button (click)="selectAllRelations()" class="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer">All</button>
                      <span class="text-[var(--border-subtle)]">|</span>
                      <button (click)="deselectAllRelations()" class="text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium cursor-pointer">None</button>
                    </div>
                  </div>

                  <div class="space-y-1.5">
                    <!-- Calls -->
                    <label class="flex items-center justify-between p-1.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer transition-colors">
                      <div class="flex items-center space-x-2">
                        <input type="checkbox" [checked]="isRelationActive('CALLS')" (change)="toggleRelation('CALLS')" class="rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer">
                        <span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
                        <span class="font-medium text-[11px]">Method Calls</span>
                      </div>
                      <span class="text-[10px] text-amber-400/80 font-mono font-medium">CALLS</span>
                    </label>

                    <!-- Injections -->
                    <label class="flex items-center justify-between p-1.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer transition-colors">
                      <div class="flex items-center space-x-2">
                        <input type="checkbox" [checked]="isRelationActive('DEPENDS_ON')" (change)="toggleRelation('DEPENDS_ON')" class="rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer">
                        <span class="w-2.5 h-2.5 rounded-full bg-orange-400"></span>
                        <span class="font-medium text-[11px]">DI / Dependencies</span>
                      </div>
                      <span class="text-[10px] text-orange-400/80 font-mono font-medium">DEPENDS_ON</span>
                    </label>

                    <!-- Inheritance -->
                    <label class="flex items-center justify-between p-1.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer transition-colors">
                      <div class="flex items-center space-x-2">
                        <input type="checkbox" [checked]="isRelationActive('INHERITANCE')" (change)="toggleRelation('INHERITANCE')" class="rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer">
                        <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
                        <span class="font-medium text-[11px]">Interfaces & Classes</span>
                      </div>
                      <span class="text-[10px] text-emerald-400/80 font-mono font-medium">IMPLEMENTS</span>
                    </label>

                    <!-- Tests -->
                    <label class="flex items-center justify-between p-1.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer transition-colors">
                      <div class="flex items-center space-x-2">
                        <input type="checkbox" [checked]="isRelationActive('TESTS')" (change)="toggleRelation('TESTS')" class="rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer">
                        <span class="w-2.5 h-2.5 rounded-full bg-purple-400"></span>
                        <span class="font-medium text-[11px]">Test Lines</span>
                      </div>
                      <span class="text-[10px] text-purple-400/80 font-mono font-medium">TESTS</span>
                    </label>

                    <!-- Imports -->
                    <label class="flex items-center justify-between p-1.5 rounded hover:bg-[var(--bg-surface)] cursor-pointer transition-colors">
                      <div class="flex items-center space-x-2">
                        <input type="checkbox" [checked]="isRelationActive('IMPORTS')" (change)="toggleRelation('IMPORTS')" class="rounded border-[var(--border-default)] text-indigo-600 focus:ring-0 cursor-pointer">
                        <span class="w-2.5 h-2.5 rounded-full bg-indigo-400"></span>
                        <span class="font-medium text-[11px]">Module Imports</span>
                      </div>
                      <span class="text-[10px] text-indigo-400/80 font-mono font-medium">IMPORTS</span>
                    </label>
                  </div>

                </div>
              }
            </div>

            <!-- Search Node Input -->
            <div class="relative ml-1">
              <input 
                type="text"
                [(ngModel)]="filterQuery"
                (ngModelChange)="onFilterNodes()"
                placeholder="Find node..."
                class="w-28 px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] outline-none" />
            </div>

          } @else {

            <!-- CONTROLS FOR API ROUTE MAP MODE -->
            
            <!-- Controller Selector -->
            <div class="flex items-center space-x-1.5 border-r border-[var(--border-subtle)] pr-2">
              <span class="text-[10px] text-purple-300 font-semibold uppercase tracking-wider">Controller:</span>
              <select 
                [(ngModel)]="selectedControllerName" 
                (ngModelChange)="onControllerChange($event)"
                class="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[var(--text-primary)] font-medium outline-none cursor-pointer text-xs max-w-[180px] truncate">
                @for (ctrl of availableControllers(); track ctrl.name) {
                  <option [value]="ctrl.name" class="bg-[var(--bg-surface)]">{{ ctrl.name }} ({{ ctrl.count }} calls)</option>
                }
                @if (availableControllers().length === 0) {
                  <option value="" disabled class="bg-[var(--bg-surface)]">No Controllers Found</option>
                }
              </select>
            </div>

            <!-- Endpoint / Action Selector -->
            <div class="flex items-center space-x-1.5 border-r border-[var(--border-subtle)] pr-2">
              <span class="text-[10px] text-cyan-300 font-semibold uppercase tracking-wider">API Action:</span>
              <select 
                [(ngModel)]="selectedEndpointId" 
                (ngModelChange)="onEndpointChange($event)"
                class="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[var(--text-primary)] font-medium outline-none cursor-pointer text-xs max-w-[220px] truncate">
                @for (ep of currentControllerEndpoints(); track ep.id) {
                  <option [value]="ep.id" class="bg-[var(--bg-surface)]">
                    [{{ ep.httpVerb }}] {{ ep.actionName }} ({{ ep.routeTemplate || '/' + ep.actionName }})
                  </option>
                }
                @if (currentControllerEndpoints().length === 0) {
                  <option value="" disabled class="bg-[var(--bg-surface)]">No Actions Available</option>
                }
              </select>
            </div>

            <!-- Route Stats Badge -->
            @if (currentEndpoint(); as ep) {
              <div class="flex items-center space-x-2 px-2 py-1 rounded bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-[11px] font-mono">
                <span class="px-1.5 py-0.2 rounded text-[10px] font-bold border" [ngClass]="getHttpVerbBadgeClass(ep.httpVerb)">{{ ep.httpVerb }}</span>
                <span class="font-medium text-[var(--text-primary)]">{{ ep.routeTemplate }}</span>
                <span class="text-[var(--border-subtle)]">|</span>
                <span class="text-cyan-400 font-bold">{{ getValidDownstreamCalls(ep).length }} Calls</span>
              </div>
            }

            <!-- Focus Route Button -->
            <button 
              (click)="fitRoute()" 
              class="flex items-center space-x-1 px-2 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[11px] text-cyan-300 transition-colors cursor-pointer"
              title="Center and fit API Route Map on screen">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>
              </svg>
              <span>Fit Route</span>
            </button>

          }

          <!-- Zoom Controls (Common) -->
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

        </div>

        <!-- Connection Focus Header Banner (when node(s) are selected in dependency mode) -->
        @if (graphViewMode() === 'dependency' && selectedNodeIds().length > 0) {
          <div 
            (mousedown)="$event.stopPropagation()"
            (pointerdown)="$event.stopPropagation()"
            (click)="$event.stopPropagation()"
            class="absolute top-14 left-3 z-20 flex flex-wrap items-center gap-2.5 bg-[var(--bg-surface-elevated)] border border-indigo-500/40 px-3.5 py-1.5 rounded-lg shadow-2xl text-xs backdrop-blur-md">
            
            <!-- Selection Label (Single or Multi) -->
            <div class="flex items-center space-x-1.5 font-semibold font-mono text-[11px] border-r border-[var(--border-subtle)] pr-2.5">
              <span class="w-2 h-2 rounded-full bg-indigo-500 animate-pulse"></span>
              @if (selectedNodeIds().length === 1) {
                <span class="truncate max-w-[160px] text-[var(--text-primary)]">{{ getSelectedNodeLabel() }}</span>
              } @else {
                <span class="text-indigo-300 font-bold">{{ selectedNodeIds().length }} Boxes Selected</span>
                <span class="text-[9px] px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-sans">Ctrl+Click</span>
              }
            </div>

            <!-- Outgoing Indicator (Cyan) -->
            <div class="flex items-center space-x-1.5 font-medium text-cyan-500" title="Outgoing connections: files called or depended on">
              <span class="w-2.5 h-2.5 rounded-full bg-cyan-500"></span>
              <span>Outgoing:</span>
              <span class="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-500 font-mono text-[11px] font-bold">{{ outgoingCount() }}</span>
            </div>

            <span class="text-[var(--border-subtle)]">|</span>

            <!-- Incoming Indicator (Purple) -->
            <div class="flex items-center space-x-1.5 font-medium text-purple-500" title="Incoming connections: files that call or test these boxes">
              <span class="w-2.5 h-2.5 rounded-full bg-purple-500"></span>
              <span>Incoming:</span>
              <span class="px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-500 font-mono text-[11px] font-bold">{{ incomingCount() }}</span>
            </div>

            <!-- Inspect in Changes Explorer & Zoom Actions -->
            @if (canInspectSelectedNode()) {
              <span class="text-[var(--border-subtle)]">|</span>

              <button 
                (click)="inspectSelectedNode()"
                class="flex items-center space-x-1.5 px-2.5 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-indigo-500/40 hover:border-indigo-400 text-indigo-500 hover:text-indigo-400 text-[11px] font-medium transition-colors cursor-pointer shadow-sm"
                title="Inspect this file in Changes Explorer">
                <svg class="w-3.5 h-3.5 text-indigo-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                  <line x1="16" y1="13" x2="8" y2="13"></line>
                  <line x1="16" y1="17" x2="8" y2="17"></line>
                  <polyline points="10 9 9 9 8 9"></polyline>
                </svg>
                <span>Inspect</span>
              </button>
            } @else {
              <span class="text-[var(--border-subtle)]">|</span>
            }

            <button 
              (click)="zoomToSelectedBlock()"
              class="flex items-center space-x-1.5 px-2.5 py-1 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-cyan-500/40 hover:border-cyan-400 text-cyan-500 hover:text-cyan-400 text-[11px] font-medium transition-colors cursor-pointer shadow-sm"
              title="Zoom and center on the selected block(s)">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="11" y1="8" x2="11" y2="14"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
              <span>Zoom</span>
            </button>

            <span class="text-[var(--border-subtle)]">|</span>

            <!-- Reset Selection Button -->
            <button 
              (click)="deselectAll()"
              class="ml-0.5 p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Reset highlight (Show all)">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
        }

        <!-- API Route Call Sequence Breadcrumb Bar (in routemap mode) -->
        @if (graphViewMode() === 'routemap' && currentEndpoint(); as ep) {
          <div 
            (mousedown)="$event.stopPropagation()"
            (pointerdown)="$event.stopPropagation()"
            (click)="$event.stopPropagation()"
            class="absolute bottom-12 left-3 right-3 z-20 flex items-center space-x-2 bg-[var(--bg-surface-elevated)]/95 border border-indigo-500/40 p-2 rounded-xl backdrop-blur-md shadow-2xl overflow-x-auto max-w-[calc(100%-24px)]">
            
            <!-- Route Chain Label -->
            <div class="flex items-center space-x-1.5 px-2 py-1 rounded bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-semibold text-[11px] shrink-0">
              <svg class="w-3.5 h-3.5 text-indigo-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="6" cy="19" r="3"></circle>
                <path d="M9 19h8.5a4.5 4.5 0 0 0 0-9H5a3 3 0 0 1 0-6h14"></path>
                <polyline points="16 1 19 4 16 7"></polyline>
              </svg>
              <span>API Route Flow:</span>
            </div>

            <!-- Controller Entrypoint Step -->
            <button 
              (click)="focusNodeOnCanvas(ep.controllerFilePath || ep.controllerName)"
              class="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-purple-950/60 hover:bg-purple-900/60 border border-purple-500/40 text-purple-200 text-xs transition-colors cursor-pointer shrink-0"
              title="API Entrypoint Controller Action">
              <span class="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-purple-500/20 border border-purple-500/40 text-purple-300">Controller</span>
              <span class="font-mono font-semibold">{{ ep.controllerName }}.{{ ep.actionName }}()</span>
            </button>

            <!-- Arrow -->
            <span class="text-indigo-400 font-bold text-xs shrink-0">──►</span>

            <!-- Downstream Steps -->
            @for (step of getValidDownstreamCalls(ep); track step.targetTypeName + step.stepOrder; let idx = $index) {
              <button 
                (click)="selectRouteStep(step, idx)"
                [class.ring-2]="activeRouteStepIndex() === idx"
                [class.ring-cyan-400]="activeRouteStepIndex() === idx"
                class="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-xs transition-all cursor-pointer shrink-0">
                <span class="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] flex items-center justify-center font-mono font-bold">{{ idx + 1 }}</span>
                <span class="px-1.5 py-0.2 rounded text-[9px] font-medium" [ngClass]="getRoleBadgeClass(step.stepRole)">{{ step.stepRole }}</span>
                <span class="font-mono font-medium text-[var(--text-primary)]">{{ step.targetTypeName }}</span>
                @if (step.memberName && step.memberName !== 'new' && step.memberName !== 'dependency') {
                  <span class="font-mono text-cyan-400 font-bold text-[11px]">.{{ step.memberName }}()</span>
                }
              </button>

              @if (idx < getValidDownstreamCalls(ep).length - 1) {
                <span class="text-cyan-500/60 font-bold text-xs shrink-0">──►</span>
              }
            }

            @if (getValidDownstreamCalls(ep).length === 0) {
              <span class="text-xs text-[var(--text-muted)] italic px-2">Direct downstream method calls extracted automatically.</span>
            }

          </div>
        }

        <!-- Floating Route Step Detail Card (Where it is called) -->
        @if (selectedRouteStep(); as step) {
          <div 
            (mousedown)="$event.stopPropagation()"
            (pointerdown)="$event.stopPropagation()"
            (click)="$event.stopPropagation()"
            class="absolute top-16 right-3 z-30 w-96 rounded-xl bg-[var(--bg-surface-elevated)] border border-cyan-500/40 shadow-2xl backdrop-blur-md p-4 text-xs text-[var(--text-primary)] space-y-3 ring-1 ring-cyan-500/20 animate-in fade-in zoom-in-95 duration-150">
            
            <div class="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
              <div class="flex items-center space-x-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase border" [ngClass]="getRoleBadgeClass(step.stepRole)">
                  {{ step.stepRole }}
                </span>
                <span class="font-mono font-bold text-cyan-300 text-xs">{{ step.targetTypeName }}</span>
              </div>
              <button 
                (click)="selectedRouteStep.set(null); activeRouteStepIndex.set(-1)" 
                class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            <!-- Call Mechanism & Line Info -->
            <div class="space-y-1">
              <div class="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span class="font-semibold uppercase tracking-wider">Where Called in Action</span>
                @if (step.lineNumber) {
                  <span class="font-mono text-cyan-400 font-bold bg-cyan-500/10 px-1.5 py-0.2 rounded border border-cyan-500/20">Line {{ step.lineNumber }}</span>
                }
              </div>
              <p class="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface)] p-2 rounded border border-[var(--border-subtle)]">
                {{ step.reason }}
              </p>
            </div>

            <!-- Connected Code Snippet -->
            <div class="space-y-1">
              <span class="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">Invoked Code Statement</span>
              @if (step.codeSnippet) {
                <pre class="font-mono text-[11px] p-2 rounded bg-black/60 border border-[var(--border-subtle)] text-emerald-300 overflow-x-auto whitespace-pre-wrap select-all font-medium leading-tight"><code>{{ step.codeSnippet }}</code></pre>
              }
            </div>

            <!-- Inspect in Diff Action Button -->
            <button 
              (click)="inspectRouteStepInDiff(step)"
              class="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition-colors shadow-md cursor-pointer">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
              </svg>
              <span>Inspect Line {{ step.lineNumber ? step.lineNumber : '' }} in Diff Viewer</span>
            </button>

          </div>
        }

        <!-- Cytoscape Canvas Container -->
        <div #cyContainer class="w-full h-full flex-1"></div>

        <!-- Floating Connection Hover Card (Tooltip & Pinned Card) -->
        @if (hoveredEdge(); as hEdge) {
          <div 
            class="absolute z-30 pointer-events-none transition-all duration-75 ease-out"
            [style.left.px]="tooltipPos().x"
            [style.top.px]="tooltipPos().y">
            
            <div 
              (mouseenter)="onCardMouseEnter()"
              (mouseleave)="onCardMouseLeave()"
              class="w-96 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] shadow-2xl backdrop-blur-md p-3.5 text-xs text-[var(--text-primary)] space-y-2.5 pointer-events-auto ring-1 ring-white/10">
              
              <!-- Card Header: Type Badge, AST Determinism & Pin / Close Button -->
              <div class="flex items-center justify-between">
                <div class="flex items-center space-x-1.5">
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase border"
                    [ngClass]="getRelationshipBadgeClass(hEdge.relationshipType)">
                    {{ hEdge.relationshipType }}
                  </span>
                  @if (isCardPinned()) {
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-medium bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center space-x-0.5 shadow-sm">
                      <span>📌 Pinned</span>
                    </span>
                  }
                </div>

                <div class="flex items-center space-x-2">
                  <div class="flex items-center space-x-1 text-[10px] text-emerald-400 font-medium">
                    <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>100% AST</span>
                  </div>

                  <button 
                    (click)="deselectAll()"
                    class="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    title="Close card (or click outside on canvas)">
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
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
                    <span class="font-mono text-indigo-400 font-bold bg-indigo-500/10 px-1.5 py-0.2 rounded border border-indigo-500/20">Line {{ hEdge.evidence?.lineNumber }}</span>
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
                class="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition-colors shadow-md cursor-pointer">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span>Inspect Line {{ hEdge.evidence?.lineNumber ? hEdge.evidence?.lineNumber : '' }} in Diff Viewer</span>
              </button>

            </div>
          </div>
        }

        <!-- Legend Overlay with Keyboard Hint -->
        <div 
          (mousedown)="$event.stopPropagation()"
          (pointerdown)="$event.stopPropagation()"
          (click)="$event.stopPropagation()"
          class="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 bg-[var(--bg-surface-elevated)]/95 border border-[var(--border-default)] px-3 py-1.5 rounded-md text-[10px] text-[var(--text-secondary)] backdrop-blur-md shadow-lg">
          @if (graphViewMode() === 'dependency') {
            <div class="flex items-center space-x-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-emerald-500"></span>
              <span>Added</span>
            </div>
            <div class="flex items-center space-x-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-amber-500"></span>
              <span>Modified</span>
            </div>
            <div class="flex items-center space-x-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-rose-500"></span>
              <span>Deleted</span>
            </div>
            <div class="flex items-center space-x-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-purple-500"></span>
              <span>Test</span>
            </div>
            <span class="text-[var(--border-default)]">|</span>
            <div class="flex items-center space-x-1.5 font-medium text-cyan-400">
              <span class="w-2.5 h-2.5 rounded-sm border border-cyan-400 bg-cyan-500/20"></span>
              <span>Outgoing Target (Cyan)</span>
            </div>
            <div class="flex items-center space-x-1.5 font-medium text-purple-400">
              <span class="w-2.5 h-2.5 rounded-sm border border-purple-400 bg-purple-500/20"></span>
              <span>Incoming Source (Purple)</span>
            </div>
            <span class="text-[var(--border-default)]">|</span>
            <div class="flex items-center space-x-1 text-indigo-400 font-mono text-[9px]">
              <kbd class="px-1 py-0.2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">Ctrl</kbd>
              <span>+ Click to multi-select</span>
            </div>
          } @else {
            <div class="flex items-center space-x-1.5 font-medium text-purple-400">
              <span class="w-2.5 h-2.5 rounded-full bg-purple-500"></span>
              <span>API Controller Entry</span>
            </div>
            <div class="flex items-center space-x-1.5 font-medium text-cyan-400">
              <span class="w-2.5 h-2.5 rounded-full bg-cyan-400"></span>
              <span>Downstream Service / Repo</span>
            </div>
            <div class="flex items-center space-x-1.5 font-medium text-cyan-300">
              <span class="w-3 h-0.5 bg-cyan-400"></span>
              <span>Invocation Path</span>
            </div>
          }
        </div>

      </div>

      <!-- Right Inspector Panel (Selected Node Details) -->
      @if (state.selectedNode(); as node) {
        <div class="w-80 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between shrink-0 overflow-y-auto">
          
          <div class="space-y-4">
            <!-- Node Header -->
            <div class="border-b border-[var(--border-subtle)] pb-3">
              <div class="flex items-center space-x-2">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase"
                  [ngClass]="{
                    'bg-emerald-500/20 text-emerald-400': node.changeStatus === 'Added',
                    'bg-amber-500/20 text-amber-400': node.changeStatus === 'Modified',
                    'bg-rose-500/20 text-rose-400': node.changeStatus === 'Deleted',
                    'bg-purple-500/20 text-purple-400': node.isTest,
                    'bg-slate-500/20 text-slate-400': !node.isTest && node.changeStatus === 'Unchanged'
                  }">
                  {{ node.isTest ? 'TEST' : node.changeStatus }}
                </span>
                <span class="text-xs text-[var(--text-muted)] font-mono">{{ node.nodeType }}</span>
              </div>
              <h3 class="font-bold text-sm text-[var(--text-primary)] mt-1.5 break-all font-mono">{{ node.label }}</h3>
              @if (node.filePath) {
                <p class="text-xs text-[var(--text-secondary)] mt-0.5 break-all font-mono">{{ node.filePath }}</p>
                @if (state.getQuestionsForFile(node.filePath); as nodeQs) {
                  @if (nodeQs.length > 0) {
                    <div class="mt-2 p-2 rounded bg-amber-950/40 border border-amber-500/40 text-xs space-y-1">
                      <div class="flex items-center justify-between">
                        <span class="font-bold text-amber-400 flex items-center space-x-1">
                          <span>? {{ nodeQs.length }} Question{{ nodeQs.length > 1 ? 's' : '' }}</span>
                        </span>
                        <button 
                          (click)="openFileInExplorer(node.filePath)"
                          class="text-[10px] text-amber-300 hover:text-white underline cursor-pointer">
                          View in Explorer
                        </button>
                      </div>
                      @for (q of nodeQs; track q.id) {
                        <div class="text-[10px] font-mono text-amber-200/90 truncate">
                          Line {{ q.lineNumber }}: {{ q.question }}
                        </div>
                      }
                    </div>
                  } @else if (isFileReviewed(node.filePath)) {
                    <div class="mt-2 px-2 py-1 rounded bg-emerald-950/40 border border-emerald-500/40 text-[11px] text-emerald-300 flex items-center space-x-1.5 font-medium">
                      <svg class="w-3 h-3 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>Marked as Reviewed</span>
                    </div>
                  }
                }
              }
            </div>

            <!-- Degree Metrics -->
            <div class="grid grid-cols-2 gap-2">
              <div class="p-2.5 rounded bg-[var(--bg-canvas)] border border-purple-500/30">
                <span class="text-[10px] text-purple-400 font-semibold uppercase tracking-wider block flex items-center space-x-1">
                  <span class="w-1.5 h-1.5 rounded-full bg-purple-400"></span>
                  <span>Incoming</span>
                </span>
                <span class="text-base font-bold text-purple-300 font-mono">{{ incomingCount() > 0 ? incomingCount() : node.inDegree }}</span>
              </div>
              <div class="p-2.5 rounded bg-[var(--bg-canvas)] border border-cyan-500/30">
                <span class="text-[10px] text-cyan-400 font-semibold uppercase tracking-wider block flex items-center space-x-1">
                  <span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  <span>Outgoing</span>
                </span>
                <span class="text-base font-bold text-cyan-300 font-mono">{{ outgoingCount() > 0 ? outgoingCount() : node.outDegree }}</span>
              </div>
            </div>

            <!-- Connected Edge Details -->
            @if (selectedEdge(); as edge) {
              <div class="p-3 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-default)] space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border"
                    [ngClass]="getRelationshipBadgeClass(edge.relationshipType)">
                    {{ edge.relationshipType }}
                  </span>
                  <span class="text-[10px] text-emerald-400 font-medium">100% Deterministic</span>
                </div>
                <div class="font-mono text-xs text-[var(--text-secondary)]">
                  <span>{{ edge.sourceLabel }}</span>
                  <span class="text-indigo-400 mx-1">→</span>
                  <span>{{ edge.targetLabel }}</span>
                </div>
                @if (edge.evidence?.reason) {
                  <p class="text-[11px] text-[var(--text-secondary)]">{{ edge.evidence?.reason }}</p>
                }
                @if (edge.evidence?.codeSnippet) {
                  <pre class="font-mono text-[10px] p-2 rounded bg-black/40 text-emerald-300 overflow-x-auto whitespace-pre-wrap"><code>{{ edge.evidence?.codeSnippet }}</code></pre>
                }
              </div>
            }

            <!-- Node Quick Actions -->
            <div class="pt-2 flex items-center space-x-2">
              <button 
                (click)="openDiffForNode(node)"
                class="flex-1 py-2 px-3 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center space-x-1.5 transition-colors cursor-pointer shadow-sm">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                  <line x1="16" y1="13" x2="8" y2="13"></line>
                  <line x1="16" y1="17" x2="8" y2="17"></line>
                  <polyline points="10 9 9 9 8 9"></polyline>
                </svg>
                <span>View File Diff</span>
              </button>
              <button 
                (click)="zoomToSelectedBlock()"
                title="Zoom and center on this node in the graph"
                class="py-2 px-3 rounded bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium text-xs flex items-center justify-center space-x-1 transition-colors cursor-pointer">
                <svg class="w-3.5 h-3.5 text-cyan-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  <line x1="11" y1="8" x2="11" y2="14"></line>
                  <line x1="8" y1="11" x2="14" y2="11"></line>
                </svg>
                <span>Zoom</span>
              </button>
            </div>

          </div>

          <button 
            (click)="state.selectNode(null); selectedNodeIds.set([])" 
            class="w-full py-1.5 border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded text-xs transition-colors cursor-pointer">
            Close Details
          </button>

        </div>
      }

    </div>
  `
})
export class GraphComponent implements OnInit, OnDestroy {
  @ViewChild('cyContainer', { static: true }) cyContainer!: ElementRef<HTMLDivElement>;

  private cy: Core | null = null;
  public currentLayout: 'dagre' | 'fcose' | 'concentric' = 'dagre';
  public filterQuery = '';

  // View Mode: 'dependency' (default) vs 'routemap' (API Route Map mode)
  public graphViewMode = signal<'dependency' | 'routemap'>('dependency');

  private readonly reviewedBadgeSvg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="16" viewBox="0 0 64 16"><rect width="64" height="16" rx="3" fill="#065f46" stroke="#10b981" stroke-width="1"/><text x="32" y="11.5" font-family="sans-serif" font-size="8.5" font-weight="bold" fill="#ecfdf5" text-anchor="middle">✓ REVIEWED</text></svg>');
  private readonly questionBadgeSvg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="16" viewBox="0 0 64 16"><rect width="64" height="16" rx="3" fill="#9a3412" stroke="#f97316" stroke-width="1.2"/><text x="32" y="11.5" font-family="sans-serif" font-size="8.5" font-weight="bold" fill="#fff7ed" text-anchor="middle">? QUESTION</text></svg>');
  private middlePanCleanups: (() => void)[] = [];

  // Graph Scope: 'branch' (default, only branch-modified/added files) vs 'full' (with base files)
  public graphScope = signal<'branch' | 'full'>('branch');

  // Multi-Selection State
  public selectedNodeIds = signal<string[]>([]);

  // Connection counters for currently focused node(s)
  public incomingCount = signal<number>(0);
  public outgoingCount = signal<number>(0);

  // Floating connection card persistence & hover state
  public isCardPinned = signal<boolean>(false);
  private hoverTimeout: any = null;

  public hoveredEdge = signal<HoveredEdgeInfo | null>(null);
  public tooltipPos = signal<{ x: number; y: number }>({ x: 0, y: 0 });
  public selectedEdge = signal<HoveredEdgeInfo | null>(null);

  // Relationship Filter State (All active by default)
  public isRelationsMenuOpen = signal<boolean>(false);
  public activeRelationKeys = signal<Set<string>>(
    new Set(['CALLS', 'DEPENDS_ON', 'INHERITANCE', 'TESTS', 'IMPORTS'])
  );

  // API Route Map Signals & Computed State
  public selectedControllerName = signal<string>('');
  public selectedEndpointId = signal<string>('');
  public selectedRouteStep = signal<ApiCallStep | null>(null);
  public activeRouteStepIndex = signal<number>(-1);

  public availableEndpoints = computed(() => this.state.currentComparison()?.endpoints || []);

  public availableControllers = computed(() => {
    const eps = this.availableEndpoints();
    const map = new Map<string, { name: string; filePath: string; count: number }>();
    for (const ep of eps) {
      const existing = map.get(ep.controllerName);
      if (existing) {
        existing.count++;
      } else {
        map.set(ep.controllerName, { name: ep.controllerName, filePath: ep.controllerFilePath, count: 1 });
      }
    }
    return Array.from(map.values());
  });

  public currentControllerEndpoints = computed(() => {
    const ctrl = this.selectedControllerName();
    return this.availableEndpoints().filter(e => e.controllerName === ctrl);
  });

  public currentEndpoint = computed(() => {
    const id = this.selectedEndpointId();
    return this.availableEndpoints().find(e => e.id === id) || null;
  });

  public isFileReviewed(filePath?: string): boolean {
    if (!filePath) return false;
    const norm = this.state.normalizePath(filePath);
    return this.state.currentComparison()?.changedFiles.find(f => this.state.normalizePath(f.path) === norm)?.isReviewed ?? false;
  }

  public openFileInExplorer(filePath?: string): void {
    if (!filePath) return;
    const norm = this.state.normalizePath(filePath);
    const file = this.state.currentComparison()?.changedFiles.find(f => this.state.normalizePath(f.path) === norm);
    if (file) {
      this.state.selectFile(file);
    }
    this.state.setWorkspace('explorer');
  }

  constructor(
    public state: StateService,
    private theme: ThemeService
  ) {
    // Re-render graph whenever currentComparison or questions update
    effect(() => {
      const comp = this.state.currentComparison();
      const qs = this.state.questions();
      if (comp && this.cy) {
        untracked(() => {
          if (this.graphViewMode() === 'routemap') {
            this.initRouteMap();
          } else {
            this.renderGraph();
          }
        });
      }
    });

    // Update Cytoscape theme styles immediately when switching Light / Dark mode
    effect(() => {
      const isDark = this.theme.isDark();
      if (this.cy) {
        untracked(() => {
          this.cy!.style(this.getCytoscapeStyle(isDark));
        });
      }
    });

    // Automatically zoom and highlight when navigated from Change Explorer
    effect(() => {
      const targetNodeId = this.state.targetGraphNodeId();
      if (targetNodeId && this.cy) {
        untracked(() => {
          this.focusAndZoomNode(targetNodeId);
          this.state.targetGraphNodeId.set(null);
        });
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
    for (const cleanup of this.middlePanCleanups) {
      cleanup();
    }
    this.middlePanCleanups = [];
    this.cy?.destroy();
  }

  // --- View Mode & API Route Map Methods ---
  public setViewMode(mode: 'dependency' | 'routemap'): void {
    if (this.graphViewMode() === mode) return;
    this.graphViewMode.set(mode);
    this.deselectAll();
    this.selectedRouteStep.set(null);
    this.activeRouteStepIndex.set(-1);

    if (mode === 'routemap') {
      this.initRouteMap();
    } else {
      this.clearRouteMap();
      this.renderGraph();
    }
  }

  public initRouteMap(): void {
    const ctrls = this.availableControllers();
    if (ctrls.length > 0) {
      if (!this.selectedControllerName() || !ctrls.some(c => c.name === this.selectedControllerName())) {
        this.onControllerChange(ctrls[0].name);
      } else {
        const eps = this.currentControllerEndpoints();
        if (eps.length > 0) {
          this.onEndpointChange(eps[0].id);
        }
      }
    } else {
      // If no endpoints detected, ensure graph is still rendered in full
      this.renderGraph();
    }
  }

  public onControllerChange(controllerName: string): void {
    this.selectedControllerName.set(controllerName);
    const eps = this.availableEndpoints().filter(e => e.controllerName === controllerName);
    if (eps.length > 0) {
      this.onEndpointChange(eps[0].id);
    } else {
      this.selectedEndpointId.set('');
      this.clearRouteMap();
    }
  }

  public onEndpointChange(endpointId: string): void {
    this.selectedEndpointId.set(endpointId);
    this.selectedRouteStep.set(null);
    this.activeRouteStepIndex.set(-1);
    const ep = this.availableEndpoints().find(e => e.id === endpointId);
    if (ep) {
      this.renderGraph();
      this.renderRouteMap(ep);
    } else {
      this.clearRouteMap();
    }
  }

  public getValidDownstreamCalls(ep?: ApiEndpointInfo | null): ApiCallStep[] {
    if (!ep || !ep.downstreamCalls) return [];
    const primitives = new Set([
      'string', 'int', 'bool', 'guid', 'datetime', 'datetimeoffset', 'timespan',
      'long', 'double', 'float', 'decimal', 'byte', 'char', 'short', 'object',
      'void', 'task', 'valuetask', 'action', 'func', 'nullable', 'cancellationtoken',
      'array', 'list', 'dictionary', 'hashset', 'ienumerable', 'ireadonlylist',
      'icollection', 'ilist', 'idictionary', 'iset', 'var', 'dynamic',
      'number', 'boolean', 'any', 'unknown', 'never', 'symbol', 'date', 'regexp'
    ]);
    return ep.downstreamCalls.filter(s => {
      const name = s.targetTypeName?.toLowerCase().trim();
      return name && !primitives.has(name);
    });
  }

  public renderRouteMap(ep: ApiEndpointInfo): void {
    if (!this.cy) return;
    this.clearHighlight();

    // 1. Find controller node on Cytoscape
    const ctrlNode = this.cy.getElementById(ep.controllerFilePath).length > 0
      ? this.cy.getElementById(ep.controllerFilePath)
      : this.cy.nodes().filter((n: any) => n.data('label') === ep.controllerName || n.data('label')?.includes(ep.controllerName));

    const routeNodes = this.cy.collection();
    const routeEdges = this.cy.collection();

    if (ctrlNode && ctrlNode.length > 0) {
      ctrlNode.addClass('node-route-origin');
      routeNodes.merge(ctrlNode);
    }

    // 2. Add and connect downstream steps (filtered to only architectural components)
    const validCalls = this.getValidDownstreamCalls(ep);
    for (const call of validCalls) {
      let stepNode: any = null;
      if (call.targetFilePath) {
        stepNode = this.cy.getElementById(call.targetFilePath);
      }
      if (!stepNode || stepNode.length === 0) {
        stepNode = this.cy.nodes().filter((n: any) => 
          n.data('label') === call.targetTypeName || 
          n.data('label')?.includes(call.targetTypeName)
        );
      }

      if (stepNode && stepNode.length > 0) {
        stepNode.addClass('node-route-step');
        routeNodes.merge(stepNode);

        // Find connecting edges in cytoscape between any already gathered route node and this stepNode
        const connecting = this.cy.edges().filter((e: any) => 
          (routeNodes.contains(e.source()) && e.target().id() === stepNode.id()) ||
          (e.source().id() === stepNode.id() && routeNodes.contains(e.target()))
        );
        connecting.addClass('edge-route-active');
        routeEdges.merge(connecting);
      }
    }

    // 3. Follow direct downstream CALLS & DEPENDS_ON edges from controller if any
    if (ctrlNode && ctrlNode.length > 0) {
      const directOut = ctrlNode.outgoers('edge[relation != "TESTS"]');
      directOut.addClass('edge-route-active');
      routeEdges.merge(directOut);
      const outTargets = directOut.targets().not('[nodeType = "Folder"]');
      outTargets.addClass('node-route-step');
      routeNodes.merge(outTargets);
    }

    // 4. Dim all other non-route elements
    const activeWithAncestors = routeNodes.add(routeNodes.ancestors()).add(routeEdges);
    this.cy.elements().not(activeWithAncestors).addClass('dimmed');

    // 5. Fit the route nicely
    this.fitRoute();
  }

  public fitRoute(): void {
    if (!this.cy) return;
    const activeRouteEles = this.cy.elements('.node-route-origin, .node-route-step, .edge-route-active');
    if (activeRouteEles.length > 0) {
      this.cy.animate({
        fit: { eles: activeRouteEles, padding: 80 },
        duration: 400
      });
    } else {
      this.fitGraph();
    }
  }

  public clearRouteMap(): void {
    if (!this.cy) return;
    this.cy.elements().removeClass('node-route-origin node-route-step edge-route-active dimmed highlighted');
  }

  public selectRouteStep(step: ApiCallStep, index: number): void {
    this.activeRouteStepIndex.set(index);
    this.selectedRouteStep.set(step);

    // Center and zoom corresponding node
    if (step.targetFilePath) {
      this.focusNodeOnCanvas(step.targetFilePath);
    } else if (step.targetTypeName) {
      this.focusNodeOnCanvas(step.targetTypeName);
    }
  }

  public inspectRouteStepInDiff(step: ApiCallStep): void {
    const ep = this.currentEndpoint();
    const sourceFilePath = ep?.controllerFilePath;
    if (sourceFilePath) {
      const file = this.state.currentComparison()?.changedFiles.find(f => f.path === sourceFilePath);
      if (file) {
        this.state.navigateToDiffLine(file, step.lineNumber || null);
        return;
      }
    }

    // Fallback to target file if controller file not in changed files
    if (step.targetFilePath) {
      const targetFile = this.state.currentComparison()?.changedFiles.find(f => f.path === step.targetFilePath);
      if (targetFile) {
        this.state.navigateToDiffLine(targetFile, 1);
      }
    }
  }

  public focusNodeOnCanvas(nodeIdOrPath: string): void {
    if (!this.cy || !nodeIdOrPath) return;
    let target = this.cy.getElementById(nodeIdOrPath);
    if (!target || target.length === 0) {
      target = this.cy.nodes().filter((n: any) => 
        n.data('id') === nodeIdOrPath || 
        n.data('filePath') === nodeIdOrPath ||
        n.data('label') === nodeIdOrPath ||
        n.data('label')?.includes(nodeIdOrPath)
      );
    }
    if (target && target.length > 0) {
      this.cy.animate({
        center: { eles: target },
        zoom: 1.5,
        duration: 350
      });
    }
  }

  // --- Relationship Filter Methods ---
  public toggleRelationsMenu(): void {
    this.isRelationsMenuOpen.set(!this.isRelationsMenuOpen());
  }

  public isRelationActive(key: string): boolean {
    return this.activeRelationKeys().has(key);
  }

  public toggleRelation(key: string): void {
    const next = new Set(this.activeRelationKeys());
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    this.activeRelationKeys.set(next);
    this.applyRelationFilters();
  }

  public selectAllRelations(): void {
    this.activeRelationKeys.set(new Set(['CALLS', 'DEPENDS_ON', 'INHERITANCE', 'TESTS', 'IMPORTS']));
    this.applyRelationFilters();
  }

  public deselectAllRelations(): void {
    this.activeRelationKeys.set(new Set());
    this.applyRelationFilters();
  }

  public applyRelationFilters(): void {
    if (!this.cy) return;
    const activeKeys = this.activeRelationKeys();

    this.cy.batch(() => {
      this.cy?.edges().forEach((edge: any) => {
        const rel = edge.data('relation');
        let visible = false;
        if (rel === 'CALLS' && activeKeys.has('CALLS')) visible = true;
        else if (rel === 'DEPENDS_ON' && activeKeys.has('DEPENDS_ON')) visible = true;
        else if ((rel === 'IMPLEMENTS' || rel === 'INHERITS') && activeKeys.has('INHERITANCE')) visible = true;
        else if (rel === 'TESTS' && activeKeys.has('TESTS')) visible = true;
        else if (rel === 'IMPORTS' && activeKeys.has('IMPORTS')) visible = true;
        else if (!['CALLS', 'DEPENDS_ON', 'IMPLEMENTS', 'INHERITS', 'TESTS', 'IMPORTS'].includes(rel)) visible = true;

        if (visible) {
          edge.removeClass('relation-hidden');
        } else {
          edge.addClass('relation-hidden');
        }
      });
    });

    if (this.selectedNodeIds().length > 0) {
      this.highlightMultiNeighborhood(this.selectedNodeIds());
    }
  }

  public async setGraphScope(scope: 'branch' | 'full'): Promise<void> {
    if (this.graphScope() === scope) return;
    this.graphScope.set(scope);

    if (scope === 'full') {
      const comp = this.state.currentComparison();
      if (comp && !comp.hasFullContext) {
        await this.state.loadFullContext();
      }
    }
    this.renderGraph();
  }

  private getCytoscapeStyle(isDark: boolean): any[] {
    return [
      // Default Node (Solid 2px border, high contrast)
      {
        selector: 'node',
        style: {
          'label': 'data(label)',
          'color': isDark ? '#f8fafc' : '#0f172a',
          'font-size': '11px',
          'font-weight': 600,
          'font-family': 'Inter, system-ui, sans-serif',
          'text-valign': 'center',
          'text-halign': 'center',
          'background-color': isDark ? '#151926' : '#ffffff',
          'border-width': 2.0,
          'border-color': isDark ? '#3b476b' : '#cbd5e1',
          'width': 'label',
          'height': 38,
          'padding': '14px',
          'shape': 'roundrectangle'
        }
      },
      // Compound Folder Containers
      {
        selector: 'node[nodeType = "Folder"]',
        style: {
          'label': 'data(label)',
          'background-color': isDark ? '#0d111d' : '#f1f5f9',
          'background-opacity': isDark ? 0.85 : 0.92,
          'border-width': 2.0,
          'border-color': isDark ? '#475569' : '#94a3b8',
          'border-style': 'solid',
          'font-size': '11px',
          'font-weight': 700,
          'color': isDark ? '#cbd5e1' : '#334155',
          'text-valign': 'top',
          'text-halign': 'center',
          'padding': '18px',
          'opacity': 1.0
        }
      },
      // Added File
      {
        selector: 'node[changeStatus = "Added"]',
        style: {
          'border-color': isDark ? '#10b981' : '#059669',
          'border-width': 2.5,
          'background-color': isDark ? '#062d22' : '#ecfdf5',
          'color': isDark ? '#ecfdf5' : '#065f46'
        }
      },
      // Modified File
      {
        selector: 'node[changeStatus = "Modified"]',
        style: {
          'border-color': isDark ? '#f59e0b' : '#d97706',
          'border-width': 2.5,
          'background-color': isDark ? '#332104' : '#fffbeb',
          'color': isDark ? '#fffbeb' : '#92400e'
        }
      },
      // Deleted File
      {
        selector: 'node[changeStatus = "Deleted"]',
        style: {
          'border-color': isDark ? '#f43f5e' : '#e11d48',
          'border-width': 2.5,
          'background-color': isDark ? '#360914' : '#fff1f2',
          'color': isDark ? '#fff1f2' : '#9f1239'
        }
      },
      // Unchanged / Base Repository File
      {
        selector: 'node[changeStatus = "Unchanged"][nodeType = "File"]',
        style: {
          'border-color': isDark ? '#475569' : '#94a3b8',
          'border-width': 2.0,
          'border-style': 'dashed',
          'background-color': isDark ? '#0f172a' : '#f8fafc',
          'color': isDark ? '#94a3b8' : '#475569'
        }
      },
      // Test Node
      {
        selector: 'node[isTest = "true"]',
        style: {
          'border-color': isDark ? '#a855f7' : '#9333ea',
          'border-width': 2.5,
          'background-color': isDark ? '#240c3d' : '#faf5ff',
          'color': isDark ? '#faf5ff' : '#581c87'
        }
      },
      // Reviewed Node
      {
        selector: 'node[reviewStatus = "reviewed"], node[changeStatus][reviewStatus = "reviewed"], node[nodeType = "File"][reviewStatus = "reviewed"]',
        style: {
          'border-color': isDark ? '#10b981' : '#059669',
          'border-width': 2.5,
          'background-image': this.reviewedBadgeSvg,
          'background-position-x': '96%',
          'background-position-y': '5px',
          'background-width': '64px',
          'background-height': '16px',
          'background-fit': 'none',
          'background-clip': 'none',
          'height': 40
        }
      },
      // Question Node
      {
        selector: 'node[reviewStatus = "question"], node[changeStatus][reviewStatus = "question"], node[nodeType = "File"][reviewStatus = "question"]',
        style: {
          'border-color': '#f97316',
          'border-width': 3.0,
          'background-image': this.questionBadgeSvg,
          'background-position-x': '96%',
          'background-position-y': '5px',
          'background-width': '64px',
          'background-height': '16px',
          'background-fit': 'none',
          'background-clip': 'none',
          'height': 40
        }
      },
      // Node Selected Focus
      {
        selector: 'node.node-selected-focus, node.node-selected-focus[changeStatus], node.node-selected-focus[nodeType = "File"], node.node-selected-focus[changeStatus][nodeType = "File"]',
        style: {
          'border-color': isDark ? '#ffffff' : '#4f46e5',
          'border-width': 3.5,
          'border-style': 'solid',
          'background-color': isDark ? '#1e293b' : '#eef2ff',
          'color': isDark ? '#ffffff' : '#1e1b4b',
          'font-weight': 700,
          'underlay-color': isDark ? '#818cf8' : '#6366f1',
          'underlay-padding': 6,
          'underlay-opacity': isDark ? 0.45 : 0.3,
          'underlay-shape': 'round-rectangle',
          'opacity': 1.0,
          'z-index': 1000
        }
      },
      {
        selector: 'node.node-selected-focus.focus-outgoing-only, node.node-selected-focus.focus-outgoing-only[changeStatus], node.node-selected-focus.focus-outgoing-only[nodeType = "File"]',
        style: {
          'underlay-color': '#06b6d4',
          'underlay-opacity': isDark ? 0.5 : 0.32,
          'border-color': isDark ? '#ffffff' : '#0891b2'
        }
      },
      {
        selector: 'node.node-selected-focus.focus-incoming-only, node.node-selected-focus.focus-incoming-only[changeStatus], node.node-selected-focus.focus-incoming-only[nodeType = "File"]',
        style: {
          'underlay-color': '#a855f7',
          'underlay-opacity': isDark ? 0.5 : 0.32,
          'border-color': isDark ? '#ffffff' : '#9333ea'
        }
      },
      {
        selector: 'node.node-selected-focus.focus-both, node.node-selected-focus.focus-both[changeStatus], node.node-selected-focus.focus-both[nodeType = "File"]',
        style: {
          'underlay-color': isDark ? '#818cf8' : '#4f46e5',
          'underlay-opacity': isDark ? 0.55 : 0.35,
          'border-color': isDark ? '#ffffff' : '#4f46e5'
        }
      },
      // Outgoing Target Node (Cyan)
      {
        selector: 'node.node-outgoing-target, node.node-outgoing-target[changeStatus], node.node-outgoing-target[nodeType = "File"], node.node-outgoing-target[changeStatus][nodeType = "File"]',
        style: {
          'border-color': isDark ? '#22d3ee' : '#0891b2',
          'border-width': 2.5,
          'border-style': 'solid',
          'background-color': isDark ? '#083344' : '#ecfeff',
          'color': isDark ? '#ecfeff' : '#164e63',
          'font-weight': 600,
          'underlay-color': '#06b6d4',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.25 : 0.2,
          'underlay-shape': 'round-rectangle',
          'opacity': 1.0,
          'z-index': 888
        }
      },
      // Incoming Source Node (Purple)
      {
        selector: 'node.node-incoming-source, node.node-incoming-source[changeStatus], node.node-incoming-source[nodeType = "File"], node.node-incoming-source[changeStatus][nodeType = "File"]',
        style: {
          'border-color': isDark ? '#c084fc' : '#9333ea',
          'border-width': 2.5,
          'border-style': 'solid',
          'background-color': isDark ? '#2e1065' : '#faf5ff',
          'color': isDark ? '#faf5ff' : '#581c87',
          'font-weight': 600,
          'underlay-color': '#a855f7',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.25 : 0.2,
          'underlay-shape': 'round-rectangle',
          'opacity': 1.0,
          'z-index': 888
        }
      },
      // Dual Connected Node (Indigo)
      {
        selector: 'node.node-both-connected, node.node-both-connected[changeStatus], node.node-both-connected[nodeType = "File"], node.node-both-connected[changeStatus][nodeType = "File"]',
        style: {
          'border-color': isDark ? '#818cf8' : '#4f46e5',
          'border-width': 2.5,
          'border-style': 'solid',
          'background-color': isDark ? '#1e1b4b' : '#eef2ff',
          'color': isDark ? '#eef2ff' : '#312e81',
          'font-weight': 600,
          'underlay-color': '#818cf8',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.25 : 0.2,
          'underlay-shape': 'round-rectangle',
          'opacity': 1.0,
          'z-index': 890
        }
      },
      {
        selector: 'node.connected-hover',
        style: {
          'border-color': isDark ? '#38bdf8' : '#0284c7',
          'border-width': 3.0
        }
      },
      {
        selector: 'node.highlighted, node.highlighted[changeStatus]',
        style: {
          'border-color': isDark ? '#818cf8' : '#4f46e5',
          'border-width': 2.5,
          'opacity': 1.0
        }
      },
      // ROUTE MAP: Origin Controller Node
      {
        selector: 'node.node-route-origin',
        style: {
          'border-color': isDark ? '#c084fc' : '#9333ea',
          'border-width': 3.5,
          'background-color': isDark ? '#3b0764' : '#f3e8ff',
          'color': isDark ? '#ffffff' : '#3b0764',
          'opacity': 1.0,
          'z-index': 9999
        }
      },
      // ROUTE MAP: Step Node
      {
        selector: 'node.node-route-step',
        style: {
          'border-color': isDark ? '#22d3ee' : '#0891b2',
          'border-width': 3.0,
          'background-color': isDark ? '#083344' : '#ecfeff',
          'color': isDark ? '#ecfeff' : '#164e63',
          'opacity': 1.0,
          'z-index': 9998
        }
      },
      // Base Edges
      {
        selector: 'edge',
        style: {
          'width': 2.5,
          'line-color': isDark ? '#64748b' : '#94a3b8',
          'target-arrow-color': isDark ? '#64748b' : '#94a3b8',
          'target-arrow-shape': 'triangle',
          'curve-style': 'bezier',
          'arrow-scale': 1.0,
          'opacity': 0.9,
          'underlay-color': '#38bdf8',
          'underlay-padding': 6,
          'underlay-opacity': 0
        }
      },
      {
        selector: 'edge[relation = "IMPLEMENTS"], edge[relation = "INHERITS"]',
        style: {
          'line-color': isDark ? '#10b981' : '#059669',
          'target-arrow-color': isDark ? '#10b981' : '#059669'
        }
      },
      {
        selector: 'edge[relation = "DEPENDS_ON"], edge[relation = "CALLS"]',
        style: {
          'line-color': isDark ? '#f59e0b' : '#d97706',
          'target-arrow-color': isDark ? '#f59e0b' : '#d97706'
        }
      },
      {
        selector: 'edge[relation = "IMPORTS"]',
        style: {
          'line-color': isDark ? '#6366f1' : '#4f46e5',
          'target-arrow-color': isDark ? '#6366f1' : '#4f46e5'
        }
      },
      {
        selector: 'edge[relation = "TESTS"]',
        style: {
          'line-color': isDark ? '#a855f7' : '#9333ea',
          'target-arrow-color': isDark ? '#a855f7' : '#9333ea',
          'line-style': 'dashed',
          'width': 2.5,
          'opacity': 0.95
        }
      },
      {
        selector: 'edge.relation-hidden, edge.test-hidden',
        style: {
          'display': 'none'
        }
      },
      {
        selector: 'edge.edge-route-active',
        style: {
          'line-color': isDark ? '#06b6d4' : '#0891b2',
          'target-arrow-color': isDark ? '#06b6d4' : '#0891b2',
          'width': 3.5,
          'opacity': 1.0,
          'arrow-scale': 1.35,
          'z-index': 9999
        }
      },
      {
        selector: 'edge.edge-outgoing, edge.edge-outgoing[relation]',
        style: {
          'line-color': isDark ? '#06b6d4' : '#0891b2',
          'target-arrow-color': isDark ? '#06b6d4' : '#0891b2',
          'target-arrow-shape': 'triangle',
          'line-style': 'solid',
          'width': 3.5,
          'opacity': 1.0,
          'arrow-scale': 1.3,
          'underlay-color': '#06b6d4',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.3 : 0.18,
          'z-index': 9999
        }
      },
      {
        selector: 'edge.edge-incoming, edge.edge-incoming[relation]',
        style: {
          'line-color': isDark ? '#a855f7' : '#9333ea',
          'target-arrow-color': isDark ? '#a855f7' : '#9333ea',
          'target-arrow-shape': 'triangle',
          'line-style': 'solid',
          'width': 3.5,
          'opacity': 1.0,
          'arrow-scale': 1.3,
          'underlay-color': '#a855f7',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.3 : 0.18,
          'z-index': 9999
        }
      },
      {
        selector: 'edge.edge-internal, edge.edge-internal[relation]',
        style: {
          'line-color': isDark ? '#6366f1' : '#4f46e5',
          'target-arrow-color': isDark ? '#6366f1' : '#4f46e5',
          'target-arrow-shape': 'triangle',
          'line-style': 'solid',
          'width': 3.5,
          'opacity': 1.0,
          'arrow-scale': 1.3,
          'underlay-color': '#6366f1',
          'underlay-padding': 3,
          'underlay-opacity': isDark ? 0.3 : 0.18,
          'z-index': 9999
        }
      },
      {
        selector: 'edge.highlighted, edge.highlighted[relation]',
        style: {
          'line-color': isDark ? '#818cf8' : '#4f46e5',
          'target-arrow-color': isDark ? '#818cf8' : '#4f46e5',
          'width': 3.0,
          'opacity': 1.0,
          'z-index': 9998
        }
      },
      {
        selector: 'edge.edge-hovered, edge.edge-hovered[relation]',
        style: {
          'line-color': isDark ? '#38bdf8' : '#0284c7',
          'target-arrow-color': isDark ? '#38bdf8' : '#0284c7',
          'width': 4.0,
          'opacity': 1.0,
          'arrow-scale': 1.3,
          'z-index': 9999,
          'underlay-opacity': 0.25
        }
      },
      // DIMMED ELEMENTS
      {
        selector: 'edge.dimmed, edge.dimmed[relation]',
        style: {
          'opacity': isDark ? 0.06 : 0.15,
          'line-color': isDark ? '#334155' : '#cbd5e1',
          'target-arrow-color': isDark ? '#334155' : '#cbd5e1',
          'target-arrow-shape': 'none',
          'underlay-opacity': 0,
          'z-index': 0
        }
      },
      {
        selector: 'node.dimmed:not([nodeType = "Folder"]), node.dimmed[changeStatus]:not([nodeType = "Folder"])',
        style: {
          'opacity': isDark ? 0.16 : 0.3,
          'border-color': isDark ? '#1e293b' : '#cbd5e1',
          'background-color': isDark ? '#0f172a' : '#f1f5f9',
          'color': isDark ? '#64748b' : '#94a3b8',
          'underlay-opacity': 0
        }
      }
    ];
  }

  private initCytoscape(): void {
    this.cy = cytoscape({
      container: this.cyContainer.nativeElement,
      boxSelectionEnabled: false,
      autounselectify: false,
      autoungrabify: true,
      userPanningEnabled: true,
      style: this.getCytoscapeStyle(this.theme.isDark())
    });

    // Node Selection Handler (Supports Sections & Ctrl + Click Multi-Select)
    this.cy.on('tap', 'node', (evt: EventObject) => {
      const node = evt.target;

      // In Route Map Mode, tapping a node selects that step in the route if available
      if (this.graphViewMode() === 'routemap') {
        const ep = this.currentEndpoint();
        if (ep) {
          const validSteps = this.getValidDownstreamCalls(ep);
          const stepIdx = validSteps.findIndex(s => 
            s.targetTypeName === node.data('label') || 
            s.targetFilePath === node.id() ||
            node.data('label')?.includes(s.targetTypeName)
          );
          if (stepIdx >= 0) {
            this.selectRouteStep(validSteps[stepIdx], stepIdx);
            return;
          }
        }
        return;
      }

      const isCtrl = evt.originalEvent?.ctrlKey || evt.originalEvent?.metaKey || evt.originalEvent?.shiftKey;

      // If a section (parent/compound node) is clicked, gather all descendant box nodes inside it
      const targetIds: string[] = node.isParent()
        ? node.descendants().filter((n: any) => !n.isParent()).map((n: any) => n.id())
        : [node.id()];

      if (targetIds.length === 0) return;

      if (isCtrl) {
        const current = this.selectedNodeIds();
        const allPresent = targetIds.every(id => current.includes(id));
        let next: string[];
        if (allPresent) {
          next = current.filter(id => !targetIds.includes(id));
        } else {
          next = Array.from(new Set([...current, ...targetIds]));
        }
        this.selectedNodeIds.set(next);
        if (next.length === 0) {
          this.deselectAll();
        } else {
          this.selectedEdge.set(null);
          this.hoveredEdge.set(null);
          if (this.hoverTimeout) {
            clearTimeout(this.hoverTimeout);
            this.hoverTimeout = null;
          }
          this.highlightMultiNeighborhood(next);
          setTimeout(() => this.cy?.resize(), 50);
        }
      } else {
        this.selectedNodeIds.set(targetIds);
        const depNode = this.state.currentComparison()?.graphNodes.find(n => n.id === targetIds[0]);
        this.selectedEdge.set(null);
        this.hoveredEdge.set(null);
        if (this.hoverTimeout) {
          clearTimeout(this.hoverTimeout);
          this.hoverTimeout = null;
        }
        this.state.selectNode(depNode || null);
        this.highlightMultiNeighborhood(targetIds);
        setTimeout(() => this.cy?.resize(), 50);
      }
    });

    // Edge Hover Handlers
    this.cy.on('mouseover', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeHover(edge, evt);
    });

    this.cy.on('mousemove', 'edge', (evt: EventObject) => {
      if (!this.isCardPinned()) {
        this.updateTooltipPosition(evt);
      }
    });

    this.cy.on('mouseout', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeMouseOut(edge);
    });

    // Edge Tap (Click) Handler: Pins the card in place!
    this.cy.on('tap', 'edge', (evt: EventObject) => {
      const edge = evt.target;
      this.handleEdgeTap(edge, evt);
    });

    // Canvas Background Click -> Deselect All / Close Menu
    this.cy.on('tap', (evt: EventObject) => {
      if (evt.target === this.cy) {
        this.isRelationsMenuOpen.set(false);
        if (this.graphViewMode() === 'dependency') {
          this.deselectAll();
        } else {
          this.selectedRouteStep.set(null);
          this.activeRouteStepIndex.set(-1);
          if (this.currentEndpoint()) {
            this.renderRouteMap(this.currentEndpoint()!);
          }
        }
      }
    });

    // Mouse leaves canvas -> Clear unpinned hover
    this.cy.on('mouseout', (evt: EventObject) => {
      if (evt.target === this.cy && !this.isCardPinned()) {
        this.cy?.elements().removeClass('edge-hovered connected-hover');
        this.hoveredEdge.set(null);
      }
    });

    // Middle-click canvas panning (allows moving viewport without clicking boxes)
    const container = this.cyContainer.nativeElement;
    let isMiddlePanning = false;
    let lastX = 0;
    let lastY = 0;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) { // 1 = middle mouse button
        e.preventDefault();
        e.stopPropagation();
        isMiddlePanning = true;
        lastX = e.clientX;
        lastY = e.clientY;
        container.style.cursor = 'grabbing';
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (isMiddlePanning && this.cy) {
        e.preventDefault();
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        this.cy.panBy({ x: dx, y: dy });
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 1 || isMiddlePanning) {
        isMiddlePanning = false;
        container.style.cursor = 'default';
      }
    };

    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    container.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    container.addEventListener('auxclick', onAuxClick);

    this.middlePanCleanups.push(() => {
      container.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      container.removeEventListener('auxclick', onAuxClick);
    });
  }

  public getSelectedNodeLabel(): string {
    const ids = this.selectedNodeIds();
    if (ids.length === 0) return '';
    if (ids.length === 1) {
      const node = this.state.currentComparison()?.graphNodes.find(n => n.id === ids[0]);
      return node?.label || this.getBasename(ids[0]);
    }
    return `${ids.length} Boxes Selected`;
  }

  public deselectAll(): void {
    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }
    this.isCardPinned.set(false);
    this.isRelationsMenuOpen.set(false);
    this.selectedNodeIds.set([]);
    this.clearHighlight();
    this.state.selectNode(null);
    this.selectedEdge.set(null);
    this.hoveredEdge.set(null);
  }

  public focusAndZoomNode(nodeId: string): void {
    if (!this.cy) return;

    // Find node by ID or FilePath
    let cyNode = this.cy.getElementById(nodeId);
    if (!cyNode || cyNode.length === 0) {
      cyNode = this.cy.nodes().filter((n: any) => n.data('id') === nodeId || n.data('filePath') === nodeId);
    }

    if (cyNode && cyNode.length > 0) {
      const id = cyNode.id();
      this.selectedNodeIds.set([id]);
      const depNode = this.state.currentComparison()?.graphNodes.find(n => n.id === id);
      if (depNode) this.state.selectNode(depNode);
      this.highlightMultiNeighborhood([id]);

      // Smooth zoom and center animation
      this.cy.animate({
        center: { eles: cyNode },
        zoom: 1.5,
        duration: 450
      });
    }
  }

  private renderGraph(): void {
    if (!this.cy) return;
    const comp = this.state.currentComparison();
    if (!comp) return;

    this.cy.elements().remove();
    this.deselectAll();

    const isBranchOnly = this.graphScope() === 'branch';

    // In Route Map Mode, also include any unchanged files that participate as steps in the active endpoint route!
    const activeRouteFilePaths = new Set<string>();
    if (this.graphViewMode() === 'routemap') {
      const ep = this.currentEndpoint();
      if (ep) {
        if (ep.controllerFilePath) activeRouteFilePaths.add(ep.controllerFilePath);
        for (const call of this.getValidDownstreamCalls(ep)) {
          if (call.targetFilePath) activeRouteFilePaths.add(call.targetFilePath);
        }
      }
    }

    // 1. Identify which file nodes to include
    const fileNodes = isBranchOnly
      ? comp.graphNodes.filter(n => n.nodeType === 'File' && (n.changeStatus !== 'Unchanged' || activeRouteFilePaths.has(n.filePath || n.id)))
      : comp.graphNodes.filter(n => n.nodeType === 'File');

    const includedFileIds = new Set(fileNodes.map(n => n.id));

    // 2. Identify which folder nodes are needed to house the included file nodes
    const neededFolderIds = new Set<string>();
    for (const fileNode of fileNodes) {
      let parent = fileNode.parentId;
      while (parent) {
        neededFolderIds.add(parent);
        const parentFolder = comp.graphNodes.find(n => n.id === parent);
        parent = parentFolder?.parentId;
      }
    }

    const folderNodes = comp.graphNodes.filter(n => n.nodeType === 'Folder' && neededFolderIds.has(n.id));

    const elements: cytoscape.ElementDefinition[] = [];

    // Add folders first
    for (const folder of folderNodes) {
      elements.push({
        group: 'nodes',
        data: {
          id: folder.id,
          label: folder.label,
          parent: folder.parentId && neededFolderIds.has(folder.parentId) ? folder.parentId : undefined,
          changeStatus: 'Unchanged',
          nodeType: 'Folder'
        }
      });
    }

    // Add file nodes
    for (const file of fileNodes) {
      const fileTarget = file.filePath || file.id;
      const normTarget = this.state.normalizePath(fileTarget);
      const matchingFile = comp.changedFiles.find(cf => this.state.normalizePath(cf.path) === normTarget);
      const hasQ = this.state.hasQuestions(normTarget);
      const isRev = matchingFile?.isReviewed ?? false;
      const reviewStatus = hasQ ? 'question' : (isRev ? 'reviewed' : 'none');

      elements.push({
        group: 'nodes',
        data: {
          id: file.id,
          label: file.label,
          filePath: file.filePath,
          parent: file.parentId && neededFolderIds.has(file.parentId) ? file.parentId : undefined,
          changeStatus: file.changeStatus,
          nodeType: file.nodeType,
          isTest: file.isTest ? 'true' : 'false',
          reviewStatus
        }
      });
    }

    // Add edges where both source and target are in the active graph
    for (const edge of comp.graphEdges) {
      if (includedFileIds.has(edge.sourceId) && includedFileIds.has(edge.targetId)) {
        // In Branch Changes mode, do NOT show pre-existing connections between modified files
        // that were not introduced or modified in this branch!
        if (isBranchOnly) {
          if (edge.isBranchChange === false) {
            continue;
          }
          // Fallback if isBranchChange not explicitly set:
          const sourceFile = comp.changedFiles.find(f => f.path === edge.sourceId);
          const targetFile = comp.changedFiles.find(f => f.path === edge.targetId);
          if (sourceFile?.status === 'Modified' && targetFile?.status === 'Modified') {
            if (sourceFile.changedLineNumbers && sourceFile.changedLineNumbers.length > 0) {
              const lineNum = edge.evidence?.lineNumber || 0;
              const isModifiedInBranch = lineNum > 0 && sourceFile.changedLineNumbers.some(l => Math.abs(l - lineNum) <= 2);
              if (!isModifiedInBranch) {
                continue;
              }
            }
          }
        }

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
    }

    this.cy.add(elements);

    // Apply relation visibility filters
    this.applyRelationFilters();

    this.applyLayout();
  }

  private handleEdgeHover(edge: any, evt: EventObject): void {
    if (this.isCardPinned()) return;
    if (this.selectedNodeIds().length > 0) return;
    if (this.graphViewMode() === 'routemap') return;

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    // Immediately clear lingering hover state from all other edges/nodes
    this.cy?.elements().removeClass('edge-hovered connected-hover');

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
    if (this.isCardPinned()) return;

    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

    this.hoverTimeout = setTimeout(() => {
      if (!this.isCardPinned()) {
        this.cy?.elements().removeClass('edge-hovered connected-hover');
        this.hoveredEdge.set(null);
      }
    }, 150);
  }

  public onCardMouseEnter(): void {
    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }
  }

  public onCardMouseLeave(): void {
    if (!this.isCardPinned()) {
      this.hoverTimeout = setTimeout(() => {
        if (!this.isCardPinned()) {
          this.hoveredEdge.set(null);
          this.cy?.elements().removeClass('edge-hovered connected-hover');
        }
      }, 150);
    }
  }

  private handleEdgeTap(edge: any, evt: EventObject): void {
    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }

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

    this.isCardPinned.set(true);
    this.hoveredEdge.set(info);
    this.updateTooltipPosition(evt);

    this.selectedEdge.set(null);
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

    if (x + tooltipWidth > containerWidth - 20) {
      x = renderedPos.x - tooltipWidth - 16;
    }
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

  public zoomToSelectedBlock(): void {
    if (!this.cy) return;
    const ids = this.selectedNodeIds();
    const fallbackId = this.state.selectedNode()?.id;
    const targetIds = ids.length > 0 ? ids : (fallbackId ? [fallbackId] : []);
    if (targetIds.length === 0) return;

    const eles = this.cy.collection();
    for (const id of targetIds) {
      const el = this.cy.getElementById(id);
      if (el && el.length > 0) {
        eles.merge(el);
      }
    }
    if (eles.length === 0) return;

    if (eles.length === 1) {
      const targetZoom = Math.min(1.6, Math.max(this.cy.zoom(), 1.25));
      this.cy.animate({
        center: { eles },
        zoom: targetZoom
      }, { duration: 350, easing: 'ease-out' });
    } else {
      this.cy.animate({
        fit: { eles, padding: 80 }
      }, { duration: 350, easing: 'ease-out' });
    }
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

  public highlightMultiNeighborhood(nodeIds: string[]): void {
    if (!this.cy || nodeIds.length === 0) return;
    this.clearHighlight();

    // Collect all selected nodes in cytoscape
    const focusNodes = this.cy.collection();
    for (const id of nodeIds) {
      const n = this.cy.getElementById(id);
      if (n && n.length > 0) focusNodes.merge(n);
    }

    if (focusNodes.length === 0) return;

    // Filter folder nodes
    const fileFocusNodes = focusNodes.filter('[nodeType != "Folder"]');
    if (fileFocusNodes.length === 0) return;

    // 1. Separate Outgoing and Incoming across ALL selected nodes, ignoring relation-hidden edges!
    const activeOut = fileFocusNodes.outgoers('edge:not(.relation-hidden)');
    const activeIn = fileFocusNodes.incomers('edge:not(.relation-hidden)');

    // Internal edges: between selected nodes
    const internalEdges = activeOut.intersect(activeIn);
    const pureOutgoing = activeOut.not(internalEdges);
    const pureIncoming = activeIn.not(internalEdges);

    const outgoingTargets = pureOutgoing.targets().not(fileFocusNodes).filter('[nodeType != "Folder"]');
    const incomingSources = pureIncoming.sources().not(fileFocusNodes).filter('[nodeType != "Folder"]');

    // Identify mutual connections (nodes that are both incoming source AND outgoing target)
    const bothConnected = outgoingTargets.intersect(incomingSources);
    const pureOutgoingTargets = outgoingTargets.not(bothConnected);
    const pureIncomingSources = incomingSources.not(bothConnected);

    const outCount = pureOutgoing.length;
    const inCount = pureIncoming.length;

    this.outgoingCount.set(outCount);
    this.incomingCount.set(inCount);

    // 2. Dim EVERY other edge and non-folder node in the whole canvas
    const allActiveEdges = pureOutgoing.add(pureIncoming).add(internalEdges);
    this.cy.edges().not(allActiveEdges).addClass('dimmed');

    const allActiveNodes = fileFocusNodes.add(outgoingTargets).add(incomingSources);
    const allActiveWithAncestors = allActiveNodes.add(allActiveNodes.ancestors());
    this.cy.nodes('node:not([nodeType = "Folder"])').not(allActiveWithAncestors).addClass('dimmed');

    // 3. Highlight connections with distinct colors:
    // Outgoing connections = CYAN (#06b6d4)
    pureOutgoing.addClass('edge-outgoing');
    // Incoming connections = PURPLE (#a855f7)
    pureIncoming.addClass('edge-incoming');
    // Internal connections = INDIGO (#6366f1)
    internalEdges.addClass('edge-internal');

    // 4. Lightly highlight the connected boxes:
    // Boxes connected via outgoing connections = Light Cyan
    pureOutgoingTargets.addClass('node-outgoing-target');
    // Boxes connected via incoming connections = Light Purple
    pureIncomingSources.addClass('node-incoming-source');
    // Boxes connected via both incoming & outgoing = Light Indigo/Blend
    bothConnected.addClass('node-both-connected');

    // 5. Highlight the clicked class box(es) prominently with context-aware focus:
    fileFocusNodes.addClass('node-selected-focus');
    if (outCount > 0 && inCount > 0) {
      fileFocusNodes.addClass('focus-both');
    } else if (outCount > 0) {
      fileFocusNodes.addClass('focus-outgoing-only');
    } else if (inCount > 0) {
      fileFocusNodes.addClass('focus-incoming-only');
    }
  }

  private highlightEdgeNeighborhood(edge: any): void {
    if (!this.cy) return;
    this.clearHighlight();

    const sourceNode = edge.source();
    const targetNode = edge.target();
    const active = edge.add(sourceNode).add(targetNode);
    const activeWithAncestors = active.add(sourceNode.ancestors()).add(targetNode.ancestors());

    this.cy.edges().not(edge).addClass('dimmed');
    this.cy.nodes('node:not([nodeType = "Folder"])').not(activeWithAncestors).addClass('dimmed');

    edge.addClass('highlighted');
    sourceNode.addClass('node-incoming-source');
    targetNode.addClass('node-outgoing-target');
  }

  public clearHighlight(): void {
    if (!this.cy) return;
    this.cy.elements().removeClass(
      'highlighted dimmed edge-hovered connected-hover edge-incoming edge-outgoing edge-internal node-incoming-source node-outgoing-target node-both-connected node-selected-focus focus-incoming-only focus-outgoing-only focus-both node-route-origin node-route-step edge-route-active'
    );
    this.incomingCount.set(0);
    this.outgoingCount.set(0);
  }

  public getSelectedFileForInspection(): ChangedFile | null {
    const ids = this.selectedNodeIds();
    if (ids.length === 0) {
      const selectedNode = this.state.selectedNode();
      if (!selectedNode?.filePath) return null;
      return this.findFileByPathOrLabel(selectedNode.filePath, selectedNode.label);
    }
    const id = ids[0];
    const comp = this.state.currentComparison();
    if (!comp) return null;

    const node = comp.graphNodes.find(n => n.id === id);
    const targetPath = node?.filePath || id;
    const label = node?.label || this.getBasename(id);

    return this.findFileByPathOrLabel(targetPath, label);
  }

  public findFileByPathOrLabel(targetPath: string, label?: string): ChangedFile | null {
    const comp = this.state.currentComparison();
    if (!comp) return null;

    const normalizedTarget = this.state.normalizePath(targetPath);

    // 1. Direct or normalized path match
    let file = comp.changedFiles.find(f => 
      this.state.normalizePath(f.path) === normalizedTarget || 
      f.path === targetPath
    );

    // 2. Basename / filename match
    if (!file && label) {
      file = comp.changedFiles.find(f => 
        f.path.endsWith('/' + label) || 
        f.path.endsWith('\\' + label) || 
        f.path === label
      );
    }

    // 3. Fallback: if not found in changedFiles (e.g. unchanged base repo file in full context)
    if (!file && targetPath && !targetPath.startsWith('folder:')) {
      const ext = targetPath.includes('.') ? '.' + targetPath.split('.').pop()! : '';
      file = {
        path: targetPath,
        status: 'Unchanged',
        linesAdded: 0,
        linesDeleted: 0,
        isTestFile: false,
        hasTests: false,
        isUncommitted: false,
        isReviewed: false,
        fileExtension: ext
      };
    }

    return file || null;
  }

  public canInspectSelectedNode(): boolean {
    return this.getSelectedFileForInspection() !== null;
  }

  public inspectSelectedNode(): void {
    const file = this.getSelectedFileForInspection();
    if (!file) return;

    this.state.selectFile(file);
    this.state.setWorkspace('explorer');
  }

  public openDiffForNode(node: DependencyNode): void {
    const file = this.findFileByPathOrLabel(node.filePath || node.id, node.label);
    if (file) {
      this.state.selectFile(file);
      this.state.setWorkspace('explorer');
    }
  }

  public inspectEdgeInDiff(edgeInfo: HoveredEdgeInfo, target: 'source' | 'target' = 'source'): void {
    const targetPath = target === 'source' ? edgeInfo.sourceId : edgeInfo.targetId;
    const file = this.state.currentComparison()?.changedFiles.find(f => f.path === targetPath);
    const lineNum = target === 'source' ? (edgeInfo.evidence?.lineNumber || null) : null;
    if (file) {
      this.state.navigateToDiffLine(file, lineNum);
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

  public getHttpVerbBadgeClass(verb: string): string {
    switch (verb?.toUpperCase()) {
      case 'GET':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'POST':
        return 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40';
      case 'PUT':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'DELETE':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
      case 'PATCH':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
      default:
        return 'bg-slate-500/20 text-slate-300 border-slate-500/40';
    }
  }

  public getRoleBadgeClass(role: string): string {
    switch (role?.toLowerCase()) {
      case 'controller':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
      case 'service':
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
      case 'repository':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'gateway / client':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'database':
        return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
      case 'entity / model':
      case 'dto / request':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
      default:
        return 'bg-slate-500/20 text-slate-300 border-slate-500/40';
    }
  }
}
