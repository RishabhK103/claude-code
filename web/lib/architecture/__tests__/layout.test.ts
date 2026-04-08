import { describe, it, expect } from "vitest";
import {
  layerGraphLayout,
  squarifiedTreemap,
} from "@/lib/architecture/layout";

describe("layerGraphLayout", () => {
  it("places nodes in their declared layer row", () => {
    const positions = layerGraphLayout(
      [
        { name: "a", layer: "core" },
        { name: "b", layer: "core" },
        { name: "c", layer: "ui" },
      ],
      [],
      {
        width: 300,
        rowHeight: 100,
        topPadding: 40,
        layerOrder: ["ui", "core"],
      },
    );

    // ui row is first (y = 40); core row is second (y = 140).
    expect(positions.get("c")?.y).toBe(40);
    expect(positions.get("a")?.y).toBe(140);
    expect(positions.get("b")?.y).toBe(140);
  });

  it("spaces nodes evenly across the row", () => {
    const positions = layerGraphLayout(
      [
        { name: "a", layer: "core" },
        { name: "b", layer: "core" },
        { name: "c", layer: "core" },
      ],
      [],
      {
        width: 400,
        rowHeight: 100,
        topPadding: 0,
        layerOrder: ["core"],
      },
    );
    const xs = ["a", "b", "c"]
      .map((n) => positions.get(n)!.x)
      .sort((a, b) => a - b);
    expect(xs).toEqual([100, 200, 300]);
  });

  it("handles layers not in layerOrder by appending them", () => {
    const positions = layerGraphLayout(
      [
        { name: "a", layer: "core" },
        { name: "b", layer: "mystery" },
      ],
      [],
      {
        width: 200,
        rowHeight: 50,
        topPadding: 0,
        layerOrder: ["core"],
      },
    );
    expect(positions.get("a")?.y).toBe(0);
    expect(positions.get("b")?.y).toBe(50);
  });

  it("assigns a position to every input node", () => {
    const nodes = [
      { name: "a", layer: "core" },
      { name: "b", layer: "ui" },
      { name: "c", layer: "ui" },
      { name: "d", layer: "services" },
    ];
    const edges = [
      { from: "b", to: "a" },
      { from: "c", to: "d" },
    ];
    const positions = layerGraphLayout(nodes, edges, {
      width: 500,
      rowHeight: 80,
      topPadding: 10,
      layerOrder: ["ui", "core", "services"],
    });
    for (const n of nodes) {
      expect(positions.has(n.name)).toBe(true);
    }
  });
});

describe("squarifiedTreemap", () => {
  it("tiles a box with positive-valued items", () => {
    const rects = squarifiedTreemap(
      [
        { name: "a", value: 50, layer: "core" },
        { name: "b", value: 30, layer: "ui" },
        { name: "c", value: 20, layer: "data" },
      ],
      { x: 0, y: 0, w: 100, h: 100 },
    );
    expect(rects).toHaveLength(3);
    const totalArea = rects.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(totalArea).toBeCloseTo(10000, 0);
    for (const r of rects) {
      expect(r.w).toBeGreaterThan(0);
      expect(r.h).toBeGreaterThan(0);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(100 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(100 + 1e-6);
    }
  });

  it("returns an empty list when there is no positive value", () => {
    expect(
      squarifiedTreemap(
        [{ name: "a", value: 0, layer: "core" }],
        { x: 0, y: 0, w: 50, h: 50 },
      ),
    ).toEqual([]);
  });

  it("skips items with non-positive values but still tiles the rest", () => {
    const rects = squarifiedTreemap(
      [
        { name: "a", value: 100, layer: "core" },
        { name: "zero", value: 0, layer: "core" },
        { name: "b", value: 100, layer: "ui" },
      ],
      { x: 0, y: 0, w: 100, h: 100 },
    );
    expect(rects).toHaveLength(2);
    expect(rects.map((r) => r.name).sort()).toEqual(["a", "b"]);
  });

  it("preserves the layer and value on each rect", () => {
    const rects = squarifiedTreemap(
      [
        { name: "big", value: 80, layer: "core" },
        { name: "small", value: 20, layer: "ui" },
      ],
      { x: 0, y: 0, w: 100, h: 100 },
    );
    const big = rects.find((r) => r.name === "big")!;
    const small = rects.find((r) => r.name === "small")!;
    expect(big.layer).toBe("core");
    expect(big.value).toBe(80);
    expect(small.layer).toBe("ui");
    expect(small.value).toBe(20);
    // The bigger item should have the larger area.
    expect(big.w * big.h).toBeGreaterThan(small.w * small.h);
  });
});
