import {
  SEVEN_SEG_PINS,
  busWidth,
  isBusInput,
  type BlockMap,
  type Circuit,
  type CircuitNode,
  type PinRef,
} from "./circuit";

/**
 * The simulator flattens the canvas (expanding saved blocks all the way down)
 * into a list of one-bit signals. Each signal is produced by one tiny gate:
 *
 *   SWITCH  a top-level input, set by the user
 *   CONST   power, always 1
 *   BUFFER  OR of everything wired into it (outputs, display segments, inputs inside blocks)
 *   NMOS    in AND gate
 *   PMOS    in AND NOT gate
 *
 * Several wires into the same pin are OR-ed together.
 * Multi-bit (bus) pins are stored as one signal per bit under keys like `node:pin:bit`.
 */
const SWITCH = 0;
const CONST = 1;
const BUFFER = 2;
const NMOS = 3;
const PMOS = 4;

export interface Compiled {
  kinds: number[];
  /** Sources OR-ed into the gate's main input. */
  a: number[][];
  /** Sources OR-ed into a transistor's gate pin. */
  b: number[][];
  /** Stable name per signal, so state survives recompiling after an edit. */
  keys: string[];
  /** Evaluation order: dependencies first wherever there is no feedback loop. */
  order: number[];
  /** Top-level output pins, keyed `node:pin` (bit 0) or `node:pin:bit`. */
  outPins: Map<string, number>;
  /** Top-level input pins, keyed `node:pin` (bit 0) or `node:pin:bit`. */
  inPins: Map<string, number[]>;
  /** Top-level input switches by id (`nodeId` or `nodeId:bit`). */
  switches: Map<string, number>;
  /** Index of every signal by its stable key (for nested reads / inspect). */
  keyIndex: Map<string, number>;
}

interface Instance {
  nodes: Map<string, CircuitNode>;
  circuit: Circuit;
  signals: Map<string, number>;
  children: Map<string, Instance>;
  path: string;
}

const MAX_DEPTH = 64;

function bitKey(nodeId: string, pin: string, bit: number): string {
  return bit === 0 ? `${nodeId}:${pin}` : `${nodeId}:${pin}:${bit}`;
}

