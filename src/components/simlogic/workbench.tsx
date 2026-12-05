"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CircleHelp,
  Download,
  Eraser,
  FileDown,
  FileUp,
  FolderOpen,
  Maximize,
  Menu,
  Microscope,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { assetPath } from "@/lib/assets";
import {
  BLOCK_COLORS,
  EMPTY_CIRCUIT,
  GRID,
  PART_INFO,
  blockDependsOn,
  busWidth,
  circuitBounds,
  circuitUsesBlock,
  countTransistors,
  isBusInput,
  nextLabel,
  nodeGeometry,
  removeFromCircuit,
  snap,
  uid,
  type BlockMap,
  type Circuit,
  type CircuitNode,
} from "@/lib/circuit";
import { flattenCircuit } from "@/lib/flatten";
import {
  deleteProjectFromLibrary,
  downloadProjectFile,
  listProjects,
  loadProjectDocument,
  loadSession,
  newBlankWorkspace,
  projectFromWorkspace,
  readProjectFile,
  saveProjectToLibrary,
  saveSession,
  workspaceFromProject,
  type ProjectMeta,
  type SessionMeta,
} from "@/lib/projects";
import { EMPTY_SNAPSHOT, Simulator, type SimSnapshot } from "@/lib/sim";
import {
  loadWorkspace,
  saveWorkspace,
  workspaceReducer,
  type Workspace,
  type WorkspaceState,
} from "@/lib/workspace";
import { Canvas, MAX_ZOOM, MAX_ZOOM_INSPECT, zoomAt, type View } from "./canvas";
import { HelpDialog } from "./help-dialog";
import { NodeShape } from "./node-shape";
import { Palette, type PaletteItem } from "./palette";
import {
  OpenProjectDialog,
  SaveProjectDialog,
  useProjectFilePicker,
} from "./project-dialogs";
import { SaveBlockDialog } from "./save-block-dialog";
import { usePwa } from "./use-pwa";

const MAX_LABEL = 10;

function useSimulation(circuit: Circuit, blocks: BlockMap): SimSnapshot {
  const [sim] = useState(() => new Simulator());
  useEffect(() => {
    sim.update(circuit, blocks);
  }, [sim, circuit, blocks]);
  useEffect(() => () => sim.dispose(), [sim]);
  return useSyncExternalStore(sim.subscribe, sim.getSnapshot, () => EMPTY_SNAPSHOT);
}

function fitView(circuit: Circuit, blocks: BlockMap, width: number, height: number): View {
  const bounds = circuitBounds(circuit, blocks);
  if (!bounds || width === 0 || height === 0) return { x: width / 2, y: height / 2, k: 1 };
  // Leaves room for the labels beside inputs/outputs and the floating controls.
  const margin = Math.min(90, width * 0.18);
  const k = Math.min(
    1.5,
    Math.max(
      0.3,
      Math.min(
        (width - margin * 2) / (bounds.maxX - bounds.minX),
        (height - margin * 2) / (bounds.maxY - bounds.minY),
      ),
    ),
  );
  return {
    k,
    x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * k,
    y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * k,
  };
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} disabled={disabled} />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function DragGhost({
  item,
  x,
  y,
  zoom,
  blocks,
}: {
  item: PaletteItem;
  x: number;
  y: number;
  zoom: number;
  blocks: BlockMap;
}) {
  const geom = nodeGeometry(item, blocks);
  const def = item.blockId ? blocks.get(item.blockId) : undefined;
  const pad = 8;
  return (
    <svg
      className="pointer-events-none fixed z-50 opacity-80"
      style={{ left: x - (geom.w / 2 + pad) * zoom, top: y - (geom.h / 2 + pad) * zoom }}
      width={(geom.w + pad * 2) * zoom}
      height={(geom.h + pad * 2) * zoom}
      viewBox={`${-pad} ${-pad} ${geom.w + pad * 2} ${geom.h + pad * 2}`}
      aria-hidden
    >
      <NodeShape
        kind={item.kind}
        geom={geom}
        pinValues={item.kind === "power" ? "1" : ""}
        blockName={def?.name}
        blockColor={def?.color}
      />
    </svg>
  );
}

