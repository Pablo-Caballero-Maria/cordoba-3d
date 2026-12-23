import type { Metadata } from "next";
import Link from "next/link";

import { Notice } from "@/components/layout/Notice";
import { button } from "@/components/ui/styles";

export const metadata: Metadata = { title: "Página no encontrada" };

export default function NotFound() {
  return (
    <Notice title="Esta calle no está en el mapa">
      <p>La dirección no existe o ha cambiado. La ciudad sigue en su sitio.</p>
      <Link href="/" className={button("brand")}>
        Ir a Córdoba
      </Link>
    </Notice>
  );
}
