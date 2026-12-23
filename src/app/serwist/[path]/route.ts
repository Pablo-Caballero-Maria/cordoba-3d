/**
 * /serwist/sw.js: the service worker, src/sw/worker.ts bundled by esbuild with the list of files to download at
 * install. Static: `next build` makes it once and the CDN serves it.
 */
import { createSerwistRoute } from "@serwist/turbopack";

import { OFFLINE_FALLBACK } from "@/sw/pages";
import { buildRevision } from "@/sw/revision";

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute({
  swSrc: "src/sw/worker.ts",
  useNativeEsbuild: true,
  additionalPrecacheEntries: [{ url: OFFLINE_FALLBACK, revision: buildRevision() }],
  // The city is kept as it is visited.
  globIgnores: ["**/node_modules/**/*", "public/world/**/*"],
  // A classic script: every browser with service workers can run it.
  esbuildOptions: { format: "iife" },
});
