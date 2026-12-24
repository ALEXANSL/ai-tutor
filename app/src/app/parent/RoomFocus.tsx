"use client";

import { useEffect } from "react";

/** Next can restore scroll without restoring keyboard focus. */
export function RoomFocus() {
  useEffect(() => {
    function restore() {
      const id = window.location.hash.slice(1);
      if (!/^room-[a-f0-9-]{36}$/i.test(id)) return;
      const room = document.getElementById(id);
      if (room instanceof HTMLAnchorElement) room.focus({ preventScroll: true });
    }
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, []);
  return null;
}
