import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

import { deploymentOptions, securityHeaders, type SecurityOptions } from "./src/lib/security-headers";

/**
 * The game is a static page served from Vercel's CDN; only src/app/api/ runs on the server (accounts and
 * saved games). withSerwist keeps esbuild, which builds the service worker, out of the server bundle.
 */

/** Where the pictures of the monuments and of the façades come from. */
const PICTURES = [
  "https://upload.wikimedia.org",
  "https://thumb.wikimedia.org",
  "https://ovc.catastro.meh.es",
];

/** What the game needs on top of the base policy. */
const SITE_SECURITY: SecurityOptions = {
  extra: {
    "img-src": PICTURES,
    // The workers download the national orthophoto. The service worker downloads the pictures too, and what it
    // asks for counts as a connection, not as an image.
    "connect-src": ["https://www.ign.es", "https://api.open-meteo.com", ...PICTURES, "blob:"],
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
        source: "/:folder(world|materials|people)/:file*",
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
