import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/Landing";
import { uk } from "@/i18n/uk";
import { getSessionContext } from "@/server/auth/session";

// D-187: the landing page is the only page search engines may index.
export const metadata: Metadata = {
  title: uk.landing.metaTitle,
  description: uk.landing.metaDescription,
  robots: { index: true, follow: true },
  alternates: { canonical: "https://aitutorua.com/" },
  openGraph: {
    title: uk.landing.metaTitle,
    description: uk.landing.metaDescription,
    url: "https://aitutorua.com/",
    siteName: "AI-TUTOR",
    locale: "uk_UA",
    type: "website",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512 }],
  },
};

/**
 * Signed-in people go straight to their part of the app (US-1.2 KP-1);
 * everyone else sees the public landing page with «Увійти» in the top-right (D-187).
 */
export default async function Home() {
  const ctx = await getSessionContext();
  if (ctx.kind === "user") redirect(ctx.role === "parent" || ctx.parentMode === "active" ? "/parent" : "/today");
  if (ctx.kind === "forbidden") redirect("/no-access");
  if (ctx.kind === "unregistered") redirect("/login");
  return <Landing />;
}
