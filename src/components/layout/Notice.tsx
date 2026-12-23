/** A page with little to say: not found, without a connection, an error. */
import type { ReactNode } from "react";

import { VoussoirArch } from "@/components/ui/Voussoirs";

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-4 p-6">
      <VoussoirArch value={1} className="w-28" />
      <h1 className="font-display text-4xl/tight font-bold text-balance">{title}</h1>
      {children}
    </main>
  );
}
