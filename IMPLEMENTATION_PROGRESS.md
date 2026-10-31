# BranchLens — Implementation Progress Document

## Phase Status Summary

| Phase | Description | Status | Verification |
| :--- | :--- | :--- | :--- |
| **Phase 1** | **Desktop Foundation & Shell** | **Completed** | Full solution scaffolds, builds 0 errors, 9 unit/integration tests pass, Angular bundle compiled, WPF host integrated with in-process secured API. |
| **Phase 2** | **Git Integration & Change Explorer** | **Completed** | Merge-base, commit-range, and working-tree modes functional, numstat and name-status parsing, real Git repo integration tests. |
| **Phase 3** | **Interactive Graph Engine** | **Completed** | Cytoscape.js with Dagre, fCoSE, concentric layouts, multi-level graph models, neighborhood highlighting, and node inspector. |
| **Phase 4** | **Code Intelligence (Roslyn & TS)** | **Completed** | Syntax-only Roslyn walker extracting declared classes, records, interfaces, methods, constructors, DI parameters, and instantiations. TS AST import resolver. Deterministic cross-file edge discovery (`IMPLEMENTS`, `INHERITS`, `DEPENDS_ON`, `CALLS`, `TESTS`). |
| **Phase 5** | **Diff Viewer & Sync Navigation** | **Completed** | Side-by-side (split) and Unified (inline) diff views with exact line numbers, syntax coloration, hunk headers, Roslyn symbol outline drawer, and one-click graph/explorer synchronization. |
| **Phase 6** | **AI Insights & Change Grouping** | **Completed** | Architectural layer clustering (Domain, Application, Infrastructure, API, Tests) and provider-agnostic AI insights workspace. |
| **Phase 7** | **Review Workspace & Final Polish** | **Completed** | Review progress checklist, sign-off tracking, keyboard shortcuts (`Ctrl+B`, `Ctrl+K`), and dark/light theme switching. |

---

## Detailed Milestone Log

### Milestone 1: Architectural Alignment & Specification
- Inspected environment: Windows 11, .NET 10.0.400, Node v24.20.0, npm 11.19.0, Git 2.52.0.
- Updated architecture specification to version 2.0 incorporating:
  - Multi-level graph data model (Project, Folder, File, TypeDefinition, Member, Test).
  - Evidence-backed dependency edges (FilePath, LineNumber, CodeSnippet, Reason).
  - Three Git comparison modes: Merge-Base, Commit-Range, and Working-Tree uncommitted changes.
  - In-process Kestrel loopback security with ephemeral ports and `X-BranchLens-Token` verification.

### Milestone 2: Backend Solution & Domain Scaffolding
- Initialized `BranchLens.sln` and `BranchLens.slnx` with 7 projects.
- Defined domain entities and enums in `BranchLens.Domain`.
- Implemented `GitCliRunner`, `GitDiffParser`, and `GitService` in `BranchLens.Infrastructure`.
- Implemented SQLite `AppDbContext` and `RepositoryService` for recent repositories and comparisons.
- Implemented `SecurityTokenMiddleware`, `RepositoriesController`, `ComparisonController`, and `ApiServerHost` in `BranchLens.Api`.
- Configured `BranchLens.Desktop` WPF application with custom window chrome, WebView2 host, virtual host folder mapping, and native window message bridge.

### Milestone 3: Angular Frontend & UI/UX Design System
- Scaffolded Angular 22 standalone application with Vite in `frontend/branchlens-ui`.
- Configured Tailwind CSS with custom obsidian/charcoal dark-first palette and clean light theme.
- Implemented layout components:
  - Custom borderless titlebar with window drag area, project indicator, and minimize/maximize/close buttons.
  - Top header toolbar with repository selector, mode switcher, branch selectors, refresh, and theme toggle.
  - Linear-style left sidebar rail for all 7 workspaces with text labels and direct inline SVGs.
  - Bottom status bar with Git branch, lines added/deleted, and API connection indicator.
  - Spotlight Command Palette modal (`Ctrl+K`).
- Implemented Cytoscape.js interactive graph component with Dagre and fCoSE layouts.
- Implemented Change Explorer with search, filters, line churn metrics, and unified diff preview.

### Milestone 4: Roslyn & TypeScript Code Intelligence Engine (Phase 4)
- Implemented `CSharpSyntaxTreeAnalyzer` using Roslyn `CSharpSyntaxWalker`:
  - Extracts classes, records, interfaces, structs, enums, constructors, methods, and properties without requiring solution compilation.
  - Extracts base types, implemented interfaces, constructor DI injection types, and object instantiations (`new Foo()`).
- Implemented `TypeScriptSyntaxAnalyzer` for `.ts`, `.tsx`, `.js`, and `.jsx`:
  - Parses ES module imports and exported symbols.
  - Resolves relative file import paths across changed files.
- Implemented `UnifiedCodeAnalysisService` in `BranchLens.Analysis`:
  - Resolves cross-file deterministic relationships: `IMPLEMENTS`, `INHERITS`, `DEPENDS_ON`, `CALLS`, `IMPORTS`, `TESTS`.
  - Attaches line numbers, code snippets, and confidence: 1.0 evidence to all discovered edges.
  - Generates symbol-level `DependencyNode` entries and populates `ChangedFile.Symbols`.

### Milestone 5: Enhanced Diff Viewer & Architectural Change Grouping (Phases 5 & 6)
- Upgraded `ExplorerComponent`:
  - Side-by-Side (Split) diff view and Unified (Inline) diff view with old and new line numbers.
  - Color-coded addition/deletion gutters with hunk headers (`@@ -line,count +line,count @@`).
  - Roslyn Symbol Outline drawer displaying classes, interfaces, methods, and properties detected in the selected file.
  - Review toggle ("Mark as Reviewed") directly updating review checklist.
  - One-click bidirectional synchronization between Dependency Graph and Change Explorer.
- Upgraded `GroupsComponent`:
  - Automatically clusters files by Clean Architecture boundaries: Domain Core, Application Services, Infrastructure & Data, API & Presentation, and Automated Tests.

### Milestone 6: Automated Verification & Testing
- Total passing tests: 9 (0 failures, 0 skipped).
- Unit tests for numstat parsing, name-status mapping, porcelain status detection, and test file identification.
- Real Git repository integration test initializing a temporary git repo, creating commits across branches, detecting merge-base, and tracking uncommitted working-tree changes.
- Integration tests verifying `CompareRequest` string enum deserialization and end-to-end repository comparison against `F:\Projects\BranchLensSampleApp`.
- Roslyn analyzer unit test verifying type extraction and deterministic cross-file edge discovery.
