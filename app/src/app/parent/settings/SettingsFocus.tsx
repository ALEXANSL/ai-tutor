"use client";
import { useEffect } from "react";

export function SettingsFocus() {
  useEffect(() => {
    function reveal() {
      const target = document.getElementById(location.hash.slice(1));
      const group = target?.closest<HTMLDetailsElement>('details[name="settings-group"]');
      if (target && group) {
        group.open = true;
        target.scrollIntoView?.({ block: "center" });
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return null;
}
