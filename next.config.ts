import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

import { deploymentOptions, securityHeaders, type SecurityOptions } from "./src/lib/security-headers";

/**
 * The game is a static page served from Vercel's CDN; only src/app/api/ runs on the server (accounts and
 * saved games). withSerwist keeps esbuild, which builds the service worker, out of the server bundle.
 */

/** What the game needs on top of the base policy. */
const SITE_SECURITY: SecurityOptions = {
  extra: {
    // Pictures of the monuments and of the façades, and the national orthophoto the workers download.
    "img-src": ["https://upload.wikimedia.org", "https://thumb.wikimedia.org", "https://ovc.catastro.meh.es"],
    "connect-src": ["https://www.ign.es", "https://api.open-meteo.com", "blob:"],
    "worker-src": ["blob:"],
  },
};

const baseConfig = (phase: string): NextConfig => ({
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    const options = { ...SITE_SECURITY, ...deploymentOptions(), dev: phase === PHASE_DEVELOPMENT_SERVER };
    return [
      { source: "/(.*)", headers: securityHeaders(options) },
      // The world only changes when the pipeline runs again: browsers may keep it for a day and use it
      // while they check for a new one.
      {
        source: "/world/(.*)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }],
      },
    ];
  },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
});

/** Next.js calls this with the phase it runs in (`next dev`, `next build`, `next start`…). */
const nextConfig = (phase: string): NextConfig => withSerwist(baseConfig(phase));

export default nextConfig;
