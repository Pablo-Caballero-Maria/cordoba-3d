/**
 * The numbers the pipeline uses for kinds of things (pipeline/src/cordoba_pipeline: buildings.py,
 * fronts.py, looks.py, ground.py, trees.py, props.py). Both sides must agree.
 */

export const Style = {
  Whitewashed: 0,
  Stone: 1,
  Plaster: 2,
  Brick: 3,
  Modern: 4,
  Industrial: 5,
  Glass: 6,
  Villa: 7,
  Plain: 8,
  Arcaded: 9,
  // Only in the game: things drawn with the buildings' material.
  Hedge: 10,
  Fence: 11,
  Ashlar: 12,
} as const;

export const Cover = { Terrace: 0, Tiles: 1, Metal: 2, Stone: 3, ClayTerrace: 4 } as const;

/** What a wall looks at. */
export const Face = { Street: 0, Yard: 1, Blank: 2 } as const;

/** What the walls of a building are made of. */
export const Material = {
  Plaster: 0,
  Brick: 1,
  Ashlar: 2,
  Concrete: 3,
  Sheet: 4,
  Glass: 5,
  Tile: 6,
} as const;

/** What a façade has: bits that add up. */
export const Trait = {
  Balconies: 1,
  Grilles: 2,
  Blinds: 4,
  Awnings: 8,
  Glazed: 16,
  Solid: 32,
  Shops: 64,
  Framed: 128,
} as const;

/** What a sign announces. */
export const Trade = { Shop: 0, Food: 1, Pharmacy: 2, Bank: 3, Hotel: 4, Office: 5 } as const;

/** What a street is covered with. */
export const Paving = { Asphalt: 0, Slabs: 1, Setts: 2, Pebbles: 3, Earth: 4 } as const;

export const Surface = {
  Grass: 0,
  Park: 1,
  Wood: 2,
  Dirt: 3,
  Plaza: 4,
  Parking: 5,
  Pitch: 6,
  Court: 7,
  Playground: 8,
  Pool: 9,
  Water: 10,
  Farm: 11,
  Flowers: 12,
  Concrete: 13,
  Waste: 14,
  Cemetery: 15,
  Ballast: 16,
  Setts: 17,
  Pebbles: 18,
} as const;

export const Way = {
  Motorway: 0,
  Primary: 1,
  Secondary: 2,
  Tertiary: 3,
  Residential: 4,
  Living: 5,
  Service: 6,
  Pedestrian: 7,
  Footway: 8,
  Cycleway: 9,
  Steps: 10,
  Path: 11,
  Rail: 12,
} as const;

export const Barrier = { Wall: 0, CityWall: 1, Hedge: 2, Fence: 3, Retaining: 4 } as const;

export const Species = {
  Broadleaf: 0,
  Orange: 1,
  Palm: 2,
  Cypress: 3,
  Pine: 4,
  HolmOak: 5,
  Olive: 6,
  Poplar: 7,
} as const;
export const SPECIES_COUNT = 8;

export const Prop = {
  Lamp: 0,
  Lantern: 1,
  Bench: 2,
  Signal: 3,
  Bin: 4,
  Container: 5,
  BusStop: 6,
  Fountain: 7,
  Bollard: 8,
  BikeRack: 9,
  Car: 10,
  Crossing: 11,
  DrinkingWater: 12,
  Table: 13,
  Parasol: 14,
} as const;

/** What the cadastre says a building is used for, in Spanish. */
export const USES: Record<string, string> = {
  residential: "Residencial",
  agriculture: "Agrario",
  industrial: "Industrial",
  office: "Oficinas",
  retail: "Comercial",
  publicServices: "Servicios públicos",
};
