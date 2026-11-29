export type FileChangeType = 'Added' | 'Modified' | 'Deleted' | 'Renamed' | 'Unchanged';

export type RelationshipType = 
  | 'CALLS' 
  | 'IMPLEMENTS' 
  | 'INHERITS' 
  | 'DEPENDS_ON' 
  | 'IMPORTS' 
  | 'TESTS' 
  | 'MODIFIES' 
  | 'CONTAINS' 
  | 'RELATED_TO';

export type GraphNodeType = 'Project' | 'Folder' | 'File' | 'TypeDefinition' | 'Member' | 'Test';

export type ComparisonMode = 'BranchMergeBase' | 'CommitRange' | 'WorkingTree';

export interface Branch {
  name: string;
  shortName: string;
  isRemote: boolean;
  isCurrent: boolean;
  upstream?: string;
  tipSha?: string;
}

export interface Repository {
  id: string;
  name: string;
  path: string;
  currentBranch: string;
  isClean: boolean;
  uncommittedChangesCount: number;
  lastOpenedAt: string;
  branches: Branch[];
}

export interface SourceEvidence {
  filePath?: string;
  lineNumber?: number;
  codeSnippet?: string;
  reason?: string;
}

export interface LineQuestion {
  id: string;
  filePath: string;
  lineNumber: number;
  side?: 'old' | 'new';
  question: string;
  createdAt: string;
}

export interface CodeSymbol {
  id: string;
  name: string;
  kind: string;
  filePath: string;
  containerName?: string;
  signature?: string;
  span?: { startLine: number; startColumn: number; endLine: number; endColumn: number };
}

export interface ChangedFile {
  path: string;
  oldPath?: string;
  status: FileChangeType;
  linesAdded: number;
  linesDeleted: number;
  groupId?: string;
  groupName?: string;
  isTestFile: boolean;
  hasTests: boolean;
  isUncommitted: boolean;
  isReviewed: boolean;
  fileExtension: string;
  symbols?: CodeSymbol[];
  diffPatch?: string;
  changedLineNumbers?: number[];
  coverage?: FileCoverageReport;
}

export interface CommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface DependencyNode {
  id: string;
  label: string;
  nodeType: GraphNodeType;
  filePath?: string;
  parentId?: string;
  changeStatus: FileChangeType;
  linesAdded: number;
  linesDeleted: number;
  isTest: boolean;
  inDegree: number;
  outDegree: number;
  metadata: Record<string, string>;
}

export interface DependencyEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relationshipType: RelationshipType;
  isDeterministic: boolean;
  confidence?: number;
  evidence?: SourceEvidence;
  description?: string;
  isBranchChange?: boolean;
}

export interface ApiCallStep {
  targetTypeName: string;
  targetFilePath?: string;
  memberName: string;
  lineNumber: number;
  codeSnippet: string;
  reason: string;
  stepOrder: number;
  stepRole: string;
}

export interface ApiEndpointInfo {
  id: string;
  controllerName: string;
  controllerFilePath: string;
  actionName: string;
  httpVerb: string;
  routeTemplate: string;
  lineNumber: number;
  codeSnippet?: string;
  downstreamCalls: ApiCallStep[];
}

export interface BranchComparison {
  id: string;
  repositoryPath: string;
  mode: ComparisonMode;
  baseRef: string;
  targetRef: string;
  mergeBaseSha?: string;
  isMergedBranch?: boolean;
  forkPointRef?: string;
  hasFullContext?: boolean;
  aheadCount: number;
  behindCount: number;
  totalLinesAdded: number;
  totalLinesDeleted: number;
  totalFilesChanged: number;
  uncommittedFilesCount: number;
  changedFiles: ChangedFile[];
  commits: CommitInfo[];
  graphNodes: DependencyNode[];
  graphEdges: DependencyEdge[];
  endpoints?: ApiEndpointInfo[];
  coverageReport?: BranchCoverageReport;
  analyzedAt: string;
}

export interface UncoveredBlock {
  symbolName: string;
  kind: string;
  startLine: number;
  endLine: number;
  codeSnippet?: string;
  suggestion: string;
}

export interface FileCoverageReport {
  filePath: string;
  coveragePercentage: number;
  linesAdded: number;
  linesDeleted: number;
  coveredLinesCount: number;
  uncoveredLinesCount: number;
  hasDirectTests: boolean;
  associatedTestFilePath?: string;
  coveredLineNumbers: number[];
  uncoveredLineNumbers: number[];
  uncoveredBlocks: UncoveredBlock[];
}

export interface BranchCoverageReport {
  overallCoveragePercentage: number;
  totalCoveredLines: number;
  totalUncoveredLines: number;
  totalCoverableLines: number;
  fullyCoveredFilesCount: number;
  partiallyCoveredFilesCount: number;
  uncoveredFilesCount: number;
  fileReports: FileCoverageReport[];
}
