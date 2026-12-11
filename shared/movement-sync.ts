import type { Actor, Vehicle, WorldState } from './types';

/**
 * Compact high-frequency movement channel.
 *
 * The full world snapshot is hundreds of KB (phone, economy, messages,
 * furniture, every NPC record). Sending it often enough for smooth driving
 * makes the client hitch parsing/rendering it. Positions therefore travel
 * separately at 20 Hz as short tuples, only for entities that actually
 * moved/turned/changed zone since the previous packet. The full snapshot
 * drops to 1 Hz and remains authoritative for everything else.
 *
 * Tuple shapes (positions rounded to 1/100 tile):
 *   actor:   [id, x, y, zone, facing, vehicleId?]
 *   vehicle: [id, x, y, zone, facing, driverId?]
 *   animal:  [id, x, y, zone, facing]
 *
 * Payload budget: every serialized movement packet is at most
 * MOVEMENT_PACKET_MAX_BYTES (12 KB) of UTF-8 JSON. A force/full packet for
 * the whole town no longer fits as the map and population grow, so tuples
 * are admitted in viewport-priority order for the viewing player (see
 * MovementEncoder.encode) and the tail is dropped from this packet.
 * Dropped tuples are NOT marked sent: they stay dirty and are retried on
 * the next packet, so a burst drains over successive 20 Hz packets with
 * the entities nearest/most relevant to the viewer arriving first. The
 * 1 Hz full snapshot remains the backstop for anything starved by a
 * continuously busy viewport. The budget applies to this channel only;
 * the full snapshot (furniture, phone, economy) cannot fit 12 KB and is
 * deliberately not capped here (see server/snapshot.ts).
 */
export const MOVEMENT_PACKET_MAX_BYTES = 12000;

export type MovementTuple = [string, number, number, string, string, (string | undefined)?];
export interface MovementPacket {
  type: 'movement';
  seq: number;
  minutes: number;
  speed: number;
  actors: MovementTuple[];
  vehicles: MovementTuple[];
  animals: MovementTuple[];
}

const round = (value: number) => Math.round(value * 100) / 100;
const utf8 = new TextEncoder();
const byteLength = (text: string) => utf8.encode(text).length;

type Pose = { x: number; y: number; zone: string; facing: string; link?: string };
type Candidate = {
  kind: 'actors' | 'vehicles' | 'animals';
  key: string;
  pose: Pose;
  tuple: MovementTuple;
  /** Lower is sent sooner. */
  tier: number;
  /** Tie-break inside a tier; smaller is sent sooner. */
  rank: number;
  /** Stable original order, final tie-break. */
  order: number;
};

/**
 * Priority tiers (lower travels first):
 *   0 viewer and the vehicle they are in
 *   1 active incidents: wanted actors, incident/emergency/police-team
 *     participants and their vehicles, pursuing vehicles
 *   2 same zone as the viewer within VIEWPORT_RADIUS tiles, nearest first
 *   3 key contacts (contacts, relationships, spouse, household) elsewhere,
 *     strongest relationship first — a contact beats a same-zone stranger
 *     who is far outside the viewport
 *   4 same zone beyond the viewport radius, nearest first
 *   5 off-zone police/paramedic/firefighter actors and emergency vehicles
 *   6 everyone else (coordinates are per-zone, so cross-zone distance is
 *     meaningless; original order is kept)
 */
const TIER = { self: 0, incident: 1, viewport: 2, contact: 3, sameZoneFar: 4, emergency: 5, rest: 6 } as const;
/** Tiles; comfortably covers the visible screen at any zoom. */
/** Matches the Phase 3 full-simulation radius: full movement detail
 *  within 35 tiles / same building, lightweight beyond it. The 12 KB
 *  packet cap above is unchanged. */
const VIEWPORT_RADIUS = 35;
const CLOSED_INCIDENT = new Set(['resolved', 'completed', 'cancelled', 'closed']);
const EMERGENCY_ROLES = new Set(['police', 'paramedic', 'firefighter']);

/**
 * Remembers the last pose sent per entity so idle entities cost nothing.
 * One encoder per viewing player: priority (and therefore which tuples
 * survive the 12 KB budget) depends on who is looking, and a tuple dropped
 * for one viewer must stay dirty for that viewer even if another viewer
 * already received it.
 */
export class MovementEncoder {
  private last = new Map<string, Pose>();
  private seq = 0;

