/**
 * Pure layout helpers for the architecture explorer.
 *
 * - `layerGraphLayout`   — assigns `{x, y}` to each module using a
 *   layered top-down layout with a barycenter heuristic that sorts
 *   nodes within each layer by the mean x of their connected nodes.
 * - `squarifiedTreemap` — computes tile rects for a squarified treemap.
 *
 * No React or DOM references so these can be unit tested directly.
 */

export interface LayoutNode {
  name: string;
  layer: string;
}

export interface LayoutEdge {
  from: string;
  to: string;
}

export interface Positioned {
  x: number;
  y: number;
}

export interface GraphLayoutOptions {
  width: number;
  /** Height per layer row (including top padding). */
  rowHeight: number;
  /** Top padding before the first layer. */
  topPadding: number;
  /** Order the layer keys should appear top-to-bottom. */
  layerOrder: ReadonlyArray<string>;
}

/**
 * Layered graph layout.
 *
 * 1. Bucket nodes by layer.
 * 2. Assign an initial order within each layer (by name, stable).
 * 3. Apply the barycenter heuristic for several sweeps: for each layer,
 *    sort its nodes by the mean x-position of their connected neighbours
 *    (both dependencies and dependents). This reduces edge crossings.
 * 4. Spread each layer evenly across `width`.
 *
 * Returns a map: node name → `{x, y}`.
 */
export function layerGraphLayout(
  nodes: ReadonlyArray<LayoutNode>,
  edges: ReadonlyArray<LayoutEdge>,
  options: GraphLayoutOptions,
): Map<string, Positioned> {
  const { width, rowHeight, topPadding, layerOrder } = options;

  // Bucket into layers, preserving the requested layer order.
  const buckets = new Map<string, string[]>();
  for (const layer of layerOrder) buckets.set(layer, []);
  for (const node of nodes) {
    let bucket = buckets.get(node.layer);
    if (!bucket) {
      bucket = [];
      buckets.set(node.layer, bucket);
    }
    bucket.push(node.name);
  }
  // Stable initial order (alphabetical) so the heuristic has something
  // deterministic to improve on.
  for (const arr of buckets.values()) arr.sort();

  // Build adjacency: undirected neighbours.
  const neighbours = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!neighbours.has(e.from)) neighbours.set(e.from, new Set());
    if (!neighbours.has(e.to)) neighbours.set(e.to, new Set());
    neighbours.get(e.from)!.add(e.to);
    neighbours.get(e.to)!.add(e.from);
  }

  // Seed a position map from the initial order so barycenter has
  // something to read during the first sweep.
  const positions = new Map<string, Positioned>();
  const spreadLayer = (layerKey: string, y: number) => {
    const arr = buckets.get(layerKey);
    if (!arr || arr.length === 0) return;
    const spacing = width / (arr.length + 1);
    arr.forEach((name, i) => {
      positions.set(name, { x: spacing * (i + 1), y });
    });
  };

  let y = topPadding;
  const orderedLayers = [
    ...layerOrder.filter((l) => buckets.has(l) && buckets.get(l)!.length > 0),
    ...Array.from(buckets.keys()).filter(
      (l) => !layerOrder.includes(l) && buckets.get(l)!.length > 0,
    ),
  ];
  for (const layerKey of orderedLayers) {
    spreadLayer(layerKey, y);
    y += rowHeight;
  }

  // Barycenter sweeps: reorder each layer by the mean x of its neighbours.
  const SWEEPS = 6;
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (const layerKey of orderedLayers) {
      const arr = buckets.get(layerKey)!;
      if (arr.length < 2) continue;
      const scored = arr.map((name) => {
        const ns = neighbours.get(name);
        if (!ns || ns.size === 0) {
          return { name, score: positions.get(name)?.x ?? 0 };
        }
        let sum = 0;
        let count = 0;
        for (const n of ns) {
          const p = positions.get(n);
          if (!p) continue;
          sum += p.x;
          count++;
        }
        return {
          name,
          score: count > 0 ? sum / count : (positions.get(name)?.x ?? 0),
        };
      });
      scored.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        return a.name.localeCompare(b.name);
      });
      arr.splice(0, arr.length, ...scored.map((s) => s.name));
      // Re-spread so the next iteration sees the new positions.
      const rowY = positions.get(arr[0])?.y ?? topPadding;
      const spacing = width / (arr.length + 1);
      arr.forEach((name, i) => {
        positions.set(name, { x: spacing * (i + 1), y: rowY });
      });
    }
  }

  return positions;
}

