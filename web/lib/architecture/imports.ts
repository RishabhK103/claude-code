/**
 * Pure helpers for analyzing TypeScript/JavaScript imports.
 *
 * Kept side-effect-free so they can be unit tested without touching the
 * filesystem.
 */

import path from "node:path";

/**
 * Strip line and block comments from source code so an `import` substring
 * inside a comment isn't picked up by the import regex.
 *
 * This is intentionally simple — it does not understand templates, regexes,
 * or string contents — but for well-formed TS/JS code it is good enough to
 * eliminate the common false positives.
 */
export function stripComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      // line comment
      const nl = source.indexOf("\n", i + 2);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const STATIC_IMPORT_RE = /(?:^|[\s;])(?:import|export)\s+(?:[\s\S]*?from\s+)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const REQUIRE_RE = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

/**
 * Extract every import specifier (the string after `from`) from a source file.
 * Handles `import`, `export ... from`, dynamic `import()`, and `require()`.
 *
 * Returns the raw specifiers — callers are responsible for resolving them.
 */
export function extractImportSpecifiers(source: string): string[] {
  const stripped = stripComments(source);
  const specs: string[] = [];
  for (const re of [STATIC_IMPORT_RE, DYNAMIC_IMPORT_RE, REQUIRE_RE]) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null = re.exec(stripped);
    while (match !== null) {
      specs.push(match[1]);
      match = re.exec(stripped);
    }
  }
  return specs;
}

/**
 * Resolve a single import specifier to a top-level src/ module name.
 *
 * @param specifier   the raw import string
 * @param fromFile    the absolute path of the file doing the importing
 * @param srcDir      the absolute path of the src/ directory
 * @param moduleNames the set of known top-level src/ subdirectory names
 * @returns the matching top-level module name, or null if the import does
 *          not resolve to one (external package, node: builtin, etc.)
 */
export function resolveImportToModule(
  specifier: string,
  fromFile: string,
  srcDir: string,
  moduleNames: ReadonlySet<string>,
): string | null {
  if (!specifier) return null;

  // node: builtins
  if (specifier.startsWith("node:")) return null;

  let absoluteTarget: string | null = null;

  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    absoluteTarget = path.resolve(path.dirname(fromFile), specifier);
  } else if (specifier.startsWith("@/")) {
    // The web app uses "@/" for its own root; src/ does not, but support both
    // because the helpers may be reused.
    absoluteTarget = path.resolve(srcDir, specifier.slice(2));
  } else if (specifier.startsWith("/")) {
    absoluteTarget = specifier;
  } else {
    // bare specifier — external package
    return null;
  }

  // Make sure the resolved path is inside src/
  const rel = path.relative(srcDir, absoluteTarget);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;

  const segments = rel.split(path.sep);
  if (segments.length === 0) return null;
  const top = segments[0];

  // Strip a trailing extension off the top segment if the import was a
  // single-file import like "./tools" → matches a top-level file, not a
  // module directory. Top-level files don't count as a module.
  if (top.includes(".") && segments.length === 1) {
    return null;
  }

  return moduleNames.has(top) ? top : null;
}

/**
 * Given a list of files (with their pre-extracted imports) return a map
 * `from -> { to -> count }` of cross-module edges aggregated at the
 * top-level src/ directory granularity.
 */
export function buildModuleEdges(
  files: ReadonlyArray<{ absPath: string; imports: ReadonlyArray<string> }>,
  srcDir: string,
  moduleNames: ReadonlySet<string>,
): Map<string, Map<string, number>> {
  const edges = new Map<string, Map<string, number>>();
  for (const file of files) {
    const fromModule = topLevelModuleOfFile(file.absPath, srcDir, moduleNames);
    if (!fromModule) continue;
    for (const spec of file.imports) {
      const toModule = resolveImportToModule(spec, file.absPath, srcDir, moduleNames);
      if (!toModule || toModule === fromModule) continue;
      let inner = edges.get(fromModule);
      if (!inner) {
        inner = new Map();
        edges.set(fromModule, inner);
      }
      inner.set(toModule, (inner.get(toModule) ?? 0) + 1);
    }
  }
  return edges;
}

export function topLevelModuleOfFile(
  absPath: string,
  srcDir: string,
  moduleNames: ReadonlySet<string>,
): string | null {
  const rel = path.relative(srcDir, absPath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const top = rel.split(path.sep)[0];
  return moduleNames.has(top) ? top : null;
}
