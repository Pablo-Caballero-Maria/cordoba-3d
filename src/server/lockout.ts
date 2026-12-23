/**
 * Locks an account for a while after too many wrong passwords in a row (server only). Better Auth limits the
 * requests per address; this counts the failures per account, so guessing from many addresses stops too.
 */
import type { Database } from "./db";

export const MAX_FAILURES = 10;
export const LOCK_MINUTES = 15;

export async function isLocked({ users }: Database, username: string, now = new Date()): Promise<boolean> {
  const user = await users.findOne({ username }, { projection: { lockedUntil: 1 } });
  return Boolean(user?.lockedUntil && user.lockedUntil > now);
}

/** Counts an attempt: a success clears the count and the last failure allowed locks the account. */
export async function recordSignIn({ users }: Database, username: string, succeeded: boolean): Promise<void> {
  if (succeeded) {
    await users.updateOne({ username }, { $set: { failedLogins: 0, lockedUntil: null } });
    return;
  }
  const user = await users.findOneAndUpdate(
    { username },
    { $inc: { failedLogins: 1 } },
    { returnDocument: "after", projection: { failedLogins: 1 } },
  );
  if (user && (user.failedLogins ?? 0) >= MAX_FAILURES) {
    const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
    await users.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lockedUntil } });
  }
}
