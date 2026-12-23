/** The icon of each kind of place. */
import {
  Castle,
  Church,
  DoorOpen,
  Droplets,
  Drama,
  Flower2,
  House,
  Landmark,
  Store,
  Trees,
  UserRound,
  Waypoints,
  Wine,
  type LucideIcon,
} from "lucide-react";

import type { Category } from "@/lib/game/places";

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  monument: Castle,
  church: Church,
  palace: House,
  museum: Landmark,
  gate: DoorOpen,
  sculpture: UserRound,
  garden: Trees,
  patio: Flower2,
  tavern: Wine,
  bridge: Waypoints,
  mill: Droplets,
  theatre: Drama,
  square: Store,
};
