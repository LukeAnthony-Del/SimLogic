"use client";

import { useCallback, useEffect, useState } from "react";

/** Chromium's install prompt event; not in the standard DOM typings. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Registers the offline service worker and exposes the browser's install prompt
 * where one exists (Chromium). Safari installs through its Share menu instead.
 */
export function usePwa(): { canInstall: boolean; install: () => Promise<void> } {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // In development the worker would serve stale bundles and fight hot reload.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
      navigator.serviceWorker
        .register(`${base}/sw.js`, { scope: `${base}/` })
        .then(() => navigator.serviceWorker.ready)
        .then((registration) => {
          // Files fetched before the worker took control are not in its cache yet.
          const urls = performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => name.startsWith(window.location.origin));
          registration.active?.postMessage({ type: "cache-urls", urls });
        })
        .catch(() => {
          // Offline support is an enhancement; the app runs fine without it.
        });
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    // The event can only be used once.
    setPrompt(null);
  }, [prompt]);

  return { canInstall: prompt !== null, install };
}
