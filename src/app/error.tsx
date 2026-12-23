"use client";
import { useEffect } from "react";

import { Notice } from "@/components/layout/Notice";
import { button } from "@/components/ui/styles";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => console.error(error), [error]);
  return (
    <Notice title="Algo ha fallado">
      <p>La página no se ha podido mostrar. Tu partida está guardada.</p>
      <button type="button" onClick={reset} className={button("brand")}>
        Volver a intentarlo
      </button>
    </Notice>
  );
}
