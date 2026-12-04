"use client";

import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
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
import { BLOCK_COLORS } from "@/lib/circuit";
import { cn } from "@/lib/utils";

export const MAX_BLOCK_NAME = 16;

interface SaveBlockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "update";
  initialName: string;
  initialColor: string;
  inputCount: number;
  outputCount: number;
  /** Lower-cased names of the other blocks. */
  takenNames: ReadonlySet<string>;
  onSave: (name: string, color: string) => void;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function SaveBlockForm({
  mode,
  initialName,
  initialColor,
  inputCount,
  outputCount,
  takenNames,
  onSave,
}: Omit<SaveBlockDialogProps, "open" | "onOpenChange">) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);

  const trimmed = name.trim();
  const taken = takenNames.has(trimmed.toLowerCase());
  const noOutputs = outputCount === 0;
  const canSave = trimmed.length > 0 && !taken && !noOutputs;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave(trimmed, color);
      }}
    >
      <DialogHeader>
        <DialogTitle>{mode === "create" ? "Save as block" : "Save changes"}</DialogTitle>
        <DialogDescription>
          {mode === "create"
            ? "The circuit on the canvas becomes one reusable block in your sidebar, and you get a fresh canvas."
            : "Every circuit that uses this block picks up the new version."}
        </DialogDescription>
      </DialogHeader>

      {noOutputs ? (
        <p className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>
            This circuit has no Output yet. Add at least one so the block has a pin other parts can
            read from.
          </span>
        </p>
      ) : (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
          The block will have {plural(inputCount, "input pin")} and{" "}
          {plural(outputCount, "output pin")}, named after your Inputs and Outputs.
        </p>
      )}

      <div className="grid gap-2">
        <Label htmlFor="block-name">Name</Label>
        <Input
          id="block-name"
          value={name}
          maxLength={MAX_BLOCK_NAME}
          placeholder="NAND"
          autoFocus
          autoComplete="off"
          aria-invalid={taken}
          aria-describedby={taken ? "block-name-error" : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        {taken && (
          <p id="block-name-error" className="text-sm text-destructive">
            You already have a block called {trimmed}. Pick another name.
          </p>
        )}
      </div>

      <div className="grid gap-2">
        <Label id="block-color-label">Colour</Label>
        <div role="radiogroup" aria-labelledby="block-color-label" className="flex flex-wrap gap-2">
          {BLOCK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={c === color}
              aria-label={`Colour ${c}`}
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              className={cn(
                "flex size-8 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/60",
                c === color && "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
              )}
            >
              {c === color && <Check className="size-4 text-white" />}
            </button>
          ))}
        </div>
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={!canSave}>
          {mode === "create" ? "Save block" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SaveBlockDialog({ open, onOpenChange, ...form }: SaveBlockDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <SaveBlockForm {...form} />
      </DialogContent>
    </Dialog>
  );
}
