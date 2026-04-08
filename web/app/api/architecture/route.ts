import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";

import {
  buildModuleEdges,
  extractImportSpecifiers,
} from "@/lib/architecture/imports";
import { findCycleEdges } from "@/lib/architecture/cycles";
import { findSectionForModule, parseDocsSections } from "@/lib/architecture/docs";
import { fallbackDescription, layerForModule } from "@/lib/architecture/layers";
import type {
  ArchitecturePayload,
  CoreFile,
  ModuleInfo,
  SubmoduleInfo,
} from "@/lib/architecture/types";

// Allow Next.js to cache the response between requests; the in-memory cache
// below provides per-process protection during the same revalidation window.
export const revalidate = 3600;

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".turbo",
  ".cache",
]);
const MAX_CHILDREN = 24;
const MAX_KEY_FILES = 10;
const MAX_SUB_KEY_FILES = 8;

interface SourceFile {
  absPath: string;
  /** Top-level src/ module the file belongs to, or null for src/<file>. */
  module: string | null;
  lineCount: number;
  imports: string[];
}

function countLines(content: string): number {
  if (content.length === 0) return 0;
  let lines = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) lines++;
  }
  return lines;
}

async function listDirectoryEntries(dirPath: string) {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function listTopLevelSourceFiles(dirPath: string): Promise<string[]> {
  const entries = await listDirectoryEntries(dirPath);
  return entries
    .filter((e) => e.isFile() && SOURCE_EXTENSIONS.has(path.extname(e.name)))
    .map((e) => e.name)
    .sort();
}

function relativeToRepo(repoRoot: string, dirPath: string, files: ReadonlyArray<string>): string[] {
  const dirRel = path.relative(repoRoot, dirPath);
  return files.map((f) => (dirRel ? `${dirRel}/${f}` : f));
}

async function listSubdirectories(dirPath: string): Promise<string[]> {
  const entries = await listDirectoryEntries(dirPath);
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort();
}

/**
 * Walk the entire src/ tree once, reading every source file and recording
 * its line count and import specifiers. Returns a flat list so subsequent
 * passes (per-module tally, edge graph, etc.) never have to revisit disk.
 */
async function collectSourceFiles(
  srcDir: string,
  moduleNames: ReadonlySet<string>,
): Promise<SourceFile[]> {
  const out: SourceFile[] = [];

  async function walk(dirPath: string, currentModule: string | null): Promise<void> {
    const entries = await listDirectoryEntries(dirPath);
    await Promise.all(
      entries.map(async (entry) => {
        if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) return;
        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          // The first directory level under srcDir IS the module; once
          // assigned, the value sticks for everything beneath.
          const nextModule =
            currentModule ?? (moduleNames.has(entry.name) ? entry.name : null);
          await walk(fullPath, nextModule);
          return;
        }

        if (!entry.isFile()) return;
        if (!SOURCE_EXTENSIONS.has(path.extname(entry.name))) return;

        let content: string;
        try {
          content = await fs.readFile(fullPath, "utf-8");
        } catch {
          return;
        }

        out.push({
          absPath: fullPath,
          module: currentModule,
          lineCount: countLines(content),
          imports: extractImportSpecifiers(content),
        });
      }),
    );
  }

  await walk(srcDir, null);
  return out;
}

