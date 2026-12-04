"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  GRID,
  nodeGeometry,
  snap,
  uid,
  type BlockMap,
  type Circuit,
  type NodeGeom,
  type PinDir,
  type PinRef,
} from "@/lib/circuit";
import { readPin, type SimSnapshot } from "@/lib/sim";
import { COLORS, NodeShape, wirePath } from "./node-shape";

export interface View {
  /** Screen position of the world origin, in pixels from the canvas corner. */
  x: number;
  y: number;
  /** Zoom factor. */
  k: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 3;

export function zoomAt(view: View, px: number, py: number, zoom: number): View {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const wx = (px - view.x) / view.k;
  const wy = (py - view.y) / view.k;
  return { k, x: px - wx * k, y: py - wy * k };
}

interface PinPosition {
  node: string;
  pin: string;
  io: "in" | "out";
  x: number;
  y: number;
  dir: PinDir;
}

interface DraftWire {
  from: PinPosition;
  x: number;
  y: number;
  target: PinPosition | null;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

type Gesture =
  | { type: "pan"; startX: number; startY: number; view: View; moved: boolean }
  | {
      type: "move";
      startX: number;
      startY: number;
      origin: Map<string, { x: number; y: number }>;
      moved: boolean;
      /** Input to flip if the press turns out to be a click rather than a drag. */
      toggleId: string | null;
    }
  | {
      type: "wire";
      startX: number;
      startY: number;
      moved: boolean;
      /** Input whose out pin was pressed; a short click toggles it instead of wiring. */
      toggleId: string | null;
    }
  | { type: "box" }
  | { type: "pinch"; distance: number; midX: number; midY: number; view: View };

interface CanvasProps {
  circuit: Circuit;
  blocks: BlockMap;
  snapshot: SimSnapshot;
  view: View;
  onViewChange: (update: (view: View) => View) => void;
  selection: ReadonlySet<string>;
  onSelectionChange: (selection: Set<string>) => void;
  /** `record` adds an undo step. */
  onChange: (circuit: Circuit, record: boolean) => void;
  /** Adds an undo step for the current circuit before a drag starts changing it. */
  onCheckpoint: () => void;
}

const WireView = memo(function WireView({
  id,
  d,
  on,
  selected,
}: {
  id: string;
  d: string;
  on: boolean;
  selected: boolean;
}) {
  return (
    <g data-wire={id} className="cursor-pointer">
      {selected && <path d={d} fill="none" stroke={COLORS.select} strokeWidth={7} strokeOpacity={0.55} strokeLinecap="round" />}
      <path d={d} fill="none" stroke={on ? COLORS.on : COLORS.off} strokeWidth={on ? 3 : 2.5} strokeLinecap="round" />
      <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
    </g>
  );
});

export function Canvas({
  circuit,
  blocks,
  snapshot,
  view,
  onViewChange,
  selection,
  onSelectionChange,
  onChange,
  onCheckpoint,
}: CanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<DraftWire | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  const layout = useMemo(() => {
    const geoms = new Map<string, NodeGeom>();
    const pins = new Map<string, PinPosition>();
    for (const node of circuit.nodes) {
      const geom = nodeGeometry(node, blocks);
      geoms.set(node.id, geom);
      for (const p of geom.pins) {
        pins.set(`${node.id}:${p.id}`, {
          node: node.id,
          pin: p.id,
          io: p.io,
          x: node.x + p.x,
          y: node.y + p.y,
          dir: p.dir,
        });
      }
    }
    return { geoms, pins };
  }, [circuit.nodes, blocks]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      // Trackpad pinches arrive as ctrl+wheel with small deltas.
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      onViewChange((v) => zoomAt(v, e.clientX - rect.left, e.clientY - rect.top, v.k * factor));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [onViewChange]);

  const toLocal = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const toWorld = (clientX: number, clientY: number) => {
    const p = toLocal(clientX, clientY);
    return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
  };

  const nearestPin = (x: number, y: number, io: "in" | "out"): PinPosition | null => {
    const reach = Math.max(12, 24 / view.k);
    let best: PinPosition | null = null;
    let bestDistance = reach;
    for (const pin of layout.pins.values()) {
      if (pin.io !== io) continue;
      const distance = Math.hypot(pin.x - x, pin.y - y);
      if (distance <= bestDistance) {
        best = pin;
        bestDistance = distance;
      }
    }
    return best;
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const p1 = toLocal(a.x, a.y);
    const p2 = toLocal(b.x, b.y);
    setDraft(null);
    setBox(null);
    gesture.current = {
      type: "pinch",
      distance: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
      view,
    };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button === 2) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;

    const target = e.target as Element;
    const startPan = () => {
      gesture.current = { type: "pan", startX: e.clientX, startY: e.clientY, view, moved: false };
    };
    if (e.button === 1) return startPan();

    const pinEl = target.closest<SVGElement>("[data-pin-id]");
    if (pinEl) {
      const from = layout.pins.get(`${pinEl.dataset.pinNode}:${pinEl.dataset.pinId}`);
      if (from) {
        const world = toWorld(e.clientX, e.clientY);
        const owner = circuit.nodes.find((n) => n.id === from.node);
        gesture.current = {
          type: "wire",
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          toggleId: owner?.kind === "input" && from.pin === "out" ? owner.id : null,
        };
        setDraft({ from, x: world.x, y: world.y, target: null });
      }
      return;
    }

    const nodeId = target.closest<SVGElement>("[data-node]")?.dataset.node;
    if (nodeId) {
      if (e.shiftKey) {
        const next = new Set(selection);
        if (!next.delete(nodeId)) next.add(nodeId);
        onSelectionChange(next);
        return;
      }
      let moving = selection;
      if (!selection.has(nodeId)) {
        const only = new Set([nodeId]);
        moving = only;
        onSelectionChange(only);
      }
      const origin = new Map<string, { x: number; y: number }>();
      let toggleId: string | null = null;
      for (const n of circuit.nodes) {
        if (moving.has(n.id)) origin.set(n.id, { x: n.x, y: n.y });
        if (n.id === nodeId && n.kind === "input") toggleId = n.id;
      }
      gesture.current = {
        type: "move",
        startX: e.clientX,
        startY: e.clientY,
        origin,
        moved: false,
        toggleId,
      };
      return;
    }

    const wireId = target.closest<SVGElement>("[data-wire]")?.dataset.wire;
    if (wireId) {
      if (e.shiftKey) {
        const next = new Set(selection);
        if (!next.delete(wireId)) next.add(wireId);
        onSelectionChange(next);
      } else {
        onSelectionChange(new Set([wireId]));
      }
      return;
    }

    if (e.shiftKey) {
      const world = toWorld(e.clientX, e.clientY);
      gesture.current = { type: "box" };
      setBox({ x1: world.x, y1: world.y, x2: world.x, y2: world.y });
      return;
    }
    startPan();
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;

    switch (g.type) {
      case "pinch": {
        if (pointers.current.size < 2) return;
        const [a, b] = [...pointers.current.values()];
        const p1 = toLocal(a.x, a.y);
        const p2 = toLocal(b.x, b.y);
        const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        onViewChange(() => {
          const zoomed = zoomAt(g.view, g.midX, g.midY, (g.view.k * distance) / g.distance);
          return { ...zoomed, x: zoomed.x + midX - g.midX, y: zoomed.y + midY - g.midY };
        });
        return;
      }
      case "pan": {
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (!g.moved && Math.hypot(dx, dy) < 4) return;
        g.moved = true;
        onViewChange(() => ({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }));
        return;
      }
      case "move": {
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (!g.moved) {
          if (Math.hypot(dx, dy) < 5) return;
          g.moved = true;
          onCheckpoint();
        }
        const sx = snap(dx / view.k);
        const sy = snap(dy / view.k);
        let changed = false;
        const nodes = circuit.nodes.map((n) => {
          const start = g.origin.get(n.id);
          if (!start) return n;
          const x = start.x + sx;
          const y = start.y + sy;
          if (x === n.x && y === n.y) return n;
          changed = true;
          return { ...n, x, y };
        });
        if (changed) onChange({ ...circuit, nodes }, false);
        return;
      }
      case "wire": {
        if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) >= 5) {
          g.moved = true;
        }
        const world = toWorld(e.clientX, e.clientY);
        setDraft((d) =>
          d && {
            ...d,
            x: world.x,
            y: world.y,
            target: nearestPin(world.x, world.y, d.from.io === "out" ? "in" : "out"),
          },
        );
        return;
      }
      case "box": {
        const world = toWorld(e.clientX, e.clientY);
        setBox((b) => b && { ...b, x2: world.x, y2: world.y });
        return;
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;

    switch (g.type) {
      case "pan":
        if (!g.moved && !cancelled) onSelectionChange(new Set());
        return;
      case "move":
        if (!g.moved && !cancelled && g.toggleId) {
          const id = g.toggleId;
          onChange(
            { ...circuit, nodes: circuit.nodes.map((n) => (n.id === id ? { ...n, on: !n.on } : n)) },
            false,
          );
        }
        return;
      case "wire": {
        const d = draft;
        setDraft(null);
        if (cancelled) return;
        // A short press on an Input's out pin is a toggle, not a failed wire.
        if (!g.moved && !d?.target && g.toggleId) {
          const id = g.toggleId;
          onChange(
            { ...circuit, nodes: circuit.nodes.map((n) => (n.id === id ? { ...n, on: !n.on } : n)) },
            false,
          );
          return;
        }
        if (!d?.target) return;
        const [source, sink] = d.from.io === "out" ? [d.from, d.target] : [d.target, d.from];
        const from: PinRef = { node: source.node, pin: source.pin };
        const to: PinRef = { node: sink.node, pin: sink.pin };
        const exists = circuit.wires.some(
          (w) =>
            w.from.node === from.node &&
            w.from.pin === from.pin &&
            w.to.node === to.node &&
            w.to.pin === to.pin,
        );
        if (!exists) {
          onChange({ ...circuit, wires: [...circuit.wires, { id: uid("w"), from, to }] }, true);
        }
        return;
      }
      case "box": {
        const b = box;
        setBox(null);
        if (cancelled || !b) return;
        const minX = Math.min(b.x1, b.x2);
        const maxX = Math.max(b.x1, b.x2);
        const minY = Math.min(b.y1, b.y2);
        const maxY = Math.max(b.y1, b.y2);
        const picked = new Set<string>();
        for (const n of circuit.nodes) {
          const geom = layout.geoms.get(n.id);
          if (!geom) continue;
          if (n.x < maxX && n.x + geom.w > minX && n.y < maxY && n.y + geom.h > minY) picked.add(n.id);
        }
        onSelectionChange(picked);
        return;
      }
      case "pinch":
        return;
    }
  };

