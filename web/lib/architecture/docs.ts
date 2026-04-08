/**
 * Parse markdown docs into a heading -> body map so the architecture
 * explorer can pull rich descriptions out of the existing `docs/` files
 * instead of duplicating them in code.
 *
 * Pure helpers (no fs) so they can be unit tested.
 */

export interface DocsSection {
  /** Normalized lookup key (lowercase, alphanumeric only). */
  key: string;
  /** Original heading text without leading `#`. */
  title: string;
  /** Heading depth (2 for `##`, 3 for `###`, etc.). */
  depth: number;
  /** Markdown body of the section, excluding the heading line. */
  body: string;
}

/**
 * Strip everything except lowercase alphanumerics so module names can be
 * matched against arbitrarily styled headings ("Bridge (IDE Integration)" →
 * "bridgeideintegration", which contains "bridge").
 */
export function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Split a markdown document into sections by H2/H3 headings. Sections at
 * deeper depths (####+) are folded into their parent's body.
 */
export function parseDocsSections(markdown: string): DocsSection[] {
  const lines = markdown.split("\n");
  const sections: DocsSection[] = [];
  let current: DocsSection | null = null;

  for (const line of lines) {
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (match) {
      if (current) sections.push(current);
      const depth = match[1].length;
      const title = match[2].trim();
      current = {
        key: normalizeKey(title),
        title,
        depth,
        body: "",
      };
      continue;
    }
    if (current) {
      current.body += (current.body ? "\n" : "") + line;
    }
  }
  if (current) sections.push(current);

  // Trim trailing whitespace and collapse triple+ blank lines.
  for (const s of sections) {
    s.body = s.body.replace(/\n{3,}/g, "\n\n").trim();
  }

  return sections;
}

/**
 * Look up the most relevant docs section for a module name. Tries (in order):
 *   1. exact normalized key match
 *   2. heading whose normalized key contains the module name
 *   3. heading whose normalized key starts with the module name
 *
 * Returns the section body, or null if nothing reasonable matched.
 */
export function findSectionForModule(
  moduleName: string,
  sections: ReadonlyArray<DocsSection>,
): DocsSection | null {
  const target = normalizeKey(moduleName);
  if (!target) return null;

  // Exact match wins.
  const exact = sections.find((s) => s.key === target);
  if (exact) return exact;

  // Prefer the shortest containing match — usually the most specific section.
  const containing = sections
    .filter((s) => s.key.includes(target))
    .sort((a, b) => a.key.length - b.key.length);
  if (containing.length > 0) return containing[0];

  return null;
}
