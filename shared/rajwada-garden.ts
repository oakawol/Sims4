import type { Point, Prop } from './types';
import { seatSlots, type SeatSlot } from './seating';

/**
 * Rajwada Courtyard Garden — pure layout data for the open-air garden that
 * replaces the old indoor landmark room (zone `rajwada`, interior 24x18).
 *
 * The garden is a walled courtyard: a low brick-stone balustrade with
 * hedges and arched iron gates on all four sides (the south arch is the
 * EXIT), a circular cobblestone plaza with a tiered fountain at the
 * centre, cobblestone paths running N/S/E/W from the plaza to the gates,
 * four grass quadrants, two patio sofa lounges on the east lawns and an
 * Indori chaat cart on the west lawn.
 *
 * Weekend/event code should gather people with the exported points below
 * instead of hard-coding coordinates: `RAJWADA_FOUNTAIN_GATHER_POINTS`,
 * `rajwadaSeatPoints()`, `RAJWADA_CHAAT_CART` and `RAJWADA_LOUNGES`.
 */

export const RAJWADA_GARDEN_ID = 'rajwada';
export const RAJWADA_GARDEN_NAME = 'Rajwada Courtyard Garden';
export const RAJWADA_GARDEN_TITLE = 'RAJWADA COURTYARD GARDEN';
export const RAJWADA_GARDEN_SIZE = { width: 24, height: 18 } as const;
/** Spawn sits on the south path, just inside the EXIT archway. */
export const RAJWADA_GARDEN_SPAWN: Point = { x: 12, y: 16 };
export const RAJWADA_GARDEN_EXIT: Point = { x: 12, y: 17.4 };

export interface GardenRect { x: number; y: number; w: number; h: number }

/** Centre of the circular plaza / fountain. */
export const RAJWADA_PLAZA_CENTRE: Point = { x: 12, y: 9 };
export const RAJWADA_PLAZA_RADIUS = 4.2;
export const RAJWADA_FOUNTAIN: GardenRect = { x: 10.5, y: 7.5, w: 3, h: 3 };

/** Cobblestone paths from the plaza to each gate (visual ground rects). */
export const RAJWADA_PATHS: Record<'north' | 'south' | 'east' | 'west', GardenRect> = {
  north: { x: 11, y: 0.6, w: 2, h: 8.4 },
  south: { x: 11, y: 9, w: 2, h: 8.4 },
  west: { x: 0.6, y: 8, w: 11.4, h: 2 },
  east: { x: 12, y: 8, w: 11.4, h: 2 },
};

/** The four grass quadrants between the paths. */
export const RAJWADA_QUADRANTS: Record<'northWest' | 'northEast' | 'southWest' | 'southEast', GardenRect> = {
  northWest: { x: 1.1, y: 1.1, w: 9.9, h: 6.9 },
  northEast: { x: 13, y: 1.1, w: 9.9, h: 6.9 },
  southWest: { x: 1.1, y: 10, w: 9.9, h: 6.9 },
  southEast: { x: 13, y: 10, w: 9.9, h: 6.9 },
};

/** Paved patio under each east-lawn sofa lounge. */
export const RAJWADA_LOUNGES = [
  { id: 'lounge-ne', patio: { x: 15.4, y: 1.7, w: 7.3, h: 5.6 } as GardenRect, sofaId: 'rajwada:lounge-ne-sofa' },
  { id: 'lounge-se', patio: { x: 15.4, y: 10.7, w: 7.3, h: 5.6 } as GardenRect, sofaId: 'rajwada:lounge-se-sofa' },
] as const;

/**
 * Indori chaat cart on the west (north-west) lawn. Buying is not wired
 * yet: the shared `buy` command needs a SHOP_LOCATIONS entry plus a staff
 * NPC whose workplace is this zone, so for now the cart is a labelled
 * counter prop and these points are the hook for the weekend/vendor work.
 */
export const RAJWADA_CHAAT_CART = {
  propId: 'rajwada:chaat-cart',
  rect: { x: 2.2, y: 3.2, w: 2.6, h: 1.6 } as GardenRect,
  /** Where the vendor stands, behind the cart on its west side. */
  vendorPoint: { x: 1.7, y: 4 } as Point,
  /** Customer queue spots in front of the cart, nearest first. */
  queuePoints: [{ x: 5.8, y: 4 }, { x: 6.8, y: 4 }, { x: 5.8, y: 5.2 }] as Point[],
  menu: ['poha', 'jalebi', 'samosa', 'chai'] as const,
} as const;

/** Ring of standing spots around the fountain for gatherings/photos. */
export const RAJWADA_FOUNTAIN_GATHER_POINTS: Point[] = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
  return {
    x: RAJWADA_PLAZA_CENTRE.x + Math.cos(angle) * 3.4,
    y: RAJWADA_PLAZA_CENTRE.y + Math.sin(angle) * 3.4,
  };
});

