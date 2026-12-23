/** Which requests the service worker (worker.ts) handles how. Pure functions, tested without one. */

/** What Serwist gives each matcher (the part used here). */
export interface RequestInfo {
  url: URL;
  request: Pick<Request, "mode" | "destination">;
  sameOrigin: boolean;
}

/** Accounts and saved games: always the network. */
export const isApi = ({ url, sameOrigin }: RequestInfo): boolean =>
  sameOrigin && url.pathname.startsWith("/api/");

export const isPage = ({ request, sameOrigin }: RequestInfo): boolean =>
  sameOrigin && request.mode === "navigate";

/** The city's tiles and pictures, its materials and its people. */
export const isWorld = ({ url, sameOrigin }: RequestInfo): boolean =>
  sameOrigin && /^\/(world|materials|people)\//.test(url.pathname);

export const isPhoto = ({ url }: Pick<RequestInfo, "url">): boolean =>
  url.hostname === "upload.wikimedia.org" || url.hostname === "thumb.wikimedia.org";

/** Other sites' data (the weather, the national orthophoto): fresh or nothing. */
export const isForeignData = ({ url, sameOrigin }: RequestInfo): boolean => !sameOrigin && !isPhoto({ url });

export const isDocument = ({ request }: Pick<RequestInfo, "request">): boolean =>
  request.destination === "document";

export const isWorkerScript = ({ request }: Pick<RequestInfo, "request">): boolean =>
  request.destination === "worker";

/**
 * A copy of a cached response without a URL of its own, so that the page takes the request's. Turbopack starts
 * a worker from a script whose configuration travels in the URL's fragment, and a cached response keeps the
 * URL it was stored under, without it: the worker would not find its configuration.
 */
export const withRequestUrl = (response: Response): Response =>
  new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
