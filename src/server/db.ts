/**
 * MongoDB (server only), with every collection typed. The client is created once per server instance and
 * reused across requests.
 *
 *   user, account, session, rateLimit  Better Auth's (auth.ts). `user` also keeps the failed sign-ins.
 *   progress                           one document per account (`_id` = the user's) with its saved game
 */
import { attachDatabasePool } from "@vercel/functions";
import { MongoClient, type Collection, type Db, type ObjectId } from "mongodb";

import type { Progress } from "@/lib/game/progress";
import { serverEnv } from "./env";
import { HttpError } from "./http";

export interface UserDoc {
  _id: ObjectId;
  /** Lower case, unique: the username plugin's field. */
  username: string;
  /** Not a real address: the accounts have none (accountEmail). */
  email: string;
  createdAt: Date;
  /** Wrong passwords in a row, and until when the account is locked because of them. */
  failedLogins?: number;
  lockedUntil?: Date | null;
}

export interface ProgressDoc {
  /** The user's. */
  _id: ObjectId;
  /** Goes up with every write, so two devices never overwrite each other. */
  rev: number;
  progress: Progress;
  updatedAt: Date;
}

export interface Database {
  client: MongoClient;
  db: Db;
  /** Transactions need a replica set: Atlas is one, a lone local mongod isn't. */
  transactions: boolean;
  users: Collection<UserDoc>;
  progress: Collection<ProgressDoc>;
}

export async function connect(uri: string, name: string): Promise<Database> {
  const client = new MongoClient(uri, {
    appName: "cordoba-3d",
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
    maxIdleTimeMS: 60_000,
  });
  // On Vercel, keeps the function alive just long enough to close idle connections.
  attachDatabasePool(client);
  await client.connect();
  const db = client.db(name);
  const hello = await db.admin().command({ hello: 1 });
  const users = db.collection<UserDoc>("user");
  // Better Auth's adapter doesn't create indexes on MongoDB: these are the ones its queries need.
  await Promise.all([
    users.createIndex({ username: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    db.collection("account").createIndex({ userId: 1 }),
    db.collection("session").createIndex({ token: 1 }, { unique: true }),
    db.collection("session").createIndex({ userId: 1 }),
    db.collection("session").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("rateLimit").createIndex({ key: 1 }, { unique: true }),
  ]);
  return {
    client,
    db,
    transactions: typeof hello.setName === "string",
    users,
    progress: db.collection<ProgressDoc>("progress"),
  };
}

// On globalThis so that `next dev` doesn't open a new pool with each change.
const cache = globalThis as typeof globalThis & { __cordobaDb?: Promise<Database> };

/** The connected collections. */
export function getDatabase(): Promise<Database> {
  const { MONGODB_URI, MONGODB_DB } = serverEnv();
  if (!MONGODB_URI) throw new HttpError(503, "Las cuentas no están disponibles ahora mismo.");
  cache.__cordobaDb ??= connect(MONGODB_URI, MONGODB_DB).catch((error: unknown) => {
    cache.__cordobaDb = undefined; // the next request tries again
    throw error;
  });
  return cache.__cordobaDb;
}
