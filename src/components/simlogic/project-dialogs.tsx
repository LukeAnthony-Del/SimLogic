"use client";

import { useRef, useState } from "react";
import { FolderOpen, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProjectMeta } from "@/lib/projects";

export const MAX_PROJECT_NAME = 40;

export function SaveProjectDialog({
  open,
  onOpenChange,
  initialName,
  mode,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  mode: "save" | "save-as";
  onSave: (name: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <SaveProjectForm
          key={`${mode}-${initialName}-${open}`}
          initialName={initialName}
          mode={mode}
          onSave={onSave}
        />
      </DialogContent>
    </Dialog>
  );
}

function SaveProjectForm({
  initialName,
  mode,
  onSave,
}: {
  initialName: string;
  mode: "save" | "save-as";
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initialName === "Untitled" ? "" : initialName);
  const trimmed = name.trim();
  const canSave = trimmed.length > 0;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave(trimmed);
      }}
    >
      <DialogHeader>
        <DialogTitle>{mode === "save-as" ? "Save project as" : "Save project"}</DialogTitle>
        <DialogDescription>
          Stores the whole workspace — canvas and your blocks — in this browser so you can open it
          later.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="project-name">Project name</Label>
        <Input
          id="project-name"
          value={name}
          maxLength={MAX_PROJECT_NAME}
          placeholder="Half adder"
          autoFocus
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={!canSave}>
          Save project
        </Button>
      </DialogFooter>
    </form>
  );
}

export function OpenProjectDialog({
  open,
  onOpenChange,
  projects,
  currentId,
  onOpen,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectMeta[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Open project</DialogTitle>
          <DialogDescription>Projects saved on this device.</DialogDescription>
        </DialogHeader>
        {projects.length === 0 ? (
          <p className="rounded-lg bg-muted/60 px-3 py-4 text-sm text-muted-foreground">
            Nothing saved yet. Use <strong className="font-medium text-foreground">Save project</strong>{" "}
            in the menu, or download a file and open it later.
          </p>
        ) : (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {projects.map((project) => {
              const active = project.id === currentId;
              const when = new Date(project.updatedAt);
              const label = Number.isNaN(when.getTime())
                ? ""
                : when.toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  });
              return (
                <li key={project.id} className="flex items-center gap-1 p-1.5">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-muted/70"
                    onClick={() => onOpen(project.id)}
                  >
                    <span className="flex w-full items-center gap-2 truncate text-sm font-medium">
                      <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{project.name}</span>
                      {active && (
                        <span className="ml-auto shrink-0 text-[0.65rem] font-normal tracking-wide text-muted-foreground uppercase">
                          Open
                        </span>
                      )}
                    </span>
                    {label && (
                      <span className="mt-0.5 pl-5.5 text-xs text-muted-foreground">{label}</span>
                    )}
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground"
                    aria-label={`Delete ${project.name}`}
                    onClick={() => onDelete(project.id)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}

export function useProjectFilePicker(onFile: (file: File) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const open = () => inputRef.current?.click();
  const input = (
    <input
      ref={inputRef}
      type="file"
      accept=".json,.simlogic.json,application/json"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onFile(file);
      }}
    />
  );
  return { open, input };
}
