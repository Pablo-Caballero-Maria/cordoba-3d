/** What the site is called and where it lives. */

export const SITE = {
  name: "Córdoba 3D",
  title: "Córdoba 3D · la ciudad como un videojuego",
  description:
    "Recorre Córdoba a pie, en coche o a vista de dron: la ciudad entera en 3D, reconstruida con datos abiertos del Catastro, el IGN, OpenStreetMap y el Ayuntamiento.",
} as const;

/** The site's address: the production domain on Vercel, else this computer. */
export function siteUrl(env: Partial<Record<string, string>> = process.env): URL {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL ?? env.VERCEL_URL;
  return new URL(host ? `https://${host}` : "http://localhost:3000");
}
