import type { Metadata, Viewport } from "next";
import { Inter, Nunito, Unbounded } from "next/font/google";
import { uk } from "@/i18n/uk";
import { AudioNavigationBoundary } from "@/components/shared/AudioNavigationBoundary";
import { NewVersion } from "@/components/shared/NewVersion";
import "./globals.css";

const nunito = Nunito({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-nunito",
  display: "swap",
});
// Brand book v1 (docs/brand/brand-book.md): display face for child headings and the AI-TUTOR wordmark.
const unbounded = Unbounded({
  subsets: ["latin", "cyrillic"],
  weight: ["600", "700", "800"],
  variable: "--font-unbounded",
  display: "swap",
});
const inter = Inter({
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: uk.app.name,
  description: uk.app.description,
  applicationName: uk.app.name,
  appleWebApp: { capable: true, title: uk.app.shortName, statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF6EF" },
    { media: "(prefers-color-scheme: dark)", color: "#15141C" },
  ],
};

/** Applies the saved manual theme before paint (no flash). "system" = follow the device. */
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="uk" suppressHydrationWarning className={`${nunito.variable} ${inter.variable} ${unbounded.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased"><AudioNavigationBoundary /><NewVersion loaded={process.env.VERCEL_DEPLOYMENT_ID ?? null} />{children}</body>
    </html>
  );
}
