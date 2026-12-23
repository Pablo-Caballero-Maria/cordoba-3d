"use client";
/** The title, over the city itself, while it loads and until the player goes in. */
import { ArrowRight, RotateCcw } from "lucide-react";
import * as m from "motion/react-m";
import Link from "next/link";
import { useState } from "react";

import { button } from "@/components/ui/styles";
import { VoussoirArch } from "@/components/ui/Voussoirs";
import { START } from "@/engine/start";
import { lastView } from "@/hooks/useEngine";
import { fromHash } from "@/lib/game/link";
import { useGame } from "@/stores/game";

export function StartScreen() {
  const game = useGame((state) => state.game);
  const failed = useGame((state) => state.failed);
  const readiness = useGame((state) => state.status?.readiness ?? 0);
  // Once it has been ready it stays so: the tiles that come and go no longer matter.
  const [ready, setReady] = useState(false);
  if (!ready && game && readiness >= 1) setReady(true);

  const enter = (again: boolean): void => {
    if (!game) return;
    const shared = fromHash(location.hash);
    const view = again ? START : (shared ?? lastView() ?? START);
    // The link has done its work: reloading later must not bring the player back to it.
    if (shared) history.replaceState(null, "", location.pathname);
    game.go(view);
    useGame.setState({ playing: true });
  };
  const returning = ready && (lastView() !== null || fromHash(location.hash) !== null);

  return (
    <m.section
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="fixed inset-0 z-40 flex flex-col justify-end bg-linear-to-t from-[#1b110b]/85 via-[#1b110b]/25 to-transparent p-6 pb-safe-bottom sm:p-12"
    >
      <div className="flex flex-wrap items-end justify-between gap-8">
        <div className="max-w-xl text-[#fff8ea]">
          <h1 className="font-display text-6xl/none font-bold tracking-tight text-balance sm:text-8xl/none">
            Córdoba 3D
          </h1>
          <p className="mt-4 max-w-md text-lg/snug text-pretty sm:text-xl/snug">
            La ciudad entera, a pie, en coche o a vista de dron. Cada edificio está donde está y mide lo que
            mide.
          </p>
          <div className="mt-6 flex min-h-12 flex-wrap gap-3">
            {failed ? (
              <div>
                <p className="mb-3">
                  No se ha podido abrir la ciudad. Comprueba la conexión y que el navegador tenga activada la
                  aceleración gráfica (WebGL 2).
                </p>
                <button type="button" onClick={() => location.reload()} className={button("brand")}>
                  <RotateCcw className="size-5" /> Volver a intentarlo
                </button>
              </div>
            ) : ready ? (
              <>
                <button
                  type="button"
                  autoFocus
                  onClick={() => enter(false)}
                  className={button("brand", "min-h-12 px-6 text-lg")}
                >
                  {returning ? "Continuar" : "Entrar en la ciudad"} <ArrowRight className="size-5" />
                </button>
                {returning && (
                  <button type="button" onClick={() => enter(true)} className={button("soft", "min-h-12")}>
                    Empezar en el Puente Romano
                  </button>
                )}
              </>
            ) : (
              <p role="status" className="flex items-center gap-3 text-lg">
                <VoussoirArch value={game ? 0.25 + readiness * 0.75 : 0.12} className="w-14" />
                Levantando la ciudad…
              </p>
            )}
          </div>
        </div>
        <p className="text-sm text-[#e8d9bd]">
          Hecho con datos abiertos.{" "}
          <Link href="/fuentes" className="font-bold underline underline-offset-4 hover:text-white">
            De dónde salen
          </Link>
        </p>
      </div>
    </m.section>
  );
}