export function compile(circuit: Circuit, blocks: BlockMap): Compiled {
  const kinds: number[] = [];
  const a: number[][] = [];
  const b: number[][] = [];
  const keys: string[] = [];

  const add = (kind: number, key: string) => {
    kinds.push(kind);
    a.push([]);
    b.push([]);
    keys.push(key);
    return kinds.length - 1;
  };

  const allocateBits = (
    inst: Instance,
    nodeId: string,
    pin: string,
    width: number,
    kind: number,
    pathKey: string,
  ) => {
    for (let bit = 0; bit < width; bit++) {
      const sig = add(kind, width === 1 ? pathKey : `${pathKey}/${bit}`);
      inst.signals.set(bitKey(nodeId, pin, bit), sig);
    }
  };

  const allocate = (c: Circuit, path: string, stack: string[]): Instance => {
    const top = stack.length === 0;
    const inst: Instance = {
      nodes: new Map(c.nodes.map((n) => [n.id, n])),
      circuit: c,
      signals: new Map(),
      children: new Map(),
      path,
    };
    for (const node of c.nodes) {
      const key = path + node.id;
      switch (node.kind) {
        case "input":
          inst.signals.set(bitKey(node.id, "out", 0), add(top ? SWITCH : BUFFER, key));
          break;
        case "bus4":
        case "bus8": {
          const width = busWidth(node.kind);
          allocateBits(inst, node.id, "out", width, top ? SWITCH : BUFFER, key);
          break;
        }
        case "output":
          inst.signals.set(bitKey(node.id, "in", 0), add(BUFFER, key));
          // Keep legacy single-id lookup used by older call sites.
          inst.signals.set(node.id, inst.signals.get(bitKey(node.id, "in", 0))!);
          break;
        case "power":
          inst.signals.set(bitKey(node.id, "out", 0), add(CONST, key));
          inst.signals.set(node.id, inst.signals.get(bitKey(node.id, "out", 0))!);
          break;
        case "nmos": {
          const sig = add(NMOS, key);
          inst.signals.set(node.id, sig);
          inst.signals.set(bitKey(node.id, "out", 0), sig);
          break;
        }
        case "pmos": {
          const sig = add(PMOS, key);
          inst.signals.set(node.id, sig);
          inst.signals.set(bitKey(node.id, "out", 0), sig);
          break;
        }
        case "sevenseg":
          for (const pin of SEVEN_SEG_PINS) {
            inst.signals.set(bitKey(node.id, pin, 0), add(BUFFER, `${key}/${pin}`));
          }
          break;
        case "adapt4_1":
          for (let i = 0; i < 4; i++) {
            const sig = add(BUFFER, `${key}/b${i}`);
            inst.signals.set(bitKey(node.id, "in", i), sig);
            inst.signals.set(bitKey(node.id, String(i), 0), sig);
          }
          break;
        case "adapt1_4":
          for (let i = 0; i < 4; i++) {
            const sig = add(BUFFER, `${key}/b${i}`);
            inst.signals.set(bitKey(node.id, String(i), 0), sig);
            inst.signals.set(bitKey(node.id, "out", i), sig);
          }
          break;
        case "adapt8_4":
          for (let i = 0; i < 8; i++) {
            const sig = add(BUFFER, `${key}/b${i}`);
            inst.signals.set(bitKey(node.id, "in", i), sig);
            if (i < 4) inst.signals.set(bitKey(node.id, "lo", i), sig);
            else inst.signals.set(bitKey(node.id, "hi", i - 4), sig);
          }
          break;
        case "adapt4_8":
          for (let i = 0; i < 8; i++) {
            const sig = add(BUFFER, `${key}/b${i}`);
            inst.signals.set(bitKey(node.id, "out", i), sig);
            if (i < 4) inst.signals.set(bitKey(node.id, "lo", i), sig);
            else inst.signals.set(bitKey(node.id, "hi", i - 4), sig);
          }
          break;
        case "block": {
          const def = node.blockId ? blocks.get(node.blockId) : undefined;
          if (!def || stack.includes(def.id) || stack.length >= MAX_DEPTH) break;
          stack.push(def.id);
          inst.children.set(node.id, allocate(def.circuit, key + "/", stack));
          stack.pop();
          break;
        }
      }
    }
    return inst;
  };

  const pinWidthOf = (inst: Instance, ref: PinRef): number => {
    const child = inst.children.get(ref.node);
    if (child) {
      const inner = child.nodes.get(ref.pin);
      if (!inner) return 1;
      if (isBusInput(inner.kind)) return busWidth(inner.kind);
      return 1;
    }
    const node = inst.nodes.get(ref.node);
    if (!node) return 1;
    switch (node.kind) {
      case "bus4":
        return ref.pin === "out" ? 4 : 1;
      case "bus8":
        return ref.pin === "out" ? 8 : 1;
      case "adapt4_1":
        return ref.pin === "in" ? 4 : 1;
      case "adapt1_4":
        return ref.pin === "out" ? 4 : 1;
      case "adapt8_4":
        if (ref.pin === "in") return 8;
        if (ref.pin === "lo" || ref.pin === "hi") return 4;
        return 1;
      case "adapt4_8":
        if (ref.pin === "out") return 8;
        if (ref.pin === "lo" || ref.pin === "hi") return 4;
        return 1;
      default:
        return 1;
    }
  };

  const sourceBit = (inst: Instance, ref: PinRef, bit: number): number | undefined => {
    const child = inst.children.get(ref.node);
    if (child) {
      const inner = child.nodes.get(ref.pin);
      if (!inner) return undefined;
      if (inner.kind === "output") return child.signals.get(bitKey(ref.pin, "in", 0));
      if (isBusInput(inner.kind)) return child.signals.get(bitKey(ref.pin, "out", bit));
      if (inner.kind === "input") return child.signals.get(bitKey(ref.pin, "out", 0));
      return undefined;
    }
    const node = inst.nodes.get(ref.node);
    if (!node) return undefined;
    switch (node.kind) {
      case "input":
      case "power":
        return ref.pin === "out" && bit === 0 ? inst.signals.get(bitKey(node.id, "out", 0)) : undefined;
      case "bus4":
      case "bus8":
        return ref.pin === "out" ? inst.signals.get(bitKey(node.id, "out", bit)) : undefined;
      case "nmos":
      case "pmos":
        return ref.pin === "out" && bit === 0 ? inst.signals.get(node.id) : undefined;
      case "adapt4_1":
        return ["0", "1", "2", "3"].includes(ref.pin) && bit === 0
          ? inst.signals.get(bitKey(node.id, ref.pin, 0))
          : undefined;
      case "adapt1_4":
        return ref.pin === "out" ? inst.signals.get(bitKey(node.id, "out", bit)) : undefined;
      case "adapt8_4":
        if (ref.pin === "lo" || ref.pin === "hi") return inst.signals.get(bitKey(node.id, ref.pin, bit));
        return undefined;
      case "adapt4_8":
        return ref.pin === "out" ? inst.signals.get(bitKey(node.id, "out", bit)) : undefined;
      default:
        return undefined;
    }
  };

  const sinkBit = (inst: Instance, ref: PinRef, bit: number): number[] | undefined => {
    const child = inst.children.get(ref.node);
    if (child) {
      const inner = child.nodes.get(ref.pin);
      if (!inner) return undefined;
      if (inner.kind === "input") {
        const signal = child.signals.get(bitKey(ref.pin, "out", 0));
        return signal === undefined ? undefined : a[signal];
      }
      if (isBusInput(inner.kind)) {
        const signal = child.signals.get(bitKey(ref.pin, "out", bit));
        return signal === undefined ? undefined : a[signal];
      }
      return undefined;
    }
    const node = inst.nodes.get(ref.node);
    if (!node) return undefined;
    if (node.kind === "sevenseg") {
      if (bit !== 0) return undefined;
      const signal = inst.signals.get(bitKey(node.id, ref.pin, 0));
      return signal === undefined ? undefined : a[signal];
    }
    if (node.kind === "output") {
      if (ref.pin !== "in" || bit !== 0) return undefined;
      const signal = inst.signals.get(bitKey(node.id, "in", 0));
      return signal === undefined ? undefined : a[signal];
    }
    if (node.kind === "nmos" || node.kind === "pmos") {
      if (bit !== 0) return undefined;
      const signal = inst.signals.get(node.id);
      if (signal === undefined) return undefined;
      if (ref.pin === "in") return a[signal];
      if (ref.pin === "gate") return b[signal];
      return undefined;
    }
    if (node.kind === "adapt4_1") {
      if (ref.pin !== "in") return undefined;
      const signal = inst.signals.get(bitKey(node.id, "in", bit));
      return signal === undefined ? undefined : a[signal];
    }
    if (node.kind === "adapt1_4") {
      if (!["0", "1", "2", "3"].includes(ref.pin) || bit !== 0) return undefined;
      const signal = inst.signals.get(bitKey(node.id, ref.pin, 0));
      return signal === undefined ? undefined : a[signal];
    }
    if (node.kind === "adapt8_4") {
      if (ref.pin !== "in") return undefined;
      const signal = inst.signals.get(bitKey(node.id, "in", bit));
      return signal === undefined ? undefined : a[signal];
    }
    if (node.kind === "adapt4_8") {
      if (ref.pin !== "lo" && ref.pin !== "hi") return undefined;
      const signal = inst.signals.get(bitKey(node.id, ref.pin, bit));
      return signal === undefined ? undefined : a[signal];
    }
    return undefined;
  };

  const connect = (inst: Instance) => {
    for (const wire of inst.circuit.wires) {
      const width = Math.min(pinWidthOf(inst, wire.from), pinWidthOf(inst, wire.to));
      for (let bit = 0; bit < width; bit++) {
        const source = sourceBit(inst, wire.from, bit);
        const sink = sinkBit(inst, wire.to, bit);
        if (source === undefined || !sink || sink.includes(source)) continue;
        sink.push(source);
      }
    }
    for (const child of inst.children.values()) connect(child);
  };

  const root = allocate(circuit, "", []);
  connect(root);

  const outPins = new Map<string, number>();
  const inPins = new Map<string, number[]>();
  const switches = new Map<string, number>();

  const registerOut = (nodeId: string, pin: string, width: number, lookup: (bit: number) => number | undefined) => {
    for (let bit = 0; bit < width; bit++) {
      const sig = lookup(bit);
      if (sig !== undefined) outPins.set(bitKey(nodeId, pin, bit), sig);
    }
  };
  const registerIn = (nodeId: string, pin: string, width: number, lookup: (bit: number) => number | undefined) => {
    for (let bit = 0; bit < width; bit++) {
      const sig = lookup(bit);
      if (sig !== undefined) inPins.set(bitKey(nodeId, pin, bit), a[sig]);
    }
  };

  for (const node of circuit.nodes) {
    const child = root.children.get(node.id);
    if (child) {
      for (const inner of child.nodes.values()) {
        if (inner.kind === "output") {
          const signal = child.signals.get(bitKey(inner.id, "in", 0));
          if (signal !== undefined) outPins.set(`${node.id}:${inner.id}`, signal);
        }
        if (inner.kind === "input") {
          const signal = child.signals.get(bitKey(inner.id, "out", 0));
          if (signal !== undefined) inPins.set(`${node.id}:${inner.id}`, a[signal]);
        }
        if (isBusInput(inner.kind)) {
          const width = busWidth(inner.kind);
          for (let bit = 0; bit < width; bit++) {
            const signal = child.signals.get(bitKey(inner.id, "out", bit));
            if (signal === undefined) continue;
            const k = bit === 0 ? `${node.id}:${inner.id}` : `${node.id}:${inner.id}:${bit}`;
            inPins.set(k, a[signal]);
          }
        }
        if (inner.kind === "sevenseg") {
          for (const pin of SEVEN_SEG_PINS) {
            const signal = child.signals.get(bitKey(inner.id, pin, 0));
            if (signal !== undefined) inPins.set(`${node.id}/${inner.id}:${pin}`, a[signal]);
          }
        }
      }
      continue;
    }

    switch (node.kind) {
      case "input": {
        const signal = root.signals.get(bitKey(node.id, "out", 0));
        if (signal === undefined) break;
        switches.set(node.id, signal);
        outPins.set(`${node.id}:out`, signal);
        break;
      }
      case "bus4":
      case "bus8": {
        const width = busWidth(node.kind);
        for (let bit = 0; bit < width; bit++) {
          const signal = root.signals.get(bitKey(node.id, "out", bit));
          if (signal === undefined) continue;
          switches.set(`${node.id}:${bit}`, signal);
          outPins.set(bitKey(node.id, "out", bit), signal);
        }
        break;
      }
      case "power": {
        const signal = root.signals.get(bitKey(node.id, "out", 0));
        if (signal !== undefined) outPins.set(`${node.id}:out`, signal);
        break;
      }
      case "output":
        registerIn(node.id, "in", 1, () => root.signals.get(bitKey(node.id, "in", 0)));
        break;
      case "nmos":
      case "pmos": {
        const signal = root.signals.get(node.id);
        if (signal === undefined) break;
        outPins.set(`${node.id}:out`, signal);
        inPins.set(`${node.id}:in`, a[signal]);
        inPins.set(`${node.id}:gate`, b[signal]);
        break;
      }
      case "sevenseg":
        for (const pin of SEVEN_SEG_PINS) {
          const seg = root.signals.get(bitKey(node.id, pin, 0));
          if (seg !== undefined) inPins.set(`${node.id}:${pin}`, a[seg]);
        }
        break;
      case "adapt4_1":
        registerIn(node.id, "in", 4, (bit) => root.signals.get(bitKey(node.id, "in", bit)));
        for (let i = 0; i < 4; i++) {
          const sig = root.signals.get(bitKey(node.id, String(i), 0));
          if (sig !== undefined) outPins.set(`${node.id}:${i}`, sig);
        }
        break;
      case "adapt1_4":
        for (let i = 0; i < 4; i++) {
          const sig = root.signals.get(bitKey(node.id, String(i), 0));
          if (sig !== undefined) inPins.set(`${node.id}:${i}`, a[sig]);
        }
        registerOut(node.id, "out", 4, (bit) => root.signals.get(bitKey(node.id, "out", bit)));
        break;
      case "adapt8_4":
        registerIn(node.id, "in", 8, (bit) => root.signals.get(bitKey(node.id, "in", bit)));
        registerOut(node.id, "lo", 4, (bit) => root.signals.get(bitKey(node.id, "lo", bit)));
        registerOut(node.id, "hi", 4, (bit) => root.signals.get(bitKey(node.id, "hi", bit)));
        break;
      case "adapt4_8":
        registerIn(node.id, "lo", 4, (bit) => root.signals.get(bitKey(node.id, "lo", bit)));
        registerIn(node.id, "hi", 4, (bit) => root.signals.get(bitKey(node.id, "hi", bit)));
        registerOut(node.id, "out", 8, (bit) => root.signals.get(bitKey(node.id, "out", bit)));
        break;
    }
  }

  const keyIndex = new Map<string, number>();
  keys.forEach((k, i) => keyIndex.set(k, i));

  return { kinds, a, b, keys, order: evaluationOrder(a, b), outPins, inPins, switches, keyIndex };
}

