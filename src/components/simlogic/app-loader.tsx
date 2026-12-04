"use client";

import { useEffect, useState } from "react";
import Workbench from "./workbench";

function LoadingScreen() {
  return (
    <div className="flex h-dvh flex-col" role="status" aria-label="Loading SimLogic">
      <div className="h-12 shrink-0 border-b bg-card/60" />
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <div className="h-14 shrink-0 border-t bg-card/60 md:h-auto md:w-64 md:border-t-0 md:border-r" />
        <div className="flex flex-1 items-center justify-center bg-[#0a0e15]">
          <p className="animate-pulse text-sm text-muted-foreground">Loading your circuits…</p>
        </div>
      </div>
    </div>
  );
}

/**
 * The workbench reads localStorage, so it must wait until the browser has
 * mounted. Rendering a static shell first also keeps the first paint fast.
 */
export function AppLoader() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  return ready ? <Workbench /> : <LoadingScreen />;
}
