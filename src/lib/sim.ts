import { SEVEN_SEG_PINS, type BlockMap, type Circuit, type CircuitNode, type PinRef } from "./circuit";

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
  /** Top-level output pins, keyed `node:pin`. */
  outPins: Map<string, number>;
  /** Top-level input pins, keyed `node:pin`, with the signals wired into them. */
  inPins: Map<string, number[]>;
  /** Top-level input switches by node id. */
  switches: Map<string, number>;
}

interface Instance {
  nodes: Map<string, CircuitNode>;
  circuit: Circuit;
  signals: Map<string, number>;
  children: Map<string, Instance>;
}

const MAX_DEPTH = 64;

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

  const allocate = (c: Circuit, path: string, stack: string[]): Instance => {
    const top = stack.length === 0;
    const inst: Instance = {
      nodes: new Map(c.nodes.map((n) => [n.id, n])),
      circuit: c,
      signals: new Map(),
      children: new Map(),
    };
    for (const node of c.nodes) {
      const key = path + node.id;
      switch (node.kind) {
        case "input":
          inst.signals.set(node.id, add(top ? SWITCH : BUFFER, key));
          break;
        case "output":
          inst.signals.set(node.id, add(BUFFER, key));
          break;
        case "power":
          inst.signals.set(node.id, add(CONST, key));
          break;
        case "nmos":
          inst.signals.set(node.id, add(NMOS, key));
          break;
        case "pmos":
          inst.signals.set(node.id, add(PMOS, key));
          break;
        case "sevenseg":
          for (const pin of SEVEN_SEG_PINS) {
            inst.signals.set(`${node.id}:${pin}`, add(BUFFER, `${key}/${pin}`));
          }
          break;
        case "block": {
          const def = node.blockId ? blocks.get(node.blockId) : undefined;
          // A block that (through corrupted data) contains itself is left unconnected.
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

  const sourceOf = (inst: Instance, ref: PinRef): number | undefined => {
    const child = inst.children.get(ref.node);
    if (child) {
      return child.nodes.get(ref.pin)?.kind === "output" ? child.signals.get(ref.pin) : undefined;
    }
    const node = inst.nodes.get(ref.node);
    if (
      !node ||
      ref.pin !== "out" ||
      node.kind === "output" ||
      node.kind === "sevenseg" ||
      node.kind === "block"
    ) {
      return undefined;
    }
    return inst.signals.get(node.id);
  };

  const sinkOf = (inst: Instance, ref: PinRef): number[] | undefined => {
    const child = inst.children.get(ref.node);
    if (child) {
      if (child.nodes.get(ref.pin)?.kind !== "input") return undefined;
      const signal = child.signals.get(ref.pin);
      return signal === undefined ? undefined : a[signal];
    }
    const node = inst.nodes.get(ref.node);
    if (!node) return undefined;
    if (node.kind === "sevenseg") {
      const signal = inst.signals.get(`${node.id}:${ref.pin}`);
      return signal === undefined ? undefined : a[signal];
    }
    const signal = inst.signals.get(node.id);
    if (signal === undefined) return undefined;
    if (node.kind === "output") return ref.pin === "in" ? a[signal] : undefined;
    if (node.kind === "nmos" || node.kind === "pmos") {
      if (ref.pin === "in") return a[signal];
      if (ref.pin === "gate") return b[signal];
    }
    return undefined;
  };

  const connect = (inst: Instance) => {
    for (const wire of inst.circuit.wires) {
      const source = sourceOf(inst, wire.from);
      const sink = sinkOf(inst, wire.to);
      if (source === undefined || !sink || sink.includes(source)) continue;
      sink.push(source);
    }
    for (const child of inst.children.values()) connect(child);
  };

  const root = allocate(circuit, "", []);
  connect(root);

  const outPins = new Map<string, number>();
  const inPins = new Map<string, number[]>();
  const switches = new Map<string, number>();

  for (const node of circuit.nodes) {
    const child = root.children.get(node.id);
    if (child) {
      for (const inner of child.nodes.values()) {
        const signal = child.signals.get(inner.id);
        if (signal === undefined) continue;
        if (inner.kind === "output") outPins.set(`${node.id}:${inner.id}`, signal);
        if (inner.kind === "input") inPins.set(`${node.id}:${inner.id}`, a[signal]);
      }
      continue;
    }
    if (node.kind === "sevenseg") {
      for (const pin of SEVEN_SEG_PINS) {
        const seg = root.signals.get(`${node.id}:${pin}`);
        if (seg !== undefined) inPins.set(`${node.id}:${pin}`, a[seg]);
      }
      continue;
    }
    const signal = root.signals.get(node.id);
    if (signal === undefined) continue;
    switch (node.kind) {
      case "input":
        switches.set(node.id, signal);
        outPins.set(`${node.id}:out`, signal);
        break;
      case "power":
        outPins.set(`${node.id}:out`, signal);
        break;
      case "output":
        inPins.set(`${node.id}:in`, a[signal]);
        break;
      case "nmos":
      case "pmos":
        outPins.set(`${node.id}:out`, signal);
        inPins.set(`${node.id}:in`, a[signal]);
        inPins.set(`${node.id}:gate`, b[signal]);
        break;
    }
  }

  return { kinds, a, b, keys, order: evaluationOrder(a, b), outPins, inPins, switches };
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
): boolean {
  const c = snapshot.compiled;
  if (!c) return false;
  const key = `${nodeId}:${pinId}`;
  if (io === "out") {
    const signal = c.outPins.get(key);
    return signal !== undefined && snapshot.values[signal] === 1;
  }
  const sources = c.inPins.get(key);
  return sources !== undefined && anyHigh(sources, snapshot.values);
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
      const signal = this.compiled.switches.get(node.id);
      if (signal !== undefined) this.values[signal] = node.on ? 1 : 0;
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
