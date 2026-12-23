import { afterEach, describe, expect, it, vi } from "vitest";

import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  contentSecurityPolicy,
  deploymentOptions,
  permissionsPolicy,
  securityHeaders,
} from "@/lib/security-headers";
import { siteUrl } from "@/lib/site";
import { worldFile } from "@/lib/world/address";
import { readStored, store } from "@/lib/storage";
import { WORLD_CACHE, WORLD_ESSENTIALS, isOldWorld } from "@/sw/pages";
import { isApi, isForeignData, isPage, isPhoto, isWorld, withRequestUrl } from "@/sw/requests";

afterEach(() => vi.unstubAllGlobals());

describe("the site", () => {
  it("knows its address", () => {
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "cordoba.example" }).href).toBe(
      "https://cordoba.example/",
    );
    expect(siteUrl({}).href).toBe("http://localhost:3000/");
    expect(sitemap().map(({ url }) => new URL(url).pathname)).toEqual(["/", "/fuentes"]);
    expect(robots().sitemap).toMatch(/\/sitemap\.xml$/);
  });

  it("remembers nothing, without failing, when storage is blocked", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    expect(store("a", "1")).toBe(true);
    expect(readStored("a")).toBe("1");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    expect(readStored("a")).toBeNull();
    expect(store("a", "1")).toBe(false);
  });
});

describe("the security headers", () => {
  it("only allow this site, and what is added", () => {
    const policy = contentSecurityPolicy({
      https: true,
      extra: { "img-src": ["https://upload.wikimedia.org"] },
    });
    expect(policy).toContain("img-src 'self' data: blob: https://upload.wikimedia.org");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("upgrade-insecure-requests");
    expect(policy).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy({ dev: true })).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ preview: true })).toContain("https://vercel.live");
  });

  it("give no permission that isn't used", () => {
    expect(permissionsPolicy(["geolocation"])).toContain("geolocation=(self)");
    expect(permissionsPolicy()).toContain("camera=()");
    expect(securityHeaders().map(({ key }) => key)).toContain("Strict-Transport-Security");
    expect(deploymentOptions({ VERCEL: "1", VERCEL_ENV: "preview" })).toEqual({ preview: true, https: true });
  });
});

describe("the service worker's copies of the city", () => {
  it("are of one version, and the others go", () => {
    expect(WORLD_ESSENTIALS).toContain(worldFile("world.json"));
    expect(new Set(WORLD_ESSENTIALS.map((url) => url.split("?")[1])).size).toBe(1);
    expect(["world", "world-1", WORLD_CACHE, "pages", "worlds"].filter(isOldWorld)).toEqual([
      "world",
      "world-1",
    ]);
  });
});

describe("the service worker's requests", () => {
  const info = (url: string, mode: RequestMode = "cors") => ({
    url: new URL(url, "https://cordoba.example"),
    request: { mode, destination: "" as RequestDestination },
    sameOrigin: url.startsWith("/"),
  });

  it("are told apart", () => {
    expect(isApi(info("/api/account"))).toBe(true);
    expect(isPage(info("/fuentes", "navigate"))).toBe(true);
    for (const path of ["/world/tiles/0_0.bin", "/materials/brick.webp", "/people/people.bin"])
      expect(isWorld(info(path))).toBe(true);
    expect(isWorld(info("/fuentes"))).toBe(false);
    expect(isPhoto(info("https://upload.wikimedia.org/a.jpg"))).toBe(true);
    expect(isForeignData(info("https://upload.wikimedia.org/a.jpg"))).toBe(false);
    expect(isForeignData(info("https://api.open-meteo.com/v1/forecast"))).toBe(true);
    expect(isForeignData(info("/world/world.json"))).toBe(false);
  });

  it("copy a response without its address", async () => {
    const copy = withRequestUrl(new Response("code", { headers: { "Content-Type": "text/javascript" } }));
    expect(copy.url).toBe("");
    expect(copy.headers.get("content-type")).toBe("text/javascript");
    await expect(copy.text()).resolves.toBe("code");
  });
});