  // Zoomed far out, a dot on every grid cell turns to noise, so only every fifth is drawn.
  const step = GRID * view.k < 11 ? GRID * 5 * view.k : GRID * view.k;
  const draftEnd = draft?.target ?? null;

  return (
    <svg
      ref={svgRef}
      className="absolute inset-0 h-full w-full touch-none select-none outline-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label="Circuit canvas"
    >
      <defs>
        <pattern
          id="simlogic-grid"
          x={(view.x % step) - 1.5}
          y={(view.y % step) - 1.5}
          width={step}
          height={step}
          patternUnits="userSpaceOnUse"
        >
          <circle cx={1.5} cy={1.5} r={1.1} fill="#263243" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#simlogic-grid)" />

      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        {circuit.wires.map((w) => {
          const a = layout.pins.get(`${w.from.node}:${w.from.pin}`);
          const b = layout.pins.get(`${w.to.node}:${w.to.pin}`);
          if (!a || !b || a.io !== "out" || b.io !== "in") return null;
          return (
            <WireView
              key={w.id}
              id={w.id}
              d={wirePath(a, b)}
              on={readPin(snapshot, w.from.node, w.from.pin, "out")}
              selected={selection.has(w.id)}
            />
          );
        })}

        {circuit.nodes.map((node) => {
          const geom = layout.geoms.get(node.id);
          if (!geom) return null;
          const def = node.kind === "block" && node.blockId ? blocks.get(node.blockId) : undefined;
          let pinValues = "";
          for (const p of geom.pins) pinValues += readPin(snapshot, node.id, p.id, p.io) ? "1" : "0";
          if (node.kind === "power") pinValues = "1";
          return (
            <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
              <NodeShape
                nodeId={node.id}
                kind={node.kind}
                geom={geom}
                pinValues={pinValues}
                label={node.label}
                blockName={def?.name}
                blockColor={def?.color}
                selected={selection.has(node.id)}
                highlightPin={draftEnd?.node === node.id ? draftEnd.pin : undefined}
              />
            </g>
          );
        })}

        {draft && (
          <path
            d={
              draft.from.io === "out"
                ? wirePath(draft.from, draft.target ?? { x: draft.x, y: draft.y })
                : wirePath(draft.target ?? { x: draft.x, y: draft.y }, draft.from)
            }
            fill="none"
            stroke={COLORS.select}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={draft.target ? undefined : "6 6"}
            pointerEvents="none"
          />
        )}

        {box && (
          <rect
            x={Math.min(box.x1, box.x2)}
            y={Math.min(box.y1, box.y2)}
            width={Math.abs(box.x2 - box.x1)}
            height={Math.abs(box.y2 - box.y1)}
            fill={COLORS.select}
            fillOpacity={0.08}
            stroke={COLORS.select}
            strokeWidth={1 / view.k}
            pointerEvents="none"
          />
        )}
      </g>
    </svg>
  );
}
