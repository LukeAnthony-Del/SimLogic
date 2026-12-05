import {
  EMPTY_CIRCUIT,
  pruneWires,
  starterCircuit,
  type BlockDef,
  type Circuit,
  type CircuitNode,
  type Wire,
} from "./circuit";

/** Everything that is saved between visits. */
export interface Workspace {
  blocks: BlockDef[];
  canvas: Circuit;
  /** Set while a saved block is open on the canvas for editing. */
  editingBlockId: string | null;
  /** The canvas that was set aside when a block was opened for editing. */
  stash: Circuit | null;
}

export interface WorkspaceState extends Workspace {
  past: Circuit[];
  future: Circuit[];
}

export type WorkspaceAction =
  | { type: "setCanvas"; canvas: Circuit; record: boolean }
  | { type: "checkpoint" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saveBlock"; id: string; name: string; color: string }
  | { type: "editBlock"; id: string }
  | { type: "cancelEdit" }
  | { type: "deleteBlock"; id: string }
  | { type: "restoreBlock"; block: BlockDef; index: number }
  | { type: "replaceWorkspace"; workspace: Workspace };

const HISTORY_LIMIT = 100;

function pushHistory(past: Circuit[], canvas: Circuit): Circuit[] {
  const next = [...past, canvas];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case "setCanvas":
      if (action.canvas === state.canvas) return state;
      return action.record
        ? {
            ...state,
            canvas: action.canvas,
            past: pushHistory(state.past, state.canvas),
            future: [],
          }
        : { ...state, canvas: action.canvas };

    case "checkpoint":
      return { ...state, past: pushHistory(state.past, state.canvas), future: [] };

    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        ...state,
        canvas: previous,
        past: state.past.slice(0, -1),
        future: [...state.future, state.canvas],
      };
    }

    case "redo": {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return {
        ...state,
        canvas: next,
        past: pushHistory(state.past, state.canvas),
        future: state.future.slice(0, -1),
      };
    }

    case "saveBlock": {
      const circuit: Circuit = {
        nodes: state.canvas.nodes.map((n) => {
          if (n.kind === "input" && n.on) return { ...n, on: false };
          if ((n.kind === "bus4" || n.kind === "bus8") && n.bits?.some(Boolean)) {
            return { ...n, bits: n.bits.map(() => false) };
          }
          return n;
        }),
        wires: state.canvas.wires,
      };
      const editingId = state.editingBlockId;

      if (!editingId) {
        const block: BlockDef = { id: action.id, name: action.name, color: action.color, circuit };
        return {
          ...state,
          blocks: [...state.blocks, block],
          canvas: EMPTY_CIRCUIT,
          past: [],
          future: [],
        };
      }

      // The block's pins may have changed, so wires elsewhere that pointed at
      // removed pins are dropped.
      const updated = state.blocks.map((b) =>
        b.id === editingId ? { ...b, name: action.name, color: action.color, circuit } : b,
      );
      const map = new Map(updated.map((b) => [b.id, b]));
      const blocks = updated.map((b) => {
        const pruned = pruneWires(b.circuit, map);
        return pruned === b.circuit ? b : { ...b, circuit: pruned };
      });
      const finalMap = new Map(blocks.map((b) => [b.id, b]));
      return {
        ...state,
        blocks,
        canvas: pruneWires(state.stash ?? EMPTY_CIRCUIT, finalMap),
        stash: null,
        editingBlockId: null,
        past: [],
        future: [],
      };
    }

    case "editBlock": {
      const block = state.blocks.find((b) => b.id === action.id);
      if (!block || state.editingBlockId === block.id) return state;
      return {
        ...state,
        // Switching from one block to another keeps the originally stashed canvas.
        stash: state.editingBlockId ? state.stash : state.canvas,
        canvas: block.circuit,
        editingBlockId: block.id,
        past: [],
        future: [],
      };
    }

    case "cancelEdit":
      if (!state.editingBlockId) return state;
      return {
        ...state,
        canvas: state.stash ?? EMPTY_CIRCUIT,
        stash: null,
        editingBlockId: null,
        past: [],
        future: [],
      };

    case "deleteBlock":
      return { ...state, blocks: state.blocks.filter((b) => b.id !== action.id) };

    case "restoreBlock": {
      if (state.blocks.some((b) => b.id === action.block.id)) return state;
      const blocks = [...state.blocks];
      blocks.splice(Math.min(action.index, blocks.length), 0, action.block);
      return { ...state, blocks };
    }

    case "replaceWorkspace":
      return {
        ...action.workspace,
        past: [],
        future: [],
      };
  }
}

const STORAGE_KEY = "simlogic.workspace.v1";
const CORRUPT_KEY = "simlogic.workspace.corrupt";

const KINDS = new Set([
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
  "block",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNode(value: unknown): value is CircuitNode {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    KINDS.has(value.kind) &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y)
  );
}

function isPinRef(value: unknown): boolean {
  return isRecord(value) && typeof value.node === "string" && typeof value.pin === "string";
}

function isWire(value: unknown): value is Wire {
  return isRecord(value) && typeof value.id === "string" && isPinRef(value.from) && isPinRef(value.to);
}

function isCircuit(value: unknown): value is Circuit {
  return (
    isRecord(value) &&
    Array.isArray(value.nodes) &&
    value.nodes.every(isNode) &&
    Array.isArray(value.wires) &&
    value.wires.every(isWire)
  );
}

function isBlock(value: unknown): value is BlockDef {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.color === "string" &&
    isCircuit(value.circuit)
  );
}

function parseWorkspace(raw: string): Workspace {
  const data: unknown = JSON.parse(raw);
  if (!isRecord(data) || !Array.isArray(data.blocks) || !data.blocks.every(isBlock)) {
    throw new Error("Saved workspace has an unexpected shape");
  }
  if (!isCircuit(data.canvas)) throw new Error("Saved canvas has an unexpected shape");
  const blocks = data.blocks;
  const editingBlockId =
    typeof data.editingBlockId === "string" && blocks.some((b) => b.id === data.editingBlockId)
      ? data.editingBlockId
      : null;
  return {
    blocks,
    canvas: data.canvas,
    editingBlockId,
    stash: isCircuit(data.stash) ? data.stash : null,
  };
}

export type LoadStatus = "first-run" | "loaded" | "recovered";

export function loadWorkspace(): { workspace: Workspace; status: LoadStatus } {
  const fresh = (canvas: Circuit): Workspace => ({
    blocks: [],
    canvas,
    editingBlockId: null,
    stash: null,
  });

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage is blocked (private mode, strict settings): run without persistence.
    return { workspace: fresh(starterCircuit()), status: "first-run" };
  }
  if (raw === null) return { workspace: fresh(starterCircuit()), status: "first-run" };

  try {
    return { workspace: parseWorkspace(raw), status: "loaded" };
  } catch {
    try {
      // Keep the unreadable data so it is not silently overwritten.
      window.localStorage.setItem(CORRUPT_KEY, raw);
    } catch {}
    return { workspace: fresh(EMPTY_CIRCUIT), status: "recovered" };
  }
}

/** Returns false when the browser refused the write (storage full or blocked). */
export function saveWorkspace(workspace: Workspace): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    return true;
  } catch {
    return false;
  }
}
