import { ensureRentals, rentalTick } from '../shared/housing';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import { isOpen } from '../shared/pathfinding';
import type { Prop, WorldState } from '../shared/types';

// A save fixture from the original four-bed rental, independent of the new layout.
function oldRental(): Prop[] {
  const prop = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1): Prop => ({ id: `playerhome:${id}`, kind, name, x, y, w, h });
  return [
    prop('exit', 'door', 'Exit to street', 12, 17),
    prop('toilet', 'toilet', 'Toilet', 21, 12),
    prop('sink', 'sink', 'Wash hands', 21, 10),
    prop('plant1', 'plant', 'Money plant', 1, 1),
    prop('bed1', 'bed', 'Bed', 3, 3, 2, 3),
    prop('bed2', 'bed', 'Bed', 8, 3, 2, 3),
    prop('bed3', 'bed', 'Bed', 15, 3, 2, 3),
    prop('bed4', 'bed', 'Bed', 19, 3, 2, 3),
    prop('fridge', 'fridge', 'Food storage', 2, 11, 1, 2),
    prop('stove', 'stove', 'Cook a meal', 4, 11, 2),
    prop('table', 'table', 'Dining table', 8, 11, 2, 2),
    prop('sofa', 'sofa', 'Relax together', 13, 10, 3),
    prop('desk', 'desk', 'Home laptop', 14, 13, 2),
    prop('shower', 'shower', 'Shower', 21, 14, 1, 2),
    prop('wardrobe', 'wardrobe', 'Wardrobe', 11, 3),
  ];
}

type VersionedState = WorldState & { interiorLayoutVersion?: number };
function legacySave(): VersionedState {
  const state: VersionedState = createState();
  delete state.interiorLayoutVersion;
  state.furniture.playerhome = oldRental();
  return state;
}
function saveRoundTrip(state: WorldState): WorldState { return JSON.parse(JSON.stringify(state)); }

