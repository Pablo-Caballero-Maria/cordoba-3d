/**
 * The server's environment variables, checked with zod (server only). Read when the first request needs
 * them, not at build time. Accounts are optional: without a database the game runs the same, and what the
 * player achieves stays in their browser.
 */
import { z } from "@/lib/zod";

const text = (value: unknown): unknown => (value === "" ? undefined : value);

const envSchema = z
  .object({
    MONGODB_URI: z.preprocess(
      text,
      z
        .string()
        .regex(/^mongodb(\+srv)?:\/\//, "MONGODB_URI debe empezar por mongodb:// o mongodb+srv://.")
        .optional(),
    ),
    MONGODB_DB: z.preprocess(text, z.string().default("cordoba")),
    /** Signs the session cookies (Better Auth). `openssl rand -base64 32` gives a good one. */
    BETTER_AUTH_SECRET: z.preprocess(
      text,
      z.string().min(32, "BETTER_AUTH_SECRET debe tener al menos 32 caracteres.").optional(),
    ),
    /** "off" turns Better Auth's limit per IP off: the end-to-end tests share one. */
    AUTH_RATE_LIMIT: z.preprocess(text, z.enum(["on", "off"]).default("on")),
    VERCEL_PROJECT_PRODUCTION_URL: z.preprocess(text, z.string().optional()),
    VERCEL_URL: z.preprocess(text, z.string().optional()),
    VERCEL_BRANCH_URL: z.preprocess(text, z.string().optional()),
  })
  .refine((env) => !env.MONGODB_URI || env.BETTER_AUTH_SECRET, {
    path: ["BETTER_AUTH_SECRET"],
    error: "Con MONGODB_URI hace falta también BETTER_AUTH_SECRET.",
  });

export type ServerEnv = z.infer<typeof envSchema>;

/** Checks the environment; throws one error with every problem. */
export function parseEnv(env: Readonly<Record<string, string | undefined>> = process.env): ServerEnv {
  const result = envSchema.safeParse(env);
  if (result.success) return result.data;
  throw new Error(result.error.issues.map((issue) => issue.message).join(" "));
}

let cached: ServerEnv | undefined;
/** The process's environment, checked once. */
export const serverEnv = (): ServerEnv => (cached ??= parseEnv());

/** Whether this deployment has a database for the accounts. */
export const accountsEnabled = (env: ServerEnv = serverEnv()): boolean => Boolean(env.MONGODB_URI);
