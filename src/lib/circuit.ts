export type PartKind =
  | "input"
  | "output"
  | "power"
  | "nmos"
  | "pmos"
  | "sevenseg"
  | "bus4"
  | "bus8"
  | "adapt4_1"
  | "adapt1_4"
  | "adapt8_4"
  | "adapt4_8"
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
  /** Switch state of a 1-bit input. */
  on?: boolean;
  /** Switch state of each bit on a bus input (bus4 / bus8). */
  bits?: boolean[];
  /** Which saved block this node is an instance of (kind === "block"). */
  blockId?: string;
}

export interface PinRef {
  node: string;
  pin: string;
}

export interface WirePoint {
  x: number;
  y: number;
}

/** Signals flow one way: from an output pin to an input pin. */
export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
  /** Optional waypoints so the wire can bend along the path you dragged. */
  points?: WirePoint[];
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
  bus4: {
    name: "Bus ×4",
    hint: "Four switches on one thick 4-bit wire.",
  },
  bus8: {
    name: "Bus ×8",
    hint: "Eight switches on one thick 8-bit wire.",
  },
  adapt4_1: {
    name: "4→1",
    hint: "Splits a 4-bit bus into four single wires.",
  },
  adapt1_4: {
    name: "1→4",
    hint: "Joins four single wires into a 4-bit bus.",
  },
  adapt8_4: {
    name: "8→4",
    hint: "Splits an 8-bit bus into two 4-bit buses (lo / hi).",
  },
  adapt4_8: {
    name: "4→8",
    hint: "Joins two 4-bit buses (lo / hi) into an 8-bit bus.",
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
  /** Parallel bits on this pin (1 for ordinary wires). */
  width?: number;
}

export interface NodeGeom {
  w: number;
  h: number;
  pins: PinGeom[];
}

export function pinWidth(pin: Pick<PinGeom, "width"> | undefined): number {
  return pin?.width && pin.width > 1 ? pin.width : 1;
}

export function busWidth(kind: PartKind): number {
  if (kind === "bus4") return 4;
  if (kind === "bus8") return 8;
  return 0;
}

export function isBusInput(kind: PartKind): boolean {
  return kind === "bus4" || kind === "bus8";
}

export function isSwitchInput(kind: PartKind): boolean {
  return kind === "input" || isBusInput(kind);
}

const SEVEN_SEG_H = SEVEN_SEG_PINS.length * GRID + GRID;
const SEVEN_SEG_W = 100;

function busGeometry(bits: number): NodeGeom {
  const box = 18;
  const gap = 4;
  const padX = 10;
  const padY = 10;
  const w = padX * 2 + bits * box + (bits - 1) * gap + 16;
  const h = Math.max(GRID * 2, padY * 2 + box);
  return {
    w: Math.ceil(w / GRID) * GRID,
    h: Math.ceil(h / GRID) * GRID,
    pins: [{ id: "out", label: "", io: "out", x: Math.ceil(w / GRID) * GRID, y: GRID, dir: "right", width: bits }],
  };
}

