# SimLogic

**Live site:** https://lukeanthony-del.github.io/SimLogic/

SimLogic is an installable (PWA) digital logic simulator. You wire switches and transistors together on an endless grid, watch signals travel live, then save the circuit as a block that appears in your sidebar and can be dropped into the next, bigger circuit.

## Using it

- **Add parts** by dragging them from the sidebar onto the grid, or tapping them.
- **Wire** by dragging from one pin to another. Signals run from a pin on the right of a part to a pin on the left or top of another.
- **Switch inputs** by clicking them. Wires and lamps light up green when they carry a signal.
- **Move around** by dragging empty space; scroll or pinch to zoom.
- **Save as block** turns the whole canvas into one block. Its Inputs become pins on the left, its Outputs pins on the right. Blocks can contain other blocks.
- **Edit or delete a block** from the menu beside it in the sidebar.
- **Save / open project** (menu) keeps the whole workspace — canvas and blocks — in a named library on this device. **Download project file** / **Open project file** move a project between browsers as a `.simlogic.json` file.
- Shift-drag selects several parts, Delete removes the selection, Ctrl/Cmd+Z undoes.

### The parts

| Part | What it does |
| --- | --- |
| Input | A switch you click on and off |
| Output | A lamp that lights when it gets a signal |
| Power | Always on |
| Transistor | Passes In to Out while Gate is on |
| Inverting transistor | Passes In to Out while Gate is off |
| 7-segment | Seven input pins (a–g) light the matching segments (also show on block faces) |
| Bus ×4 / ×8 | Multi-bit switches on one thick bus wire |
| 4→1 / 1→4 | Split or join a 4-bit bus and four single wires |
| 8→4 / 4→8 | Split or join an 8-bit bus and two 4-bit buses |

Several wires into one pin act as OR. That is enough to build anything: Power into an inverting transistor is NOT, two transistors in a row are AND, and so on.

Circuits and blocks are stored in the browser's `localStorage` on your device. There is no account or server.

## Running locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev        # http://localhost:4747
```

Offline support and installation use a service worker, which is only registered in a production build:

```bash
npm run build
npm start          # http://localhost:4747
```

Browsers only allow installing from `localhost` or an HTTPS address.

## Other commands

```bash
npm test           # simulator unit tests (Vitest)
npm run lint       # ESLint
npm run icons      # regenerate every app icon from assets/icon.svg
```

To change the app icon, replace `assets/icon.svg` (or pass another image: `npm run icons -- path/to/image.png`) and run `npm run icons`.

## How it is put together

- `src/lib/circuit.ts`: the circuit data model and the size and pin positions of each part.
- `src/lib/sim.ts`: the simulator. It flattens the canvas, expanding blocks all the way down to transistors, and re-evaluates until signals settle. Circuits that never settle (a NOT gate feeding itself) keep ticking.
- `src/lib/workspace.ts`: undo history, saving and editing blocks, and persistence.
- `src/components/simlogic/`: the canvas, sidebar and dialogs.
- `public/sw.js`, `src/app/manifest.ts`: what makes the app installable and usable offline.

Built with Next.js, TypeScript, Tailwind CSS and shadcn/ui.
