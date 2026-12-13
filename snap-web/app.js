const SNAP_URL = "https://www.snapchat.com/web/";
const STORAGE_KEY = "snap-web-prefs-v2";
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const openButtons = [...document.querySelectorAll("[data-open-snap]")];
const autoOpen = document.getElementById("auto-open");
const autoOpenPhone = document.getElementById("auto-open-phone");
const phoneWindow = document.getElementById("phone-window");
const desktopReady = document.getElementById("desktop-ready");
const installBtn = document.getElementById("install-btn");
const installBtnPhone = document.getElementById("install-btn-phone");
const installHint = document.getElementById("install-hint");
const statusEl = document.getElementById("status");
const coach = document.getElementById("coach");
const coachOpen = document.getElementById("coach-open");
const installButtons = [installBtn, installBtnPhone].filter(Boolean);

let deferredInstall = null;

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function savePrefs(next) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadPrefs(), ...next }));
}

function isPhone() {
  const ua = navigator.userAgent || "";
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  const mobileUa = /Android|iPhone|iPod|iPad|Mobile/i.test(ua);
  return mobileUa || (coarse && narrow);
}

function looksLikeDesktopUa() {
  // Chrome "Desktop site" swaps the UA to a desktop Chrome string.
  const ua = navigator.userAgent || "";
  if (/Mobile|Android.*Mobile|iPhone|iPod/i.test(ua)) return false;
  return /Windows NT|Macintosh|X11|CrOS/.test(ua) || /Chrome\/\d+/.test(ua);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
}

function syncPrefsToUi() {
  const prefs = loadPrefs();
  const auto = Boolean(prefs.autoOpen);
  if (autoOpen) autoOpen.checked = auto;
  if (autoOpenPhone) autoOpenPhone.checked = auto;
  if (phoneWindow) phoneWindow.checked = prefs.phoneWindow !== false;
  if (desktopReady) desktopReady.checked = Boolean(prefs.desktopReady);
}

function persistAll() {
  savePrefs({
    autoOpen: Boolean(autoOpen?.checked || autoOpenPhone?.checked),
    phoneWindow: phoneWindow ? phoneWindow.checked : true,
    desktopReady: Boolean(desktopReady?.checked),
  });
  if (autoOpen && autoOpenPhone) {
    autoOpen.checked = Boolean(autoOpenPhone.checked || autoOpen.checked);
    autoOpenPhone.checked = autoOpen.checked;
  }
}

function openSnapchat({ force = false } = {}) {
  const prefs = loadPrefs();
  const onPhone = isPhone();

  // On phones, Snapchat redirects mobile UAs to a "use a computer" landing page.
  // Desktop site is required. Show the coach unless the user marked it done
  // or this browser already looks like a desktop UA.
  if (onPhone && !force && !prefs.desktopReady && !looksLikeDesktopUa()) {
    if (coach && typeof coach.showModal === "function") {
      coach.showModal();
      setStatus("Turn on Desktop site, then come back.");
      return;
    }
  }

  setStatus("Opening Snapchat Web…");

  if (!onPhone && (prefs.phoneWindow ?? true)) {
    const width = 390;
    const height = 844;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const features = [
      "popup=yes",
      `width=${width}`,
      `height=${height}`,
      `left=${left}`,
      `top=${top}`,
    ].join(",");
    const popup = window.open(SNAP_URL, "snapchat-web-phone", features);
    if (!popup) {
      setStatus("Popup blocked — opening in this tab instead.");
      window.location.assign(SNAP_URL);
      return;
    }
    setStatus("Opened in a phone-sized window. Sign in there — it will remember you.");
    return;
  }

  // Same-tab open so Chrome/Safari menus stay available for Desktop site.
  window.location.assign(SNAP_URL);
}

function setInstallVisible(show) {
  for (const button of installButtons) button.hidden = !show;
}

function setupInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstall = event;
    setInstallVisible(true);
    setStatus("Ready to install on this phone.");
  });

  const promptInstall = async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const result = await deferredInstall.userChoice;
    deferredInstall = null;
    setInstallVisible(false);
    setStatus(
      result.outcome === "accepted"
        ? "Installed. Launch it from your home screen anytime."
        : "Install dismissed. You can still open Snapchat Web.",
    );
  };

  for (const button of installButtons) {
    button.addEventListener("click", promptInstall);
  }

  window.addEventListener("appinstalled", () => {
    deferredInstall = null;
    setInstallVisible(false);
    setStatus("Installed. Keep Desktop site on for snapchat.com.");
  });

  if (!isStandalone() && installHint) {
    installHint.dataset.show = "true";
  }
}

function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

for (const button of openButtons) {
  button.addEventListener("click", () => openSnapchat());
}

autoOpen?.addEventListener("change", () => {
  if (autoOpenPhone) autoOpenPhone.checked = autoOpen.checked;
  persistAll();
});
autoOpenPhone?.addEventListener("change", () => {
  if (autoOpen) autoOpen.checked = autoOpenPhone.checked;
  persistAll();
});
phoneWindow?.addEventListener("change", persistAll);
desktopReady?.addEventListener("change", () => {
  persistAll();
  if (desktopReady.checked) {
    setStatus("Desktop site marked ready. Opening Snapchat Web.");
    openSnapchat({ force: true });
  }
});

if (coach) {
  coach.addEventListener("close", () => {
    if (coach.returnValue === "open") {
      openSnapchat({ force: true });
    }
  });
}
coachOpen?.addEventListener("click", () => {
  // form method=dialog sets returnValue from the button value
});

syncPrefsToUi();
setupInstall();
registerWorker();

if (isPhone()) {
  document.documentElement.dataset.device = "phone";
  setStatus(
    looksLikeDesktopUa()
      ? "This browser already looks like Desktop site. You’re good to open."
      : "On a phone: enable Desktop site once so Snapchat Web loads.",
  );
} else if (isStandalone()) {
  setStatus("Installed app mode");
}

// Expose for debugging; also documents the UA Snapchat accepts.
window.__SNAP_WEB__ = { SNAP_URL, DESKTOP_UA, isPhone, looksLikeDesktopUa };

const prefs = loadPrefs();
if (prefs.autoOpen && (prefs.desktopReady || looksLikeDesktopUa() || !isPhone())) {
  window.setTimeout(() => openSnapchat({ force: true }), 350);
}