function buildSubmodulesFromFiles(
  moduleDir: string,
  moduleName: string,
  repoRoot: string,
  files: ReadonlyArray<SourceFile>,
  subDirs: ReadonlyArray<string>,
  topFilesBySubmodule: ReadonlyMap<string, string[]>,
): SubmoduleInfo[] {
  const sep = path.sep;
  const moduleDirWithSep = moduleDir.endsWith(sep) ? moduleDir : moduleDir + sep;

  const stats = new Map<string, { fileCount: number; lineCount: number }>();
  for (const file of files) {
    if (file.module !== moduleName) continue;
    if (!file.absPath.startsWith(moduleDirWithSep)) continue;
    const relative = file.absPath.slice(moduleDirWithSep.length);
    const segments = relative.split(sep);
    if (segments.length < 2) continue; // top-level file of the module, not a submodule
    const sub = segments[0];
    if (!subDirs.includes(sub)) continue;
    const acc = stats.get(sub) ?? { fileCount: 0, lineCount: 0 };
    acc.fileCount++;
    acc.lineCount += file.lineCount;
    stats.set(sub, acc);
  }

  return subDirs
    .slice(0, MAX_CHILDREN)
    .map((sub): SubmoduleInfo => {
      const acc = stats.get(sub) ?? { fileCount: 0, lineCount: 0 };
      const subPath = path.join(moduleDir, sub);
      const subTopFiles = (topFilesBySubmodule.get(sub) ?? []).slice(0, MAX_SUB_KEY_FILES);
      return {
        name: sub,
        path: `${moduleName}/${sub}`,
        fileCount: acc.fileCount,
        lineCount: acc.lineCount,
        keyFiles: relativeToRepo(repoRoot, subPath, subTopFiles),
      };
    })
    .sort((a, b) => b.lineCount - a.lineCount);
}

async function loadDocsSections(repoRoot: string) {
  const docFiles = ["docs/architecture.md", "docs/subsystems.md", "docs/tools.md"];
  const sections = [];
  for (const rel of docFiles) {
    try {
      const content = await fs.readFile(path.join(repoRoot, rel), "utf-8");
      sections.push(...parseDocsSections(content));
    } catch {
      // doc file may not exist
    }
  }
  return sections;
}

async function resolveSrcDir(): Promise<{ srcDir: string; repoRoot: string }> {
  const overrides = [
    process.env.CLAUDE_CODE_SRC_DIR,
    path.resolve(process.cwd(), "../src"),
    path.resolve(process.cwd(), "src"),
    path.resolve(process.cwd(), "../../src"),
  ].filter((v): v is string => Boolean(v));

  for (const candidate of overrides) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        return { srcDir: candidate, repoRoot: path.resolve(candidate, "..") };
      }
    } catch {
      /* try next */
    }
  }
  const fallback = path.resolve(process.cwd(), "../src");
  return { srcDir: fallback, repoRoot: path.resolve(fallback, "..") };
}

