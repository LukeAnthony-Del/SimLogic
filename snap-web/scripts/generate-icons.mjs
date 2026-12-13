import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(root, "assets-logo-source.png");
const yellow = { r: 255, g: 252, b: 0, alpha: 1 };

async function extractMark() {
  const meta = await sharp(source).metadata();
  const w = meta.width ?? 3840;
  const h = meta.height ?? 2160;
  // Source is a wide black canvas with a yellow squircle centered.
  // Crop a square around the center mark, then trim black bars.
  const side = Math.min(w, h);
  const left = Math.max(0, Math.round((w - side) / 2));
  const top = Math.max(0, Math.round((h - side) / 2));
  return sharp(source)
    .extract({ left, top, width: side, height: side })
    .trim({ background: "#000000", threshold: 12 })
    .resize(1024, 1024, { fit: "contain", background: yellow })
    .flatten({ background: yellow })
    .png()
    .toBuffer();
}

async function writeIcon(file, size, mark, scale = 1) {
  const inner = Math.round(size * scale);
  const art = await sharp(mark)
    .resize(inner, inner, { fit: "cover" })
    .png()
    .toBuffer();
  const out = path.join(root, file);
  await mkdir(path.dirname(out), { recursive: true });
  await sharp({
    create: { width: size, height: size, channels: 4, background: yellow },
  })
    .composite([{ input: art, gravity: "center" }])
    .png()
    .toFile(out);
  console.log(`wrote ${file}`);
}

const mark = await extractMark();
await mkdir(path.join(root, "icons"), { recursive: true });
await sharp(mark).png().toFile(path.join(root, "icons/logo.png"));
await writeIcon("icons/icon-192.png", 192, mark);
await writeIcon("icons/icon-512.png", 512, mark);
await writeIcon("icons/icon-maskable-512.png", 512, mark, 0.8);
await writeIcon("icons/apple-touch-icon.png", 180, mark, 0.9);
await writeIcon("favicon.png", 32, mark);
