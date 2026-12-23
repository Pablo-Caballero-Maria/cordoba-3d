/**
 * Where the files of the city are. Their address carries the version of the city, so that a copy the browser
 * kept from an older one is never mixed with this one. Raise it whenever public/world is built again.
 */
export const WORLD_VERSION = 2;

/** The address of a file of public/world. */
export const worldFile = (path: string): string => `/world/${path}?v=${WORLD_VERSION}`;