function firstParagraph(markdown: string): string {
  const trimmed = markdown.trim();
  if (!trimmed) return "";
  const para = trimmed.split(/\n{2,}/, 1)[0];
  return para
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function buildPayload(): Promise<ArchitecturePayload> {
  const { srcDir, repoRoot } = await resolveSrcDir();

  // 1. Discover top-level modules.
  const moduleDirEntries = await listSubdirectories(srcDir);
  const moduleNames = new Set(moduleDirEntries);

  // 2. Single full walk: line counts + imports per file.
  const sourceFiles = await collectSourceFiles(srcDir, moduleNames);

  // 3. Cross-module import graph.
  const edgeMap = buildModuleEdges(
    sourceFiles.map((f) => ({ absPath: f.absPath, imports: f.imports })),
    srcDir,
    moduleNames,
  );

  // 4. Reverse-dependency map.
  const reverseEdges = new Map<string, Set<string>>();
  for (const [from, inner] of edgeMap) {
    for (const to of inner.keys()) {
      let set = reverseEdges.get(to);
      if (!set) {
        set = new Set();
        reverseEdges.set(to, set);
      }
      set.add(from);
    }
  }

  // 5. Cycle detection.
  const cycles = findCycleEdges(edgeMap);
  const cycleNodes = new Set<string>();
  for (const edge of cycles) {
    cycleNodes.add(edge.from);
    cycleNodes.add(edge.to);
  }

  // 6. Per-module file/line tally from the already-walked file list.
  const perModule = new Map<string, { fileCount: number; lineCount: number }>();
  for (const file of sourceFiles) {
    if (!file.module) continue;
    const acc = perModule.get(file.module) ?? { fileCount: 0, lineCount: 0 };
    acc.fileCount++;
    acc.lineCount += file.lineCount;
    perModule.set(file.module, acc);
  }

  // 7. Docs sections.
  const docsSections = await loadDocsSections(repoRoot);

  // 8. Per-module info (top-level files + submodules need fresh dir reads).
  const modules: ModuleInfo[] = await Promise.all(
    moduleDirEntries.map(async (name): Promise<ModuleInfo> => {
      const dirPath = path.join(srcDir, name);
      const stats = perModule.get(name) ?? { fileCount: 0, lineCount: 0 };
      const [topLevelFiles, subDirs] = await Promise.all([
        listTopLevelSourceFiles(dirPath),
        listSubdirectories(dirPath),
      ]);

      // Top-level files of each submodule (one shallow readdir per sub).
      const topFilesBySubmodule = new Map<string, string[]>();
      await Promise.all(
        subDirs.slice(0, MAX_CHILDREN).map(async (sub) => {
          const subPath = path.join(dirPath, sub);
          topFilesBySubmodule.set(sub, await listTopLevelSourceFiles(subPath));
        }),
      );

      const children = buildSubmodulesFromFiles(
        dirPath,
        name,
        repoRoot,
        sourceFiles,
        subDirs,
        topFilesBySubmodule,
      );

      const dependencies = Array.from(edgeMap.get(name)?.keys() ?? []).sort();
      const dependedBy = Array.from(reverseEdges.get(name) ?? []).sort();
      const outgoing = Array.from(edgeMap.get(name)?.values() ?? []).reduce(
        (sum, n) => sum + n,
        0,
      );

      const docsSection = findSectionForModule(name, docsSections);
      const description =
        (docsSection && firstParagraph(docsSection.body)) || fallbackDescription(name);

      return {
        name,
        path: name,
        description,
        docsMarkdown: docsSection?.body ?? null,
        layer: layerForModule(name),
        fileCount: stats.fileCount,
        lineCount: stats.lineCount,
        children,
        keyFiles: relativeToRepo(repoRoot, dirPath, topLevelFiles.slice(0, MAX_KEY_FILES)),
        dependencies,
        dependedBy,
        outgoingImportCount: outgoing,
        inCycle: cycleNodes.has(name),
      };
    }),
  );

  // 9. Dynamic core files: every top-level src/*.ts(x) sorted by size.
  const topLevelSrcFiles = await listTopLevelSourceFiles(srcDir);
  const srcRelToRepo = path.relative(repoRoot, srcDir) || "src";
  const coreFiles: CoreFile[] = (
    await Promise.all(
      topLevelSrcFiles.map(async (name) => {
        const filePath = path.join(srcDir, name);
        try {
          const content = await fs.readFile(filePath, "utf-8");
          return {
            name,
            path: `${srcRelToRepo}/${name}`,
            lines: countLines(content),
          };
        } catch {
          return null;
        }
      }),
    )
  )
    .filter((f): f is CoreFile => f !== null)
    .sort((a, b) => b.lines - a.lines);

  return {
    modules: modules.filter((m) => m.fileCount > 0),
    coreFiles,
    totalFiles: sourceFiles.length,
    totalLines: sourceFiles.reduce((sum, f) => sum + f.lineCount, 0),
    cycles,
    generatedAt: new Date().toISOString(),
  };
}

const CACHE_TTL_MS = 60 * 60 * 1000;
let cache: { payload: ArchitecturePayload; expiresAt: number } | null = null;
let inflight: Promise<ArchitecturePayload> | null = null;

export async function GET() {
  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    return NextResponse.json(cache.payload);
  }
  if (!inflight) {
    inflight = buildPayload().finally(() => {
      inflight = null;
    });
  }
  try {
    const payload = await inflight;
    cache = { payload, expiresAt: Date.now() + CACHE_TTL_MS };
    return NextResponse.json(payload);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to scan source tree",
      },
      { status: 500 },
    );
  }
}
