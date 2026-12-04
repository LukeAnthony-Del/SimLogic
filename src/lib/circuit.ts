export type PartKind =
  | "input"
  | "output"
  | "power"
  | "nmos"
  | "pmos"
  | "sevenseg"
  | "block";

/** Segment pins of a seven-segment display, in standard a–g order. */
export const SEVEN_SEG_PINS = ["a", "b", "c", "d", "e", "f", "g"] as const;
export type SevenSegPin = (typeof SEVEN_SEG_PINS)[number];

export interface CircuitNode {
  id: string;
  kind: PartKind;
  /** Top-left corner in world units, snapped to GRID. */
  x: number;
  y: number;
  /** Shown beside inputs/outputs, and used as the pin name once saved as a block. */
  label?: string;
  /** Switch state of an input. */
  on?: boolean;
  /** Which saved block this node is an instance of (kind === "block"). */
  blockId?: string;
}

export interface PinRef {
  node: string;
  pin: string;
}

/** Signals flow one way: from an output pin to an input pin. */
export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
}

export interface Circuit {
  nodes: CircuitNode[];
  wires: Wire[];
}

export interface BlockDef {
  id: string;
  name: string;
  color: string;
  circuit: Circuit;
}

export type BlockMap = ReadonlyMap<string, BlockDef>;

export const GRID = 20;

export const EMPTY_CIRCUIT: Circuit = { nodes: [], wires: [] };

export const BLOCK_COLORS = [
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#06b6d4",
  "#64748b",
];

export const PART_INFO: Record<
  Exclude<PartKind, "block">,
  { name: string; hint: string }
> = {
  input: { name: "Input", hint: "A switch. Click it to turn it on or off." },
  output: { name: "Output", hint: "A lamp that lights up when it gets a signal." },
  power: { name: "Power", hint: "Always on." },
  nmos: {
    name: "Transistor",
    hint: "Lets In through to Out while Gate is on.",
  },
  pmos: {
    name: "Inverting transistor",
    hint: "Lets In through to Out while Gate is off.",
  },
  sevenseg: {
    name: "7-segment",
    hint: "Lights segments a–g from seven input pins.",
  },
};

let idCounter = 0;
export function uid(prefix = "n"): string {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function snap(value: number): number {
  return Math.round(value / GRID) * GRID;
}

export type PinDir = "left" | "right" | "up";

export interface PinGeom {
  id: string;
  label: string;
  io: "in" | "out";
  /** Offset from the node's top-left corner. */
  x: number;
  y: number;
  dir: PinDir;
}

export interface NodeGeom {
  w: number;
  h: number;
  pins: PinGeom[];
}

const SEVEN_SEG_H = SEVEN_SEG_PINS.length * GRID + GRID;
const SEVEN_SEG_W = 100;

const SIMPLE_GEOMETRY: Record<Exclude<PartKind, "block">, NodeGeom> = {
  input: {
    w: 40,
    h: 40,
    pins: [{ id: "out", label: "", io: "out", x: 40, y: 20, dir: "right" }],
  },
  output: {
    w: 40,
    h: 40,
    pins: [{ id: "in", label: "", io: "in", x: 0, y: 20, dir: "left" }],
  },
  power: {
    w: 40,
    h: 40,
    pins: [{ id: "out", label: "", io: "out", x: 40, y: 20, dir: "right" }],
  },
  nmos: {
    w: 60,
    h: 40,
    pins: [
      { id: "in", label: "In", io: "in", x: 0, y: 20, dir: "left" },
      { id: "gate", label: "Gate", io: "in", x: 30, y: 0, dir: "up" },
      { id: "out", label: "Out", io: "out", x: 60, y: 20, dir: "right" },
    ],
  },
  pmos: {
    w: 60,
    h: 40,
    pins: [
      { id: "in", label: "In", io: "in", x: 0, y: 20, dir: "left" },
      { id: "gate", label: "Gate", io: "in", x: 30, y: 0, dir: "up" },
      { id: "out", label: "Out", io: "out", x: 60, y: 20, dir: "right" },
    ],
  },
  sevenseg: {
    w: SEVEN_SEG_W,
    h: SEVEN_SEG_H,
    pins: SEVEN_SEG_PINS.map((id, i) => ({
      id,
      label: id,
      io: "in" as const,
      x: 0,
      y: GRID + i * GRID,
      dir: "left" as const,
    })),
  },
};

const MISSING_BLOCK_GEOMETRY: NodeGeom = { w: 80, h: 40, pins: [] };

function byPosition(a: CircuitNode, b: CircuitNode): number {
  return a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1);
}

/** The inputs and outputs of a block's inner circuit become its pins, top to bottom. */
export function blockInterface(def: BlockDef): {
  inputs: CircuitNode[];
  outputs: CircuitNode[];
} {
  const inputs = def.circuit.nodes.filter((n) => n.kind === "input").sort(byPosition);
  const outputs = def.circuit.nodes.filter((n) => n.kind === "output").sort(byPosition);
  return { inputs, outputs };
}

const blockGeometryCache = new WeakMap<BlockDef, NodeGeom>();

const NAME_CHAR_W = 8.2;
const PIN_LABEL_CHAR_W = 5.6;

