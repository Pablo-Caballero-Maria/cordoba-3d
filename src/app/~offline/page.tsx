import type { Metadata } from "next";
import Link from "next/link";

import { Notice } from "@/components/layout/Notice";
import { button } from "@/components/ui/styles";

export const metadata: Metadata = { title: "Sin conexión" };

export default function OfflinePage() {
  return (
    <Notice title="Sin conexión">
      <p>Esta página no se había guardado. La parte de la ciudad que ya has visitado sí se puede recorrer.</p>
      <Link href="/" className={button("brand")}>
        Volver a la ciudad
      </Link>
    </Notice>
  );
}
