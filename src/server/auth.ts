/**
 * Accounts with Better Auth (server only), served at /api/auth/*: username and password, without e-mail.
 * The session is an HttpOnly cookie. Deleting the account also deletes its saved game.
 */
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { username } from "better-auth/plugins";
import { ObjectId } from "mongodb";

import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  accountEmail,
  normaliseUsername,
  usernameSchema,
} from "@/lib/account/types";
import { getDatabase, type Database } from "./db";
import { serverEnv, type ServerEnv } from "./env";
import { isLocked, recordSignIn } from "./lockout";

export const SESSION_DAYS = 180;
/** Better Auth's error code, with a 429, for a locked account. */
export const ACCOUNT_LOCKED = "ACCOUNT_LOCKED";

const usernameIn = (body: unknown): string => {
  const raw = (body as { username?: unknown } | undefined)?.username;
  return typeof raw === "string" ? normaliseUsername(raw) : "";
};

/** The addresses this deployment answers at. */
export function allowedHosts(env: Partial<ServerEnv>): string[] {
  const vercel = [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL];
  return [...vercel.filter((host) => host !== undefined), "localhost:*", "127.0.0.1:*"];
}

export function createAuth(database: Database, env: ServerEnv) {
  return betterAuth({
    appName: "Córdoba 3D",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: {
      allowedHosts: allowedHosts(env),
      fallback: `https://${env.VERCEL_PROJECT_PRODUCTION_URL ?? "localhost"}`,
    },
    database: mongodbAdapter(database.db, { client: database.client, transaction: database.transactions }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      autoSignIn: true,
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameNormalization: normaliseUsername,
        usernameValidator: (name) => usernameSchema.safeParse(name).success,
        validationOrder: { username: "post-normalization" },
      }),
    ],
    session: { expiresIn: SESSION_DAYS * 86_400, updateAge: 86_400 },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await database.progress.deleteOne({ _id: new ObjectId(user.id) });
        },
      },
    },
    // Only what the game uses: no signing in by e-mail, no e-mails at all.
    disabledPaths: [
      "/sign-in/email",
      "/update-user",
      "/change-email",
      "/request-password-reset",
      "/reset-password",
      "/send-verification-email",
      "/verify-email",
    ],
    rateLimit: { storage: "database", ...(env.AUTH_RATE_LIMIT === "off" && { enabled: false }) },
    advanced: { cookiePrefix: "cordoba" },
    telemetry: { enabled: false },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const name = usernameIn(ctx.body);
        if (!name) return;
        if (ctx.path === "/sign-up/email") Object.assign(ctx.body, { name, email: accountEmail(name) });
        if (ctx.path === "/sign-in/username" && (await isLocked(database, name))) {
          throw ctx.error("TOO_MANY_REQUESTS", { code: ACCOUNT_LOCKED, message: "The account is locked" });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/username") return;
        const name = usernameIn(ctx.body);
        const { returned } = ctx.context;
        const failed = isAPIError(returned);
        if (name && (!failed || returned.statusCode === 401)) await recordSignIn(database, name, !failed);
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

const instances = new WeakMap<Database, Auth>();

/** Better Auth on the connected database. */
export async function getAuth(): Promise<Auth> {
  const database = await getDatabase();
  let auth = instances.get(database);
  if (!auth) instances.set(database, (auth = createAuth(database, serverEnv())));
  return auth;
}
