import "./globals.css";

import type { Metadata, Viewport } from "next";
import { Alegreya, Alegreya_Sans } from "next/font/google";
import type { ReactNode } from "react";

import { Providers } from "@/components/layout/Providers";
import { VercelTelemetry } from "@/components/layout/VercelTelemetry";
import { SITE, siteUrl } from "@/lib/site";
import { THEME_COLORS, THEME_INIT_SCRIPT } from "@/lib/theme";

// Served from this same site by next/font: nothing is asked of Google from the visitor's browser.
const display = Alegreya({ subsets: ["latin"], variable: "--font-alegreya" });
const sans = Alegreya_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-alegreya-sans",
});

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: SITE.title, template: `%s · ${SITE.name}` },
  description: SITE.description,
  applicationName: SITE.name,
  openGraph: {
    type: "website",
    locale: "es_ES",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.description,
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: THEME_COLORS.light,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React hydrates, hence suppressHydrationWarning.
    <html
      lang="es"
      className={`${display.variable} ${sans.variable} dark:scheme-dark`}
      suppressHydrationWarning
    >
      <head>
        {/* Inline and not next/script: it must run before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        className={
          "min-h-dvh bg-bg font-sans text-[17px]/[1.45] text-ink lining-nums antialiased " +
          "[&_:where(:focus-visible)]:outline-2 [&_:where(:focus-visible)]:outline-offset-2 [&_:where(:focus-visible)]:outline-brand"
        }
      >
        <Providers>{children}</Providers>
        <VercelTelemetry />
      </body>
    </html>
  );
}
