/** /api/auth/* → Better Auth: sign up, sign in, sign out and delete the account. */
import { getAuth } from "@/server/auth";
import { accountsEnabled } from "@/server/env";
import { json } from "@/server/http";

async function handle(request: Request): Promise<Response> {
  if (!accountsEnabled()) return json({ error: "Las cuentas no están disponibles." }, { status: 503 });
  return (await getAuth()).handler(request);
}

export const GET = handle;
export const POST = handle;
