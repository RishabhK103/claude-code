/**
 * Find every directed edge that participates in a cycle in the dependency
 * graph. Used to flag circular module dependencies.
 *
 * Implementation: Tarjan's strongly-connected-components algorithm. Any
 * edge whose endpoints are in the same SCC (when the SCC has more than one
 * node, OR the node has a self-loop) is part of a cycle.
 */

import type { CycleEdge } from "./types";

export function findCycleEdges(
  edges: ReadonlyMap<string, ReadonlyMap<string, number>>,
): CycleEdge[] {
  // Collect all nodes (sources + targets) so isolated targets aren't dropped.
  const nodes = new Set<string>();
  for (const [from, inner] of edges) {
    nodes.add(from);
    for (const to of inner.keys()) nodes.add(to);
  }

  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];
  let counter = 0;

  function strongConnect(v: string): void {
    index.set(v, counter);
    lowlink.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);

    const successors = edges.get(v);
    if (successors) {
      for (const w of successors.keys()) {
        if (!index.has(w)) {
          strongConnect(w);
          lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
        } else if (onStack.has(w)) {
          lowlink.set(v, Math.min(lowlink.get(v)!, index.get(w)!));
        }
      }
    }

    if (lowlink.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      sccs.push(component);
    }
  }

  for (const node of nodes) {
    if (!index.has(node)) strongConnect(node);
  }

  const cycleEdges: CycleEdge[] = [];
  for (const component of sccs) {
    if (component.length === 1) {
      // Self-loop counts as a cycle.
      const node = component[0];
      if (edges.get(node)?.has(node)) {
        cycleEdges.push({ from: node, to: node });
      }
      continue;
    }
    const memberSet = new Set(component);
    for (const from of component) {
      const successors = edges.get(from);
      if (!successors) continue;
      for (const to of successors.keys()) {
        if (memberSet.has(to)) {
          cycleEdges.push({ from, to });
        }
      }
    }
  }
  return cycleEdges;
}
