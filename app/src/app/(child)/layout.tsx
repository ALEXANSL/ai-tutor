import { ParentModeAutoExit } from "@/components/child/ParentModeAutoExit";
import { parentModeAutoExit } from "@/server/auth/parent-mode-policy";
import { ParentModeButton } from "@/components/child/ParentModeButton";
import { HomeNavigationProvider } from "@/components/shared/HomeNavigation";
import { HomeLink } from "@/components/shared/HomeLink";
import { BrandMark } from "@/components/brand/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getSessionContext } from "@/server/auth/session";
import { forFamily } from "@/server/db/family-scope";
import { loadParentSettings } from "@/server/persona/service";

/** Child interface shell (Nunito, warm palette). Each page checks the role itself. */
export default async function ChildLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionContext();
  const isChild = ctx.kind === "user" && ctx.role === "child";
  // BUG-004 (a): whether a PIN is set — never the hash itself — so "Режим
  // тата" can explain right away instead of after a guessed PIN attempt.
  const pinSet = isChild && ctx.kind === "user" ? !!(await loadParentSettings(forFamily(ctx.familyId))).pin_hash : false;
  return (
    <HomeNavigationProvider><div className="child-scale min-h-screen bg-bg font-child text-text">
      <div data-child-theme className="fixed top-3.5 right-3.5 z-50">
        <ThemeToggle />
      </div>
      {/* Audit finding 9: the same logo as the parent cabinet, so both read as one product. */}
      <div data-child-home className="child-home-bar"><HomeLink /><span className="ml-auto hidden min-[700px]:block"><BrandMark compact /></span></div>
      {children}
      {isChild && <ParentModeButton pinSet={pinSet} />}
      <ParentModeAutoExit active={parentModeAutoExit() && isChild && ctx.parentMode !== "none"} />
    </div></HomeNavigationProvider>
  );
}
