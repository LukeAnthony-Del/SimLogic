"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  GRID,
  blockSevenSegs,
  busWidth,
  circuitBounds,
  isBusInput,
  nodeGeometry,
  pinWidth,
  snap,
  uid,
  type BlockDef,
  type BlockMap,
  type Circuit,
  type NodeGeom,
  type PinDir,
  type PinRef,
  type WirePoint,
} from "@/lib/circuit";
import { readPin, readSevenSeg, readSignalKey, type SimSnapshot } from "@/lib/sim";
import {
  COLORS,
  NodeShape,
  strokeForWidth,
  wirePathThrough,
} from "./node-shape";

export interface View {
  /** Screen position of the world origin, in pixels from the canvas corner. */
  x: number;
  y: number;
  /** Zoom factor. */
  k: number;
}

export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 3;
export const MAX_ZOOM_INSPECT = 80;

export function zoomAt(
  view: View,
  px: number,
  py: number,
  zoom: number,
  maxZoom = MAX_ZOOM,
): View {
  const k = Math.min(maxZoom, Math.max(MIN_ZOOM, zoom));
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
  width: number;
}

interface DraftWire {
  from: PinPosition;
  x: number;
  y: number;
  target: PinPosition | null;
  points: WirePoint[];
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
      toggleId: string | null;
      toggleBit: number | null;
    }
  | {
      type: "wire";
      startX: number;
      startY: number;
      moved: boolean;
      toggleId: string | null;
      toggleBit: number | null;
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
  /** Peek inside blocks and raise the zoom ceiling. */
  inspectMode?: boolean;
}

