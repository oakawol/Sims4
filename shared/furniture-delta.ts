import type { Prop, WorldState } from './types';
import { TOWN } from './world';

/**
 * Furniture delta projection.
 *
 * Every interior starts as a clone of the building's authored props
 * (~5,700 props, ~700 KB of JSON at 450 residents). Sending/saving that
 * verbatim in every 1 Hz snapshot and every SQLite save was the single
 * largest payload cost. Zones that still match their authored defaults
 * are omitted; the receiver (client connection, Simulation constructor)
 * backfills them from the same authored data both sides already ship.
 * Zones the player edited, or where beds were reserved/added, differ
 * from defaults and are sent whole, so behaviour is unchanged.
 */

const propSignature = (prop: Prop): string =>
  `${prop.id}|${prop.kind}|${prop.name}|${prop.x}|${prop.y}|${prop.w || 0}|${prop.h || 0}|${prop.rotation || 0}|${prop.bedReservedFor || ''}|${prop.bedCapacity || 0}|${prop.bedVariant || ''}|${prop.flatId || ''}`;

const zoneSignature = (props: Prop[]): string => props.map(propSignature).join(';');

const defaultSignatures = new Map<string, string>();
const defaultProps = new Map<string, Prop[]>();
const defaultById = new Map<string, Map<string, Prop>>();
const defaultPropSignatures = new Map<string, Map<string, string>>();
for (const building of TOWN.buildings) {
  defaultSignatures.set(building.id, zoneSignature(building.interior.props));
  defaultProps.set(building.id, building.interior.props);
  defaultById.set(building.id, new Map(building.interior.props.map(prop => [prop.id, prop])));
  defaultPropSignatures.set(building.id, new Map(building.interior.props.map(prop => [prop.id, propSignature(prop)])));
}

/** True when a zone's props are exactly the authored defaults. */
export function isDefaultFurnitureZone(zone: string, props: Prop[] | undefined): boolean {
  if (!props) return true;
  const signature = defaultSignatures.get(zone);
  if (signature === undefined) return false;
  if (props.length !== (defaultProps.get(zone)?.length || 0)) return false;
  return zoneSignature(props) === signature;
}

/** Only the zones that differ from authored defaults. */
export function furnitureDelta(furniture: Record<string, Prop[]> | undefined): Record<string, Prop[]> {
  const delta: Record<string, Prop[]> = {};
  for (const [zone, props] of Object.entries(furniture || {})) {
    if (!isDefaultFurnitureZone(zone, props)) delta[zone] = props;
  }
  return delta;
}

let defaultFurnitureCache: Record<string, Prop[]> | undefined;
/** Authored defaults for every zone (shared, treat as read-only). */
export function defaultFurniture(): Record<string, Prop[]> {
  defaultFurnitureCache ??= Object.fromEntries(
    TOWN.buildings.map(building => [building.id, structuredClone(building.interior.props)]),
  );
  return defaultFurnitureCache;
}

/** Fill omitted zones from authored defaults (delta receiver side). */
export function backfillFurniture(state: WorldState): void {
  state.furniture ||= {};
  const defaults = defaultFurniture();
  for (const zone of Object.keys(defaults)) {
    if (!state.furniture[zone]) state.furniture[zone] = structuredClone(defaults[zone]);
  }
}

/** Client-side: expand a delta snapshot without cloning defaults. */
export function expandFurnitureDelta(delta: Record<string, Prop[]> | undefined): Record<string, Prop[]> {
  return { ...defaultFurniture(), ...(delta || {}) };
}

/**
 * Prop-level delta for snapshots: only props that differ from authored
 * defaults, plus tombstones for removed default props. A zone where a
 * few beds were reserved sends those beds, not all 900 props.
 */
export function furniturePropDelta(furniture: Record<string, Prop[]> | undefined): Record<string, Prop[]> {
  const delta: Record<string, Prop[]> = {};
  for (const [zone, props] of Object.entries(furniture || {})) {
    const defaults = defaultProps.get(zone);
    if (!defaults) { delta[zone] = props; continue; }
    const authoredById = defaultById.get(zone)!;
    const authoredSignatures = defaultPropSignatures.get(zone)!;
    const changed: Prop[] = [];
    const seen = new Set<string>();
    for (const prop of props) {
      seen.add(prop.id);
      if (!authoredById.has(prop.id) || propSignature(prop) !== authoredSignatures.get(prop.id)) changed.push(prop);
    }
    for (const authored of defaults) {
      if (!seen.has(authored.id)) changed.push({ id: authored.id, kind: '__removed', name: '', x: 0, y: 0 });
    }
    if (changed.length) delta[zone] = changed;
  }
  return delta;
}

/** Expand a prop-level snapshot delta over authored defaults. */
export function expandFurniturePropDelta(delta: Record<string, Prop[]> | undefined): Record<string, Prop[]> {
  const defaults = defaultFurniture();
  const expanded: Record<string, Prop[]> = { ...defaults };
  for (const [zone, changed] of Object.entries(delta || {})) {
    const base = defaults[zone];
    if (!base) { expanded[zone] = changed.filter(prop => prop.kind !== '__removed'); continue; }
    const byId = new Map(base.map(prop => [prop.id, prop]));
    for (const prop of changed) {
      if (prop.kind === '__removed') byId.delete(prop.id);
      else byId.set(prop.id, prop);
    }
    expanded[zone] = [...byId.values()];
  }
  return expanded;
}
