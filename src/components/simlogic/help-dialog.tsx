"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PART_INFO } from "@/lib/circuit";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-1.5">
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="grid gap-1.5 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border bg-muted px-1 py-0.5 font-mono text-[0.7rem] text-foreground">
      {children}
    </kbd>
  );
}

export function HelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>How SimLogic works</DialogTitle>
          <DialogDescription>
            Wire switches and transistors into circuits, then pack each circuit into a block you can
            build bigger things from.
          </DialogDescription>
        </DialogHeader>

        <Section title="Building">
          <p>
            Drag a part from the sidebar onto the grid, or tap it to drop it in the middle. Drag from
            one pin toward another to run a wire — release on empty space to place a straight turn,
            then click the next pin to finish (Esc cancels). Click an Input to switch it on or off
            and watch the signal travel.
          </p>
        </Section>

        <Section title="Parts">
          <ul className="grid gap-1">
            {(
              [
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
              ] as const
            ).map((kind) => (
              <li key={kind}>
                <span className="font-medium text-foreground">{PART_INFO[kind].name}.</span>{" "}
                {PART_INFO[kind].hint}
              </li>
            ))}
          </ul>
          <p>
            Signals run one way, from a pin on the right of a part to a pin on the left or top of
            another. Several wires into the same pin act as OR: the pin is on if any of them is.
          </p>
        </Section>

        <Section title="Blocks">
          <p>
            Press Save as block and the whole canvas becomes one block in your sidebar. Its Inputs
            become pins on the left and its Outputs pins on the right, so name them before you save.
            Blocks can contain other blocks, as deep as you like.
          </p>
        </Section>

        <Section title="Getting around">
          <p>
            Drag empty space to move, scroll or pinch to zoom. Hold <Key>Shift</Key> and drag to
            select several parts, <Key>Delete</Key> removes the selection, and <Key>Ctrl</Key>/
            <Key>⌘</Key> <Key>Z</Key> undoes.             The microscope button opens inspect mode: every block is expanded into its
            transistors, inputs sit on the left and outputs on the right, and you can drag to
            pan and scroll to zoom all the way in.
          </p>
        </Section>

        <Section title="Projects">
          <p>
            Use Save project in the menu to keep the whole workspace (canvas and blocks) in your
            project library on this device. Open project brings one back. Download project file /
            Open project file move a project between browsers as a <code>.simlogic.json</code> file.
          </p>
        </Section>

        <Section title="Installing">
          <p>
            In Chrome or Edge, choose Install app from the menu here or from the address bar. On
            iPhone and iPad, open the Share menu in Safari and choose Add to Home Screen. Once
            installed, SimLogic opens in its own window and works offline. Your circuits and projects
            are stored on this device.
          </p>
        </Section>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
