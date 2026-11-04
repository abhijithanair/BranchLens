import { Injectable, signal, computed } from '@angular/core';
import { ApiService } from './api.service';
import { WindowBridgeService } from './window-bridge.service';
import { BranchComparison, ChangedFile, ComparisonMode, DependencyNode, LineQuestion, Repository } from '../models/models';

export type WorkspaceTab = 'overview' | 'explorer' | 'graph' | 'groups' | 'review' | 'settings';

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
  public isFullContextLoading = signal<boolean>(false);
  public errorMessage = signal<string | null>(null);
  public isCommandPaletteOpen = signal<boolean>(false);
  public questions = signal<LineQuestion[]>([]);
  public diffRevision = signal<number>(0);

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
      this.hydrateReviewsAndQuestions(comparison);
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

  public async loadFullContext(): Promise<void> {
    const comp = this.currentComparison();
    const repo = this.currentRepository();
    if (!comp || !repo || comp.hasFullContext || this.isFullContextLoading()) return;

    this.isFullContextLoading.set(true);
    try {
      const fullComparison = await this.api.compare(
        repo.path,
        this.baseBranch(),
        this.targetBranch(),
        this.comparisonMode(),
        true
      );
      this.hydrateReviewsAndQuestions(fullComparison);
      fullComparison.hasFullContext = true;
      this.currentComparison.set(fullComparison);
    } catch (err: any) {
      console.warn('Failed to load full context graph:', err);
    } finally {
      this.isFullContextLoading.set(false);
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

  public normalizePath(path: string): string {
    return (path || '').replace(/\\/g, '/').toLowerCase().trim();
  }

  private normalizeStorageKeyPart(text: string): string {
    return (text || '').replace(/\\/g, '/').toLowerCase().trim();
  }

  private getReviewStorageKey(repoPath: string, branch: string): string {
    const p = this.normalizeStorageKeyPart(repoPath);
    const b = this.normalizeStorageKeyPart(branch);
    return `branchlens_reviewed_${encodeURIComponent(p)}_${encodeURIComponent(b)}`;
  }

  private getQuestionStorageKey(repoPath: string, branch: string): string {
    const p = this.normalizeStorageKeyPart(repoPath);
    const b = this.normalizeStorageKeyPart(branch);
    return `branchlens_questions_${encodeURIComponent(p)}_${encodeURIComponent(b)}`;
  }

  private hydrateReviewsAndQuestions(comp: BranchComparison): void {
    try {
      const repo = this.currentRepository();
      const repoPath = repo?.path || comp.repositoryPath || '';
      const branch = comp.targetRef || this.targetBranch() || '';

      const revKey = this.getReviewStorageKey(repoPath, branch);
      const qKey = this.getQuestionStorageKey(repoPath, branch);

      const revJson = localStorage.getItem(revKey);
      const reviewedFiles: string[] = revJson ? JSON.parse(revJson) : [];
      const reviewedSet = new Set(reviewedFiles.map(p => this.normalizePath(p)));

      for (const f of comp.changedFiles) {
        f.isReviewed = reviewedSet.has(this.normalizePath(f.path));
      }

      const qJson = localStorage.getItem(qKey);
      const qs: LineQuestion[] = qJson ? JSON.parse(qJson) : [];
      this.questions.set(qs);
    } catch (e) {
      console.warn('Failed to load persisted reviews or questions:', e);
    }
  }

  public persistReviews(): void {
    const comp = this.currentComparison();
    const repo = this.currentRepository();
    const repoPath = repo?.path || comp?.repositoryPath || '';
    const branch = this.targetBranch() || comp?.targetRef || '';
    if (!comp || !repoPath) return;
    try {
      const revKey = this.getReviewStorageKey(repoPath, branch);
      const reviewedFiles = comp.changedFiles.filter(f => f.isReviewed).map(f => this.normalizePath(f.path));
      localStorage.setItem(revKey, JSON.stringify(reviewedFiles));
    } catch (e) {
      console.warn('Failed to persist reviews:', e);
    }
  }

  public persistQuestions(): void {
    const comp = this.currentComparison();
    const repo = this.currentRepository();
    const repoPath = repo?.path || comp?.repositoryPath || '';
    const branch = this.targetBranch() || comp?.targetRef || '';
    if (!repoPath) return;
    try {
      const qKey = this.getQuestionStorageKey(repoPath, branch);
      localStorage.setItem(qKey, JSON.stringify(this.questions()));
    } catch (e) {
      console.warn('Failed to persist questions:', e);
    }
  }

  public addQuestion(filePath: string, lineNumber: number, questionText: string): void {
    const trimmed = questionText.trim();
    if (!trimmed) return;
    const newQ: LineQuestion = {
      id: 'q_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      filePath,
      lineNumber,
      question: trimmed,
      createdAt: new Date().toISOString()
    };
    this.questions.update(list => [...list, newQ]);
    this.persistQuestions();
    const comp = this.currentComparison();
    if (comp) {
      this.currentComparison.set({ ...comp });
    }
  }

  public deleteQuestion(id: string): void {
    this.questions.update(list => list.filter(q => q.id !== id));
    this.persistQuestions();
    const comp = this.currentComparison();
    if (comp) {
      this.currentComparison.set({ ...comp });
    }
  }

  public getQuestionsForFile(filePath: string): LineQuestion[] {
    const norm = this.normalizePath(filePath);
    return this.questions().filter(q => this.normalizePath(q.filePath) === norm);
  }

  public hasQuestions(filePath: string): boolean {
    const norm = this.normalizePath(filePath);
    return this.questions().some(q => this.normalizePath(q.filePath) === norm);
  }

  public formatAllQuestionsAsText(): string {
    const qs = this.questions();
    if (qs.length === 0) return '';
    return qs.map(q => `${q.filePath} - Line ${q.lineNumber} - ${q.question}`).join('\n');
  }

  public async copyAllQuestionsToClipboard(): Promise<number> {
    const text = this.formatAllQuestionsAsText();
    if (!text) return 0;
    await navigator.clipboard.writeText(text);
    return this.questions().length;
  }

  public async quickSyncChangedFiles(): Promise<void> {
    const comp = this.currentComparison();
    const repo = this.currentRepository();
    if (!comp || !repo || this.isComparing() || this.isLoading()) return;

    try {
      const freshFiles = await this.api.getQuickFiles(
        repo.path,
        this.baseBranch(),
        this.targetBranch(),
        this.comparisonMode()
      );

      const oldFiles = comp.changedFiles;
      const oldMap = new Map(oldFiles.map(o => [this.normalizePath(o.path), o]));
      const isDiff = freshFiles.length !== oldFiles.length ||
        freshFiles.some(f => {
          const o = oldMap.get(this.normalizePath(f.path));
          if (!o) return true;
          if (o.status !== f.status) return true;
          if (o.isUncommitted !== f.isUncommitted) return true;
          if (o.linesAdded !== f.linesAdded) return true;
          if (o.linesDeleted !== f.linesDeleted) return true;
          const oPatch = o.diffPatch || '';
          const fPatch = f.diffPatch || '';
          return oPatch !== fPatch;
        });

      if (isDiff) {
        // Hydrate reviewed status from persisted set and preserve symbols cache
        const repoPath = repo.path || comp.repositoryPath || '';
        const branch = this.targetBranch() || comp.targetRef || '';
        const revKey = this.getReviewStorageKey(repoPath, branch);
        const revJson = localStorage.getItem(revKey);
        const reviewedFiles: string[] = revJson ? JSON.parse(revJson) : [];
        const reviewedSet = new Set<string>(reviewedFiles.map(p => this.normalizePath(p)));
        const symbolsMap = new Map(oldFiles.map(o => [this.normalizePath(o.path), o.symbols]));

        for (const f of freshFiles) {
          f.isReviewed = reviewedSet.has(this.normalizePath(f.path));
          if (!f.symbols || f.symbols.length === 0) {
            f.symbols = symbolsMap.get(this.normalizePath(f.path));
          }
        }

        comp.changedFiles = freshFiles;
        comp.totalFilesChanged = freshFiles.length;
        comp.totalLinesAdded = freshFiles.reduce((acc, f) => acc + f.linesAdded, 0);
        comp.totalLinesDeleted = freshFiles.reduce((acc, f) => acc + f.linesDeleted, 0);
        comp.uncommittedFilesCount = freshFiles.filter(f => f.isUncommitted).length;

        // Keep selected file aligned
        const currentSelectedPath = this.selectedFile()?.path;
        if (currentSelectedPath) {
          const normCurrent = this.normalizePath(currentSelectedPath);
          const matched = freshFiles.find(f => this.normalizePath(f.path) === normCurrent);
          if (matched) {
            this.selectedFile.set(matched);
          }
        }

        this.currentComparison.set({ ...comp });
        this.diffRevision.update(v => v + 1);
      }
    } catch {
      // Background quick sync silent
    }
  }

  public toggleFileReviewed(filePath: string): void {
    const comp = this.currentComparison();
    if (!comp) return;
    const norm = this.normalizePath(filePath);
    const file = comp.changedFiles.find(f => this.normalizePath(f.path) === norm);
    if (file) {
      file.isReviewed = !file.isReviewed;
      this.persistReviews();
      this.currentComparison.set({ ...comp });
    }
  }

  public swapBranches(): void {
    const b = this.baseBranch();
    const t = this.targetBranch();
    this.compare(t, b);
  }
}