  encode(state: WorldState, force = false, viewerId?: string): MovementPacket {
    const viewer = viewerId ? state.players[viewerId] || state.npcs[viewerId] : undefined;

    // Key contacts of the viewer.
    const contacts = new Set<string>();
    if (viewer) {
      for (const id of viewer.contacts || []) contacts.add(id);
      for (const id of Object.keys(viewer.relationships || {})) contacts.add(id);
      if (viewer.marriedTo) contacts.add(viewer.marriedTo);
      if (viewer.householdId) {
        for (const id of state.households?.[viewer.householdId]?.memberIds || []) contacts.add(id);
      }
      contacts.delete(viewer.id);
    }

    // Actors/vehicles tied to something happening right now.
    const incidentActors = new Set<string>();
    const incidentVehicles = new Set<string>();
    for (const incident of state.incidents || []) {
      if (CLOSED_INCIDENT.has(incident.status)) continue;
      for (const id of [incident.actorId, incident.suspectId, incident.responderId, incident.rangdariTargetId]) {
        if (id) incidentActors.add(id);
      }
      if (incident.vehicleId) incidentVehicles.add(incident.vehicleId);
    }
    for (const call of state.emergencyCalls || []) {
      if (call.status === 'resolved') continue;
      incidentActors.add(call.callerId);
      if (call.actorId) incidentActors.add(call.actorId);
    }
    for (const team of state.policeTeams || []) {
      if (team.suspectId) incidentActors.add(team.suspectId);
      for (const id of team.officerIds || []) incidentActors.add(id);
      for (const id of team.vehicleIds || []) incidentVehicles.add(id);
    }

    const distance = (x: number, y: number) => viewer ? Math.hypot(x - viewer.x, y - viewer.y) : 0;
    const sameZone = (zone: string) => !!viewer && zone === viewer.zone;
    const zoneTier = (zone: string, x: number, y: number) => {
      const rank = distance(x, y);
      return { tier: rank <= VIEWPORT_RADIUS ? TIER.viewport : TIER.sameZoneFar, rank };
    };

    const actorTier = (actor: Actor): { tier: number; rank: number } => {
      if (viewer && actor.id === viewer.id) return { tier: TIER.self, rank: 0 };
      if (incidentActors.has(actor.id) || (actor.wanted || 0) > 0) {
        return { tier: TIER.incident, rank: sameZone(actor.zone) ? distance(actor.x, actor.y) : Number.MAX_SAFE_INTEGER };
      }
      if (sameZone(actor.zone) && distance(actor.x, actor.y) <= VIEWPORT_RADIUS) return zoneTier(actor.zone, actor.x, actor.y);
      if (contacts.has(actor.id)) {
        const rel = viewer?.relationships?.[actor.id];
        // Strongest relationship first; no record (plain contact) last.
        return { tier: TIER.contact, rank: rel ? -(rel.trust + rel.affection) : 0 };
      }
      if (sameZone(actor.zone)) return zoneTier(actor.zone, actor.x, actor.y);
      if (actor.role && EMERGENCY_ROLES.has(actor.role)) return { tier: TIER.emergency, rank: 0 };
      return { tier: TIER.rest, rank: 0 };
    };

    const candidates: Candidate[] = [];
    let order = 0;
    const collect = (
      kind: Candidate['kind'],
      prefix: string,
      entries: Iterable<{ id: string; x: number; y: number; zone: string; facing: string; link?: string }>,
      priority: (entry: { id: string; x: number; y: number; zone: string; link?: string }) => { tier: number; rank: number },
    ) => {
      for (const entry of entries) {
        const key = prefix + entry.id;
        const prev = this.last.get(key);
        const moved = !prev || prev.zone !== entry.zone || prev.facing !== entry.facing
          || prev.link !== entry.link
          || Math.abs(prev.x - entry.x) > 0.004 || Math.abs(prev.y - entry.y) > 0.004;
        if (!force && !moved) continue;
        const { tier, rank } = priority(entry);
        candidates.push({
          kind, key, tier, rank, order: order++,
          pose: { x: entry.x, y: entry.y, zone: entry.zone, facing: entry.facing, link: entry.link },
          tuple: entry.link
            ? [entry.id, round(entry.x), round(entry.y), entry.zone, entry.facing, entry.link]
            : [entry.id, round(entry.x), round(entry.y), entry.zone, entry.facing],
        });
      }
    };

    const actors = [...Object.values(state.npcs), ...Object.values(state.players)];
    const actorPriority = new Map(actors.map(actor => [actor.id, actorTier(actor)]));
    collect('actors', 'a:',
      actors.map(actor => ({ ...actor, link: actor.vehicle || actor.ridingVehicleId })),
      entry => actorPriority.get(entry.id)!);
    collect('vehicles', 'v:',
      state.vehicles.map(vehicle => ({ ...vehicle, link: vehicle.driver })),
      entry => {
        const vehicle = entry as Vehicle & { link?: string };
        if (viewer && (viewer.vehicle === vehicle.id || viewer.ridingVehicleId === vehicle.id)) {
          return { tier: TIER.self, rank: 0 };
        }
        if (incidentVehicles.has(vehicle.id) || vehicle.pursuit) {
          return { tier: TIER.incident, rank: sameZone(vehicle.zone) ? distance(vehicle.x, vehicle.y) : Number.MAX_SAFE_INTEGER };
        }
        // A vehicle travels with its driver/occupants: a contact's or a
        // wanted driver's car is as relevant as the driver.
        let best: { tier: number; rank: number } = sameZone(vehicle.zone)
          ? zoneTier(vehicle.zone, vehicle.x, vehicle.y)
          : { tier: TIER.rest, rank: 0 };
        for (const id of [vehicle.driver, ...(vehicle.occupants || [])]) {
          const occupant = id ? actorPriority.get(id) : undefined;
          if (occupant && (occupant.tier < best.tier || (occupant.tier === best.tier && occupant.rank < best.rank))) {
            best = occupant;
          }
        }
        if (best.tier === TIER.rest
          && /ambulance|police|fire/i.test(`${vehicle.kind} ${vehicle.id}`)) {
          best = { tier: TIER.emergency, rank: 0 };
        }
        return best;
      });
    collect('animals', 'n:', state.animals || [], entry => {
      const animal = entry as { zone: string; x: number; y: number; owner?: string };
      if (sameZone(animal.zone) && distance(animal.x, animal.y) <= VIEWPORT_RADIUS) {
        return zoneTier(animal.zone, animal.x, animal.y);
      }
      if (animal.owner && (animal.owner === viewerId || contacts.has(animal.owner))) {
        return { tier: TIER.contact, rank: 0 };
      }
      if (sameZone(animal.zone)) return zoneTier(animal.zone, animal.x, animal.y);
      return { tier: TIER.rest, rank: 0 };
    });

    candidates.sort((a, b) => a.tier - b.tier || a.rank - b.rank || a.order - b.order);

    const packet: MovementPacket = {
      type: 'movement', seq: ++this.seq,
      minutes: round(state.minutes), speed: state.speed,
      actors: [], vehicles: [], animals: [],
    };
    // Exact serialized-size accounting: skeleton bytes plus, per admitted
    // tuple, its JSON bytes and a separating comma when its array is
    // already non-empty. Admission stops at the first tuple that would
    // bust the budget (strict priority cutoff); the rest stay dirty.
    let bytes = byteLength(JSON.stringify(packet));
    for (const candidate of candidates) {
      const cost = byteLength(JSON.stringify(candidate.tuple))
        + (packet[candidate.kind].length ? 1 : 0);
      if (bytes + cost > MOVEMENT_PACKET_MAX_BYTES) {
        // A tuple that could never fit even an empty packet must not block
        // everything behind it forever; skip just that one.
        if (cost > MOVEMENT_PACKET_MAX_BYTES) continue;
        break;
      }
      bytes += cost;
      packet[candidate.kind].push(candidate.tuple);
      // Only admitted tuples are marked sent. Dropped ones keep their old
      // (or absent) last pose, so the next encode retries them even if
      // they have since stopped moving.
      this.last.set(candidate.key, candidate.pose);
    }
    return packet;
  }

