// Apartment flats, lift/stairs travel, and building sprites.
// A block has four flats per floor; the lift carries up to six passengers.
export const FLATS_PER_FLOOR = 4;
export const LIFT_CAPACITY = 6;

function whole(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

export function flatForHousehold(building: string, index: number) {
  const block = building.trim() || "apartment";
  const slot = Math.max(0, whole(index, 0));
  const floor = Math.floor(slot / FLATS_PER_FLOOR);
  const unit = (slot % FLATS_PER_FLOOR) + 1;
  return { building: block, floor, door: block + "-" + (floor + 1) + "0" + unit, beds: 2, toilet: true, kitchen: true };
}

export function liftTravel(from: number, to: number, working: boolean, passengers: number) {
  const start = Math.max(0, whole(from, 0));
  const end = Math.max(0, whole(to, 0));
  const floors = Math.abs(end - start);
  if (floors === 0) return { mode: "stairs", minutes: 0 };
  const riders = Math.max(1, whole(passengers, 1));
  if (!working || riders > LIFT_CAPACITY) return { mode: "stairs", minutes: floors * 2 };
  return { mode: "lift", minutes: 1 + floors };
}

// Keys cover the building kinds the town actually uses (home/playerhome
// are the apartment blocks), not only the older generic names.
export const BUILDING_SPRITES: Record<string, string> = {
  apartment: "apt-balcony", home: "apt-balcony", playerhome: "apt-balcony",
  bijli: "bijli-office", venue: "venue-hall", mandir: "mandir-shikhara", masjid: "masjid-dome",
  community_aid: "aid-centre", dealership: "showroom-glass", hospital: "hospital-cross", clinic: "hospital-cross",
  shop: "shop-awning", restaurant: "restaurant-sign", police: "police-station", school: "school-gate",
  petrol: "petrol-canopy", garage: "patel-motors", bar: "bar-neon", nightclub: "nightclub-neon",
  cafe: "cafe-awning", office: "office-block", workshop: "workshop-shed", warehouse: "warehouse-shutter",
  pharmacy: "pharmacy-cross", lot: "venue-hall", bank: "bank-pillars", firestation: "fire-station", landmark: "landmark-arch", utility: "utility-yard",
};

export function buildingSprite(kind: string, id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 5;
  return (BUILDING_SPRITES[kind.trim().toLowerCase()] || "building") + "-v" + (h + 1);
}

export function deltaSnapshot(prev: any, next: any) {
  const out: any = {};
  for (const k of Object.keys(next || {})) {
    if (JSON.stringify(prev?.[k]) !== JSON.stringify(next[k])) out[k] = next[k];
  }
  for (const k of Object.keys(prev || {})) {
    if (!(k in (next || {}))) out[k] = undefined;
  }
  return out;
}
