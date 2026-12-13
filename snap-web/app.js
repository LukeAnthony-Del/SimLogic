const SNAP_URL = "https://www.snapchat.com/web/";

// Clockwise, each corner twice: TL → TR → BR → BL
const PATTERN = ["tl", "tl", "tr", "tr", "br", "br", "bl", "bl"];

let step = 0;
let unlocking = false;

function reset() {
  step = 0;
}

function openSnapchat() {
  if (unlocking) return;
  unlocking = true;
  window.location.replace(SNAP_URL);
}

function onCorner(corner) {
  if (unlocking) return;
  if (corner !== PATTERN[step]) {
    reset();
    return;
  }
  step += 1;
  if (step >= PATTERN.length) {
    openSnapchat();
  }
}

for (const button of document.querySelectorAll("[data-corner]")) {
  button.addEventListener(
    "pointerdown",
    (event) => {
      event.preventDefault();
      onCorner(button.dataset.corner);
    },
    { passive: false },
  );
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
