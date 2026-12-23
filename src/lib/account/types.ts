/** The rules of the accounts, shared by the browser and the server. */
import type { Progress } from "@/lib/game/progress";
import { z } from "@/lib/zod";

/** GET /api/account */
export interface AccountPayload {
  /** False when this deployment has no database. */
  enabled: boolean;
  /** Null for a guest. */
  username: string | null;
  progress: Progress | null;
}

export interface Credentials {
  username: string;
  password: string;
}

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/** "Lagartijo " and "lagartijo" are the same account. */
export const normaliseUsername = (raw: string): string => raw.trim().toLowerCase();

const LENGTH = `El nombre de usuario debe tener entre ${USERNAME_MIN} y ${USERNAME_MAX} caracteres.`;

export const usernameSchema = z
  .string()
  .transform(normaliseUsername)
  .pipe(
    z
      .string()
      .min(USERNAME_MIN, LENGTH)
      .max(USERNAME_MAX, LENGTH)
      .regex(/^[a-z0-9._-]+$/, "Usa solo letras sin tildes, números, «.», «-» y «_»."),
  );

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`)
  .max(PASSWORD_MAX, "La contraseña es demasiado larga.");

/** To sign in: just not empty; the server says whether they are right. */
export const signInSchema: z.ZodType<Credentials, Credentials> = z.object({
  username: z.string().trim().min(1, "Escribe tu nombre de usuario.").transform(normaliseUsername),
  password: z.string().min(1, "Escribe tu contraseña."),
});

export const signUpSchema: z.ZodType<Credentials, Credentials> = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

/**
 * The address Better Auth asks of every account. These have none, so it comes from the username, on the
 * reserved `.invalid` domain: no mail can ever reach it.
 */
export const accountEmail = (username: string): string => `${normaliseUsername(username)}@cordoba3d.invalid`;
