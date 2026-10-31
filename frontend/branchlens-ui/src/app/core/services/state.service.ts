import { Injectable, signal, computed } from '@angular/core';
import { ApiService } from './api.service';
import { WindowBridgeService } from './window-bridge.service';
import { BranchComparison, ChangedFile, ComparisonMode, DependencyNode, Repository } from '../models/models';

export type WorkspaceTab = 'overview' | 'explorer' | 'graph' | 'groups' | 'review' | 'settings' | 'coverage';

@Injectable({
  providedIn: 'root'
})
export class StateService {
  // Signals
  public currentRepository = signal<Repository | null>(null);
  public recentRepositories = signal<Repository[]>([]);
  public currentComparison = signal<BranchComparison | null>(null);
  public selectedFile = signal<ChangedFile | null>(null);
  public selectedNode = signal<DependencyNode | null>(null);
  public targetDiffLineNumber = signal<number | null>(null);
  public targetGraphNodeId = signal<string | null>(null);
  public activeWorkspace = signal<WorkspaceTab>('overview');
  public comparisonMode = signal<ComparisonMode>('BranchMergeBase');
  public baseBranch = signal<string>('main');
  public targetBranch = signal<string>('HEAD');
  public isLoading = signal<boolean>(false);
  public isComparing = signal<boolean>(false);
  public errorMessage = signal<string | null>(null);
  public isCommandPaletteOpen = signal<boolean>(false);

  // Computed metrics
  public totalFilesCount = computed(() => this.currentComparison()?.totalFilesChanged ?? 0);
  public linesAddedCount = computed(() => this.currentComparison()?.totalLinesAdded ?? 0);
  public linesDeletedCount = computed(() => this.currentComparison()?.totalLinesDeleted ?? 0);
  public uncommittedCount = computed(() => this.currentComparison()?.uncommittedFilesCount ?? 0);
  public coverageReport = computed(() => this.currentComparison()?.coverageReport);
  public overallCoverage = computed(() => this.coverageReport()?.overallCoveragePercentage ?? 0);
  public uncoveredFilesCount = computed(() => this.coverageReport()?.uncoveredFilesCount ?? 0);

  constructor(
    private api: ApiService,
    private bridge: WindowBridgeService
  ) {
    this.init();
  }

  private init(): void {
    // Listen to native folder picker selection
    this.bridge.folderSelected$.subscribe(path => {
      if (path) {
        this.openRepository(path);
      }
    });

    // Load recent repositories on startup
    this.loadRecentRepositories();
  }

  public async loadRecentRepositories(): Promise<void> {
    try {
      const recent = await this.api.getRecentRepositories();
      this.recentRepositories.set(recent);
    } catch (e) {
      console.warn('Could not load recent repositories:', e);
    }
  }

  public async openRepository(path: string): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const repo = await this.api.openRepository(path);
      this.currentRepository.set(repo);

      // Select default base and target branch
      const branches = repo.branches;
      const current = repo.currentBranch;

      // Base branch: look for main, master, or first local branch
      const mainBranch = branches.find(b => b.name === 'main' || b.name === 'master' || b.shortName === 'main' || b.shortName === 'master') || branches[0];
      const base = mainBranch ? mainBranch.name : 'main';
      const target = current || 'HEAD';

      this.baseBranch.set(base);
      this.targetBranch.set(target);

      // Automatically run comparison
      await this.compare();
      await this.loadRecentRepositories();
    } catch (err: any) {
      this.errorMessage.set(this.extractErrorMessage(err));
    } finally {
      this.isLoading.set(false);
    }
  }

  public async compare(
    base: string = this.baseBranch(),
    target: string = this.targetBranch(),
    mode: ComparisonMode = this.comparisonMode()
  ): Promise<void> {
    const repo = this.currentRepository();
    if (!repo) return;

    this.isComparing.set(true);
    this.errorMessage.set(null);
    try {
      this.baseBranch.set(base);
      this.targetBranch.set(target);
      this.comparisonMode.set(mode);

      const comparison = await this.api.compare(repo.path, base, target, mode);
      this.currentComparison.set(comparison);

      // Reset selection or auto-select first file
      if (comparison.changedFiles.length > 0) {
        this.selectedFile.set(comparison.changedFiles[0]);
      } else {
        this.selectedFile.set(null);
      }
      this.selectedNode.set(null);
    } catch (err: any) {
      this.errorMessage.set(this.extractErrorMessage(err));
    } finally {
      this.isComparing.set(false);
    }
  }

  private extractErrorMessage(err: any): string {
    if (!err) return 'Unknown error';
    if (err.error?.error) return err.error.error;
    if (err.error?.errors) {
      const errList = Object.values(err.error.errors).flat();
      return errList.join('; ');
    }
    if (err.error?.title) return err.error.title;
    return err.message || 'Operation failed';
  }

  public setMode(mode: ComparisonMode): void {
    this.comparisonMode.set(mode);
    this.compare();
  }

  public selectFile(file: ChangedFile | null): void {
    this.selectedFile.set(file);
    this.targetDiffLineNumber.set(null);
    if (file) {
      // Find corresponding node
      const node = this.currentComparison()?.graphNodes.find(n => n.filePath === file.path);
      this.selectedNode.set(node || null);
    }
  }

  public navigateToDiffLine(file: ChangedFile, lineNumber: number | null): void {
    this.selectedFile.set(file);
    this.targetDiffLineNumber.set(lineNumber);
    if (file) {
      const node = this.currentComparison()?.graphNodes.find(n => n.filePath === file.path);
      this.selectedNode.set(node || null);
    }
    this.setWorkspace('explorer');
  }

  public selectNode(node: DependencyNode | null): void {
    this.selectedNode.set(node);
    if (node && node.filePath) {
      const file = this.currentComparison()?.changedFiles.find(f => f.path === node.filePath);
      if (file) {
        this.selectedFile.set(file);
      }
    }
  }

  public setWorkspace(workspace: WorkspaceTab): void {
    this.activeWorkspace.set(workspace);
  }

  public focusFileInGraph(filePath: string): void {
    const node = this.currentComparison()?.graphNodes.find(n => n.filePath === filePath || n.id === filePath);
    if (node) {
      this.selectedNode.set(node);
      this.targetGraphNodeId.set(node.id);
    } else {
      this.targetGraphNodeId.set(filePath);
    }
    this.setWorkspace('graph');
  }

  public toggleCommandPalette(): void {
    this.isCommandPaletteOpen.update(v => !v);
  }

  public toggleFileReviewed(filePath: string): void {
    const comp = this.currentComparison();
    if (!comp) return;
    const file = comp.changedFiles.find(f => f.path === filePath);
    if (file) {
      file.isReviewed = !file.isReviewed;
      this.currentComparison.set({ ...comp });
    }
  }

  public swapBranches(): void {
    const b = this.baseBranch();
    const t = this.targetBranch();
    this.compare(t, b);
  }
}