describe('saved town layout migration', () => {
  it('upgrades the untouched four-bed rental and repairs missing room data', () => {
    const state = legacySave();
    delete state.furniture.office;
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    // Separate flats replace the four-bed shared rental; the old
    // plant/table/desk/wardrobe are preserved inside Flat 101.
    expect(state.furniture.playerhome.filter(p => p.kind === 'bed')).toHaveLength(8); // one king bed per flat
    expect(state.furniture.playerhome.filter(p => p.kind === 'toilet')).toHaveLength(8);
    for (const id of ['playerhome:plant1', 'playerhome:desk', 'playerhome:wardrobe'])
      expect(state.furniture.playerhome.some(p => p.id === id), id).toBe(true);
    expect(state.furniture.playerhome.some(p => p.kind === 'wall')).toBe(true);
    expect(state.furniture.office).toEqual(building('office')!.interior.props);
  });

  it('retains bought furniture, moved and rotated furniture, and deliberate removals', () => {
    const state = legacySave();
    const movedDesk: Prop = { ...state.furniture.playerhome.find(p => p.id === 'playerhome:desk')!, x: 11, y: 7, w: 1, h: 2, rotation: 90 };
    const boughtSofa: Prop = { id: 'furniture-bought-sofa-482', kind: 'sofa', name: 'My purchased sofa', x: 4, y: 10, w: 4, h: 1, rotation: 0 };
    state.furniture.playerhome = state.furniture.playerhome
      .filter(p => !['playerhome:desk', 'playerhome:fridge', 'playerhome:wardrobe'].includes(p.id))
      .concat(movedDesk, boughtSofa);

    migrateLayouts(state);
    const room = state.furniture.playerhome;
    // Moved/bought items survive inside the player's Flat 101.
    expect(room.find(p => p.id === movedDesk.id)).toMatchObject({ name: movedDesk.name, rotation: 90, flatId: 'flat101' });
    expect(room.find(p => p.id === boughtSofa.id)).toMatchObject({ name: boughtSofa.name, flatId: 'flat101' });
    expect(room.some(p => p.id === 'playerhome:fridge')).toBe(false);
    expect(room.some(p => p.id === 'playerhome:wardrobe')).toBe(false);
    expect(room.some(p => p.id === 'playerhome:sofa')).toBe(false);
    expect(room.filter(p => p.id === boughtSofa.id)).toHaveLength(1);
  });

  it('runs once and remains unchanged across a serialized save/reload', () => {
    const state = legacySave();
    migrateLayouts(state);
    const before = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(before);
    const restored = saveRoundTrip(state);
    expect(migrateLayouts(restored)).toBe(false);
    expect(restored).toEqual(state);
  });

  it('adds Narmada Tech workstations to V10 saves while keeping moved furniture', () => {
    const state: VersionedState = createState();
    state.interiorLayoutVersion = 10;
    state.furniture.office = state.furniture.office.filter(prop => !/office:(?:desk|chair)(?:5|6|7|8|9)$/.test(prop.id));
    const moved = { ...state.furniture.office.find(prop => prop.id === 'office:desk0')!, x: 4 };
    state.furniture.office = state.furniture.office.map(prop => prop.id === moved.id ? moved : prop);

    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(state.furniture.office.find(prop => prop.id === moved.id)).toEqual(moved);
    expect(state.furniture.office.filter(prop => prop.kind === 'desk')).toHaveLength(10);
    expect(state.furniture.office.filter(prop => /^office:chair\d+$/.test(prop.id))).toHaveLength(10);
  });

  it('upgrades a version-two household using its own canonical furniture without erasing edits', () => {
    const state = createState() as VersionedState;
    state.interiorLayoutVersion = 2;
    const prop = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1): Prop => ({ id: `home_office:${id}`, kind, name, x, y, w, h });
    state.furniture.home_office = [
      prop('exit','door','Exit to street',12,17),
      prop('bed1','bed','Bedroom bed',3,3,2,3), prop('bed2','bed','Bedroom bed',6,3,2,3), prop('bed3','bed','Guest bedroom bed',3,7,2,3),
      prop('wardrobe','wardrobe','Clothes and personal things',6,8,2), prop('bedroom-wall','wall','Bedroom partition',9,2,.35,5),
      // The V2 refrigerator was sold; it must stay removed from the new kitchen.
      prop('stove','stove','Cook a meal',19,3,2), prop('kitchen-counter','counter','Kitchen preparation counter',16,6,5),
      prop('toilet','toilet','Toilet',20,10), prop('sink','sink','Wash hands',21.4,10), prop('shower','shower','Shower',20,13,2,2),
      prop('bath-top','wall','Washroom partition',19,9,4,.35), prop('bath-side','wall','Washroom partition',19,9,.35,4),
      prop('sofa','sofa','Relax together',4,12,3), prop('table','table','Dining table',8,11,2,2),
      prop('chair','chair','Desk chair',11.4,4.4), prop('plant1','plant','Money plant',2,1.8), prop('plant2','plant','Window plant',21,1.8),
      prop('family-shelf','shelf','Family photographs and books',11,7,2),
    ];
    const movedDesk = { ...prop('desk','desk','Home laptop',11,9,2), rotation: 180 };
    const purchasedChair = { ...prop('bought-chair','chair','My reading chair',17,14), id: 'purchased-chair-246' };
    state.furniture.home_office.push(movedDesk, purchasedChair);

    expect(migrateLayouts(state)).toBe(true);
    const room = state.furniture.home_office;
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(room.find(p => p.id === 'home_office:bed1')).toMatchObject({ x: 15, y: 3 });
    expect(room.find(p => p.id === 'home_office:bed3')).toMatchObject({ x: 15, y: 8 });
    expect(room.find(p => p.id === 'home_office:kitchen-counter')).toMatchObject({ x: 2, y: 6 });
    expect(room.find(p => p.id === movedDesk.id)).toEqual(movedDesk);
    expect(room.find(p => p.id === purchasedChair.id)).toEqual(purchasedChair);
    expect(room.some(p => p.id === 'home_office:fridge')).toBe(false);
    expect(migrateLayouts(state)).toBe(false);
  });

  it('preserves money, job progress, memories, needs and pending consequences', () => {
    const initial = new Simulation();
    const player = initial.addPlayer('resident', 'Aviral', 'male');
    player.cash = 738.25; player.bank = 18250; player.debt = 2150;
    player.role = 'coder'; player.job = 'Software developer'; player.workplace = 'office'; player.taskProgress = 42;
    player.wanted = 2; player.jailUntil = 0; player.hospitalUntil = 0; player.rentDue = 17320;
    player.needs = { health: 83, hunger: 41, water: 72, energy: 62, hygiene: 78, social: 49 };
    player.inventory = { groceries: 3, poha: 2, medicine: 1 };
    player.contacts = ['rahul'];
    player.relationships.rahul = { trust: 78, affection: 29, attraction: 0, status: 'friends', memories: ['We agreed to meet after work.'] };
    initial.state.npcs.rahul.relationships[player.id] = { trust: 64, affection: 31, attraction: 0, status: 'friends', memories: ['Aviral helped me move my desk.'] };
    initial.state.minutes = 9876; initial.state.revision = 128;
    initial.state.appointments.push({ id: 'meeting-saved', npcId: 'rahul', playerId: player.id, buildingId: 'cafe', at: 10320, status: 'scheduled' });
    initial.state.messages.push({ id: 'message-saved', from: player.id, to: 'rahul', text: 'Cafe after work?', at: 9800, channel: 'phone' });
    initial.state.ledger.push({ at: 9800, actor: player.id, amount: 150, reason: 'Completed development ticket' });
    const state = initial.state as VersionedState;
    delete state.interiorLayoutVersion; state.furniture.playerhome = oldRental();
    // Establish current-day rental state so this assertion isolates layout migration.
    ensureRentals(state); rentalTick(state);
    // Likewise establish current-day Community Aid state: the fixture clock
    // jumps to day 6, and reload legitimately backfills missed ₹400/day
    // unemployment credits into the ledger, which is not layout migration.
    for (const actor of Object.values(state.npcs)) if (actor.aidEnrolled) actor.lastSupportDay = Math.floor(state.minutes / 1440);
    const expectedPlayer = structuredClone(player), expectedRahulRelationship = structuredClone(state.npcs.rahul.relationships[player.id]);
    // Loading any save also fills newer actor defaults; layout migration itself
    // must not change money, job, memories or needs beyond these empty defaults.
    expectedPlayer.crimeMemory = []; expectedPlayer.workplaceFinesAccounted = 0;
    for (const relationship of Object.values(expectedPlayer.relationships)) relationship.history = [];
    expectedRahulRelationship.history = [];
    const expectedWorld = { minutes: state.minutes, revision: state.revision, appointments: structuredClone(state.appointments), messages: structuredClone(state.messages), ledger: structuredClone(state.ledger) };

    const restored = new Simulation(saveRoundTrip(state)).state;
    expect(restored.players[player.id]).toEqual(expectedPlayer);
    expect(restored.npcs.rahul.relationships[player.id]).toEqual(expectedRahulRelationship);
    expect({ minutes: restored.minutes, revision: restored.revision, appointments: restored.appointments, messages: restored.messages, ledger: restored.ledger }).toEqual(expectedWorld);
  });

  it('repairs the intermediate V3 bathroom obstruction without replacing custom furniture', () => {
    const state = createState() as VersionedState;
    state.interiorLayoutVersion = 3;
    const wardrobe = state.furniture.home_lake.find(p => p.id === 'home_lake:flat101-wardrobe')!;
    wardrobe.x = 2; wardrobe.y = 7;
    const custom: Prop = { id: 'bought-bedside-chair', kind: 'chair', name: 'My bedside chair', x: 9, y: 13, w: 1, h: 1 };
    state.furniture.home_lake.push(custom);
    expect(migrateLayouts(state)).toBe(true);
    // Flats conversion restores the flat wardrobe and preserves the
    // bought chair (relocated to the lobby).
    expect(state.furniture.home_lake.find(p => p.id === wardrobe.id)).toBeTruthy();
    expect(state.furniture.home_lake.find(p => p.id === custom.id)?.name).toBe(custom.name);
    expect(state.furniture.home_lake.filter(p => p.kind === 'toilet')).toHaveLength(16);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(migrateLayouts(state)).toBe(false);
  });

  it('moves only obstructed saved actors to open positions during migration', () => {
    const initial = new Simulation();
    const validPlayer = initial.addPlayer('valid', 'Priya', 'female');
    validPlayer.x = 5.4; validPlayer.y = 9;
    const blockedPlayer = initial.addPlayer('blocked', 'Aviral', 'male');
    blockedPlayer.x = 1.9; blockedPlayer.y = 2;
    const validNpc = initial.state.npcs.rahul;
    validNpc.zone = 'office'; validNpc.x = 10.25; validNpc.y = 15;
    const blockedNpc = initial.state.npcs.neha;
    blockedNpc.zone = 'hospital'; blockedNpc.x = 8.5; blockedNpc.y = 4.5;
    const state = initial.state as VersionedState;
    delete state.interiorLayoutVersion; state.furniture.playerhome = oldRental();
    const beforePlayer = { x: validPlayer.x, y: validPlayer.y, zone: validPlayer.zone };
    const beforeNpc = { x: validNpc.x, y: validNpc.y, zone: validNpc.zone };
    expect(isOpen('playerhome', 1.9, 2, building('playerhome')!.interior.props)).toBe(false);
    expect(isOpen('hospital', 8.5, 4.5, building('hospital')!.interior.props)).toBe(false);

    const restored = new Simulation(saveRoundTrip(state)).state;
    expect({ x: restored.players.valid.x, y: restored.players.valid.y, zone: restored.players.valid.zone }).toEqual(beforePlayer);
    expect({ x: restored.npcs.rahul.x, y: restored.npcs.rahul.y, zone: restored.npcs.rahul.zone }).toEqual(beforeNpc);
    for (const actor of [restored.players.blocked, restored.npcs.neha]) {
      expect(isOpen(actor.zone, actor.x, actor.y, restored.furniture[actor.zone])).toBe(true);
      expect([actor.x, actor.y]).not.toEqual(actor.id === 'blocked' ? [1.9, 2] : [8.5, 4.5]);
    }
    // A further reload must not move the now-valid positions again.
    const again = new Simulation(saveRoundTrip(restored)).state;
    expect(again.players.blocked).toEqual(restored.players.blocked);
    expect(again.npcs.neha).toEqual(restored.npcs.neha);
  });

  it('rescues saved outdoor positions covered by moved plots, preserving valid street positions', () => {
    const initial = new Simulation();
    const player = initial.addPlayer('outside', 'Aviral', 'male');
    const plot = building('playerhome')!;
    player.zone = 'town'; player.x = plot.x + 1; player.y = plot.y + 1;
    const vehicle = initial.state.vehicles[0]; vehicle.x = plot.x + 2; vehicle.y = plot.y + 1;
    const animal = initial.state.animals[0]; animal.zone = 'town'; animal.x = 1; animal.y = 1;
    const state = initial.state as VersionedState; delete state.interiorLayoutVersion;
    const expectedAnimal = structuredClone(animal), cash = player.cash;
    expect(isOpen('town', player.x, player.y)).toBe(false);
    const restored = new Simulation(saveRoundTrip(state)).state;
    expect(isOpen('town', restored.players.outside.x, restored.players.outside.y)).toBe(true);
    expect(isOpen('town', restored.vehicles[0].x, restored.vehicles[0].y)).toBe(true);
    expect(restored.players.outside.zone).toBe('town');
    expect(restored.players.outside.cash).toBe(cash);
    expect(restored.animals[0]).toEqual(expectedAnimal);
  });
});