function blockGeometry(def: BlockDef): NodeGeom {
  const cached = blockGeometryCache.get(def);
  if (cached) return cached;

  const { inputs, outputs } = blockInterface(def);
  const rows = Math.max(inputs.length, outputs.length, 1);
  const h = rows * GRID + GRID;

  const labelWidth = (nodes: CircuitNode[]) => {
    const longest = Math.max(0, ...nodes.map((n) => (n.label ?? "").length));
    return longest === 0 ? 0 : longest * PIN_LABEL_CHAR_W + 8;
  };
  const inner = def.name.length * NAME_CHAR_W + labelWidth(inputs) + labelWidth(outputs) + 28;
  const w = Math.max(80, Math.ceil(inner / GRID) * GRID);

  const column = (nodes: CircuitNode[], io: "in" | "out"): PinGeom[] => {
    const start = (h - (nodes.length - 1) * GRID) / 2;
    return nodes.map((n, i) => ({
      id: n.id,
      label: n.label ?? "",
      io,
      x: io === "in" ? 0 : w,
      y: start + i * GRID,
      dir: io === "in" ? "left" : "right",
    }));
  };

  const geom: NodeGeom = {
    w,
    h,
    pins: [...column(inputs, "in"), ...column(outputs, "out")],
  };
  blockGeometryCache.set(def, geom);
  return geom;
}

export function nodeGeometry(node: Pick<CircuitNode, "kind" | "blockId">, blocks: BlockMap): NodeGeom {
  if (node.kind !== "block") return SIMPLE_GEOMETRY[node.kind];
  const def = node.blockId ? blocks.get(node.blockId) : undefined;
  return def ? blockGeometry(def) : MISSING_BLOCK_GEOMETRY;
}

export function findPin(
  node: CircuitNode,
  pinId: string,
  blocks: BlockMap,
): PinGeom | undefined {
  return nodeGeometry(node, blocks).pins.find((p) => p.id === pinId);
}

/** Drops wires whose endpoints no longer exist (deleted nodes, pins removed from an edited block). */
export function pruneWires(circuit: Circuit, blocks: BlockMap): Circuit {
  const nodes = new Map(circuit.nodes.map((n) => [n.id, n]));
  const valid = (ref: PinRef, io: "in" | "out") => {
    const node = nodes.get(ref.node);
    return !!node && findPin(node, ref.pin, blocks)?.io === io;
  };
  const wires = circuit.wires.filter((w) => valid(w.from, "out") && valid(w.to, "in"));
  return wires.length === circuit.wires.length ? circuit : { ...circuit, wires };
}

export function removeFromCircuit(circuit: Circuit, ids: ReadonlySet<string>): Circuit {
  return {
    nodes: circuit.nodes.filter((n) => !ids.has(n.id)),
    wires: circuit.wires.filter(
      (w) => !ids.has(w.id) && !ids.has(w.from.node) && !ids.has(w.to.node),
    ),
  };
}

/** Next free default name: A, B, C… for inputs and OUT, OUT2… for outputs. */
export function nextLabel(circuit: Circuit, kind: "input" | "output"): string {
  const used = new Set(
    circuit.nodes.filter((n) => n.kind === kind).map((n) => (n.label ?? "").toUpperCase()),
  );
  if (kind === "input") {
    for (let i = 0; i < 26; i++) {
      const letter = String.fromCharCode(65 + i);
      if (!used.has(letter)) return letter;
    }
    for (let i = 1; ; i++) if (!used.has(`IN${i}`)) return `IN${i}`;
  }
  if (!used.has("OUT")) return "OUT";
  for (let i = 2; ; i++) if (!used.has(`OUT${i}`)) return `OUT${i}`;
}

/** True when `def` contains `targetId` somewhere inside it, at any depth. */
export function blockDependsOn(def: BlockDef, targetId: string, blocks: BlockMap): boolean {
  const seen = new Set<string>();
  const visit = (d: BlockDef): boolean => {
    if (seen.has(d.id)) return false;
    seen.add(d.id);
    for (const n of d.circuit.nodes) {
      if (n.kind !== "block" || !n.blockId) continue;
      if (n.blockId === targetId) return true;
      const child = blocks.get(n.blockId);
      if (child && visit(child)) return true;
    }
    return false;
  };
  return visit(def);
}

export function circuitUsesBlock(circuit: Circuit, blockId: string): boolean {
  return circuit.nodes.some((n) => n.kind === "block" && n.blockId === blockId);
}

export function circuitBounds(
  circuit: Circuit,
  blocks: BlockMap,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (circuit.nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of circuit.nodes) {
    const g = nodeGeometry(n, blocks);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + g.w);
    maxY = Math.max(maxY, n.y + g.h);
  }
  return { minX, minY, maxX, maxY };
}

/** A tiny NOT gate, shown on first launch so there is something to click. */
export function starterCircuit(): Circuit {
  return {
    nodes: [
      { id: "demo-a", kind: "input", x: 40, y: 0, label: "A", on: false },
      { id: "demo-pwr", kind: "power", x: 0, y: 100 },
      { id: "demo-t", kind: "pmos", x: 140, y: 100 },
      { id: "demo-out", kind: "output", x: 280, y: 100, label: "OUT" },
    ],
    wires: [
      { id: "demo-w1", from: { node: "demo-pwr", pin: "out" }, to: { node: "demo-t", pin: "in" } },
      { id: "demo-w2", from: { node: "demo-a", pin: "out" }, to: { node: "demo-t", pin: "gate" } },
      { id: "demo-w3", from: { node: "demo-t", pin: "out" }, to: { node: "demo-out", pin: "in" } },
    ],
  };
}
