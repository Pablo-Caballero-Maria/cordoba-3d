/** GET /api/account → whether there are accounts here, who is signed in and their saved game. */
import type { AccountPayload } from "@/lib/account/types";
import { currentUser, loadProgress } from "@/server/account";
import { getAuth } from "@/server/auth";
import { getDatabase } from "@/server/db";
import { accountsEnabled } from "@/server/env";
import { json, route } from "@/server/http";

export const GET = route(async (request) => {
  const guest: AccountPayload = { enabled: accountsEnabled(), username: null, progress: null };
  if (!guest.enabled) return json(guest);
  const database = await getDatabase();
  const user = await currentUser(await getAuth(), database, request.headers);
  if (!user) return json(guest);
  const progress = await loadProgress(database, user._id);
  return json({ enabled: true, username: user.username, progress } satisfies AccountPayload);
});
