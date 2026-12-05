import {
  GRID,
  busWidth,
  isBusInput,
  isSwitchInput,
  nodeGeometry,
  type BlockMap,
  type Circuit,
  type CircuitNode,
  type PinRef,
  type Wire,
} from "./circuit";

const MAX_DEPTH = 64;

/** Uniform cell size used while laying out the inspect view. */
export const INSPECT_CELL_W = 80;
export const INSPECT_CELL_H = 60;
export const INSPECT_GAP_X = 100;
export const INSPECT_GAP_Y = 80;

export interface FlatCircuit {
  circuit: Circuit;
  /** Compile-key path for each flat node id (equals id for nested parts). */
  signalPath: Map<string, string>;
  /** Top-level switch ids that still drive the live simulation. */
  topInputs: string[];
  /** Top-level output ids. */
  topOutputs: string[];
}

function pinForKind(kind: CircuitNode["kind"], io: "in" | "out", pin: string): string {
  if (kind === "output") return "in";
  if (isSwitchInput(kind) || kind === "power") return "out";
  return pin;
}

/**
 * Expands every block into its transistors and other primitives, splicing away
 * nested inputs/outputs so wires run end-to-end as they really do.
 */
export function flattenCircuit(root: Circuit, blocks: BlockMap): FlatCircuit {
  const rawNodes: CircuitNode[] = [];
  const rawWires: Wire[] = [];
  const signalPath = new Map<string, string>();
  const nestedIO = new Set<string>();

  const expand = (circuit: Circuit, path: string, stack: string[]) => {
    const top = path === "";
    for (const node of circuit.nodes) {
      if (node.kind === "block") {
        const def = node.blockId ? blocks.get(node.blockId) : undefined;
        if (!def || stack.includes(def.id) || stack.length >= MAX_DEPTH) continue;
        expand(def.circuit, `${path}${node.id}/`, [...stack, def.id]);
        continue;
      }

      const id = path + node.id;
      signalPath.set(id, path + node.id);
      const copy: CircuitNode = {
        ...node,
        id,
        x: 0,
        y: 0,
        blockId: undefined,
      };
      rawNodes.push(copy);
      if (!top && (isSwitchInput(node.kind) || node.kind === "output")) {
        nestedIO.add(id);
      }
    }

    for (const wire of circuit.wires) {
      const fromNode = circuit.nodes.find((n) => n.id === wire.from.node);
      const toNode = circuit.nodes.find((n) => n.id === wire.to.node);
      if (!fromNode || !toNode) continue;

      let from: PinRef;
      let to: PinRef;

      if (fromNode.kind === "block") {
        // Leaving a block through an inner output (or bus treated as interface).
        from = {
          node: `${path}${fromNode.id}/${wire.from.pin}`,
          pin: pinForKind(
            blocks.get(fromNode.blockId ?? "")?.circuit.nodes.find((n) => n.id === wire.from.pin)
              ?.kind ?? "output",
            "out",
            "out",
          ),
        };
      } else {
        from = {
          node: path + wire.from.node,
          pin: wire.from.pin,
        };
      }

      if (toNode.kind === "block") {
        to = {
          node: `${path}${toNode.id}/${wire.to.pin}`,
          pin: pinForKind(
            blocks.get(toNode.blockId ?? "")?.circuit.nodes.find((n) => n.id === wire.to.pin)?.kind ??
              "input",
            "in",
            "in",
          ),
        };
      } else {
        to = {
          node: path + wire.to.node,
          pin: wire.to.pin,
        };
      }

      rawWires.push({
        id: `${path}${wire.id}`,
        from,
        to,
        points: undefined,
      });
    }
  };

  expand(root, "", []);

  // Resolve nested I/O by splicing: wires through a nested input/output jump to the far side.
  const sourcesOf = new Map<string, PinRef[]>();
  const sinksOf = new Map<string, PinRef[]>();
  for (const w of rawWires) {
    if (nestedIO.has(w.to.node)) {
      const list = sourcesOf.get(w.to.node) ?? [];
      list.push(w.from);
      sourcesOf.set(w.to.node, list);
    }
    if (nestedIO.has(w.from.node)) {
      const list = sinksOf.get(w.from.node) ?? [];
      list.push(w.to);
      sinksOf.set(w.from.node, list);
    }
  }

  // Nested outputs are sinks (wires into them); their "from" side for outer wires uses pin "out"
  // which we may have set — treat any wire whose from is nestedIO as leaving that port.
  const resolved: Wire[] = [];
  let wireN = 0;
  const pushWire = (from: PinRef, to: PinRef) => {
    if (from.node === to.node && from.pin === to.pin) return;
    resolved.push({ id: `fw${wireN++}`, from, to });
  };

  const expandFrom = (ref: PinRef, seen: Set<string>): PinRef[] => {
    if (!nestedIO.has(ref.node)) return [ref];
    if (seen.has(ref.node)) return [];
    seen.add(ref.node);
    const sources = sourcesOf.get(ref.node) ?? [];
    return sources.flatMap((s) => expandFrom(s, seen));
  };

  const expandTo = (ref: PinRef, seen: Set<string>): PinRef[] => {
    if (!nestedIO.has(ref.node)) return [ref];
    if (seen.has(ref.node)) return [];
    seen.add(ref.node);
    const sinks = sinksOf.get(ref.node) ?? [];
    return sinks.flatMap((s) => expandTo(s, seen));
  };

  for (const w of rawWires) {
    if (nestedIO.has(w.from.node) || nestedIO.has(w.to.node)) {
      // Only emit spliced wires once from the non-nested side.
      if (nestedIO.has(w.from.node) && nestedIO.has(w.to.node)) {
        const froms = expandFrom(w.from, new Set());
        const tos = expandTo(w.to, new Set());
        for (const f of froms) for (const t of tos) pushWire(f, t);
      } else if (nestedIO.has(w.to.node)) {
        const tos = expandTo(w.to, new Set());
        for (const t of tos) pushWire(w.from, t);
      } else {
        const froms = expandFrom(w.from, new Set());
        for (const f of froms) pushWire(f, w.to);
      }
      continue;
    }
    pushWire(w.from, w.to);
  }

  const keep = rawNodes.filter((n) => !nestedIO.has(n.id));
  const idSet = new Set(keep.map((n) => n.id));
  const wires = resolved.filter((w) => idSet.has(w.from.node) && idSet.has(w.to.node));

  const topInputs = keep.filter((n) => isSwitchInput(n.kind) && !n.id.includes("/")).map((n) => n.id);
  const topOutputs = keep.filter((n) => n.kind === "output" && !n.id.includes("/")).map((n) => n.id);

  const laidOut = layoutFlat({ nodes: keep, wires }, topInputs, topOutputs, blocks);
  return { circuit: laidOut, signalPath, topInputs, topOutputs };
}

