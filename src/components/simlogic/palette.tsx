"use client";

import { useRef } from "react";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PART_INFO,
  blockInterface,
  nodeGeometry,
  type BlockDef,
  type BlockMap,
  type PartKind,
} from "@/lib/circuit";
import { cn } from "@/lib/utils";
import { NodeShape } from "./node-shape";

export interface PaletteItem {
  kind: PartKind;
  blockId?: string;
}

export interface PaletteDragHandlers {
  /** Click or keyboard activation: add the part in the middle of the canvas. */
  onPick: (item: PaletteItem) => void;
  onDragMove: (item: PaletteItem, clientX: number, clientY: number) => void;
  onDrop: (item: PaletteItem, clientX: number, clientY: number) => void;
  onDragCancel: () => void;
}

interface PaletteProps extends PaletteDragHandlers {
  blocks: BlockDef[];
  blockMap: BlockMap;
  /** Blocks that cannot be placed right now because they contain the block being edited. */
  lockedBlockIds: ReadonlySet<string>;
  editingBlockId: string | null;
  onEditBlock: (id: string) => void;
  onDeleteBlock: (id: string) => void;
}

const PARTS: Exclude<PartKind, "block">[] = [
  "input",
  "output",
  "power",
  "nmos",
  "pmos",
  "sevenseg",
  "bus4",
  "bus8",
  "adapt4_1",
  "adapt1_4",
  "adapt8_4",
  "adapt4_8",
];

const SAMPLE_PINS: Record<Exclude<PartKind, "block">, string> = {
  input: "1",
  output: "1",
  power: "1",
  nmos: "111",
  pmos: "101",
  // All segments on → shows an 8 in the palette preview.
  sevenseg: "1111111",
  bus4: "1",
  bus8: "1",
  adapt4_1: "11111",
  adapt1_4: "11111",
  adapt8_4: "111",
  adapt4_8: "111",
};

function Entry({
  item,
  title,
  hint,
  icon,
  disabled,
  active,
  onPick,
  onDragMove,
  onDrop,
  onDragCancel,
}: PaletteDragHandlers & {
  item: PaletteItem;
  title: string;
  hint: string;
  icon: React.ReactNode;
  disabled?: boolean;
  active?: boolean;
}) {
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  const suppressClick = useRef(false);

  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled ? "This block contains the one you are editing" : hint}
      className={cn(
        // The list scrolls sideways on phones and vertically on desktop; the other axis starts a drag.
        "flex min-w-0 flex-1 shrink-0 touch-pan-x items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left outline-none select-none md:touch-pan-y",
        "hover:border-border hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        "cursor-grab active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40",
        active && "border-border bg-muted/60",
      )}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        suppressClick.current = false;
        press.current = { x: e.clientX, y: e.clientY, dragging: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        if (!p.dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 8) return;
        p.dragging = true;
        onDragMove(item, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (p?.dragging) {
          suppressClick.current = true;
          onDrop(item, e.clientX, e.clientY);
        }
      }}
      onPointerCancel={() => {
        if (press.current?.dragging) onDragCancel();
        press.current = null;
      }}
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        onPick(item);
      }}
    >
      <span className="flex h-9 w-12 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium whitespace-nowrap">{title}</span>
        <span className="hidden text-xs leading-snug text-muted-foreground md:block">{hint}</span>
      </span>
    </button>
  );
}

function PartIcon({ kind }: { kind: Exclude<PartKind, "block"> }) {
  const geom = nodeGeometry({ kind }, new Map());
  return (
    <svg
      viewBox={`-7 -7 ${geom.w + 14} ${geom.h + 14}`}
      className="h-9 w-12"
      aria-hidden
    >
      <NodeShape kind={kind} geom={geom} pinValues={SAMPLE_PINS[kind]} />
    </svg>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="hidden px-2 pt-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase md:block">
      {children}
    </h2>
  );
}

export function Palette({
  blocks,
  blockMap,
  lockedBlockIds,
  editingBlockId,
  onEditBlock,
  onDeleteBlock,
  ...drag
}: PaletteProps) {
  return (
    <aside
      aria-label="Parts and blocks"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-t bg-card/60 px-2 py-1.5 md:w-64 md:flex-col md:items-stretch md:gap-0.5 md:overflow-x-hidden md:overflow-y-auto md:border-t-0 md:border-r md:px-2 md:py-1 md:pb-4"
    >
      <SectionTitle>Parts</SectionTitle>
      {PARTS.map((kind) => (
        <div key={kind} className="flex shrink-0">
          <Entry
            item={{ kind }}
            title={PART_INFO[kind].name}
            hint={PART_INFO[kind].hint}
            icon={<PartIcon kind={kind} />}
            {...drag}
          />
        </div>
      ))}

      <div className="mx-1 h-8 w-px shrink-0 bg-border md:hidden" />
      <SectionTitle>My blocks</SectionTitle>

      {blocks.length === 0 && (
        <p className="shrink-0 px-2 py-1 text-xs leading-relaxed text-muted-foreground md:py-2 md:text-sm">
          <span className="md:hidden">Saved blocks show up here.</span>
          <span className="hidden md:inline">
            Nothing saved yet. Build a circuit, press <strong className="font-medium text-foreground">Save as block</strong>,
            and it lands here ready to drag into your next one.
          </span>
        </p>
      )}

      {blocks.map((block) => {
        const { inputs, outputs } = blockInterface(block);
        const geom = nodeGeometry({ kind: "block", blockId: block.id }, blockMap);
        const editing = block.id === editingBlockId;
        return (
          <div key={block.id} className="flex shrink-0 items-center">
            <Entry
              item={{ kind: "block", blockId: block.id }}
              title={block.name}
              hint={
                editing
                  ? "Open on the canvas"
                  : `${inputs.length} in · ${outputs.length} out`
              }
              disabled={lockedBlockIds.has(block.id)}
              active={editing}
              icon={
                <svg
                  viewBox={`-7 -7 ${geom.w + 14} ${geom.h + 14}`}
                  className="h-9 w-12"
                  aria-hidden
                >
                  <NodeShape
                    kind="block"
                    geom={{ ...geom, pins: geom.pins.map((p) => ({ ...p, label: "" })) }}
                    pinValues=""
                    blockName=""
                    blockColor={block.color}
                  />
                </svg>
              }
              {...drag}
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground"
                    aria-label={`Options for ${block.name}`}
                  />
                }
              >
                <MoreVertical />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem disabled={editing} onClick={() => onEditBlock(block.id)}>
                  <Pencil />
                  Open and edit
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => onDeleteBlock(block.id)}>
                  <Trash2 />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
    </aside>
  );
}