function adaptGeometry(
  pins: PinGeom[],
  w: number,
  h: number,
): NodeGeom {
  return { w, h, pins };
}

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
  bus4: busGeometry(4),
  bus8: busGeometry(8),
  adapt4_1: adaptGeometry(
    [
      { id: "in", label: "4", io: "in", x: 0, y: 50, dir: "left", width: 4 },
      { id: "0", label: "0", io: "out", x: 80, y: 20, dir: "right" },
      { id: "1", label: "1", io: "out", x: 80, y: 40, dir: "right" },
      { id: "2", label: "2", io: "out", x: 80, y: 60, dir: "right" },
      { id: "3", label: "3", io: "out", x: 80, y: 80, dir: "right" },
    ],
    80,
    100,
  ),
  adapt1_4: adaptGeometry(
    [
      { id: "0", label: "0", io: "in", x: 0, y: 20, dir: "left" },
      { id: "1", label: "1", io: "in", x: 0, y: 40, dir: "left" },
      { id: "2", label: "2", io: "in", x: 0, y: 60, dir: "left" },
      { id: "3", label: "3", io: "in", x: 0, y: 80, dir: "left" },
      { id: "out", label: "4", io: "out", x: 80, y: 50, dir: "right", width: 4 },
    ],
    80,
    100,
  ),
  adapt8_4: adaptGeometry(
    [
      { id: "in", label: "8", io: "in", x: 0, y: 40, dir: "left", width: 8 },
      { id: "lo", label: "lo", io: "out", x: 100, y: 20, dir: "right", width: 4 },
      { id: "hi", label: "hi", io: "out", x: 100, y: 60, dir: "right", width: 4 },
    ],
    100,
    80,
  ),
  adapt4_8: adaptGeometry(
    [
      { id: "lo", label: "lo", io: "in", x: 0, y: 20, dir: "left", width: 4 },
      { id: "hi", label: "hi", io: "in", x: 0, y: 60, dir: "left", width: 4 },
      { id: "out", label: "8", io: "out", x: 100, y: 40, dir: "right", width: 8 },
    ],
    100,
    80,
  ),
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
  const inputs = def.circuit.nodes.filter((n) => isSwitchInput(n.kind)).sort(byPosition);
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
  // Leave room for seven-segment overlays on the face of the block.
  const displays = def.circuit.nodes.filter((n) => n.kind === "sevenseg").length;
  const h = Math.max(rows * GRID + GRID, displays > 0 ? 120 : 0);

  const labelWidth = (nodes: CircuitNode[]) => {
    const longest = Math.max(0, ...nodes.map((n) => (n.label ?? "").length));
    return longest === 0 ? 0 : longest * PIN_LABEL_CHAR_W + 8;
  };
  const displayExtra = displays > 0 ? displays * 56 + 12 : 0;
  const inner =
    def.name.length * NAME_CHAR_W + labelWidth(inputs) + labelWidth(outputs) + 28 + displayExtra;
  const w = Math.max(80, Math.ceil(inner / GRID) * GRID);

  const column = (nodes: CircuitNode[], io: "in" | "out"): PinGeom[] => {
    const start = (h - (nodes.length - 1) * GRID) / 2;
    return nodes.map((n, i) => ({
      id: n.id,
      label: n.label ?? (isBusInput(n.kind) ? `×${busWidth(n.kind)}` : ""),
      io,
      x: io === "in" ? 0 : w,
      y: start + i * GRID,
      dir: (io === "in" ? "left" : "right") as PinDir,
      width: busWidth(n.kind) || 1,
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
  const wires = circuit.wires.filter((w) => {
    if (!valid(w.from, "out") || !valid(w.to, "in")) return false;
    const a = findPin(nodes.get(w.from.node)!, w.from.pin, blocks);
    const b = findPin(nodes.get(w.to.node)!, w.to.pin, blocks);
    return pinWidth(a) === pinWidth(b);
  });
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

/** Counts every transistor reachable by expanding blocks. */
export function countTransistors(
  circuit: Circuit,
  blocks: BlockMap,
  stack: string[] = [],
): number {
  let total = 0;
  for (const node of circuit.nodes) {
    if (node.kind === "nmos" || node.kind === "pmos") {
      total += 1;
      continue;
    }
    if (node.kind !== "block" || !node.blockId) continue;
    const def = blocks.get(node.blockId);
    if (!def || stack.includes(def.id)) continue;
    total += countTransistors(def.circuit, blocks, [...stack, def.id]);
  }
  return total;
}

/** Seven-segment displays sitting inside a block definition. */
export function blockSevenSegs(def: BlockDef): CircuitNode[] {
  return def.circuit.nodes.filter((n) => n.kind === "sevenseg");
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