function columnOf(node: CircuitNode, topIn: Set<string>, topOut: Set<string>): number {
  if (topIn.has(node.id)) return 0;
  if (topOut.has(node.id)) return Number.POSITIVE_INFINITY;
  return 1; // filled in by longest-path below
}

/** Left: inputs · middle: transistors & primitives in dependency columns · right: outputs. */
function layoutFlat(
  circuit: Circuit,
  topInputs: string[],
  topOutputs: string[],
  blocks: BlockMap,
): Circuit {
  const topIn = new Set(topInputs);
  const topOut = new Set(topOutputs);
  const nodes = circuit.nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Longest path from inputs for middle nodes.
  const pred = new Map<string, string[]>();
  for (const n of nodes) pred.set(n.id, []);
  for (const w of circuit.wires) {
    if (!byId.has(w.from.node) || !byId.has(w.to.node)) continue;
    pred.get(w.to.node)!.push(w.from.node);
  }

  const depth = new Map<string, number>();
  const visit = (id: string, stack: Set<string>): number => {
    if (topIn.has(id)) return 0;
    if (topOut.has(id)) return -1;
    const cached = depth.get(id);
    if (cached !== undefined) return cached;
    if (stack.has(id)) return 1;
    stack.add(id);
    const parents = pred.get(id) ?? [];
    let best = 1;
    for (const p of parents) {
      const d = visit(p, stack);
      if (d >= 0) best = Math.max(best, d + 1);
    }
    stack.delete(id);
    depth.set(id, best);
    return best;
  };
  for (const n of nodes) {
    if (!topIn.has(n.id) && !topOut.has(n.id)) visit(n.id, new Set());
  }

  const maxDepth = Math.max(1, ...[...depth.values()]);
  const columns: CircuitNode[][] = Array.from({ length: maxDepth + 2 }, () => []);
  for (const n of nodes) {
    if (topIn.has(n.id)) columns[0].push(n);
    else if (topOut.has(n.id)) columns[maxDepth + 1].push(n);
    else columns[depth.get(n.id) ?? 1].push(n);
  }

  // Stable order within a column.
  for (const col of columns) {
    col.sort((a, b) => a.id.localeCompare(b.id));
  }

  const positioned: CircuitNode[] = [];
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c];
    const x = c * INSPECT_GAP_X;
    for (let r = 0; r < col.length; r++) {
      const n = col[r];
      // Centre each part inside the uniform cell.
      const geom = nodeGeometry(n, blocks);
      const xPad = Math.max(0, (INSPECT_CELL_W - geom.w) / 2);
      const yPad = Math.max(0, (INSPECT_CELL_H - geom.h) / 2);
      positioned.push({
        ...n,
        x: Math.round((x + xPad) / GRID) * GRID,
        y: Math.round((r * INSPECT_GAP_Y + yPad) / GRID) * GRID,
      });
    }
  }

  return { nodes: positioned, wires: circuit.wires };
}

export function countFlatTransistors(flat: Circuit): number {
  return flat.nodes.filter((n) => n.kind === "nmos" || n.kind === "pmos").length;
}

/** Bus width helper for inspect overlays. */
export function flatBusBits(node: CircuitNode): number {
  return busWidth(node.kind);
}
