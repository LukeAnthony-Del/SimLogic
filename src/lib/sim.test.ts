import { afterEach, describe, expect, it, vi } from "vitest";
import { starterCircuit, type BlockDef, type Circuit, type CircuitNode, type Wire } from "./circuit";
import { flattenCircuit } from "./flatten";
import { Simulator, readPin } from "./sim";

let wireCount = 0;
function wire(from: string, to: string): Wire {
  const [fromNode, fromPin] = from.split(":");
  const [toNode, toPin] = to.split(":");
  wireCount += 1;
  return {
    id: `w${wireCount}`,
    from: { node: fromNode, pin: fromPin },
    to: { node: toNode, pin: toPin },
  };
}

function node(id: string, kind: CircuitNode["kind"], y = 0, blockId?: string): CircuitNode {
  return { id, kind, x: 0, y, blockId };
}

function block(id: string, circuit: Circuit): BlockDef {
  return { id, name: id.toUpperCase(), color: "#000", circuit };
}

const NOT = block("not", {
  nodes: [node("a", "input"), node("pwr", "power"), node("t", "pmos"), node("q", "output")],
  wires: [wire("pwr:out", "t:in"), wire("a:out", "t:gate"), wire("t:out", "q:in")],
});

const AND = block("and", {
  nodes: [
    node("a", "input", 0),
    node("b", "input", 40),
    node("pwr", "power"),
    node("t1", "nmos"),
    node("t2", "nmos"),
    node("q", "output"),
  ],
  wires: [
    wire("pwr:out", "t1:in"),
    wire("a:out", "t1:gate"),
    wire("t1:out", "t2:in"),
    wire("b:out", "t2:gate"),
    wire("t2:out", "q:in"),
  ],
});

// Built from other blocks, so it exercises nesting.
const NAND = block("nand", {
  nodes: [
    node("a", "input", 0),
    node("b", "input", 40),
    node("and", "block", 0, "and"),
    node("not", "block", 0, "not"),
    node("q", "output"),
  ],
  wires: [
    wire("a:out", "and:a"),
    wire("b:out", "and:b"),
    wire("and:q", "not:a"),
    wire("not:q", "q:in"),
  ],
});

const NOR = block("nor", {
  nodes: [
    node("a", "input", 0),
    node("b", "input", 40),
    node("pwr", "power"),
    node("t1", "pmos"),
    node("t2", "pmos"),
    node("q", "output"),
  ],
  wires: [
    wire("pwr:out", "t1:in"),
    wire("a:out", "t1:gate"),
    wire("t1:out", "t2:in"),
    wire("b:out", "t2:gate"),
    wire("t2:out", "q:in"),
  ],
});

const LIBRARY = new Map([NOT, AND, NAND, NOR].map((b) => [b.id, b]));

function withInputs(circuit: Circuit, inputs: Record<string, boolean>): Circuit {
  return {
    ...circuit,
    nodes: circuit.nodes.map((n) => (n.id in inputs ? { ...n, on: inputs[n.id] } : n)),
  };
}

function lamp(sim: Simulator, id: string): boolean {
  return readPin(sim.getSnapshot(), id, "in", "in");
}

const sims: Simulator[] = [];
function simulator(): Simulator {
  const sim = new Simulator();
  sims.push(sim);
  return sim;
}

afterEach(() => {
  sims.splice(0).forEach((s) => s.dispose());
  vi.useRealTimers();
});

