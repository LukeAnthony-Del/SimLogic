import { memo } from "react";
import {
  pinWidth,
  type NodeGeom,
  type PartKind,
  type PinDir,
  type WirePoint,
} from "@/lib/circuit";

export const COLORS = {
  on: "#4ade80",
  off: "#475569",
  body: "#141b26",
  stroke: "#334155",
  select: "#38bdf8",
  text: "#cbd5e1",
  power: "#fbbf24",
};

const DIRECTION: Record<PinDir, [number, number]> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
};

export interface WireEnd {
  x: number;
  y: number;
  /** Which way the wire leaves the pin; omitted for the loose end of a wire being dragged. */
  dir?: PinDir;
}

/** Bezier between two ends with no waypoints. */
export function wirePath(a: WireEnd, b: WireEnd): string {
  const reach = Math.max(24, Math.min(140, Math.hypot(b.x - a.x, b.y - a.y) * 0.5));
  const [ax, ay] = a.dir ? DIRECTION[a.dir] : [0, 0];
  const [bx, by] = b.dir ? DIRECTION[b.dir] : [0, 0];
  return `M${a.x} ${a.y} C${a.x + ax * reach} ${a.y + ay * reach} ${b.x + bx * reach} ${b.y + by * reach} ${b.x} ${b.y}`;
}

/** Polyline through optional waypoints so a drag can follow the cursor. */
export function wirePathThrough(a: WireEnd, b: WireEnd, points?: WirePoint[]): string {
  if (!points || points.length === 0) return wirePath(a, b);
  const parts = [`M${a.x} ${a.y}`];
  for (const p of points) parts.push(`L${p.x} ${p.y}`);
  parts.push(`L${b.x} ${b.y}`);
  return parts.join(" ");
}

export function strokeForWidth(width: number, on: boolean): number {
  const base = on ? 3 : 2.5;
  if (width <= 1) return base;
  return Math.min(14, base + (width - 1) * 1.6);
}

export interface SegOverlay {
  values: string;
}

export interface NodeShapeProps {
  kind: PartKind;
  geom: NodeGeom;
  /** One character per pin in `geom.pins` order: "1" when the pin carries a signal. */
  pinValues: string;
  label?: string;
  blockName?: string;
  blockColor?: string;
  selected?: boolean;
  /** Pin a dragged wire would snap to. */
  highlightPin?: string;
  /** Set on the canvas so pointer events can find the node and its pins. */
  nodeId?: string;
  /** Bit states for bus inputs, used to light each switch box. */
  bitValues?: boolean[];
  /** Seven-segment overlays drawn on a block face. */
  segOverlays?: SegOverlay[];
  /** When set, the block face shows a scaled view of its internals instead of a name plate. */
  inspectContent?: React.ReactNode;
}

/** Classic a–g segment polygons, in pin order, drawn inside a 48×80 digit cell. */
export const SEG_PATHS = [
  "M8 6 H40 L44 10 L40 14 H8 L4 10 Z", // a
  "M42 12 L46 16 V36 L42 40 L38 36 V16 Z", // b
  "M42 44 L46 48 V68 L42 72 L38 68 V48 Z", // c
  "M8 70 H40 L44 74 L40 78 H8 L4 74 Z", // d
  "M6 44 L10 48 V68 L6 72 L2 68 V48 Z", // e
  "M6 12 L10 16 V36 L6 40 L2 36 V16 Z", // f
  "M8 38 H40 L44 42 L40 46 H8 L4 42 Z", // g
] as const;

const SEG_ON = "#f87171";
const SEG_OFF = "#2a1216";

export function SevenSegDigit({
  values,
  x = 0,
  y = 0,
  scale = 1,
}: {
  values: string;
  x?: number;
  y?: number;
  scale?: number;
}) {
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <rect width={48} height={80} rx={4} fill="#0a0608" stroke="#1f1216" strokeWidth={1} />
      <g transform="translate(0, 0)">
        {SEG_PATHS.map((d, i) => {
          const on = values[i] === "1";
          return (
            <path
              key={i}
              d={d}
              fill={on ? SEG_ON : SEG_OFF}
              opacity={on ? 1 : 0.85}
              style={on ? { filter: "drop-shadow(0 0 3px rgba(248,113,113,0.55))" } : undefined}
            />
          );
        })}
      </g>
    </g>
  );
}

