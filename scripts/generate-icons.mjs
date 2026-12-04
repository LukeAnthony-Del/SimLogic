// Renders every app icon from one source image.
// Usage: npm run icons [-- path/to/source.(svg|png)]
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(root, process.argv[2] ?? "assets/icon.svg");
const white = { r: 255, g: 255, b: 255, alpha: 1 };

// `scale` shrinks the artwork inside the tile so launchers that crop to a
// circle or squircle (maskable icons, iOS) never cut into the drawing.
async function render(file, size, scale = 1) {
  const inner = Math.round(size * scale);
  const art = await sharp(source, { density: 300 })
    .resize(inner, inner, { fit: "contain", background: white })
    .flatten({ background: white })
    .png()
    .toBuffer();
  const out = path.join(root, file);
  await mkdir(path.dirname(out), { recursive: true });
  await sharp({
    create: { width: size, height: size, channels: 4, background: white },
  })
    .composite([{ input: art, gravity: "center" }])
    .png()
    .toFile(out);
  console.log(`wrote ${file}`);
}

await render("public/icons/icon-192.png", 192);
await render("public/icons/icon-512.png", 512);
await render("public/icons/icon-maskable-512.png", 512, 0.72);
await render("public/icons/apple-touch-icon.png", 180, 0.86);
await render("src/app/icon.png", 96);