/** Depth-first post-order over dependencies, written without recursion so long chains are safe. */
function evaluationOrder(a: number[][], b: number[][]): number[] {
  const count = a.length;
  const visited = new Uint8Array(count);
  const order: number[] = [];
  const stack: number[] = [];
  const cursor: number[] = [];

  for (let start = 0; start < count; start++) {
    if (visited[start]) continue;
    visited[start] = 1;
    stack.push(start);
    cursor.push(0);
    while (stack.length > 0) {
      const v = stack[stack.length - 1];
      const i = cursor[cursor.length - 1]++;
      const mainCount = a[v].length;
      if (i >= mainCount + b[v].length) {
        stack.pop();
        cursor.pop();
        order.push(v);
        continue;
      }
      const next = i < mainCount ? a[v][i] : b[v][i - mainCount];
      if (!visited[next]) {
        visited[next] = 1;
        stack.push(next);
        cursor.push(0);
      }
    }
  }
  return order;
}

function anyHigh(sources: number[], values: Uint8Array): boolean {
  for (let i = 0; i < sources.length; i++) if (values[sources[i]] === 1) return true;
  return false;
}

/**
 * One pass over every gate, each reading the freshest values. Returns whether anything changed.
 * Updating in place (rather than all at once) is what lets latches fall into a state
 * instead of flip-flopping forever.
 */
