import { describe, it, expect } from "vitest";
import { findCycleEdges } from "@/lib/architecture/cycles";

function graph(entries: Array<[string, string[]]>): Map<string, Map<string, number>> {
  const g = new Map<string, Map<string, number>>();
  for (const [from, tos] of entries) {
    const inner = new Map<string, number>();
    for (const to of tos) inner.set(to, 1);
    g.set(from, inner);
  }
  return g;
}

function sortEdges(edges: { from: string; to: string }[]) {
  return [...edges].sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to));
}

describe("findCycleEdges", () => {
  it("returns no edges for a DAG", () => {
    const g = graph([
      ["a", ["b"]],
      ["b", ["c"]],
    ]);
    expect(findCycleEdges(g)).toEqual([]);
  });

  it("finds a simple two-node cycle", () => {
    const g = graph([
      ["a", ["b"]],
      ["b", ["a"]],
    ]);
    expect(sortEdges(findCycleEdges(g))).toEqual([
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ]);
  });

  it("finds a three-node cycle", () => {
    const g = graph([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", ["a"]],
    ]);
    const edges = sortEdges(findCycleEdges(g));
    expect(edges).toHaveLength(3);
    expect(edges).toContainEqual({ from: "a", to: "b" });
    expect(edges).toContainEqual({ from: "b", to: "c" });
    expect(edges).toContainEqual({ from: "c", to: "a" });
  });

  it("reports a self-loop as a cycle", () => {
    const g = graph([["a", ["a"]]]);
    expect(findCycleEdges(g)).toEqual([{ from: "a", to: "a" }]);
  });

  it("includes only the edges within the SCC, not the bridge edges", () => {
    //   a -> b -> c -> b   (b,c form a cycle; a->b is a bridge)
    const g = graph([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", ["b"]],
    ]);
    const edges = sortEdges(findCycleEdges(g));
    expect(edges).toEqual([
      { from: "b", to: "c" },
      { from: "c", to: "b" },
    ]);
  });

  it("handles disjoint components", () => {
    const g = graph([
      ["a", ["b"]],
      ["b", ["a"]],
      ["x", ["y"]],
      ["y", ["x"]],
    ]);
    const edges = findCycleEdges(g);
    expect(edges).toHaveLength(4);
  });

  it("returns an empty array for an empty graph", () => {
    expect(findCycleEdges(new Map())).toEqual([]);
  });
});