// ---------------------------------------------------------------------------
// Squarified treemap
// ---------------------------------------------------------------------------

export interface TreemapInput {
  name: string;
  value: number;
  layer: string;
}

export interface TreemapRect {
  name: string;
  layer: string;
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Squarified treemap algorithm (Bruls, Huijink, Van Wijk 2000).
 *
 * Places items with positive `value` into a bounding box, trying to keep
 * each tile as square as possible. Items are sorted descending by value
 * before placement. Returns one rect per input item (in original input
 * order), omitting items whose value is <= 0.
 */
export function squarifiedTreemap(
  items: ReadonlyArray<TreemapInput>,
  bounds: Rect,
): TreemapRect[] {
  const positives = items
    .map((item, idx) => ({ item, idx }))
    .filter((x) => x.item.value > 0);
  if (positives.length === 0) return [];

  const total = positives.reduce((sum, x) => sum + x.item.value, 0);
  if (total <= 0) return [];

  // Scale values so they sum to the bounding box area.
  const area = bounds.w * bounds.h;
  const scale = area / total;

  const sorted = [...positives].sort((a, b) => b.item.value - a.item.value);
  const scaled = sorted.map((x) => ({
    idx: x.idx,
    item: x.item,
    scaled: x.item.value * scale,
  }));

  const rects: TreemapRect[] = new Array(items.length) as TreemapRect[];
  layoutRow(scaled, { ...bounds }, rects);
  return rects.filter((r): r is TreemapRect => r !== undefined);
}

type ScaledItem = { idx: number; item: TreemapInput; scaled: number };

function worst(row: ScaledItem[], width: number): number {
  if (row.length === 0) return Infinity;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const r of row) {
    sum += r.scaled;
    if (r.scaled < min) min = r.scaled;
    if (r.scaled > max) max = r.scaled;
  }
  const w2 = width * width;
  const s2 = sum * sum;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

function layoutRow(items: ScaledItem[], box: Rect, out: TreemapRect[]): void {
  if (items.length === 0 || box.w <= 0 || box.h <= 0) return;
  const shorter = Math.min(box.w, box.h);

  let i = 0;
  while (i < items.length) {
    const row: ScaledItem[] = [];
    let j = i;
    while (j < items.length) {
      const next = [...row, items[j]];
      const prevWorst = worst(row, shorter);
      const nextWorst = worst(next, shorter);
      if (row.length > 0 && nextWorst > prevWorst) break;
      row.push(items[j]);
      j++;
    }

    placeRow(row, box, out);

    // Shrink the box along the major axis by the space the row consumed.
    const rowSum = row.reduce((s, r) => s + r.scaled, 0);
    if (box.w >= box.h) {
      const rowW = rowSum / box.h;
      box = { x: box.x + rowW, y: box.y, w: box.w - rowW, h: box.h };
    } else {
      const rowH = rowSum / box.w;
      box = { x: box.x, y: box.y + rowH, w: box.w, h: box.h - rowH };
    }

    i = j;
  }
}

function placeRow(row: ScaledItem[], box: Rect, out: TreemapRect[]): void {
  const rowSum = row.reduce((s, r) => s + r.scaled, 0);
  if (rowSum <= 0) return;
  if (box.w >= box.h) {
    // Row runs vertically down the left edge.
    const rowW = rowSum / box.h;
    let yCursor = box.y;
    for (const r of row) {
      const h = r.scaled / rowW;
      out[r.idx] = {
        name: r.item.name,
        layer: r.item.layer,
        x: box.x,
        y: yCursor,
        w: rowW,
        h,
        value: r.item.value,
      };
      yCursor += h;
    }
  } else {
    // Row runs horizontally across the top edge.
    const rowH = rowSum / box.w;
    let xCursor = box.x;
    for (const r of row) {
      const w = r.scaled / rowH;
      out[r.idx] = {
        name: r.item.name,
        layer: r.item.layer,
        x: xCursor,
        y: box.y,
        w,
        h: rowH,
        value: r.item.value,
      };
      xCursor += w;
    }
  }
}
