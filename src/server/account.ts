/** Who is signed in, and their saved game (server only). */
import { MongoServerError, ObjectId } from "mongodb";

import { emptyProgress, mergeProgress, reviveProgress, type Progress } from "@/lib/game/progress";
import type { Auth } from "./auth";
import type { Database, UserDoc } from "./db";
import { HttpError } from "./http";

/** The user of the session's cookie, or null for a guest. */
export async function currentUser(
  auth: Auth,
  { users }: Database,
  headers: Headers,
): Promise<UserDoc | null> {
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  if (!session || !ObjectId.isValid(session.user.id)) return null;
  return users.findOne({ _id: new ObjectId(session.user.id) });
}

export async function requireUser(auth: Auth, database: Database, headers: Headers): Promise<UserDoc> {
  const user = await currentUser(auth, database, headers);
  if (!user) throw new HttpError(401, "Tu sesión ha caducado. Vuelve a entrar.");
  return user;
}

export async function loadProgress({ progress }: Database, id: ObjectId): Promise<Progress> {
  const saved = await progress.findOne({ _id: id });
  return saved ? reviveProgress(saved.progress) : emptyProgress();
}

const isDuplicate = (error: unknown): boolean => error instanceof MongoServerError && error.code === 11000;

/** Joins a saved game with the stored one. If another device writes in between, it starts again. */
export async function joinProgress(database: Database, id: ObjectId, patch: Progress): Promise<Progress> {
  const { progress: saves } = database;
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await saves.findOne({ _id: id });
    const progress = mergeProgress(saved ? reviveProgress(saved.progress) : emptyProgress(), patch);
    const updatedAt = new Date();
    if (!saved) {
      try {
        await saves.insertOne({ _id: id, rev: 1, progress, updatedAt });
        return progress;
      } catch (error) {
        if (isDuplicate(error)) continue;
        throw error;
      }
    }
    const written = await saves.updateOne(
      { _id: id, rev: saved.rev },
      { $set: { progress, updatedAt }, $inc: { rev: 1 } },
    );
    if (written.matchedCount === 1) return progress;
  }
  throw new HttpError(409, "No se ha podido guardar la partida. Se volverá a intentar.");
}

export async function clearProgress({ progress }: Database, id: ObjectId): Promise<void> {
  await progress.updateOne(
    { _id: id },
    { $set: { progress: emptyProgress(), updatedAt: new Date() }, $inc: { rev: 1 } },
    { upsert: true },
  );
}
