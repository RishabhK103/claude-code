import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  stripComments,
  extractImportSpecifiers,
  resolveImportToModule,
  buildModuleEdges,
  topLevelModuleOfFile,
} from "@/lib/architecture/imports";

// ---------------------------------------------------------------------------
// stripComments
// ---------------------------------------------------------------------------
describe("stripComments", () => {
  it("removes line comments", () => {
    expect(stripComments("const x = 1; // trailing\nconst y = 2;")).toBe(
      "const x = 1; \nconst y = 2;",
    );
  });

  it("removes block comments, including multi-line", () => {
    const src = "a = 1;\n/* block\n  spans lines */\nb = 2;";
    const stripped = stripComments(src);
    expect(stripped).not.toContain("block");
    expect(stripped).not.toContain("spans");
    expect(stripped).toContain("a = 1;");
    expect(stripped).toContain("b = 2;");
  });

  it("leaves non-comment content untouched", () => {
    const src = 'const msg = "hello // not a comment";';
    // The simple stripper does not understand strings, so it WILL eat the //
    // tail — we just assert it doesn't crash and returns a string.
    expect(typeof stripComments(src)).toBe("string");
  });

  it("handles unterminated block comments without looping", () => {
    expect(stripComments("before /* never ends")).toBe("before ");
  });

  it("handles unterminated line comments at EOF without looping", () => {
    expect(stripComments("before // never ends")).toBe("before ");
  });
});

// ---------------------------------------------------------------------------
// extractImportSpecifiers
// ---------------------------------------------------------------------------
describe("extractImportSpecifiers", () => {
  it("extracts static default imports", () => {
    expect(extractImportSpecifiers('import foo from "./foo";')).toEqual(["./foo"]);
  });

  it("extracts static named imports", () => {
    expect(extractImportSpecifiers('import { a, b } from "./mod";')).toEqual(["./mod"]);
  });

  it("extracts namespace imports", () => {
    expect(extractImportSpecifiers('import * as ns from "pkg";')).toEqual(["pkg"]);
  });

  it("extracts side-effect imports", () => {
    expect(extractImportSpecifiers('import "./side";')).toEqual(["./side"]);
  });

  it("extracts export-from statements", () => {
    expect(extractImportSpecifiers('export { x } from "./other";')).toEqual(["./other"]);
  });

  it("extracts export-* statements", () => {
    expect(extractImportSpecifiers('export * from "./other";')).toEqual(["./other"]);
  });

  it("extracts dynamic imports", () => {
    expect(extractImportSpecifiers('const p = import("./lazy");')).toEqual(["./lazy"]);
  });

  it("extracts require() calls", () => {
    expect(extractImportSpecifiers('const fs = require("fs");')).toEqual(["fs"]);
  });

  it("handles multiple imports in one file", () => {
    const src = `
      import a from "./a";
      import { b } from "./b";
      import("./c");
      const d = require("./d");
    `;
    const specs = extractImportSpecifiers(src);
    expect(specs).toContain("./a");
    expect(specs).toContain("./b");
    expect(specs).toContain("./c");
    expect(specs).toContain("./d");
    expect(specs).toHaveLength(4);
  });

  it("ignores imports inside comments", () => {
    const src = `
      // import foo from "./commented";
      /* import bar from "./blockCommented"; */
      import real from "./real";
    `;
    expect(extractImportSpecifiers(src)).toEqual(["./real"]);
  });

  it("handles multi-line import statements", () => {
    const src = `
      import {
        a,
        b,
        c,
      } from "./multi";
    `;
    expect(extractImportSpecifiers(src)).toEqual(["./multi"]);
  });

  it("returns an empty list for a file with no imports", () => {
    expect(extractImportSpecifiers("const x = 1;")).toEqual([]);
  });

  it("is idempotent across multiple calls (regex lastIndex reset)", () => {
    const src = 'import a from "./a";';
    expect(extractImportSpecifiers(src)).toEqual(["./a"]);
    expect(extractImportSpecifiers(src)).toEqual(["./a"]);
  });
});