const p = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1, rotation?: number): Prop =>
  ({ id: `rajwada:${id}`, kind, name, x, y, w, h, ...(rotation ? { rotation } : {}) });

/**
 * Every garden prop. Seat props use the shared seating kinds (`sofa` for
 * patio sofas and garden benches, `chair` for armchairs) so the generic
 * sit/stand interaction works unchanged. Fountain, balustrade, hedges,
 * trees, lamps, bins, flowerbeds, tables and the cart are solid through
 * the normal prop collision; arches are `door` kind (walk-through),
 * picnic blankets are walkable ground cloths and potted plants are the
 * usual non-solid `plant` kind. No indoor props (toilet/sink/shower/
 * counter-as-shop/bed/desk/shelf) belong here — the one `counter` is the
 * chaat cart.
 */
export const RAJWADA_GARDEN_PROPS: Prop[] = [
  // South EXIT archway plus decorative arched iron gates N/E/W.
  p('exit', 'door', 'Exit to street', 11, 16.8, 2, 1.2),
  p('gate-north', 'door', 'North iron gate', 10.9, 0.4, 2.2, 0.9),
  p('gate-west', 'door', 'West iron gate', 0.4, 7.9, 0.9, 2.2, 90),
  p('gate-east', 'door', 'East iron gate', 22.7, 7.9, 0.9, 2.2, 90),
  // Low brick-stone balustrade around the courtyard, gaps at the gates.
  p('balustrade-nw', 'wall', 'Brick-stone balustrade', 0.6, 0.6, 10.2, 0.5),
  p('balustrade-ne', 'wall', 'Brick-stone balustrade', 13.2, 0.6, 10.2, 0.5),
  p('balustrade-sw', 'wall', 'Brick-stone balustrade', 0.6, 16.9, 10.2, 0.5),
  p('balustrade-se', 'wall', 'Brick-stone balustrade', 13.2, 16.9, 10.2, 0.5),
  p('balustrade-wn', 'wall', 'Brick-stone balustrade', 0.6, 1.1, 0.5, 6.7),
  p('balustrade-ws', 'wall', 'Brick-stone balustrade', 0.6, 10.2, 0.5, 6.7),
  p('balustrade-en', 'wall', 'Brick-stone balustrade', 22.9, 1.1, 0.5, 6.7),
  p('balustrade-es', 'wall', 'Brick-stone balustrade', 22.9, 10.2, 0.5, 6.7),
  // Trimmed hedges just inside the north and south balustrade.
  p('hedge-nw', 'hedge', 'Trimmed hedge', 1.4, 1.3, 4, 0.6),
  p('hedge-ne', 'hedge', 'Trimmed hedge', 18.6, 1.3, 4, 0.6),
  p('hedge-sw', 'hedge', 'Trimmed hedge', 1.4, 16, 4, 0.6),
  p('hedge-se', 'hedge', 'Trimmed hedge', 18.6, 16, 4, 0.6),
  // Tiered fountain at the plaza centre.
  p('fountain', 'fountain', 'Rajwada courtyard fountain', RAJWADA_FOUNTAIN.x, RAJWADA_FOUNTAIN.y, RAJWADA_FOUNTAIN.w, RAJWADA_FOUNTAIN.h),
  // Flowerbeds at the four plaza corners.
  p('flowerbed-nw', 'flowerbed', 'Marigold flowerbed', 8.8, 6.6, 2, 0.9),
  p('flowerbed-ne', 'flowerbed', 'Rose flowerbed', 14, 5, 1.8, 0.8),
  p('flowerbed-sw', 'flowerbed', 'Marigold flowerbed', 8.6, 11.7, 2, 0.9),
  p('flowerbed-se', 'flowerbed', 'Rose flowerbed', 14, 12.2, 1.8, 0.8),
  // Indori chaat cart on the west lawn (see RAJWADA_CHAAT_CART).
  p('chaat-cart', 'counter', 'Indori chaat cart · poha, jalebi, samosa, chai',
    RAJWADA_CHAAT_CART.rect.x, RAJWADA_CHAAT_CART.rect.y, RAJWADA_CHAAT_CART.rect.w, RAJWADA_CHAAT_CART.rect.h),
  // North-east patio lounge: aligned sofa + armchairs facing the plaza
  // side, coffee table in front, potted plants at the front corners.
  p('lounge-ne-sofa', 'sofa', 'Patio sofa', 17.1, 2, 3, 1),
  p('lounge-ne-armchair-w', 'chair', 'Patio armchair', 15.9, 2.1, 0.9, 0.9),
  p('lounge-ne-armchair-e', 'chair', 'Patio armchair', 20.3, 2.1, 0.9, 0.9),
  p('lounge-ne-table', 'table', 'Patio coffee table', 17.6, 4.1, 2, 1),
  p('lounge-ne-pot-w', 'plant', 'Potted plant', 15.9, 5.8, 0.8, 0.8),
  p('lounge-ne-pot-e', 'plant', 'Potted plant', 20.9, 5.8, 0.8, 0.8),
  // South-east patio lounge, mirrored to face north.
  p('lounge-se-sofa', 'sofa', 'Patio sofa', 17.1, 15, 3, 1, 180),
  p('lounge-se-armchair-w', 'chair', 'Patio armchair', 15.9, 15, 0.9, 0.9, 180),
  p('lounge-se-armchair-e', 'chair', 'Patio armchair', 20.3, 15, 0.9, 0.9, 180),
  p('lounge-se-table', 'table', 'Patio coffee table', 17.6, 12.9, 2, 1),
  p('lounge-se-pot-w', 'plant', 'Potted plant', 15.9, 11.3, 0.8, 0.8),
  p('lounge-se-pot-e', 'plant', 'Potted plant', 20.9, 11.3, 0.8, 0.8),
  // Garden benches around the plaza and lawns (sofa kind = sittable).
  p('bench-north', 'sofa', 'Garden bench', 7.4, 2.2, 2.4, 1),
  p('bench-nw', 'sofa', 'Garden bench', 4.2, 6.4, 2.6, 1),
  p('bench-sw', 'sofa', 'Garden bench', 4.2, 10.6, 2.6, 1, 180),
  p('bench-south', 'sofa', 'Garden bench', 7.4, 14.8, 2.4, 1, 180),
  // Shade trees (solid trunks, canopy drawn above).
  p('tree-nw', 'tree', 'Shade tree', 10.1, 3.6, 0.9, 0.9),
  p('tree-ne', 'tree', 'Shade tree', 21.6, 2, 1, 1),
  p('tree-sw', 'tree', 'Shade tree', 2, 14.6, 1, 1),
  p('tree-se', 'tree', 'Shade tree', 21.6, 15, 1, 1),
  // Vintage lamps at the plaza corners and lounge entries.
  p('lamp-nw', 'lamp', 'Vintage garden lamp', 10.2, 5.8, 0.5, 0.5),
  p('lamp-ne', 'lamp', 'Vintage garden lamp', 15.5, 6.9, 0.5, 0.5),
  p('lamp-sw', 'lamp', 'Vintage garden lamp', 7.9, 11.9, 0.5, 0.5),
  p('lamp-se', 'lamp', 'Vintage garden lamp', 15.5, 10.6, 0.5, 0.5),
  // Litter bins by the cart, lounges and south lawn.
  p('bin-cart', 'bin', 'Litter bin', 5.1, 3.4, 0.6, 0.6),
  p('bin-ne', 'bin', 'Litter bin', 21.9, 6.4, 0.6, 0.6),
  p('bin-se', 'bin', 'Litter bin', 21.9, 11, 0.6, 0.6),
  p('bin-south', 'bin', 'Litter bin', 10.2, 14.8, 0.6, 0.6),
  // Picnic blankets on the west lawns (walkable ground cloths).
  p('blanket-nw', 'blanket', 'Picnic blanket', 6.9, 4.7, 2.4, 1.6),
  p('blanket-sw', 'blanket', 'Picnic blanket', 5.8, 12.6, 2.4, 1.6),
  // Potted plants flanking the north gate and the garden sign by the
  // south path.
  p('pot-gate-w', 'plant', 'Potted plant', 10.2, 1.6, 0.7, 0.7),
  p('pot-gate-e', 'plant', 'Potted plant', 13.1, 1.6, 0.7, 0.7),
  p('sign', 'sign', 'Rajwada Courtyard Garden sign', 13.6, 14.6, 1.2, 0.6),
];

/** Prop kinds that must never appear in the open-air garden. */
export const RAJWADA_INDOOR_PROP_KINDS = [
  'toilet', 'sink', 'shower', 'bed', 'desk', 'shelf', 'wardrobe', 'fridge',
  'stove', 'television', 'medical', 'cell', 'workbench', 'espresso', 'atm',
] as const;

export interface RajwadaSeatPoint extends SeatSlot { propId: string; propName: string }

/** Every sittable slot in the garden, for weekend/event seating. */
export function rajwadaSeatPoints(props: Prop[] = RAJWADA_GARDEN_PROPS): RajwadaSeatPoint[] {
  return props.flatMap(prop => seatSlots(prop, props)
    .map(slot => ({ ...slot, propId: prop.id, propName: prop.name })));
}