  /** Forget poses (e.g. after a full snapshot resync) so the next packet is complete. */
  reset() { this.last.clear(); }
}

/**
 * Apply a movement packet onto the client's copy of the world in place.
 * Returns true when a zone/link changed, meaning derived indexes
 * (actors-by-zone etc.) need rebuilding; pure position updates do not.
 */
export function applyMovementPacket(state: WorldState, packet: MovementPacket): boolean {
  let structural = false;
  state.minutes = packet.minutes;
  state.speed = packet.speed;
  for (const [id, x, y, zone, facing, vehicle] of packet.actors) {
    const actor = state.npcs[id] || state.players[id];
    if (!actor) { structural = true; continue; }
    if (actor.zone !== zone || (actor.vehicle || actor.ridingVehicleId) !== vehicle) structural = true;
    actor.x = x; actor.y = y; actor.zone = zone; actor.facing = facing;
    // vehicle vs ridingVehicleId distinction is resolved by the next full
    // snapshot; for rendering both mean "inside that vehicle".
    if (vehicle) { if (!actor.vehicle && !actor.ridingVehicleId) actor.vehicle = vehicle; }
    else { actor.vehicle = undefined; actor.ridingVehicleId = undefined; }
  }
  for (const [id, x, y, zone, facing, driver] of packet.vehicles) {
    const vehicle = state.vehicles.find(entry => entry.id === id);
    if (!vehicle) { structural = true; continue; }
    if (vehicle.zone !== zone || vehicle.driver !== driver) structural = true;
    vehicle.x = x; vehicle.y = y; vehicle.zone = zone; vehicle.facing = facing; vehicle.driver = driver;
  }
  for (const [id, x, y, zone, facing] of packet.animals) {
    const animal = (state.animals || []).find(entry => entry.id === id);
    if (!animal) { structural = true; continue; }
    if (animal.zone !== zone) structural = true;
    animal.x = x; animal.y = y; animal.zone = zone; animal.facing = facing;
  }
  return structural;
}

export function isMovementPacket(value: unknown): value is MovementPacket {
  if (!value || typeof value !== 'object') return false;
  const packet = value as MovementPacket;
  return packet.type === 'movement' && Number.isFinite(packet.seq)
    && Array.isArray(packet.actors) && Array.isArray(packet.vehicles) && Array.isArray(packet.animals);
}