export function step(c: Compiled, values: Uint8Array): boolean {
  let changed = false;
  for (let n = 0; n < c.order.length; n++) {
    const i = c.order[n];
    let next: number;
    switch (c.kinds[i]) {
      case SWITCH:
        continue;
      case CONST:
        next = 1;
        break;
      case BUFFER:
        next = anyHigh(c.a[i], values) ? 1 : 0;
        break;
      case NMOS:
        next = anyHigh(c.a[i], values) && anyHigh(c.b[i], values) ? 1 : 0;
        break;
      default:
        next = anyHigh(c.a[i], values) && !anyHigh(c.b[i], values) ? 1 : 0;
    }
    if (values[i] !== next) {
      values[i] = next;
      changed = true;
    }
  }
  return changed;
}

/** Runs passes until nothing changes. Returns false if the circuit is still changing (it oscillates). */
export function settle(c: Compiled, values: Uint8Array, maxPasses = 64): boolean {
  for (let pass = 0; pass < maxPasses; pass++) {
    if (!step(c, values)) return true;
  }
  return false;
}

export interface SimSnapshot {
  compiled: Compiled | null;
  values: Uint8Array;
  oscillating: boolean;
}

export const EMPTY_SNAPSHOT: SimSnapshot = {
  compiled: null,
  values: new Uint8Array(0),
  oscillating: false,
};

