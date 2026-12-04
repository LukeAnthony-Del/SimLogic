import { EMPTY_CIRCUIT, starterCircuit, uid, type BlockDef, type Circuit } from "./circuit";
import type { Workspace } from "./workspace";

export const PROJECT_FILE_VERSION = 1 as const;

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: string;
}

/** A named snapshot of the whole workspace (canvas + saved blocks). */
export interface ProjectDocument {
  version: typeof PROJECT_FILE_VERSION;
  id: string;
  name: string;
  updatedAt: string;
  blocks: BlockDef[];
  canvas: Circuit;
}

export interface SessionMeta {
  projectId: string | null;
  projectName: string;
  /** True after the user has saved this project into the library at least once. */
  savedToLibrary: boolean;
}

const INDEX_KEY = "simlogic.projects.index.v1";
const DOC_KEY = (id: string) => `simlogic.project.v1.${id}`;
const SESSION_KEY = "simlogic.session.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSession(): SessionMeta {
  const data = readJson<SessionMeta>(SESSION_KEY);
  if (
    data &&
    typeof data.projectName === "string" &&
    (data.projectId === null || typeof data.projectId === "string")
  ) {
    return {
      projectId: data.projectId,
      projectName: data.projectName || "Untitled",
      savedToLibrary: !!data.savedToLibrary,
    };
  }
  return { projectId: null, projectName: "Untitled", savedToLibrary: false };
}

export function saveSession(session: SessionMeta): boolean {
  return writeJson(SESSION_KEY, session);
}

export function listProjects(): ProjectMeta[] {
  const index = readJson<ProjectMeta[]>(INDEX_KEY);
  if (!Array.isArray(index)) return [];
  return index
    .filter(
      (p) =>
        p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        typeof p.updatedAt === "string",
    )
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

function writeIndex(projects: ProjectMeta[]): boolean {
  return writeJson(INDEX_KEY, projects);
}

export function loadProjectDocument(id: string): ProjectDocument | null {
  const doc = readJson<ProjectDocument>(DOC_KEY(id));
  if (!doc || doc.version !== PROJECT_FILE_VERSION) return null;
  if (typeof doc.id !== "string" || typeof doc.name !== "string") return null;
  if (!Array.isArray(doc.blocks) || !doc.canvas) return null;
  return doc;
}

export function workspaceFromProject(doc: ProjectDocument): Workspace {
  return {
    blocks: doc.blocks,
    canvas: doc.canvas,
    editingBlockId: null,
    stash: null,
  };
}

export function projectFromWorkspace(
  workspace: Workspace,
  meta: { id: string; name: string },
): ProjectDocument {
  return {
    version: PROJECT_FILE_VERSION,
    id: meta.id,
    name: meta.name.trim() || "Untitled",
    updatedAt: new Date().toISOString(),
    blocks: workspace.blocks,
    canvas: {
      nodes: workspace.canvas.nodes,
      wires: workspace.canvas.wires,
    },
  };
}

/** Saves (or overwrites) a project in the on-device library. */
export function saveProjectToLibrary(doc: ProjectDocument): boolean {
  if (!writeJson(DOC_KEY(doc.id), doc)) return false;
  const index = listProjects().filter((p) => p.id !== doc.id);
  index.unshift({ id: doc.id, name: doc.name, updatedAt: doc.updatedAt });
  return writeIndex(index);
}

export function deleteProjectFromLibrary(id: string): boolean {
  try {
    window.localStorage.removeItem(DOC_KEY(id));
  } catch {
    return false;
  }
  return writeIndex(listProjects().filter((p) => p.id !== id));
}

export function newBlankWorkspace(withStarter: boolean): Workspace {
  return {
    blocks: [],
    canvas: withStarter ? starterCircuit() : EMPTY_CIRCUIT,
    editingBlockId: null,
    stash: null,
  };
}

export function downloadProjectFile(doc: ProjectDocument): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safe = doc.name.replace(/[^\w\-]+/g, "_").replace(/^_|_$/g, "") || "simlogic-project";
  a.href = url;
  a.download = `${safe}.simlogic.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseProjectFile(text: string): ProjectDocument {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data)) throw new Error("Not a SimLogic project file");
  const version = data.version === undefined ? PROJECT_FILE_VERSION : data.version;
  if (version !== PROJECT_FILE_VERSION) throw new Error("Unsupported project file version");
  if (!Array.isArray(data.blocks) || !isRecord(data.canvas)) {
    throw new Error("Project file is missing circuits");
  }
  if (!Array.isArray(data.canvas.nodes) || !Array.isArray(data.canvas.wires)) {
    throw new Error("Project canvas is invalid");
  }
  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : "Imported";
  const id = typeof data.id === "string" && data.id ? data.id : uid("p");
  const updatedAt = typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString();
  return {
    version: PROJECT_FILE_VERSION,
    id,
    name,
    updatedAt,
    blocks: data.blocks as BlockDef[],
    canvas: data.canvas as unknown as Circuit,
  };
}

export async function readProjectFile(file: File): Promise<ProjectDocument> {
  const text = await file.text();
  return parseProjectFile(text);
}
