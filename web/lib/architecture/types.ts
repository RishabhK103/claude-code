/**
 * Shared types for the architecture explorer.
 * Kept in lib/ so they can be imported by both the API route and the client
 * component without crossing the next/server boundary.
 */

export type LayerKey =
  | "core"
  | "tools"
  | "services"
  | "ui"
  | "commands"
  | "infra"
  | "data"
  | "entry";

export interface SubmoduleInfo {
  name: string;
  path: string;
  fileCount: number;
  lineCount: number;
  keyFiles: string[];
}

export interface ModuleInfo {
  name: string;
  path: string;
  description: string;
  /** Markdown body of the module's section in docs/, if any. */
  docsMarkdown: string | null;
  layer: LayerKey;
  fileCount: number;
  lineCount: number;
  children: SubmoduleInfo[];
  keyFiles: string[];
  /** Top-level src/ directories this module imports from. */
  dependencies: string[];
  /** Top-level src/ directories that import from this module. */
  dependedBy: string[];
  /** Total cross-module import statements originating in this module. */
  outgoingImportCount: number;
  /** Whether this module participates in any dependency cycle. */
  inCycle: boolean;
}

export interface CycleEdge {
  from: string;
  to: string;
}

export interface CoreFile {
  name: string;
  /** Repo-relative path so the file viewer can open it. */
  path: string;
  lines: number;
}

export interface ArchitecturePayload {
  modules: ModuleInfo[];
  coreFiles: CoreFile[];
  totalFiles: number;
  totalLines: number;
  cycles: CycleEdge[];
  generatedAt: string;
}
