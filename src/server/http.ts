/** What the API's route handlers share (server only). */
import { NextResponse, type NextRequest } from "next/server";

import type { z } from "@/lib/zod";

/** An error whose message can be shown to the player (in Spanish). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A JSON answer that is never cached. */
export function json(body: unknown, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Reads a JSON body and checks it. Asking for `Content-Type: application/json` is also the defence against
 * CSRF: a page of another site can't send it without a preflight, which isn't answered.
 */
export async function readBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
  maxBytes = 200_000,
): Promise<T> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "La petición debe ser JSON.");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new HttpError(413, "Los datos enviados son demasiado grandes.");
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "JSON no válido.");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? "Datos no válidos.");
  return result.data;
}

/** Wraps a handler: an HttpError becomes `{ error }`; anything else, a plain 500. */
export function route(handler: (request: NextRequest) => Promise<NextResponse>) {
  return async (request: NextRequest): Promise<NextResponse> => {
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, { status: error.status });
      console.error("[api]", request.method, request.nextUrl.pathname, error);
      return json({ error: "Error del servidor. Inténtalo de nuevo en un momento." }, { status: 500 });
    }
  };
}
