/**
 * POST   /api/progress  a saved game → joins it with the account's and returns the result.
 * DELETE /api/progress  {} → starts the account's game again.
 */
import { progressSchema } from "@/lib/game/progress";
import { z } from "@/lib/zod";
import { clearProgress, joinProgress, requireUser } from "@/server/account";
import { getAuth } from "@/server/auth";
import { getDatabase } from "@/server/db";
import { json, readBody, route } from "@/server/http";

export const POST = route(async (request) => {
  const patch = await readBody(request, progressSchema);
  const database = await getDatabase();
  const user = await requireUser(await getAuth(), database, request.headers);
  return json({ progress: await joinProgress(database, user._id, patch) });
});

export const DELETE = route(async (request) => {
  await readBody(request, z.object({}));
  const database = await getDatabase();
  const user = await requireUser(await getAuth(), database, request.headers);
  await clearProgress(database, user._id);
  return json({ ok: true });
});
