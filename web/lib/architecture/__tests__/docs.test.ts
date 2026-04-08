import { describe, it, expect } from "vitest";
import {
  normalizeKey,
  parseDocsSections,
  findSectionForModule,
} from "@/lib/architecture/docs";

describe("normalizeKey", () => {
  it("lowercases and strips non-alphanumerics", () => {
    expect(normalizeKey("Bridge (IDE Integration)")).toBe("bridgeideintegration");
  });

  it("handles already-normalized strings", () => {
    expect(normalizeKey("services")).toBe("services");
  });

  it("returns empty string for empty input", () => {
    expect(normalizeKey("")).toBe("");
  });
});

describe("parseDocsSections", () => {
  it("splits an H2 document into sections", () => {
    const md = `
## Services
Adapter layer.

## Tools
Bash, file ops.
`;
    const sections = parseDocsSections(md);
    expect(sections).toHaveLength(2);
    expect(sections[0].key).toBe("services");
    expect(sections[0].title).toBe("Services");
    expect(sections[0].body).toContain("Adapter layer");
    expect(sections[1].key).toBe("tools");
  });

  it("supports H3 headings", () => {
    const md = `### Subsection\nBody.`;
    const sections = parseDocsSections(md);
    expect(sections).toHaveLength(1);
    expect(sections[0].depth).toBe(3);
    expect(sections[0].title).toBe("Subsection");
  });

  it("folds deeper headings into the parent body", () => {
    const md = `
## Parent
intro

#### Deep sub
deeper body
`;
    const sections = parseDocsSections(md);
    expect(sections).toHaveLength(1);
    expect(sections[0].body).toContain("#### Deep sub");
    expect(sections[0].body).toContain("deeper body");
  });

  it("trims section bodies and collapses blank runs", () => {
    const md = `
## A
line1


line2


line3
`;
    const sections = parseDocsSections(md);
    // The body is trimmed and 3+ blank lines are collapsed to 2.
    expect(sections[0].body).toBe("line1\n\nline2\n\nline3");
  });

  it("returns empty list for markdown with no headings", () => {
    expect(parseDocsSections("just prose")).toEqual([]);
  });
});

describe("findSectionForModule", () => {
  const sections = parseDocsSections(`
## Services
svc body

## Bridge (IDE Integration)
bridge body

## Tools & Skills
tools body
`);

  it("finds an exact match", () => {
    const s = findSectionForModule("services", sections);
    expect(s?.body).toBe("svc body");
  });

  it("finds a containing match", () => {
    const s = findSectionForModule("bridge", sections);
    expect(s?.body).toBe("bridge body");
  });

  it("prefers the shorter match when multiple contain the key", () => {
    const many = parseDocsSections(`
## tools
first

## advanced tools integration
second
`);
    const s = findSectionForModule("tools", many);
    // "tools" is the shorter normalized key.
    expect(s?.body).toBe("first");
  });

  it("returns null when nothing matches", () => {
    expect(findSectionForModule("nonexistent", sections)).toBeNull();
  });

  it("returns null for an empty module name", () => {
    expect(findSectionForModule("", sections)).toBeNull();
  });
});
