"use client";

import dynamic from "next/dynamic";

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

// The workbench reads saved circuits from this device, so it only renders in the browser.
const Workbench = dynamic(() => import("./workbench"), {
  ssr: false,
  loading: () => <LoadingScreen />,
});

export function AppLoader() {
  return <Workbench />;
}