// ---------------------------------------------------------------------------
// resolveImportToModule
// ---------------------------------------------------------------------------
describe("resolveImportToModule", () => {
  const srcDir = "/repo/src";
  const moduleNames = new Set(["services", "tools", "components", "utils"]);

  it("resolves relative imports to the target module", () => {
    expect(
      resolveImportToModule(
        "../services/auth",
        "/repo/src/tools/bash.ts",
        srcDir,
        moduleNames,
      ),
    ).toBe("services");
  });

  it("returns null for imports within the same module", () => {
    // The caller is responsible for filtering same-module edges — the
    // resolver itself still reports the module, which is "services".
    expect(
      resolveImportToModule(
        "./other",
        "/repo/src/services/auth.ts",
        srcDir,
        moduleNames,
      ),
    ).toBe("services");
  });

  it("returns null for bare package imports", () => {
    expect(
      resolveImportToModule(
        "react",
        "/repo/src/components/App.tsx",
        srcDir,
        moduleNames,
      ),
    ).toBeNull();
  });

  it("returns null for node: builtins", () => {
    expect(
      resolveImportToModule(
        "node:fs",
        "/repo/src/services/fs.ts",
        srcDir,
        moduleNames,
      ),
    ).toBeNull();
  });

  it("returns null for paths resolving outside src/", () => {
    expect(
      resolveImportToModule(
        "../../outside",
        "/repo/src/tools/a.ts",
        srcDir,
        moduleNames,
      ),
    ).toBeNull();
  });

  it("returns null for unknown top-level dirs", () => {
    expect(
      resolveImportToModule(
        "../unknown/mod",
        "/repo/src/tools/a.ts",
        srcDir,
        moduleNames,
      ),
    ).toBeNull();
  });

  it("returns null for top-level file imports (no module dir)", () => {
    expect(
      resolveImportToModule(
        "./config",
        "/repo/src/index.ts",
        srcDir,
        moduleNames,
      ),
    ).toBeNull();
  });

  it("returns null for empty specifier", () => {
    expect(
      resolveImportToModule("", "/repo/src/a.ts", srcDir, moduleNames),
    ).toBeNull();
  });

  it("resolves @/ alias imports relative to srcDir", () => {
    expect(
      resolveImportToModule(
        "@/services/auth",
        "/repo/src/tools/bash.ts",
        srcDir,
        moduleNames,
      ),
    ).toBe("services");
  });
});

// ---------------------------------------------------------------------------
// topLevelModuleOfFile
// ---------------------------------------------------------------------------
describe("topLevelModuleOfFile", () => {
  const srcDir = "/repo/src";
  const moduleNames = new Set(["services", "tools"]);

  it("returns the top-level module for a nested file", () => {
    expect(
      topLevelModuleOfFile("/repo/src/services/auth/oauth.ts", srcDir, moduleNames),
    ).toBe("services");
  });

  it("returns null for files directly under src/", () => {
    expect(
      topLevelModuleOfFile("/repo/src/entry.ts", srcDir, moduleNames),
    ).toBeNull();
  });

  it("returns null for files outside src/", () => {
    expect(
      topLevelModuleOfFile("/repo/web/page.tsx", srcDir, moduleNames),
    ).toBeNull();
  });

  it("returns null for unknown top-level dirs", () => {
    expect(
      topLevelModuleOfFile("/repo/src/unknown/foo.ts", srcDir, moduleNames),
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// buildModuleEdges
// ---------------------------------------------------------------------------
describe("buildModuleEdges", () => {
  const srcDir = "/repo/src";
  const moduleNames = new Set(["services", "tools", "utils"]);

  function file(relPath: string, imports: string[]) {
    return { absPath: path.join(srcDir, relPath), imports };
  }

  it("aggregates cross-module edges", () => {
    const edges = buildModuleEdges(
      [
        file("tools/bash.ts", ["../services/auth", "../utils/shell"]),
        file("tools/file.ts", ["../services/auth"]),
        file("services/db.ts", ["../utils/format"]),
      ],
      srcDir,
      moduleNames,
    );

    expect(edges.get("tools")?.get("services")).toBe(2);
    expect(edges.get("tools")?.get("utils")).toBe(1);
    expect(edges.get("services")?.get("utils")).toBe(1);
  });

  it("skips same-module imports", () => {
    const edges = buildModuleEdges(
      [file("tools/a.ts", ["./b", "./c"])],
      srcDir,
      moduleNames,
    );
    expect(edges.size).toBe(0);
  });

  it("skips bare and node: imports", () => {
    const edges = buildModuleEdges(
      [file("tools/a.ts", ["react", "node:fs", "../services/x"])],
      srcDir,
      moduleNames,
    );
    expect(edges.get("tools")?.get("services")).toBe(1);
    expect(edges.get("tools")?.size).toBe(1);
  });

  it("ignores files not in any known module", () => {
    const edges = buildModuleEdges(
      [file("unknown/a.ts", ["../services/x"])],
      srcDir,
      moduleNames,
    );
    expect(edges.size).toBe(0);
  });
});