const WireView = memo(function WireView({
  id,
  d,
  on,
  selected,
  width,
}: {
  id: string;
  d: string;
  on: boolean;
  selected: boolean;
  width: number;
}) {
  const stroke = strokeForWidth(width, on);
  return (
    <g data-wire={id} className="cursor-pointer">
      {selected && (
        <path
          d={d}
          fill="none"
          stroke={COLORS.select}
          strokeWidth={stroke + 4}
          strokeOpacity={0.55}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <path
        d={d}
        fill="none"
        stroke={on ? COLORS.on : COLORS.off}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(16, stroke + 10)} />
    </g>
  );
});

function NestedCircuitView({
  def,
  blocks,
  snapshot,
  pathPrefix,
  width,
  height,
  depth,
  inspectMode,
  viewScale,
}: {
  def: BlockDef;
  blocks: BlockMap;
  snapshot: SimSnapshot;
  pathPrefix: string;
  width: number;
  height: number;
  depth: number;
  inspectMode: boolean;
  viewScale: number;
}) {
  const bounds = circuitBounds(def.circuit, blocks);
  if (!bounds) return null;
  const pad = 12;
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min((width - pad * 2) / bw, (height - pad * 2) / bh);
  const ox = pad + (width - pad * 2 - bw * scale) / 2 - bounds.minX * scale;
  const oy = pad + (height - pad * 2 - bh * scale) / 2 - bounds.minY * scale;
  const nestedScale = viewScale * scale;

  return (
    <g transform={`translate(${ox}, ${oy}) scale(${scale})`}>
      {def.circuit.wires.map((w) => {
        const fromNode = def.circuit.nodes.find((n) => n.id === w.from.node);
        const toNode = def.circuit.nodes.find((n) => n.id === w.to.node);
        if (!fromNode || !toNode) return null;
        const fromGeom = nodeGeometry(fromNode, blocks);
        const toGeom = nodeGeometry(toNode, blocks);
        const fromPin = fromGeom.pins.find((p) => p.id === w.from.pin);
        const toPin = toGeom.pins.find((p) => p.id === w.to.pin);
        if (!fromPin || !toPin) return null;
        const a = {
          x: fromNode.x + fromPin.x,
          y: fromNode.y + fromPin.y,
          dir: fromPin.dir,
        };
        const b = {
          x: toNode.x + toPin.x,
          y: toNode.y + toPin.y,
          dir: toPin.dir,
        };
        const on =
          readSignalKey(snapshot, `${pathPrefix}${w.from.node}`) ||
          readSignalKey(snapshot, `${pathPrefix}${w.from.node}/0`) ||
          readPin(snapshot, w.from.node, w.from.pin, "out", pinWidth(fromPin));
        return (
          <path
            key={w.id}
            d={wirePathThrough(a, b, w.points)}
            fill="none"
            stroke={on ? COLORS.on : COLORS.off}
            strokeWidth={strokeForWidth(pinWidth(fromPin), on) / Math.max(scale, 0.2)}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.9}
            pointerEvents="none"
          />
        );
      })}
      {def.circuit.nodes.map((node) => {
        const geom = nodeGeometry(node, blocks);
        const childDef =
          node.kind === "block" && node.blockId ? blocks.get(node.blockId) : undefined;
        let pinValues = "";
        if (node.kind === "sevenseg") {
          pinValues = readSevenSeg(snapshot, node.id, pathPrefix);
        } else if (node.kind === "power") {
          pinValues = "1";
        } else {
          for (const p of geom.pins) {
            const key = `${pathPrefix}${node.id}`;
            const lit =
              readSignalKey(snapshot, key) ||
              readSignalKey(snapshot, `${key}/0`) ||
              readPin(snapshot, node.id, p.id, p.io, pinWidth(p));
            pinValues += lit ? "1" : "0";
          }
        }
        const segs =
          childDef && !inspectMode
            ? blockSevenSegs(childDef).map((seg) => ({
                values: readSevenSeg(snapshot, seg.id, `${pathPrefix}${node.id}/`),
              }))
            : undefined;
        const expand =
          inspectMode &&
          childDef &&
          depth < 6 &&
          nestedScale * Math.min(geom.w, geom.h) > 70;
        return (
          <g key={node.id} transform={`translate(${node.x}, ${node.y})`} pointerEvents="none">
            <NodeShape
              kind={node.kind}
              geom={geom}
              pinValues={pinValues}
              label={node.label}
              blockName={childDef?.name}
              blockColor={childDef?.color}
              bitValues={node.bits}
              segOverlays={segs}
              inspectContent={
                expand && childDef ? (
                  <NestedCircuitView
                    def={childDef}
                    blocks={blocks}
                    snapshot={snapshot}
                    pathPrefix={`${pathPrefix}${node.id}/`}
                    width={geom.w}
                    height={geom.h}
                    depth={depth + 1}
                    inspectMode={inspectMode}
                    viewScale={nestedScale}
                  />
                ) : undefined
              }
            />
          </g>
        );
      })}
    </g>
  );
}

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
  inspectMode = false,
}: CanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const draftRef = useRef<DraftWire | null>(null);
  const [draft, setDraft] = useState<DraftWire | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const maxZoom = inspectMode ? MAX_ZOOM_INSPECT : MAX_ZOOM;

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
          width: pinWidth(p),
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
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      onViewChange((v) =>
        zoomAt(v, e.clientX - rect.left, e.clientY - rect.top, v.k * factor, maxZoom),
      );
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [onViewChange, maxZoom]);

  // Keep the rubber-band end under the cursor while placing turns between clicks.
  useEffect(() => {
    if (!draft) return;
    const onMove = (e: PointerEvent) => {
      if (gesture.current?.type === "wire") return;
      const world = toWorld(e.clientX, e.clientY);
      setDraft((d) => {
        if (!d) return d;
        const next: DraftWire = {
          ...d,
          x: world.x,
          y: world.y,
          target: nearestPin(world.x, world.y, d.from.io === "out" ? "in" : "out", d.from.width),
        };
        draftRef.current = next;
        return next;
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      draftRef.current = null;
      setDraft(null);
      gesture.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
    };
    // nearestPin/toWorld close over view + layout; refresh when those change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, view, layout]);

  const toLocal = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const toWorld = (clientX: number, clientY: number) => {
    const p = toLocal(clientX, clientY);
    return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
  };

  const nearestPin = (
    x: number,
    y: number,
    io: "in" | "out",
    width: number,
  ): PinPosition | null => {
    const reach = Math.max(12, 24 / view.k);
    let best: PinPosition | null = null;
    let bestDistance = reach;
    for (const pin of layout.pins.values()) {
      if (pin.io !== io || pin.width !== width) continue;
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
    draftRef.current = null;
    setBox(null);
    gesture.current = {
      type: "pinch",
      distance: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
      view,
    };
  };

  const toggleBusBit = (nodeId: string, bit: number) => {
    onChange(
      {
        ...circuit,
        nodes: circuit.nodes.map((n) => {
          if (n.id !== nodeId || !isBusInput(n.kind)) return n;
          const width = busWidth(n.kind);
          const bits = [...(n.bits ?? Array(width).fill(false))];
          bits[bit] = !bits[bit];
          return { ...n, bits };
        }),
      },
      false,
    );
  };

  const clearDraft = () => {
    draftRef.current = null;
    setDraft(null);
  };

  const commitWire = (d: DraftWire, target: PinPosition) => {
    const [source, sink] = d.from.io === "out" ? [d.from, target] : [target, d.from];
    if (source.width !== sink.width) return;
    const from: PinRef = { node: source.node, pin: source.pin };
    const to: PinRef = { node: sink.node, pin: sink.pin };
    const exists = circuit.wires.some(
      (w) =>
        w.from.node === from.node &&
        w.from.pin === from.pin &&
        w.to.node === to.node &&
        w.to.pin === to.pin,
    );
    if (exists) {
      clearDraft();
      return;
    }
    const points = d.from.io === "out" ? d.points : [...d.points].reverse();
    onChange(
      {
        ...circuit,
        wires: [
          ...circuit.wires,
          { id: uid("w"), from, to, points: points.length ? points : undefined },
        ],
      },
      true,
    );
    clearDraft();
  };

  const addTurn = (d: DraftWire, x: number, y: number) => {
    const point = { x: snap(x), y: snap(y) };
    const last =
      d.points.length > 0 ? d.points[d.points.length - 1] : { x: d.from.x, y: d.from.y };
    if (Math.hypot(point.x - last.x, point.y - last.y) < 4) return d;
    const next: DraftWire = { ...d, points: [...d.points, point], x: point.x, y: point.y, target: null };
    draftRef.current = next;
    setDraft(next);
    return next;
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button === 2) {
      if (draftRef.current) clearDraft();
      return;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;

    const target = e.target as Element;
    const startPan = () => {
      gesture.current = { type: "pan", startX: e.clientX, startY: e.clientY, view, moved: false };
    };
    if (e.button === 1) return startPan();

    // Active routing: click a matching pin to finish, or empty space to place a turn.
    const active = draftRef.current;
    if (active && !gesture.current) {
      const pinEl = target.closest<SVGElement>("[data-pin-id]");
      if (pinEl) {
        const pin = layout.pins.get(`${pinEl.dataset.pinNode}:${pinEl.dataset.pinId}`);
        if (
          pin &&
          pin.io !== active.from.io &&
          pin.width === active.from.width &&
          !(pin.node === active.from.node && pin.pin === active.from.pin)
        ) {
          commitWire(active, pin);
          return;
        }
      }
      const world = toWorld(e.clientX, e.clientY);
      addTurn(active, world.x, world.y);
      return;
    }

    const busBit = target.closest<SVGElement>("[data-bus-bit]");
    if (busBit?.dataset.busNode != null && busBit.dataset.busBit != null) {
      const nodeId = busBit.dataset.busNode;
      const bit = Number(busBit.dataset.busBit);
      gesture.current = {
        type: "move",
        startX: e.clientX,
        startY: e.clientY,
        origin: new Map(),
        moved: false,
        toggleId: nodeId,
        toggleBit: bit,
      };
      if (!selection.has(nodeId)) onSelectionChange(new Set([nodeId]));
      return;
    }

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
          toggleBit: null,
        };
        const next: DraftWire = { from, x: world.x, y: world.y, target: null, points: [] };
        draftRef.current = next;
        setDraft(next);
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
        toggleBit: null,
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
          const zoomed = zoomAt(
            g.view,
            g.midX,
            g.midY,
            (g.view.k * distance) / g.distance,
            maxZoom,
          );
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
        if (g.origin.size === 0) {
          if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) >= 5) g.moved = true;
          return;
        }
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
        setDraft((d) => {
          if (!d) return d;
          const next: DraftWire = {
            ...d,
            x: world.x,
            y: world.y,
            target: nearestPin(world.x, world.y, d.from.io === "out" ? "in" : "out", d.from.width),
          };
          draftRef.current = next;
          return next;
        });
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
        if (!g.moved && !cancelled && g.toggleId != null) {
          if (g.toggleBit != null) toggleBusBit(g.toggleId, g.toggleBit);
          else {
            const id = g.toggleId;
            onChange(
              {
                ...circuit,
                nodes: circuit.nodes.map((n) => (n.id === id ? { ...n, on: !n.on } : n)),
              },
              false,
            );
          }
        }
        return;
      case "wire": {
        const d = draftRef.current ?? draft;
        if (cancelled) {
          clearDraft();
          return;
        }
        if (!g.moved && !d?.target && g.toggleId) {
          clearDraft();
          const id = g.toggleId;
          onChange(
            {
              ...circuit,
              nodes: circuit.nodes.map((n) => (n.id === id ? { ...n, on: !n.on } : n)),
            },
            false,
          );
          return;
        }
        if (!d) return;
        // Dropped on a pin → finish with a straight run (plus any turns already placed).
        if (d.target) {
          commitWire(d, d.target);
          return;
        }
        // Dropped on empty space after dragging → place a turn and keep routing.
        if (g.moved) {
          addTurn(d, d.x, d.y);
          return;
        }
        // Clicked a pin and released without moving: cancel unless we already have turns.
        if (d.points.length === 0) clearDraft();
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
          if (n.x < maxX && n.x + geom.w > minX && n.y < maxY && n.y + geom.h > minY) {
            picked.add(n.id);
          }
        }
        onSelectionChange(picked);
        return;
      }
      case "pinch":
        return;
    }
  };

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
              d={wirePathThrough(a, b, w.points)}
              on={readPin(snapshot, w.from.node, w.from.pin, "out", a.width)}
              selected={selection.has(w.id)}
              width={a.width}
            />
          );
        })}

        {circuit.nodes.map((node) => {
          const geom = layout.geoms.get(node.id);
          if (!geom) return null;
          const def = node.kind === "block" && node.blockId ? blocks.get(node.blockId) : undefined;
          let pinValues = "";
          for (const p of geom.pins) {
            pinValues += readPin(snapshot, node.id, p.id, p.io, pinWidth(p)) ? "1" : "0";
          }
          if (node.kind === "power") pinValues = "1";
          const segs = def
            ? blockSevenSegs(def).map((seg) => ({
                values: readSevenSeg(snapshot, seg.id, `${node.id}/`),
              }))
            : undefined;
          const expand =
            inspectMode &&
            def &&
            view.k * Math.min(geom.w, geom.h) > 90;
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
                bitValues={node.bits}
                segOverlays={expand ? undefined : segs}
                inspectContent={
                  expand && def ? (
                    <NestedCircuitView
                      def={def}
                      blocks={blocks}
                      snapshot={snapshot}
                      pathPrefix={`${node.id}/`}
                      width={geom.w}
                      height={geom.h}
                      depth={1}
                      inspectMode={inspectMode}
                      viewScale={view.k}
                    />
                  ) : undefined
                }
              />
            </g>
          );
        })}

        {draft && (
          <path
            d={
              draft.from.io === "out"
                ? wirePathThrough(
                    draft.from,
                    draft.target ?? { x: draft.x, y: draft.y },
                    draft.points,
                  )
                : wirePathThrough(
                    draft.target ?? { x: draft.x, y: draft.y },
                    draft.from,
                    [...draft.points].reverse(),
                  )
            }
            fill="none"
            stroke={COLORS.select}
            strokeWidth={strokeForWidth(draft.from.width, false)}
            strokeLinecap="round"
            strokeLinejoin="round"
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
