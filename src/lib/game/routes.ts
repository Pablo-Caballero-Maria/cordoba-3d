/** The routes: walks through the city that give extra experience when every stop has been discovered. */

export interface Route {
  id: string;
  name: string;
  text: string;
  /** Ids of public/world/places.json, in the order they are best walked. */
  stops: string[];
  points: number;
}

export const ROUTES: readonly Route[] = [
  {
    id: "imprescindible",
    name: "La Córdoba imprescindible",
    text: "Del río a la plaza mayor: el Puente Romano, la Mezquita-Catedral, el Alcázar, la Judería y la Corredera.",
    stops: [
      "torre-de-la-calahorra",
      "puente-romano",
      "puerta-del-puente",
      "la-mezquita-catedral",
      "calleja-de-las-flores",
      "sinagoga",
      "alcazar-de-los-reyes-cristianos",
      "templo-romano",
      "plaza-de-la-corredera",
    ],
    points: 250,
  },
  {
    id: "juderia",
    name: "La Judería",
    text: "Calles estrechas y encaladas intramuros, entre la puerta de Almodóvar y la capilla de San Bartolomé.",
    stops: [
      "puerta-de-almodovar",
      "casa-de-sefarad",
      "sinagoga",
      "maimonides",
      "zoco-municipal-de-cordoba",
      "capilla-de-san-bartolome",
      "calleja-de-las-flores",
    ],
    points: 150,
  },
  {
    id: "fernandinas",
    name: "Iglesias fernandinas",
    text: "Las parroquias que Fernando III mandó levantar tras la conquista de 1236, a medio camino entre el románico y el gótico.",
    stops: [
      "iglesia-de-san-nicolas-de-la-villa",
      "iglesia-de-san-miguel",
      "iglesia-de-santa-marina",
      "iglesia-de-san-agustin",
      "iglesia-de-san-lorenzo",
      "iglesia-de-la-magdalena",
      "iglesia-de-san-andres",
      "iglesia-de-san-pablo",
      "iglesia-de-san-pedro",
      "iglesia-de-santiago",
    ],
    points: 250,
  },
  {
    id: "puertas",
    name: "Puertas y murallas",
    text: "Lo que queda del recinto que cerró la medina y la Axerquía, con la torre de la Malmuerta como vigía.",
    stops: [
      "puerta-del-puente",
      "puerta-de-sevilla",
      "torre-de-belen",
      "puerta-de-la-luna",
      "puerta-de-almodovar",
      "torre-de-la-malmuerta",
      "puerta-del-colodro",
      "murallas-de-cordoba",
      "muralla-del-marrubial",
    ],
    points: 200,
  },
  {
    id: "fuentes",
    name: "El rumor del agua",
    text: "Fuentes de barrio, de plaza y de cuesta: la banda sonora de las siestas de verano.",
    stops: [
      "fuente-de-la-plaza-del-potro",
      "fuente-de-la-calle-san-fernando",
      "fuente-de-la-plaza-de-las-tendillas",
      "fuente-de-la-cuesta-del-bailio",
      "fuente-de-la-fuenseca",
      "fuente-de-la-piedra-escrita",
    ],
    points: 150,
  },
  {
    id: "sabios",
    name: "Sabios y toreros",
    text: "Los cordobeses de bronce y piedra: de Averroes y Maimónides a Góngora y Manolete.",
    stops: [
      "averroes",
      "maimonides",
      "al-gafiqi-o-al-gafeqi",
      "ibn-hazam",
      "luis-de-gongora",
      "el-gran-capitan",
      "manolete",
    ],
    points: 200,
  },
  {
    id: "tabernas",
    name: "De taberna en taberna",
    text: "Salmorejo, flamenquín y un medio de Montilla-Moriles en las tabernas de toda la vida.",
    stops: [
      "taberna-casa-bravo-1919",
      "taberna-salinas",
      "taberna-sociedad-de-plateros-san-francisco",
      "bodegas-campos",
      "taberna-regina",
      "taberna-la-fuenseca",
      "el-rincon-de-las-beatillas",
    ],
    points: 150,
  },
  {
    id: "rio",
    name: "Puentes y molinos",
    text: "El Guadalquivir de punta a punta, con los molinos que lo aprovecharon desde tiempos andalusíes.",
    stops: [
      "puente-del-arenal",
      "museo-hidraulico-molino-de-martos",
      "puente-de-miraflores-cordoba",
      "puente-romano",
      "molino-de-la-albolafia",
      "molino-de-san-antonio",
      "puente-de-san-rafael",
      "puente-de-andalucia",
    ],
    points: 250,
  },
  {
    id: "medina-azahara",
    name: "La ciudad del califa",
    text: "Al pie de la sierra, ocho kilómetros al oeste: Medina Azahara, la capital que Abderramán III levantó en el siglo X.",
    stops: ["madinat-al-zahra", "salon-de-abd-al-rahman-iii", "mezquita-de-madinat-al-zahra"],
    points: 200,
  },
];

/** The patios are not a route but a collection: any of them count. */
export const PATIO_GOAL = { id: "patios", name: "Fiesta de los Patios", target: 12, points: 200 } as const;

/** The stops of a route already discovered, and the next one to go to. */
export function routeProgress(
  route: Route,
  discovered: ReadonlySet<string>,
): { done: number; total: number; next: string | null } {
  const missing = route.stops.filter((stop) => !discovered.has(stop));
  return { done: route.stops.length - missing.length, total: route.stops.length, next: missing[0] ?? null };
}
