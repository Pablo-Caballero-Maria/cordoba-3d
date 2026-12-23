// @vitest-environment node
/** The accounts and the saved games, against a real MongoDB that lives in memory. */
import { MongoMemoryServer } from "mongodb-memory-server";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { emptyProgress, type Progress } from "@/lib/game/progress";
import { parseEnv } from "@/server/env";
import { MAX_FAILURES } from "@/server/lockout";

const ORIGIN = "http://localhost:3000";
let mongo: MongoMemoryServer;
let api: {
  auth: (request: Request) => Promise<Response>;
  account: (request: NextRequest) => Promise<Response>;
  save: (request: NextRequest) => Promise<Response>;
  clear: (request: NextRequest) => Promise<Response>;
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  vi.stubEnv("MONGODB_URI", mongo.getUri());
  vi.stubEnv("MONGODB_DB", "cordoba-test");
  vi.stubEnv("BETTER_AUTH_SECRET", "a-secret-only-for-the-tests-0123456789");
  vi.stubEnv("AUTH_RATE_LIMIT", "off");
  const [auth, account, progress] = await Promise.all([
    import("@/app/api/auth/[...all]/route"),
    import("@/app/api/account/route"),
    import("@/app/api/progress/route"),
  ]);
  api = { auth: auth.POST, account: account.GET, save: progress.POST, clear: progress.DELETE };
}, 60_000);

afterAll(async () => {
  const { getDatabase } = await import("@/server/db");
  await (await getDatabase()).client.close();
  await mongo.stop();
  vi.unstubAllEnvs();
});

function request(
  path: string,
  { method = "POST", cookie = "", body }: { method?: string; cookie?: string; body?: unknown },
) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: {
      Origin: ORIGIN,
      Host: "localhost:3000",
      "Content-Type": "application/json",
      ...(cookie && { Cookie: cookie }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const cookieOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

const signUp = (username: string, password = "azahar-2026") =>
  api.auth(
    request("/api/auth/sign-up/email", {
      body: { username, name: username, email: `${username}@cordoba3d.invalid`, password },
    }),
  );
const signIn = (username: string, password: string) =>
  api.auth(request("/api/auth/sign-in/username", { body: { username, password } }));
const read = async (cookie: string) =>
  (await api.account(request("/api/account", { method: "GET", cookie }))).json();
const game = (places: Record<string, string>): Progress => ({ ...emptyProgress(), places });

describe("an account", () => {
  it("is created, remembers the game of two devices and is deleted with it", async () => {
    const created = await signUp("Lagartijo");
    expect(created.status).toBe(200);
    const cookie = cookieOf(created);
    expect(await read(cookie)).toEqual({ enabled: true, username: "lagartijo", progress: emptyProgress() });

    await api.save(request("/api/progress", { cookie, body: game({ sinagoga: "2026-01-02" }) }));
    const second = await api.save(
      request("/api/progress", { cookie, body: game({ "puente-romano": "2026-01-03" }) }),
    );
    expect((await second.json()).progress.places).toEqual({
      sinagoga: "2026-01-02",
      "puente-romano": "2026-01-03",
    });

    const other = cookieOf(await signIn("lagartijo", "azahar-2026"));
    expect((await read(other)).progress.places).toHaveProperty("sinagoga");

    await api.clear(request("/api/progress", { method: "DELETE", cookie, body: {} }));
    expect((await read(cookie)).progress).toEqual(emptyProgress());

    const removed = await api.auth(
      request("/api/auth/delete-user", { cookie, body: { password: "azahar-2026" } }),
    );
    expect(removed.status).toBe(200);
    expect((await read(cookie)).username).toBeNull();
  });

  it("never loses anything when two devices save at once", async () => {
    const cookie = cookieOf(await signUp("guerrita"));
    const stops = ["a", "b", "c", "d"];
    const saved = await Promise.all(
      stops.map((id) => api.save(request("/api/progress", { cookie, body: game({ [id]: "2026-01-01" }) }))),
    );
    expect(saved.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(Object.keys((await read(cookie)).progress.places).sort()).toEqual(stops);
  });

  it("has a name nobody else has, and a proper password", async () => {
    expect((await signUp("manolete")).status).toBe(200);
    expect((await signUp("MANOLETE")).status).toBeGreaterThanOrEqual(400);
    expect((await signUp("no válido")).status).toBe(400);
    expect((await signUp("machaquito", "corta")).status).toBe(400);
  });

  it("is locked after too many wrong passwords", async () => {
    await signUp("averroes");
    for (let i = 0; i < MAX_FAILURES; i++) expect((await signIn("averroes", "no-es-esta")).status).toBe(401);
    const locked = await signIn("averroes", "azahar-2026");
    expect(locked.status).toBe(429);
    expect((await locked.json()).code).toBe("ACCOUNT_LOCKED");
  }, 30_000);
});

describe("a guest", () => {
  it("has no saved game", async () => {
    expect(await read("")).toEqual({ enabled: true, username: null, progress: null });
    const answer = await api.save(request("/api/progress", { body: emptyProgress() }));
    expect(answer.status).toBe(401);
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("can't send just anything", async () => {
    expect((await api.save(request("/api/progress", { body: { places: 3 } }))).status).toBe(400);
    const form = new NextRequest(`${ORIGIN}/api/progress`, { method: "POST", body: "a=1" });
    expect((await api.save(form)).status).toBe(415);
    const huge = { ...emptyProgress(), routes: { a: "x".repeat(300_000) } };
    expect((await api.save(request("/api/progress", { body: huge }))).status).toBe(413);
  });
});

describe("the environment", () => {
  it("doesn't need a database", () => {
    expect(parseEnv({ MONGODB_URI: "" })).toMatchObject({ MONGODB_DB: "cordoba", AUTH_RATE_LIMIT: "on" });
  });

  it("needs a secret with one", () => {
    expect(() => parseEnv({ MONGODB_URI: "mongodb://localhost" })).toThrow("BETTER_AUTH_SECRET");
    expect(() => parseEnv({ MONGODB_URI: "http://localhost" })).toThrow("mongodb+srv");
  });
});
