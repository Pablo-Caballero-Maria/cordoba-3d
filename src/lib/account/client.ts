/** The browser's side of the accounts: Better Auth's client and the game's own API, with errors in Spanish. */
import { usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import type { Progress } from "@/lib/game/progress";
import { accountEmail, type AccountPayload, type Credentials } from "./types";

const authClient = createAuthClient({ plugins: [usernameClient()] });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const TAKEN = "Ese nombre de usuario ya existe. Elige otro.";
const MESSAGES: Record<string, string> = {
  INVALID_USERNAME_OR_PASSWORD: "Usuario o contraseña incorrectos.",
  INVALID_PASSWORD: "La contraseña no es correcta.",
  USERNAME_IS_ALREADY_TAKEN: TAKEN,
  USER_ALREADY_EXISTS: TAKEN,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: TAKEN,
  ACCOUNT_LOCKED: "Demasiados intentos fallidos. Espera unos minutos y vuelve a probar.",
};

export function authMessage(status: number, code?: string): string {
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (status === 0) return "No hay conexión con el servidor.";
  if (status === 429) return "Demasiados intentos. Espera un momento y vuelve a probar.";
  return `El servidor respondió ${status}.`;
}

async function run(call: Promise<{ error: { status: number; code?: string } | null }>): Promise<void> {
  const { error } = await call.catch(() => ({ error: { status: 0, code: undefined } }));
  if (error) throw new ApiError(error.status, authMessage(error.status, error.code));
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  }).catch(() => {
    throw new ApiError(0, authMessage(0));
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new ApiError(response.status, data?.error ?? authMessage(response.status));
  return data;
}

export const account = {
  read: () => request<AccountPayload>("GET", "/api/account"),
  signUp: ({ username, password }: Credentials) =>
    run(authClient.signUp.email({ username, name: username, email: accountEmail(username), password })),
  signIn: (credentials: Credentials) => run(authClient.signIn.username(credentials)),
  signOut: () => run(authClient.signOut()),
  remove: (password: string) => run(authClient.deleteUser({ password })),
  save: (progress: Progress) => request<{ progress: Progress }>("POST", "/api/progress", progress),
  clear: () => request<{ ok: true }>("DELETE", "/api/progress", {}),
};
