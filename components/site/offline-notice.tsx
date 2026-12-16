"use client";

import { useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

/** Says so as soon as the device loses its connection, before someone sends a long form. */
export function OfflineNotice({ text }: { text: string }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  // The live region is always there, or screen readers miss the change.
  return (
    <div role="status" className="sticky top-0 z-30">
      {online ? null : <p className="border-b border-caution bg-sunken px-5 py-3 text-sm font-medium md:px-8">{text}</p>}
    </div>
  );
}