function SevenSegBody({
  w,
  h,
  pinValues,
  pinYs,
}: {
  w: number;
  h: number;
  pinValues: string;
  pinYs: number[];
}) {
  const digitX = w - 62;
  const digitY = (h - 80) / 2;
  return (
    <>
      <rect width={w} height={h} rx={10} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
      {pinYs.map((y, i) => (
        <text
          key={i}
          x={10}
          y={y}
          dominantBaseline="central"
          fontSize={10}
          fontWeight={600}
          fill={COLORS.text}
        >
          {"abcdefg"[i]}
        </text>
      ))}
      <SevenSegDigit values={pinValues} x={digitX} y={digitY} />
    </>
  );
}

function BusBody({
  w,
  h,
  bits,
  bitValues,
  nodeId,
}: {
  w: number;
  h: number;
  bits: number;
  bitValues?: boolean[];
  nodeId?: string;
}) {
  const box = 18;
  const gap = 4;
  const padX = 10;
  const padY = (h - box) / 2;
  return (
    <>
      <rect width={w} height={h} rx={10} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
      {Array.from({ length: bits }, (_, i) => {
        const on = !!bitValues?.[i];
        const x = padX + i * (box + gap);
        return (
          <g key={i}>
            <rect
              x={x}
              y={padY}
              width={box}
              height={box}
              rx={4}
              fill={on ? COLORS.on : "#1e293b"}
              stroke={on ? "#bbf7d0" : "#64748b"}
              strokeWidth={1.25}
              className="cursor-pointer"
              data-bus-node={nodeId}
              data-bus-bit={i}
            />
            <text
              x={x + box / 2}
              y={padY + box / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={9}
              fontWeight={700}
              fill={on ? "#052e16" : "#94a3b8"}
              pointerEvents="none"
            >
              {i}
            </text>
          </g>
        );
      })}
      <text x={w - 10} y={h / 2} textAnchor="end" dominantBaseline="central" fontSize={10} fill="#64748b">
        ×{bits}
      </text>
    </>
  );
}

function AdapterBody({
  w,
  h,
  title,
  pins,
}: {
  w: number;
  h: number;
  title: string;
  pins: NodeGeom["pins"];
}) {
  return (
    <>
      <rect width={w} height={h} rx={10} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
      <text
        x={w / 2}
        y={h / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={13}
        fontWeight={700}
        fill="#e2e8f0"
      >
        {title}
      </text>
      {pins.map(
        (p) =>
          p.label && (
            <text
              key={p.id}
              x={p.io === "in" ? 8 : w - 8}
              y={p.y}
              textAnchor={p.io === "in" ? "start" : "end"}
              dominantBaseline="central"
              fontSize={9}
              fill={COLORS.text}
            >
              {p.label}
            </text>
          ),
      )}
    </>
  );
}

function TransistorBody({ kind, pinValues }: { kind: "nmos" | "pmos"; pinValues: string }) {
  const inOn = pinValues[0] === "1";
  const gateOn = pinValues[1] === "1";
  const outOn = pinValues[2] === "1";
  const conducting = kind === "nmos" ? gateOn : !gateOn;
  const gateColor = gateOn ? COLORS.on : "#94a3b8";

  return (
    <>
      <rect width={60} height={40} rx={8} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
      <line x1={0} y1={20} x2={18} y2={20} stroke={inOn ? COLORS.on : COLORS.off} strokeWidth={2.5} />
      <line x1={42} y1={20} x2={60} y2={20} stroke={outOn ? COLORS.on : COLORS.off} strokeWidth={2.5} />
      <line
        x1={18}
        y1={20}
        x2={42}
        y2={20}
        stroke={outOn ? COLORS.on : conducting ? "#94a3b8" : COLORS.off}
        strokeWidth={4.5}
        strokeLinecap="round"
        strokeDasharray={conducting ? undefined : "3 7.5"}
      />
      <line x1={19} y1={13} x2={41} y2={13} stroke={gateColor} strokeWidth={2.5} strokeLinecap="round" />
      {kind === "nmos" ? (
        <line x1={30} y1={0} x2={30} y2={13} stroke={gateColor} strokeWidth={2.5} />
      ) : (
        <>
          <line x1={30} y1={0} x2={30} y2={5} stroke={gateColor} strokeWidth={2.5} />
          <circle cx={30} cy={8.8} r={3.4} fill={COLORS.body} stroke={gateColor} strokeWidth={2} />
        </>
      )}
      <text x={30} y={33.5} textAnchor="middle" fontSize={8} fontWeight={600} fill="#64748b">
        {kind === "nmos" ? "ON = PASS" : "OFF = PASS"}
      </text>
    </>
  );
}

function NodeShapeImpl({
  kind,
  geom,
  pinValues,
  label,
  blockName,
  blockColor,
  selected,
  highlightPin,
  nodeId,
  bitValues,
  segOverlays,
  inspectContent,
}: NodeShapeProps) {
  const { w, h, pins } = geom;
  const lit = pinValues[0] === "1";

  let body: React.ReactNode;
  switch (kind) {
    case "input":
      body = (
        <>
          <rect width={w} height={h} rx={10} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
          {lit && <circle cx={20} cy={20} r={15} fill={COLORS.on} opacity={0.2} />}
          <circle
            cx={20}
            cy={20}
            r={10.5}
            fill={lit ? COLORS.on : "#1e293b"}
            stroke={lit ? "#bbf7d0" : "#64748b"}
            strokeWidth={1.5}
          />
          {label && (
            <text x={-9} y={20} textAnchor="end" dominantBaseline="central" fontSize={12} fill={COLORS.text}>
              {label}
            </text>
          )}
        </>
      );
      break;
    case "output":
      body = (
        <>
          {lit && <circle cx={20} cy={20} r={23} fill={COLORS.on} opacity={0.18} />}
          <circle cx={20} cy={20} r={18} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
          <circle
            cx={20}
            cy={20}
            r={10.5}
            fill={lit ? COLORS.on : "#1e293b"}
            stroke={lit ? "#bbf7d0" : "#475569"}
            strokeWidth={1.5}
          />
          {label && (
            <text x={49} y={20} dominantBaseline="central" fontSize={12} fill={COLORS.text}>
              {label}
            </text>
          )}
        </>
      );
      break;
    case "power":
      body = (
        <>
          <rect width={w} height={h} rx={10} fill={COLORS.body} stroke={COLORS.stroke} strokeWidth={1.5} />
          <path d="M22.5 7 12.5 22h6.2l-1.7 11 10.5-15.5h-6.4z" fill={COLORS.power} />
        </>
      );
      break;
    case "nmos":
    case "pmos":
      body = <TransistorBody kind={kind} pinValues={pinValues} />;
      break;
    case "sevenseg":
      body = <SevenSegBody w={w} h={h} pinValues={pinValues} pinYs={pins.map((p) => p.y)} />;
      break;
    case "bus4":
    case "bus8":
      body = (
        <BusBody
          w={w}
          h={h}
          bits={kind === "bus4" ? 4 : 8}
          bitValues={bitValues}
          nodeId={nodeId}
        />
      );
      break;
    case "adapt4_1":
      body = <AdapterBody w={w} h={h} title="4→1" pins={pins} />;
      break;
    case "adapt1_4":
      body = <AdapterBody w={w} h={h} title="1→4" pins={pins} />;
      break;
    case "adapt8_4":
      body = <AdapterBody w={w} h={h} title="8→4" pins={pins} />;
      break;
    case "adapt4_8":
      body = <AdapterBody w={w} h={h} title="4→8" pins={pins} />;
      break;
    case "block": {
      const missing = blockName === undefined;
      const color = blockColor ?? "#64748b";
      const inputs = pins.filter((p) => p.io === "in");
      const outputs = pins.filter((p) => p.io === "out");
      const labelWidth = (list: typeof pins) =>
        Math.max(0, ...list.map((p) => p.label.length)) * 5.6;
      const nameX = w / 2 + (labelWidth(inputs) - labelWidth(outputs)) / 2;
      const overlays = segOverlays ?? [];
      const showInspect = !!inspectContent;
      body = (
        <>
          <rect width={w} height={h} rx={8} fill={COLORS.body} />
          <rect
            width={w}
            height={h}
            rx={8}
            fill={color}
            fillOpacity={showInspect ? 0.12 : 0.28}
            stroke={color}
            strokeWidth={1.5}
            strokeDasharray={missing ? "5 4" : undefined}
          />
          {showInspect ? (
            <g>
              <clipPath id={nodeId ? `inspect-${nodeId}` : undefined}>
                <rect width={w} height={h} rx={8} />
              </clipPath>
              <g clipPath={nodeId ? `url(#inspect-${nodeId})` : undefined}>{inspectContent}</g>
              <text
                x={10}
                y={14}
                fontSize={10}
                fontWeight={600}
                fill="#f8fafc"
                opacity={0.85}
              >
                {blockName}
              </text>
            </g>
          ) : (
            <>
              <text
                x={nameX}
                y={overlays.length ? 18 : h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={13}
                fontWeight={600}
                fill="#f8fafc"
              >
                {missing ? "Missing" : blockName}
              </text>
              {overlays.length > 0 && (
                <g
                  transform={`translate(${w / 2 - (overlays.length * 52 - 4) / 2}, ${
                    h / 2 - 36
                  })`}
                >
                  {overlays.map((seg, i) => (
                    <SevenSegDigit key={i} values={seg.values} x={i * 52} scale={0.9} />
                  ))}
                </g>
              )}
            </>
          )}
          {pins.map(
            (p) =>
              p.label && (
                <text
                  key={p.id}
                  x={p.io === "in" ? 9 : w - 9}
                  y={p.y}
                  textAnchor={p.io === "in" ? "start" : "end"}
                  dominantBaseline="central"
                  fontSize={9}
                  fill={COLORS.text}
                >
                  {p.label}
                </text>
              ),
          )}
        </>
      );
      break;
    }
  }

  const grabClass =
    kind === "input" || kind === "bus4" || kind === "bus8" ? "cursor-pointer" : "cursor-grab";

  return (
    <g data-node={nodeId} className="font-mono">
      {selected && (
        <rect
          x={-5}
          y={-5}
          width={w + 10}
          height={h + 10}
          rx={13}
          fill="none"
          stroke={COLORS.select}
          strokeWidth={1.5}
        />
      )}
      <g className={grabClass}>{body}</g>
      {pins.map((p, i) => {
        const high = pinValues[i] === "1";
        const width = pinWidth(p);
        const r = width > 1 ? 5.5 : 4.5;
        return (
          <g key={p.id}>
            {highlightPin === p.id && (
              <circle cx={p.x} cy={p.y} r={9} fill={COLORS.select} fillOpacity={0.25} stroke={COLORS.select} />
            )}
            {width > 1 ? (
              <rect
                x={p.x - r}
                y={p.y - r - 2}
                width={r * 2}
                height={r * 2 + 4}
                rx={3}
                fill={high ? COLORS.on : "#0b1018"}
                stroke={high ? COLORS.on : "#7c8aa0"}
                strokeWidth={1.5}
              />
            ) : (
              <circle
                cx={p.x}
                cy={p.y}
                r={r}
                fill={high ? COLORS.on : "#0b1018"}
                stroke={high ? COLORS.on : "#7c8aa0"}
                strokeWidth={1.5}
              />
            )}
            {nodeId && (
              <circle
                cx={p.x}
                cy={p.y}
                r={11}
                fill="transparent"
                className="cursor-crosshair"
                data-pin-node={nodeId}
                data-pin-id={p.id}
                data-pin-io={p.io}
                data-pin-width={width}
              >
                {p.label && <title>{p.label}</title>}
              </circle>
            )}
          </g>
        );
      })}
    </g>
  );
}

export const NodeShape = memo(NodeShapeImpl);