export default function Workbench() {
  const [initial] = useState(loadWorkspace);
  const [state, dispatch] = useReducer(
    workspaceReducer,
    initial.workspace,
    (workspace): WorkspaceState => ({ ...workspace, past: [], future: [] }),
  );
  const { blocks, canvas, editingBlockId, stash } = state;

  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);
  const snapshot = useSimulation(canvas, blockMap);
  const editingBlock = editingBlockId ? blockMap.get(editingBlockId) : undefined;

  const areaRef = useRef<HTMLElement>(null);
  // Unknown until the canvas area has been measured.
  const [view, setView] = useState<View | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [drag, setDrag] = useState<{ item: PaletteItem; x: number; y: number } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saveProjectOpen, setSaveProjectOpen] = useState(false);
  const [saveProjectMode, setSaveProjectMode] = useState<"save" | "save-as">("save");
  const [openProjectOpen, setOpenProjectOpen] = useState(false);
  const [projectList, setProjectList] = useState<ProjectMeta[]>([]);
  const [session, setSession] = useState<SessionMeta>(() => loadSession());
  const [inspectMode, setInspectMode] = useState(false);
  const labelEditRecorded = useRef(false);
  const pendingFit = useRef<Circuit | null>(null);
  const { canInstall, install } = usePwa();
  const transistorCount = useMemo(
    () => countTransistors(canvas, blockMap),
    [canvas, blockMap],
  );

  useEffect(() => {
    if (initial.status === "recovered") {
      toast.warning("Your saved circuits could not be read", {
        id: "recovered",
        description: "SimLogic started with an empty workspace. The old data was kept aside in this browser.",
        duration: 10000,
      });
    }
  }, [initial]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const { canvas: firstCanvas, blocks: firstBlocks } = initial.workspace;
    const firstMap = new Map(firstBlocks.map((b) => [b.id, b]));
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setView((v) => v ?? fitView(firstCanvas, firstMap, width, height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [initial]);

  const workspace = useMemo<Workspace>(
    () => ({ blocks, canvas, editingBlockId, stash }),
    [blocks, canvas, editingBlockId, stash],
  );
  const latestWorkspace = useRef(workspace);
  const warnedAboutStorage = useRef(false);

  useEffect(() => {
    latestWorkspace.current = workspace;
    const timer = setTimeout(() => {
      if (saveWorkspace(workspace) || warnedAboutStorage.current) return;
      warnedAboutStorage.current = true;
      toast.error("Changes are not being saved", {
        description: "This browser refused to store data, so your work will be lost when you close the app.",
        duration: 10000,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [workspace]);

  useEffect(() => {
    // Writes any change still waiting on the timer when the app is closed or backgrounded.
    const flush = () => {
      if (document.visibilityState === "hidden") saveWorkspace(latestWorkspace.current);
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  const changeView = useCallback((update: (view: View) => View) => {
    setView((v) => v && update(v));
  }, []);

  const areaSize = () => {
    const rect = areaRef.current?.getBoundingClientRect();
    return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
  };

  const fitTo = (circuit: Circuit) => {
    const { width, height } = areaSize();
    setView(fitView(circuit, blockMap, width, height));
  };

  useEffect(() => {
    if (!pendingFit.current) return;
    const circuit = pendingFit.current;
    pendingFit.current = null;
    const { width, height } = areaSize();
    setView(fitView(circuit, blockMap, width, height));
  }, [blockMap, canvas]);

  const refreshProjectList = () => setProjectList(listProjects());

  const updateSession = (next: SessionMeta) => {
    setSession(next);
    saveSession(next);
  };

  const applyWorkspace = (next: Workspace, nextSession: SessionMeta) => {
    dispatch({ type: "replaceWorkspace", workspace: next });
    updateSession(nextSession);
    setSelection(new Set());
    // Fit after the next render so node geometry uses the new block library.
    pendingFit.current = next.canvas;
  };

  const persistProject = (name: string, asNew: boolean) => {
    const id = asNew || !session.projectId ? uid("p") : session.projectId;
    const doc = projectFromWorkspace(workspace, { id, name });
    if (!saveProjectToLibrary(doc)) {
      toast.error("Could not save the project", {
        description: "This browser refused to store more data.",
      });
      return;
    }
    updateSession({ projectId: id, projectName: doc.name, savedToLibrary: true });
    setSaveProjectOpen(false);
    refreshProjectList();
    toast.success(`Saved “${doc.name}”`);
  };

  const openLibraryProject = (id: string) => {
    const doc = loadProjectDocument(id);
    if (!doc) {
      toast.error("That project could not be opened");
      refreshProjectList();
      return;
    }
    applyWorkspace(workspaceFromProject(doc), {
      projectId: doc.id,
      projectName: doc.name,
      savedToLibrary: true,
    });
    setOpenProjectOpen(false);
    toast.success(`Opened “${doc.name}”`);
  };

  const deleteLibraryProject = (id: string) => {
    const name = projectList.find((p) => p.id === id)?.name ?? "Project";
    if (!deleteProjectFromLibrary(id)) {
      toast.error("Could not delete the project");
      return;
    }
    if (session.projectId === id) {
      updateSession({ ...session, projectId: null, savedToLibrary: false });
    }
    refreshProjectList();
    toast(`${name} deleted`);
  };

  const startNewProject = () => {
    applyWorkspace(newBlankWorkspace(true), {
      projectId: null,
      projectName: "Untitled",
      savedToLibrary: false,
    });
    toast("New project");
  };

  const exportProject = () => {
    const id = session.projectId ?? uid("p");
    const doc = projectFromWorkspace(workspace, { id, name: session.projectName });
    downloadProjectFile(doc);
    toast.success("Project file downloaded");
  };

  const importProjectFile = async (file: File) => {
    try {
      const doc = await readProjectFile(file);
      // Fresh id so an import never silently overwrites a library entry.
      const imported = { ...doc, id: uid("p"), updatedAt: new Date().toISOString() };
      applyWorkspace(workspaceFromProject(imported), {
        projectId: imported.id,
        projectName: imported.name,
        savedToLibrary: false,
      });
      toast.success(`Loaded “${imported.name}”`, {
        description: "Use Save project if you want it in your library.",
      });
    } catch (error) {
      toast.error("Could not open that file", {
        description: error instanceof Error ? error.message : "It is not a valid SimLogic project.",
      });
    }
  };

  const filePicker = useProjectFilePicker((file) => {
    void importProjectFile(file);
  });

  const zoomBy = (factor: number) => {
    const { width, height } = areaSize();
    const maxZoom = inspectMode ? MAX_ZOOM_INSPECT : MAX_ZOOM;
    changeView((v) => zoomAt(v, width / 2, height / 2, v.k * factor, maxZoom));
  };

  const changeCanvas = (next: Circuit, record: boolean) => {
    dispatch({ type: "setCanvas", canvas: next, record });
  };

  const placeNode = (item: PaletteItem, centerX: number, centerY: number) => {
    const geom = nodeGeometry(item, blockMap);
    let x = snap(centerX - geom.w / 2);
    let y = snap(centerY - geom.h / 2);
    // Spiral outward until the new part does not sit on top of an existing one.
    const overlaps = (px: number, py: number) =>
      canvas.nodes.some((n) => {
        const g = nodeGeometry(n, blockMap);
        return px < n.x + g.w && px + geom.w > n.x && py < n.y + g.h && py + geom.h > n.y;
      });
    if (overlaps(x, y)) {
      let found = false;
      for (let ring = 1; ring <= 24 && !found; ring++) {
        for (let dx = -ring; dx <= ring && !found; dx++) {
          for (let dy = -ring; dy <= ring && !found; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
            const nx = x + dx * GRID;
            const ny = y + dy * GRID;
            if (!overlaps(nx, ny)) {
              x = nx;
              y = ny;
              found = true;
            }
          }
        }
      }
    }
    const node: CircuitNode = { id: uid(), kind: item.kind, x, y };
    if (item.kind === "block") node.blockId = item.blockId;
    if (item.kind === "input") {
      node.label = nextLabel(canvas, "input");
      node.on = false;
    }
    if (isBusInput(item.kind)) {
      node.bits = Array(busWidth(item.kind)).fill(false);
    }
    if (item.kind === "output") node.label = nextLabel(canvas, "output");
    changeCanvas({ ...canvas, nodes: [...canvas.nodes, node] }, true);
    setSelection(new Set([node.id]));
  };

  const pickItem = (item: PaletteItem) => {
    if (!view) return;
    const { width, height } = areaSize();
    placeNode(item, (width / 2 - view.x) / view.k, (height / 2 - view.y) / view.k);
  };

  const dropItem = (item: PaletteItem, clientX: number, clientY: number) => {
    setDrag(null);
    const rect = areaRef.current?.getBoundingClientRect();
    if (!view || !rect) return;
    const inside =
      clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    if (!inside) return;
    placeNode(item, (clientX - rect.left - view.x) / view.k, (clientY - rect.top - view.y) / view.k);
  };

  const selectedNodes = canvas.nodes.filter((n) => selection.has(n.id));
  const selectedCount =
    selectedNodes.length + canvas.wires.filter((w) => selection.has(w.id)).length;
  const single = selectedCount === 1 && selectedNodes.length === 1 ? selectedNodes[0] : null;
  const labelNode = single && (single.kind === "input" || single.kind === "output") ? single : null;

  const deleteSelection = () => {
    if (selectedCount === 0) return;
    changeCanvas(removeFromCircuit(canvas, selection), true);
    setSelection(new Set());
  };

  const describeSelection = (): string => {
    if (!single) return `${selectedCount} selected`;
    if (single.kind !== "block") return PART_INFO[single.kind].name;
    return (single.blockId && blockMap.get(single.blockId)?.name) || "Missing block";
  };

  const saveBlock = (name: string, color: string) => {
    const next = editingBlockId ? (stash ?? EMPTY_CIRCUIT) : EMPTY_CIRCUIT;
    dispatch({ type: "saveBlock", id: uid("b"), name, color });
    setSaveOpen(false);
    setSelection(new Set());
    fitTo(next);
    if (editingBlockId) {
      toast.success(`${name} updated`);
    } else {
      toast.success(`${name} saved to your blocks`, {
        description: "Drag it onto the canvas to use it in your next circuit.",
      });
    }
  };

  const editBlock = (id: string) => {
    const block = blockMap.get(id);
    if (!block) return;
    dispatch({ type: "editBlock", id });
    setSelection(new Set());
    fitTo(block.circuit);
  };

  const cancelEdit = () => {
    dispatch({ type: "cancelEdit" });
    setSelection(new Set());
    fitTo(stash ?? EMPTY_CIRCUIT);
  };

  const deleteBlock = (id: string) => {
    const block = blockMap.get(id);
    if (!block) return;
    if (id === editingBlockId) {
      toast.error(`${block.name} is open for editing`, {
        description: "Save or cancel your changes before deleting it.",
      });
      return;
    }
    const users = blocks.filter((b) => b.id !== id && circuitUsesBlock(b.circuit, id)).map((b) => b.name);
    const onCanvas = circuitUsesBlock(canvas, id) || (stash !== null && circuitUsesBlock(stash, id));
    if (users.length > 0 || onCanvas) {
      const where = [...users, ...(onCanvas ? ["your canvas"] : [])].join(", ");
      toast.error(`${block.name} is still in use`, {
        description: `Remove it from ${where} first.`,
      });
      return;
    }
    const index = blocks.indexOf(block);
    dispatch({ type: "deleteBlock", id });
    toast(`${block.name} deleted`, {
      action: { label: "Undo", onClick: () => dispatch({ type: "restoreBlock", block, index }) },
    });
  };

  const lockedBlockIds = useMemo(() => {
    const locked = new Set<string>();
    if (!editingBlockId) return locked;
    locked.add(editingBlockId);
    for (const b of blocks) {
      if (blockDependsOn(b, editingBlockId, blockMap)) locked.add(b.id);
    }
    return locked;
  }, [blocks, blockMap, editingBlockId]);

  const takenNames = useMemo(
    () => new Set(blocks.filter((b) => b.id !== editingBlockId).map((b) => b.name.toLowerCase())),
    [blocks, editingBlockId],
  );

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (saveOpen || helpOpen || saveProjectOpen || openProjectOpen) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (key === "delete" || key === "backspace") {
      if (selectedCount > 0) e.preventDefault();
      deleteSelection();
    } else if (mod && key === "z") {
      e.preventDefault();
      dispatch({ type: e.shiftKey ? "redo" : "undo" });
    } else if (mod && key === "y") {
      e.preventDefault();
      dispatch({ type: "redo" });
    } else if (mod && key === "s") {
      e.preventDefault();
      if (canvas.nodes.length > 0) setSaveOpen(true);
    } else if (mod && key === "a") {
      e.preventDefault();
      setSelection(new Set(canvas.nodes.map((n) => n.id)));
    } else if (key === "escape") {
      setSelection(new Set());
    }
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const isEmpty = canvas.nodes.length === 0;

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card/60 px-2 sm:px-3">
        {/* Plain img so the logo respects the GitHub Pages base path. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetPath("/icons/icon-192.png")}
          alt=""
          width={28}
          height={28}
          className="size-7 rounded-md"
        />
        <div className="min-w-0">
          <h1 className="truncate font-semibold tracking-tight max-sm:sr-only">SimLogic</h1>
          <p className="truncate text-[0.7rem] text-muted-foreground max-sm:max-w-28">
            {editingBlock ? `Editing ${editingBlock.name}` : session.projectName}
          </p>
        </div>
        {editingBlock && (
          <span className="hidden min-w-0 items-center gap-1.5 rounded-full border bg-muted/60 py-0.5 pr-2.5 pl-2 text-xs sm:flex">
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: editingBlock.color }}
            />
            <span className="truncate">
              Editing <strong className="font-semibold">{editingBlock.name}</strong>
            </span>
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
          <IconButton
            label="Undo"
            onClick={() => dispatch({ type: "undo" })}
            disabled={state.past.length === 0}
          >
            <Undo2 />
          </IconButton>
          <IconButton
            label="Redo"
            onClick={() => dispatch({ type: "redo" })}
            disabled={state.future.length === 0}
          >
            <Redo2 />
          </IconButton>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" aria-label="Menu" />}
            >
              <Menu />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={startNewProject}>
                <Plus />
                New project
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  if (session.savedToLibrary && session.projectName.trim()) {
                    persistProject(session.projectName, false);
                    return;
                  }
                  setSaveProjectMode("save");
                  setSaveProjectOpen(true);
                }}
              >
                <Save />
                Save project
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setSaveProjectMode("save-as");
                  setSaveProjectOpen(true);
                }}
              >
                <Save />
                Save project as…
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  refreshProjectList();
                  setOpenProjectOpen(true);
                }}
              >
                <FolderOpen />
                Open project…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={exportProject}>
                <FileDown />
                Download project file
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => filePicker.open()}>
                <FileUp />
                Open project file…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={isEmpty}
                onClick={() => {
                  changeCanvas(EMPTY_CIRCUIT, true);
                  setSelection(new Set());
                }}
              >
                <Eraser />
                Clear canvas
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setHelpOpen(true)}>
                <CircleHelp />
                How it works
              </DropdownMenuItem>
              {canInstall && (
                <DropdownMenuItem onClick={() => void install()}>
                  <Download />
                  Install app
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {filePicker.input}

          {editingBlock && (
            <Button variant="ghost" onClick={cancelEdit}>
              Cancel
            </Button>
          )}
          <Button onClick={() => setSaveOpen(true)} disabled={isEmpty} className="ml-1">
            <Save />
            {editingBlock ? (
              "Save changes"
            ) : (
              <>
                <span className="sm:hidden">Save</span>
                <span className="max-sm:hidden">Save as block</span>
              </>
            )}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <Palette
          blocks={blocks}
          blockMap={blockMap}
          lockedBlockIds={lockedBlockIds}
          editingBlockId={editingBlockId}
          onPick={pickItem}
          onDragMove={(item, x, y) => setDrag({ item, x, y })}
          onDrop={dropItem}
          onDragCancel={() => setDrag(null)}
          onEditBlock={editBlock}
          onDeleteBlock={deleteBlock}
        />

        <main ref={areaRef} className="relative min-h-0 min-w-0 flex-1 bg-[#0a0e15]">
          {view && (
            <Canvas
              circuit={canvas}
              blocks={blockMap}
              snapshot={snapshot}
              view={view}
              onViewChange={changeView}
              selection={selection}
              onSelectionChange={setSelection}
              onChange={changeCanvas}
              onCheckpoint={() => dispatch({ type: "checkpoint" })}
              inspectMode={inspectMode}
            />
          )}

          {isEmpty && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-xs text-center">
                <p className="font-medium">
                  {editingBlock ? `${editingBlock.name} is empty` : "Your canvas is empty"}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  Drag a part in from the list, or tap one, to start a circuit. Then drag from pin
                  to pin to wire them together.
                </p>
              </div>
            </div>
          )}

          {selectedCount > 0 && (
            <div className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border bg-popover/95 p-1 pl-3 shadow-lg">
              {labelNode ? (
                <>
                  <label htmlFor="pin-name" className="text-xs whitespace-nowrap text-muted-foreground">
                    {labelNode.kind === "input" ? "Input" : "Output"} name
                  </label>
                  <Input
                    id="pin-name"
                    className="h-7 w-24 font-mono"
                    value={labelNode.label ?? ""}
                    maxLength={MAX_LABEL}
                    autoComplete="off"
                    onFocus={() => {
                      labelEditRecorded.current = false;
                    }}
                    onChange={(e) => {
                      const label = e.target.value;
                      const id = labelNode.id;
                      // One undo step per editing session rather than per keystroke.
                      const record = !labelEditRecorded.current;
                      labelEditRecorded.current = true;
                      changeCanvas(
                        { ...canvas, nodes: canvas.nodes.map((n) => (n.id === id ? { ...n, label } : n)) },
                        record,
                      );
                    }}
                  />
                </>
              ) : (
                <span className="text-sm whitespace-nowrap text-muted-foreground">
                  {describeSelection()}
                </span>
              )}
              <Button variant="destructive" size="sm" onClick={deleteSelection}>
                <Trash2 />
                Delete
              </Button>
            </div>
          )}

          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col items-start gap-2">
            {snapshot.oscillating && (
              <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200">
                This circuit loops back on itself and keeps flipping
              </span>
            )}
            <p className="text-xs text-muted-foreground/80 max-md:hidden">
              Drag to move · Scroll to zoom · Wire pin to pin (click empty space to add a turn,
              Esc to cancel) · Shift-drag to select
            </p>
          </div>

          <div className="absolute right-3 bottom-3 flex flex-col items-end gap-2">
            {inspectMode && (
              <div className="rounded-xl border bg-popover/95 px-3 py-2 text-xs shadow-lg">
                <div className="font-medium text-foreground">Inspect</div>
                <div className="mt-0.5 text-muted-foreground">
                  {transistorCount === 1
                    ? "1 transistor"
                    : `${transistorCount} transistors`}
                  {" · blocks expanded · drag to pan · scroll to zoom"}
                </div>
              </div>
            )}
            <div className="flex items-center gap-0.5 rounded-xl border bg-popover/95 p-0.5 shadow-lg">
              <IconButton
                label={
                  inspectMode
                    ? "Turn off inspect mode"
                    : "Inspect: expand blocks into transistors"
                }
                onClick={() => {
                  setInspectMode((on) => {
                    if (on) {
                      // Leave inspect: restore a normal zoom and refit the editable canvas.
                      const { width, height } = areaSize();
                      setView(fitView(canvas, blockMap, width, height));
                      return false;
                    }
                    const flat = flattenCircuit(canvas, blockMap).circuit;
                    const { width, height } = areaSize();
                    setView(fitView(flat, blockMap, width, height));
                    return true;
                  });
                }}
              >
                <Microscope className={inspectMode ? "text-sky-400" : undefined} />
              </IconButton>
              <IconButton label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
                <ZoomOut />
              </IconButton>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      className="w-13 px-0 font-mono text-xs tabular-nums"
                      aria-label="Reset zoom to 100%"
                      onClick={() => zoomBy(1 / (view?.k ?? 1))}
                    />
                  }
                >
                  {Math.round((view?.k ?? 1) * 100)}%
                </TooltipTrigger>
                <TooltipContent>Reset zoom</TooltipContent>
              </Tooltip>
              <IconButton label="Zoom in" onClick={() => zoomBy(1.25)}>
                <ZoomIn />
              </IconButton>
              <IconButton label="Fit circuit on screen" onClick={() => fitTo(canvas)}>
                <Maximize />
              </IconButton>
            </div>
          </div>
        </main>
      </div>

      {drag && (
        <DragGhost item={drag.item} x={drag.x} y={drag.y} zoom={view?.k ?? 1} blocks={blockMap} />
      )}

      <SaveBlockDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        mode={editingBlock ? "update" : "create"}
        initialName={editingBlock?.name ?? ""}
        initialColor={editingBlock?.color ?? BLOCK_COLORS[blocks.length % BLOCK_COLORS.length]}
        inputCount={canvas.nodes.filter((n) => n.kind === "input").length}
        outputCount={canvas.nodes.filter((n) => n.kind === "output").length}
        takenNames={takenNames}
        onSave={saveBlock}
      />
      <SaveProjectDialog
        open={saveProjectOpen}
        onOpenChange={setSaveProjectOpen}
        initialName={session.projectName}
        mode={saveProjectMode}
        onSave={(name) => persistProject(name, saveProjectMode === "save-as")}
      />
      <OpenProjectDialog
        open={openProjectOpen}
        onOpenChange={setOpenProjectOpen}
        projects={projectList}
        currentId={session.projectId}
        onOpen={openLibraryProject}
        onDelete={deleteLibraryProject}
      />
      <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}
