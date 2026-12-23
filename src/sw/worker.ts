/// <reference lib="webworker" />
/**
 * The service worker (Serwist), built by src/app/serwist/[path]/route.ts into /serwist/sw.js. It keeps the
 * program and what has been visited of the city, so the game also opens without a connection:
 *
 * - at install: the build's scripts, styles and fonts, the pages and the world's small files;
 * - the tiles and pictures of the city: the copy at once, and a new one in the background;
 * - pages: the network first, the copy when there isn't any;
 * - accounts and weather: always the network.
 */
import { defaultCache } from "@serwist/turbopack/worker";
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
  type PrecacheEntry,
  type SerwistGlobalConfig,
  type SerwistPlugin,
} from "serwist";

import {
  OFFLINE_FALLBACK,
  OFFLINE_PAGES,
  PAGES_CACHE,
  WORLD_CACHE,
  WORLD_ESSENTIALS,
  isOldWorld,
} from "./pages";
import {
  isApi,
  isDocument,
  isForeignData,
  isPage,
  isPhoto,
  isWorkerScript,
  isWorld,
  withRequestUrl,
} from "./requests";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Gives a worker's script, cached or not, the URL it was asked for (withRequestUrl). */
const workerScripts: SerwistPlugin = {
  handlerWillRespond: async ({ request, response }) =>
    isWorkerScript({ request }) ? withRequestUrl(response) : response,
};

const MONTH = 30 * 86_400;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { plugins: [workerScripts] },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    { matcher: isApi, handler: new NetworkOnly() },
    {
      matcher: isPage,
      handler: new NetworkFirst({
        cacheName: PAGES_CACHE,
        networkTimeoutSeconds: 5,
        matchOptions: { ignoreSearch: true },
      }),
    },
    {
      matcher: isWorld,
      // The whole city takes about 130 MB.
      handler: new StaleWhileRevalidate({
        cacheName: WORLD_CACHE,
        plugins: [
          new ExpirationPlugin({ maxEntries: 900, maxAgeSeconds: 3 * MONTH, purgeOnQuotaError: true }),
        ],
      }),
    },
    {
      matcher: isPhoto,
      handler: new CacheFirst({
        cacheName: "photos",
        plugins: [new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: MONTH, purgeOnQuotaError: true })],
      }),
    },
    { matcher: isForeignData, handler: new NetworkOnly() },
    // The precached ones go through the plugin above; any other worker's script, through this.
    { matcher: isWorkerScript, handler: new CacheFirst({ cacheName: "workers", plugins: [workerScripts] }) },
    ...defaultCache,
  ],
  fallbacks: { entries: [{ url: OFFLINE_FALLBACK, matcher: isDocument }] },
});

/** One that fails is kept the first time it is visited instead. */
async function download(name: string, urls: readonly string[]): Promise<void> {
  const cache = await caches.open(name);
  await Promise.allSettled(urls.map((url) => cache.add(url)));
}

self.addEventListener("install", (event) =>
  event.waitUntil(
    Promise.all([download(PAGES_CACHE, OFFLINE_PAGES), download(WORLD_CACHE, WORLD_ESSENTIALS)]),
  ),
);
/** The cities of other versions would only take up room. */
async function clean(): Promise<void> {
  await Promise.all((await caches.keys()).filter(isOldWorld).map((name) => caches.delete(name)));
}

self.addEventListener("activate", (event) => event.waitUntil(clean()));
serwist.addEventListeners();
