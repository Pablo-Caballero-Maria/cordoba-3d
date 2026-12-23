"use client";
import { BookOpen, Check, Footprints, Plane } from "lucide-react";
import { useState } from "react";

import { setGoal, travelTo } from "@/components/game/actions";
import { CATEGORY_ICONS } from "@/components/ui/categories";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { button, cx } from "@/components/ui/styles";
import { CATEGORY_INFO, type Place } from "@/lib/game/places";
import { useGame } from "@/stores/game";
import { useProgress } from "@/stores/progress";

/** "0975" is a year; "S. XVI" is said as it is. */
const when = (year: string): string => (/^\d+$/.test(year) ? `Año ${Number(year)}` : year);

export function PlacePanel({ id }: { id: string }) {
  const place = useGame((state) => state.data?.places.find((known) => known.id === id));
  const found = useProgress((state) => state.progress.places[id]);
  if (!place) return null;
  const { one, points } = CATEGORY_INFO[place.category];
  const Icon = CATEGORY_ICONS[place.category];
  return (
    <Panel
      key={id}
      title={place.name}
      kicker={
        <span className="flex items-center gap-1.5">
          <Icon className="size-4" /> {one}
        </span>
      }
    >
      {place.image && <Photo place={place} />}
      <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        {place.address && <span>{place.address}</span>}
        {place.year && <span>{when(place.year)}</span>}
        <span className={cx("inline-flex items-center gap-1 font-bold", found ? "text-patio" : "text-brand")}>
          {found ? (
            <>
              <Check className="size-4" /> Descubierto
            </>
          ) : (
            `Sin descubrir · +${points}`
          )}
        </span>
      </p>
      {place.text && <p className="mb-4 text-pretty">{place.text}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() =>
            setGoal({ x: place.x, z: place.z, name: place.name, place: found ? undefined : place.id })
          }
          className={button("brand")}
        >
          <Footprints className="size-5" /> Llévame
        </button>
        <button type="button" onClick={() => travelTo(place)} className={button()}>
          <Plane className="size-5" /> Viajar allí
        </button>
      </div>
      {place.article && (
        <a
          href={place.article}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-2 font-bold text-brand hover:underline"
        >
          <BookOpen className="size-4" /> Leer más en Wikipedia
        </a>
      )}
      <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Datos: {place.sources.join(", ")}</p>
    </Panel>
  );
}

function Photo({ place }: { place: Place }) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  if (state === "failed") return null;
  return (
    <figure className="-mx-5 -mt-4 mb-4">
      <div className="relative aspect-3/2 overflow-hidden bg-surface-2">
        {state === "loading" && <Skeleton className="absolute inset-0 rounded-none" />}
        {/* Straight from Wikimedia, already in the right size: next/image has nothing to add. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={place.image}
          alt={`Fotografía de ${place.name}`}
          onLoad={() => setState("shown")}
          onError={() => setState("failed")}
          className="absolute inset-0 size-full object-cover"
        />
      </div>
      {place.credit && <figcaption className="px-5 pt-1 text-xs text-muted">Foto: {place.credit}</figcaption>}
    </figure>
  );
}