export function readPin(
  snapshot: SimSnapshot,
  nodeId: string,
  pinId: string,
  io: "in" | "out",
  width = 1,
): boolean {
  const c = snapshot.compiled;
  if (!c) return false;
  for (let bit = 0; bit < width; bit++) {
    const key = bitKey(nodeId, pinId, bit);
    if (io === "out") {
      const signal = c.outPins.get(key);
      if (signal !== undefined && snapshot.values[signal] === 1) return true;
    } else {
      const sources = c.inPins.get(key);
      if (sources !== undefined && anyHigh(sources, snapshot.values)) return true;
    }
  }
  return false;
}

/** Reads a nested signal by its compile key (e.g. `blockId/segId/a`). */
export function readSignalKey(snapshot: SimSnapshot, key: string): boolean {
  const c = snapshot.compiled;
  if (!c) return false;
  const index = c.keyIndex.get(key);
  return index !== undefined && snapshot.values[index] === 1;
}

/** Segment on/off string for a seven-seg node nested under `path` ("" at top level). */
export function readSevenSeg(
  snapshot: SimSnapshot,
  nodeId: string,
  path = "",
): string {
  let values = "";
  for (const pin of SEVEN_SEG_PINS) {
    if (path) {
      values += readSignalKey(snapshot, `${path}${nodeId}/${pin}`) ? "1" : "0";
    } else {
      values += readPin(snapshot, nodeId, pin, "in") ? "1" : "0";
    }
  }
  return values;
}