describe("simulator", () => {
  it("runs the starter NOT gate", () => {
    const sim = simulator();
    const circuit = starterCircuit();
    sim.update(circuit, new Map());
    expect(lamp(sim, "demo-out")).toBe(true);
    sim.update(withInputs(circuit, { "demo-a": true }), new Map());
    expect(lamp(sim, "demo-out")).toBe(false);
  });

  it("ORs every wire that lands on the same pin", () => {
    const circuit: Circuit = {
      nodes: [node("a", "input"), node("b", "input"), node("q", "output")],
      wires: [wire("a:out", "q:in"), wire("b:out", "q:in")],
    };
    const sim = simulator();
    for (const [a, b] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]) {
      sim.update(withInputs(circuit, { a, b }), new Map());
      expect(lamp(sim, "q")).toBe(a || b);
    }
  });

  it("evaluates blocks nested inside blocks", () => {
    const circuit: Circuit = {
      nodes: [
        node("a", "input"),
        node("b", "input"),
        node("gate", "block", 0, "nand"),
        node("q", "output"),
      ],
      wires: [wire("a:out", "gate:a"), wire("b:out", "gate:b"), wire("gate:q", "q:in")],
    };
    const sim = simulator();
    for (const [a, b] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]) {
      sim.update(withInputs(circuit, { a, b }), LIBRARY);
      expect(lamp(sim, "q")).toBe(!(a && b));
      expect(readPin(sim.getSnapshot(), "gate", "q", "out")).toBe(!(a && b));
      expect(readPin(sim.getSnapshot(), "gate", "a", "in")).toBe(a);
    }
  });

  it("lets a latch settle and remember its state", () => {
    const latch: Circuit = {
      nodes: [
        node("s", "input"),
        node("r", "input"),
        node("top", "block", 0, "nor"),
        node("bottom", "block", 0, "nor"),
        node("q", "output"),
        node("nq", "output"),
      ],
      wires: [
        wire("r:out", "top:a"),
        wire("bottom:q", "top:b"),
        wire("s:out", "bottom:a"),
        wire("top:q", "bottom:b"),
        wire("top:q", "q:in"),
        wire("bottom:q", "nq:in"),
      ],
    };
    const sim = simulator();
    sim.update(latch, LIBRARY);
    expect(sim.getSnapshot().oscillating).toBe(false);
    expect(lamp(sim, "q")).not.toBe(lamp(sim, "nq"));

    sim.update(withInputs(latch, { s: true }), LIBRARY);
    expect(lamp(sim, "q")).toBe(true);
    sim.update(withInputs(latch, { s: false }), LIBRARY);
    expect(lamp(sim, "q")).toBe(true);

    sim.update(withInputs(latch, { r: true }), LIBRARY);
    expect(lamp(sim, "q")).toBe(false);
    sim.update(withInputs(latch, { r: false }), LIBRARY);
    expect(lamp(sim, "q")).toBe(false);
    expect(lamp(sim, "nq")).toBe(true);
  });

  it("keeps latch state when an unrelated part is added", () => {
    const latch: Circuit = {
      nodes: [
        node("s", "input"),
        node("r", "input"),
        node("top", "block", 0, "nor"),
        node("bottom", "block", 0, "nor"),
        node("q", "output"),
      ],
      wires: [
        wire("r:out", "top:a"),
        wire("bottom:q", "top:b"),
        wire("s:out", "bottom:a"),
        wire("top:q", "bottom:b"),
        wire("top:q", "q:in"),
      ],
    };
    const sim = simulator();
    sim.update(withInputs(latch, { s: true }), LIBRARY);
    sim.update(latch, LIBRARY);
    expect(lamp(sim, "q")).toBe(true);
    sim.update({ ...latch, nodes: [...latch.nodes, node("extra", "power")] }, LIBRARY);
    expect(lamp(sim, "q")).toBe(true);
  });

  it("flags a loop that never settles and keeps it ticking", () => {
    vi.useFakeTimers();
    const ring: Circuit = {
      nodes: [node("inv", "block", 0, "not"), node("q", "output")],
      wires: [wire("inv:q", "inv:a"), wire("inv:q", "q:in")],
    };
    const sim = simulator();
    sim.update(ring, LIBRARY);
    expect(sim.getSnapshot().oscillating).toBe(true);
    const before = lamp(sim, "q");
    vi.advanceTimersByTime(130);
    expect(lamp(sim, "q")).toBe(!before);
  });

  it("ignores wires that point at pins that no longer exist", () => {
    const circuit: Circuit = {
      nodes: [node("a", "input"), node("gate", "block", 0, "not"), node("q", "output")],
      wires: [
        wire("a:out", "gate:missing"),
        wire("gate:missing", "q:in"),
        wire("ghost:out", "q:in"),
      ],
    };
    const sim = simulator();
    sim.update(withInputs(circuit, { a: true }), LIBRARY);
    expect(lamp(sim, "q")).toBe(false);
  });

  it("flattens nested blocks into transistors with I/O on the sides", () => {
    const circuit: Circuit = {
      nodes: [
        node("a", "input"),
        node("gate", "block", 0, "not"),
        node("q", "output"),
      ],
      wires: [wire("a:out", "gate:a"), wire("gate:q", "q:in")],
    };
    const flat = flattenCircuit(circuit, LIBRARY);
    expect(flat.circuit.nodes.some((n) => n.kind === "block")).toBe(false);
    expect(flat.circuit.nodes.filter((n) => n.kind === "pmos")).toHaveLength(1);
    expect(flat.topInputs).toEqual(["a"]);
    expect(flat.topOutputs).toEqual(["q"]);
    const input = flat.circuit.nodes.find((n) => n.id === "a")!;
    const output = flat.circuit.nodes.find((n) => n.id === "q")!;
    const transistor = flat.circuit.nodes.find((n) => n.kind === "pmos")!;
    expect(input.x).toBeLessThan(transistor.x);
    expect(transistor.x).toBeLessThan(output.x);
  });

  it("carries a 4-bit bus through a 4→1 adapter", () => {
    const circuit: Circuit = {
      nodes: [
        node("bus", "bus4"),
        node("split", "adapt4_1"),
        node("q0", "output"),
        node("q1", "output"),
        node("q2", "output"),
        node("q3", "output"),
      ],
      wires: [
        wire("bus:out", "split:in"),
        wire("split:0", "q0:in"),
        wire("split:1", "q1:in"),
        wire("split:2", "q2:in"),
        wire("split:3", "q3:in"),
      ],
    };
    circuit.nodes[0].bits = [true, false, true, false];
    const sim = simulator();
    sim.update(circuit, new Map());
    expect(lamp(sim, "q0")).toBe(true);
    expect(lamp(sim, "q1")).toBe(false);
    expect(lamp(sim, "q2")).toBe(true);
    expect(lamp(sim, "q3")).toBe(false);
  });

  it("lights each seven-segment pin independently", () => {
    // Digit pattern for "3": a b c d g
    const circuit: Circuit = {
      nodes: [
        node("a", "input"),
        node("b", "input"),
        node("c", "input"),
        node("d", "input"),
        node("e", "input"),
        node("f", "input"),
        node("g", "input"),
        node("disp", "sevenseg"),
      ],
      wires: [
        wire("a:out", "disp:a"),
        wire("b:out", "disp:b"),
        wire("c:out", "disp:c"),
        wire("d:out", "disp:d"),
        wire("e:out", "disp:e"),
        wire("f:out", "disp:f"),
        wire("g:out", "disp:g"),
      ],
    };
    const sim = simulator();
    sim.update(
      withInputs(circuit, { a: true, b: true, c: true, d: true, e: false, f: false, g: true }),
      new Map(),
    );
    const snap = sim.getSnapshot();
    expect(readPin(snap, "disp", "a", "in")).toBe(true);
    expect(readPin(snap, "disp", "b", "in")).toBe(true);
    expect(readPin(snap, "disp", "c", "in")).toBe(true);
    expect(readPin(snap, "disp", "d", "in")).toBe(true);
    expect(readPin(snap, "disp", "e", "in")).toBe(false);
    expect(readPin(snap, "disp", "f", "in")).toBe(false);
    expect(readPin(snap, "disp", "g", "in")).toBe(true);
  });
});