function topologyKey(circuit: Circuit): string {
  const parts: string[] = [];
  for (const n of circuit.nodes) parts.push(n.id, n.kind, n.blockId ?? "");
  parts.push("|");
  for (const w of circuit.wires) parts.push(w.from.node, w.from.pin, w.to.node, w.to.pin);
  return parts.join(",");
}

function sameBytes(x: Uint8Array, y: Uint8Array): boolean {
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

const OSCILLATION_TICK_MS = 120;

/** Keeps a running simulation of the canvas and tells subscribers when signals change. */
export class Simulator {
  private compiled: Compiled | null = null;
  private values = new Uint8Array(0);
  private key = "";
  private blocks: BlockMap | null = null;
  private snapshot: SimSnapshot = EMPTY_SNAPSHOT;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;

  update(circuit: Circuit, blocks: BlockMap): void {
    const key = topologyKey(circuit);
    if (!this.compiled || key !== this.key || blocks !== this.blocks) {
      const previous = new Map<string, number>();
      if (this.compiled) {
        this.compiled.keys.forEach((k, i) => previous.set(k, this.values[i]));
      }
      const compiled = compile(circuit, blocks);
      const values = new Uint8Array(compiled.kinds.length);
      compiled.keys.forEach((k, i) => {
        values[i] = previous.get(k) ?? 0;
      });
      this.compiled = compiled;
      this.values = values;
      this.key = key;
      this.blocks = blocks;
    }

    for (const node of circuit.nodes) {
      if (node.kind === "input") {
        const signal = this.compiled.switches.get(node.id);
        if (signal !== undefined) this.values[signal] = node.on ? 1 : 0;
      } else if (isBusInput(node.kind)) {
        const width = busWidth(node.kind);
        const bits = node.bits ?? [];
        for (let i = 0; i < width; i++) {
          const signal = this.compiled.switches.get(`${node.id}:${i}`);
          if (signal !== undefined) this.values[signal] = bits[i] ? 1 : 0;
        }
      }
    }

    this.publish(settle(this.compiled, this.values));
  }

  private publish(stable: boolean): void {
    if (stable) this.stopTimer();
    else if (!this.timer) this.timer = setInterval(this.tick, OSCILLATION_TICK_MS);

    const prev = this.snapshot;
    if (
      prev.compiled === this.compiled &&
      prev.oscillating === !stable &&
      sameBytes(prev.values, this.values)
    ) {
      return;
    }
    this.snapshot = {
      compiled: this.compiled,
      values: this.values.slice(),
      oscillating: !stable,
    };
    this.listeners.forEach((listener) => listener());
  }

  private tick = (): void => {
    if (!this.compiled) return this.stopTimer();
    this.publish(!step(this.compiled, this.values));
  };

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SimSnapshot => this.snapshot;

  dispose(): void {
    this.stopTimer();
    this.listeners.clear();
  }
}
