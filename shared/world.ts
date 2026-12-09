import type { Actor, Building, Prop, Role, Town, WorldState } from './types';
import { UNDERGROUND_ROOMS } from './gang-world';
import { assignedBed } from './beds';
import { applyNpcRosters } from './rosters';

export const SHOP_ITEMS: Record<string, { name: string; price: number; hunger: number; water?: number }> = {
  poha: { name: 'Poha', price: 25, hunger: 32 },
  jalebi: { name: 'Jalebi', price: 20, hunger: 20 },
  chai: { name: 'Chai', price: 15, hunger: 8, water: 18 },
  coffee: { name: 'Coffee', price: 60, hunger: 12, water: 12 },
  water: { name: 'Water bottle', price: 12, hunger: 0, water: 55 },
  nimbupani: { name: 'Nimbu pani', price: 35, hunger: 8, water: 40 },
  lassi: { name: 'Sweet lassi', price: 50, hunger: 20, water: 30 },
  thali: { name: 'Dal bafla thali', price: 90, hunger: 65 },
  dosa: { name: 'Masala dosa', price: 55, hunger: 45 },
  idli: { name: 'Idli sambar', price: 40, hunger: 40 },
  noodles: { name: 'Vegetable noodles', price: 85, hunger: 55 },
  friedrice: { name: 'Vegetable fried rice', price: 90, hunger: 60 },
  pizza: { name: 'Margherita pizza', price: 140, hunger: 65 },
  pasta: { name: 'Tomato pasta', price: 120, hunger: 60 },
  samosa: { name: 'Punjabi samosa', price: 35, hunger: 28 },
  paneer_tikka: { name: 'Paneer tikka', price: 110, hunger: 58 },
  biryani: { name: 'Indore dum biryani', price: 130, hunger: 72 },
  gulab_jamun: { name: 'Gulab jamun', price: 45, hunger: 25 },
  groceries: { name: 'Groceries (4 meals)', price: 110, hunger: 0 },
  medicine: { name: 'Medicine', price: 80, hunger: 0 },
  petfood: { name: 'Pet food', price: 40, hunger: 0 },
  pistol: { name: 'Sporting pistol', price: 5000, hunger: 0 }, revolver: { name: 'Revolver', price: 7500, hunger: 0 }, shotgun: { name: 'Shotgun', price: 12000, hunger: 0 }, rifle: { name: 'Rifle', price: 18000, hunger: 0 }, smg: { name: 'SMG', price: 25000, hunger: 0 },
  ammo: { name: 'Ammunition', price: 200, hunger: 0 }, riot_shield: { name: 'Riot shield', price: 4500, hunger: 0 }, kevlar_vest: { name: 'Kevlar vest', price: 6000, hunger: 0 }, smoke_grenade: { name: 'Smoke grenade', price: 800, hunger: 0 }, night_goggles: { name: 'Night-vision goggles', price: 3500, hunger: 0 },
};
export const CAREERS: Record<Role, { name: string; buildingId: string; salary: number; shift: [number, number]; workdays: number; task: string; prop: string }> = {
  coder: { name: 'Software developer', buildingId: 'office', salary: 1800, shift: [540, 1020], workdays: 5, task: 'Resolve a development ticket at your laptop', prop: 'desk' },
  barista: { name: 'Barista', buildingId: 'cafe', salary: 1320, shift: [780, 1260], workdays: 6, task: 'Prepare and serve a coffee order', prop: 'counter' },
  shop: { name: 'Shop assistant', buildingId: 'grocer', salary: 1300, shift: [780, 1260], workdays: 6, task: 'Stock shelves and complete customer sales', prop: 'counter' },
  courier: { name: 'Delivery rider', buildingId: 'garage', salary: 1380, shift: [780, 1260], workdays: 6, task: 'Collect supplies, then deliver to the marked shop', prop: 'workbench' },
  mechanic: { name: 'Mechanic', buildingId: 'garage', salary: 1450, shift: [780, 1260], workdays: 6, task: 'Repair a vehicle using your workshop tools', prop: 'workbench' },
  police: { name: 'Police officer', buildingId: 'police', salary: 1550, shift: [540, 1020], workdays: 6, task: 'Patrol and resolve witnessed crime incidents', prop: 'desk' },
  paramedic: { name: 'Paramedic', buildingId: 'hospital', salary: 1500, shift: [540, 1020], workdays: 6, task: 'Respond to an injured resident and deliver treatment', prop: 'medical' },
  firefighter: { name: 'Firefighter', buildingId: 'firestation', salary: 1500, shift: [780, 1260], workdays: 6, task: 'Inspect equipment and respond to active fires', prop: 'workbench' },
  bartender: { name: 'Bartender', buildingId: 'bar', salary: 1550, shift: [960, 1440], workdays: 5, task: 'Prepare and serve a drink order', prop: 'counter' },
};
export const FURNITURE_PRICES: Record<string, number> = { bed: 500, desk: 350, chair: 100, sofa: 450, stove: 600, fridge: 700, shower: 400, toilet: 300, plant: 80, table: 180 };

const p = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1): Prop => ({ id, kind, name, x, y, w, h });
const ADDED_HOUSEHOLDS: Record<string, string[]> = {
  home_market: ['bar_bartender','bar_server1','bar_server2','pub_bartender','pub_server1','pub_bouncer'],
  home_garden: ['petrol_day1','bus_day1','club_bartender','club_server','club_bouncer','club_dj','taxi_day1','taxi_day2'],
  home_station: ['taxi_night1','taxi_night2','taxi_relief','restaurant_chef_relief','food_courier_relief','police_relief'],
  home_lake: ['paramedic_relief','fire_relief','ward_nurse_day','ward_nurse_night','arms_assistant','showroom_relief'],
};
const AANGAN_ROOMMATES = ['aangan_grocer','aangan_server','aangan_taxi'];
// Four bed columns fit the largest added household (8 in home_garden).
// The old three-column grid wrapped beds 7-8 onto beds 4-5.
function addedBedrooms(id: string): Prop[] {
  const ids = ADDED_HOUSEHOLDS[id];
  if (ids) return ids.map((resident, index) => ({
    id:`${id}:nightlife-bed${index+1}`,kind:'bed',name:'Apartment bedroom bed',
    x:34+(index%4)*3,y:index<4?3:9,w:2,h:3,bedReservedFor:resident,
  }));
  if (id !== 'playerhome') return [];
  return Array.from({length:3},(_,index) => ({
    id:`playerhome:guest-bed${index+1}`,kind:'bed',
    name:'Guest bedroom bed',x:25+index*4,y:3,w:2,h:3,bedReservedFor:'players',
  }));
}
function furnishLegacy(id: string, kind: string): Prop[] {
  const a = [p('exit', 'door', 'Exit to street', 12, 17), p('toilet', 'toilet', 'Toilet', 21, 12), p('sink', 'sink', 'Wash hands', 21, 10), p('plant1', 'plant', 'Money plant', 1, 1)];
  const add = (...props: Prop[]) => a.push(...props);
  if (kind === 'home' || kind === 'playerhome') {
    add(p('bed1', 'bed', 'Bed', 3, 3, 2, 3), p('bed2', 'bed', 'Bed', 8, 3, 2, 3), p('bed3', 'bed', 'Bed', 15, 3, 2, 3), p('bed4', 'bed', 'Bed', 19, 3, 2, 3), p('fridge', 'fridge', 'Food storage', 2, 11, 1, 2), p('stove', 'stove', 'Cook a meal', 4, 11, 2), p('table', 'table', 'Dining table', 8, 11, 2, 2), p('sofa', 'sofa', 'Relax together', 13, 10, 3), p('desk', 'desk', 'Home laptop', 14, 13, 2), p('shower', 'shower', 'Shower', 21, 14, 1, 2), p('wardrobe', 'wardrobe', 'Wardrobe', 11, 3));
  } else if (kind === 'office') {
    for (let i = 0; i < 4; i++) add(p(`desk${i}`, 'desk', 'Developer laptop', 3 + i * 5, 4, 2), p(`chair${i}`, 'chair', 'Office chair', 3 + i * 5, 5));
    add(p('meeting', 'table', 'Sprint planning table', 9, 10, 4, 2), p('coffee', 'counter', 'Office coffee', 2, 12, 2), p('sofa', 'sofa', 'Break sofa', 17, 11, 3));
  } else if (kind === 'cafe' || kind === 'food') {
    add(p('counter', 'counter', 'Order counter', 4, 6, 8), p('espresso', 'espresso', 'Coffee machine', 5, 3, 2), p('stove', 'stove', 'Kitchen stove', 9, 3, 2), p('fridge', 'fridge', 'Ingredients', 14, 3, 1, 2));
    for (let i = 0; i < 3; i++) add(p(`table${i}`, 'table', 'Dining table', 4 + i * 6, 11, 2, 2), p(`chair${i}`, 'chair', 'Customer seat', 4 + i * 6, 13));
  } else if (kind === 'hospital') {
    add(p('counter', 'counter', 'Reception / treatment', 4, 12, 4), p('desk', 'desk', 'Doctor desk', 3, 3, 2), p('pharmacy', 'shelf', 'Medical supplies', 20, 3, 2, 2));
    for (let i = 0; i < 4; i++) add(p(`medical${i}`, 'medical', 'Treatment bed', 8 + i * 3, 5, 2, 3));
    add(p('stretcher', 'stretcher', 'Ambulance stretcher', 3, 8, 2, 2), p('bed1', 'bed', 'On-call bed', 3, 4, 2, 3));
  } else if (kind === 'police') {
    add(p('desk', 'desk', 'Duty desk', 3, 4, 3), p('counter', 'counter', 'Police reception', 5, 12, 5), p('cell', 'cell', 'Holding cell', 17, 3, 4, 5), p('bed1', 'bed', 'On-call bed', 9, 3, 2, 3), p('bed2', 'bed', 'Holding-cell bed', 18, 4, 2, 3), p('locker', 'wardrobe', 'Equipment locker', 12, 3));
  } else if (kind === 'garage' || kind === 'firestation' || kind === 'utility') {
    add(p('workbench', 'workbench', 'Service tools', 3, 4, 4), p('counter', 'counter', 'Service desk', 5, 12, 4), p('shelf', 'shelf', 'Parts and equipment', 18, 3, 3, 2), p('bed1', 'bed', 'On-call bed', 18, 8, 2, 3), p('vehicle', 'vehicle', kind === 'firestation' ? 'Fire equipment bay' : 'Repair bay', 9, 5, 4, 5));
  } else if (kind === 'landmark') {
    add(p('fountain', 'fountain', 'Rajwada courtyard fountain', 10, 6, 3, 3), p('counter', 'counter', 'Heritage information', 3, 3, 3), p('bench', 'sofa', 'Courtyard seating', 4, 11, 4), p('garden', 'plant', 'Courtyard garden', 18, 4, 2, 2));
  } else {
    add(p('counter', 'counter', kind === 'bank' ? 'Bank teller / ATM' : 'Shop counter', 4, 10, 6), p('desk', 'desk', 'Accounts and orders', 3, 3, 2), p('workbench', 'workbench', 'Stock / work station', 15, 10, 3));
    for (let i = 0; i < 3; i++) add(p(`shelf${i}`, 'shelf', 'Stocked shelves', 4 + i * 6, 5, 3));
  }
  return a.map(prop => ({ ...prop, id: `${id}:${prop.id}` }));
}

// Every room keeps a clear south entrance and central circulation aisle. The
// household arrangements vary by address; workplaces put equipment where a
// worker can actually stand in front of it.
function furnishV2(id: string, kind: string): Prop[] {
  const a: Prop[] = [p('exit', 'door', 'Exit to street', 12, 17)];
  const add = (...props: Prop[]) => a.push(...props);
  const bathroom = (side: 'left' | 'right' = 'right') => {
    const x = side === 'right' ? 19 : 1;
    add(p('toilet', 'toilet', 'Toilet', x + 1, 10), p('sink', 'sink', 'Wash hands', x + 2.4, 10), p('shower', 'shower', 'Shower', x + 1, 13, 2, 2));
    add(p('bath-top', 'wall', 'Washroom partition', x, 9, 4, .35), p('bath-side', 'wall', 'Washroom partition', side === 'right' ? x : x + 3.6, 9, .35, 4));
  };
  const counter = (name: string, x = 4, y = 10, width = 7) => add(p('counter', 'counter', name, x, y, width, 1));
  const home = kind === 'home' || kind === 'playerhome';
  if (home) {
    const pattern: Record<string, number> = { playerhome: 0, home_office: 1, home_cafe: 2, home_medical: 3, home_police: 4, home_shop: 5, home_craft: 6, home_river: 7, home_vendor: 8, home_elite: 9, home_courier: 10, home_sale: 11 };
    const variant = pattern[id] || 0, mirrored = variant % 3 === 2;
    const beds = id === 'playerhome' ? 1 : ['home_office', 'home_craft', 'home_river', 'home_elite', 'home_courier'].includes(id) ? 3 : 2;
    const bx = mirrored ? 16 : 3;
    add(p('bed1', 'bed', id === 'playerhome' ? 'Your bed' : 'Bedroom bed', bx, 3, 2, 3));
    if (beds >= 2) add(p('bed2', 'bed', 'Bedroom bed', bx + 3, 3, 2, 3));
    if (beds >= 3) add(p('bed3', 'bed', 'Guest bedroom bed', bx, 7, 2, 3));
    add(p('wardrobe', 'wardrobe', 'Clothes and personal things', bx + 3, beds >= 3 ? 8 : 7, 2, 1));
    if (id !== 'playerhome') add(p('bedroom-wall', 'wall', 'Bedroom partition', mirrored ? 14 : 9, 2, .35, 5));
    const kx = mirrored ? 2 : id === 'home_river' ? 12 : 16;
    add(p('fridge', 'fridge', 'Food storage', kx, 3, 2, 2), p('stove', 'stove', 'Cook a meal', kx + 3, 3, 2), p('kitchen-counter', 'counter', 'Kitchen preparation counter', kx, 6, 5));
    bathroom(mirrored ? 'left' : 'right');
    const sx = mirrored ? 15 : 4, sy = id === 'playerhome' ? 10 : 12;
    add(p('sofa', 'sofa', 'Relax together', sx, sy, 3, 1), p('table', 'table', 'Dining table', mirrored ? 15 : 8, 11, 2, 2));
    const deskX = variant % 2 ? 11 : 12, deskY = id === 'home_river' ? 9 : 3;
    add(p('desk', 'desk', ['home_craft', 'home_courier'].includes(id) ? 'Household accounts' : 'Home laptop', deskX, deskY, 2), p('chair', 'chair', 'Desk chair', deskX + .4, deskY + 1.4));
    add(p('plant1', 'plant', 'Money plant', mirrored ? 21 : 2, 1.8), p('plant2', 'plant', 'Window plant', mirrored ? 2 : 21, 1.8));
    if (id === 'home_elite') add(p('books', 'shelf', 'Books and records', 11, 6, 3, 1), p('armchair', 'chair', 'Reading chair', 16.5, 12));
    else if (id === 'home_craft') add(p('hobby', 'workbench', 'Repair hobby bench', 14, 7, 3));
    else if (id === 'home_vendor') add(p('pantry', 'shelf', 'Spice and grain pantry', 11, 6, 3));
    else if (id === 'home_medical') add(p('books', 'shelf', 'Medical reference books', 13, 7, 3));
    else if (id === 'home_sale') add(p('reading', 'shelf', 'Courtyard reading shelf', 11, 6, 3));
    else if (id !== 'playerhome') add(p('family-shelf', 'shelf', 'Family photographs and books', mirrored ? 15 : 11, 7, 2));
  } else if (kind === 'office') {
    for (let i = 0; i < 3; i++) add(p(`desk${i}`, 'desk', i === 2 ? 'Manager workstation' : 'Developer laptop', 3 + i * 5, 4, 2), p(`chair${i}`, 'chair', 'Office chair', 3.4 + i * 5, 5.4));
    add(p('desk3', 'desk', 'Open developer workstation', 3, 8, 2), p('chair3', 'chair', 'Office chair', 3.4, 9.4), p('meeting', 'table', 'Sprint planning table', 10, 10, 4, 2), p('meeting1', 'chair', 'Meeting seat', 10.3, 12.3), p('meeting2', 'chair', 'Meeting seat', 12.3, 12.3));
    counter('Office tea point', 16, 5, 3); add(p('fridge', 'fridge', 'Office refrigerator', 19.5, 3, 2, 2), p('sofa', 'sofa', 'Break sofa', 16, 12, 3), p('records', 'shelf', 'Project records', 16, 2, 3), p('plant1', 'plant', 'Office palm', 2, 2));
    bathroom();
  } else if (kind === 'cafe' || kind === 'food') {
    counter(id === 'poha' ? 'Poha and jalebi pickup' : id === 'sarafa' ? 'Night kitchen service' : 'Coffee order counter', 4, 6, 8);
    add(p('espresso', 'espresso', id === 'cafe' ? 'Espresso machine' : 'Tea station', 5, 3, 2), p('stove', 'stove', 'Kitchen stove', 9, 3, 2), p('fridge', 'fridge', 'Fresh ingredients', 14, 3, 2, 2), p('shelf', 'shelf', 'Cups and ingredients', 18, 3, 3));
    for (let i = 0; i < 3; i++) add(p(`table${i}`, 'table', 'Dining table', 3 + i * 5, 11, 2, 2), p(`chair${i}`, 'chair', 'Customer seat', 3.4 + i * 5, 13.3), p(`chair-top${i}`, 'chair', 'Customer seat', 3.4 + i * 5, 10));
    add(p('plant1', 'plant', 'Doorstep plant', 2, 15), p('plant2', 'plant', 'Window plant', 21, 2)); bathroom();
  } else if (kind === 'hospital') {
    counter('Reception and admissions', 3, 12, 5);
    add(p('desk', 'desk', 'Doctor consultation desk', 3, 3, 2), p('consult-chair', 'chair', 'Patient consultation chair', 3.5, 5), p('pharmacy', 'shelf', 'Medical supplies', 20, 3, 2, 2), p('stretcher', 'stretcher', 'Ambulance stretcher', 3, 8, 2, 2));
    for (let i = 0; i < 4; i++) add(p(`medical${i}`, 'medical', 'Treatment bed', 8 + i * 3, 4, 2, 3));
    add(p('ward-divider', 'wall', 'Ward privacy partition', 7, 2, .35, 5), p('bed1', 'bed', 'On-call rest bed', 15, 11, 2, 3), p('bench', 'sofa', 'Waiting seats', 8, 12, 3), p('plant1', 'plant', 'Reception plant', 2, 15)); bathroom();
  } else if (kind === 'police') {
    add(p('desk', 'desk', 'Duty desk', 3, 4, 3), p('desk2', 'desk', 'Case reports desk', 8, 4, 2), p('chair', 'chair', 'Duty chair', 3.5, 5.4), p('records', 'shelf', 'Case files', 3, 2, 5), p('cell', 'cell', 'Holding cell', 17, 3, 4, 5), p('bed1', 'bed', 'On-call bed', 12, 3, 2, 3), p('bed2', 'bed', 'Holding-cell bed', 18, 4, 2, 3), p('locker', 'wardrobe', 'Equipment locker', 12, 8, 2));
    counter('Public assistance desk', 4, 12, 6); add(p('bench', 'sofa', 'Public waiting seats', 14, 12, 3)); bathroom();
  } else if (kind === 'garage' || kind === 'firestation' || kind === 'utility') {
    const fire = kind === 'firestation', depot = id === 'cleaner';
    add(p('workbench', 'workbench', fire ? 'Breathing apparatus inspection' : depot ? 'Cleaning equipment bench' : id === 'utility' ? 'Electrical repair station' : 'Vehicle service tools', 3, 4, 4), p('shelf', 'shelf', fire ? 'Hose and rescue equipment' : depot ? 'Cleaning supplies' : 'Parts and equipment', 18, 3, 3, 2), p('vehicle', 'vehicle', fire ? 'Fire equipment bay' : depot ? 'Street cleaning trolley' : id === 'utility' ? 'Electrical inspection bay' : 'Repair bay', 9, 4, 4, 5), p('locker', 'wardrobe', fire ? 'Turnout equipment locker' : 'Staff locker', 3, 8, 2));
    counter(fire ? 'Watch room' : depot ? 'Depot sign-in' : 'Service desk', 4, 12, 4);
    if (fire) add(p('bed1', 'bed', 'On-call rest bed', 16, 11, 2, 3));
    else add(p('desk', 'desk', 'Orders and dispatch', 15, 11, 2));
    add(p('plant1', 'plant', 'Entrance planter', 2, 15)); bathroom();
  } else if (kind === 'landmark') {
    add(p('fountain', 'fountain', 'Rajwada courtyard fountain', 10, 6, 3, 3), p('counter', 'counter', 'Heritage information', 3, 3, 3), p('bench', 'sofa', 'Courtyard seating', 4, 11, 4), p('bench2', 'sofa', 'Courtyard seating', 16, 11, 4), p('garden', 'plant', 'Courtyard garden', 18, 4, 2, 2), p('garden2', 'plant', 'Courtyard garden', 3, 7, 2, 2));
    bathroom();
  } else if (kind === 'bank') {
    counter('Teller service counter', 4, 10, 8);
    add(p('desk', 'desk', 'Accounts desk', 4, 3, 2), p('desk2', 'desk', 'Customer manager', 9, 3, 2), p('workbench', 'workbench', 'Cash processing station', 16, 4, 3), p('vault', 'wardrobe', 'Secure cash safe', 19, 3, 2, 2), p('bench', 'sofa', 'Customer waiting seats', 4, 13, 3), p('plant1', 'plant', 'Lobby palm', 2, 2)); bathroom();
  } else if (id === 'tailor') {
    counter('Alterations and collection', 4, 10, 6);
    add(p('desk', 'desk', 'Tailoring order book', 3, 4, 2), p('workbench', 'workbench', 'Sewing and cutting table', 14, 9, 4, 2), p('shelf0', 'shelf', 'Folded fabrics', 8, 3, 3), p('shelf1', 'wardrobe', 'Ready garments', 13, 3, 2, 2), p('shelf2', 'wardrobe', 'Fitting room wardrobe', 17, 3, 2, 2), p('chair', 'chair', 'Fitting seat', 16, 12), p('plant1', 'plant', 'Window plant', 2, 2)); bathroom();
  } else if (id === 'pharmacy') {
    counter('Prescriptions and medicines', 4, 10, 8);
    for (let i = 0; i < 3; i++) add(p(`shelf${i}`, 'shelf', ['Prescriptions', 'First aid supplies', 'Health essentials'][i], 3 + i * 6, 3, 4, 2));
    add(p('desk', 'desk', 'Prescription records', 3, 6, 2), p('workbench', 'workbench', 'Dispensing station', 16, 10, 2), p('bench', 'sofa', 'Waiting seats', 4, 13, 3), p('plant1', 'plant', 'Reception plant', 2, 2)); bathroom();
  } else if (kind === 'gunshop') {
    counter('Licensed sporting arms counter', 4, 10, 8);
    add(p('desk', 'desk', 'Licence and safety records', 3, 3, 2), p('workbench', 'workbench', 'Safety inspection station', 15, 10, 3), p('shelf0', 'shelf', 'Secured sporting equipment', 8, 3, 3), p('shelf1', 'wardrobe', 'Locked equipment cabinet', 13, 3, 2, 2), p('shelf2', 'wardrobe', 'Safety equipment', 17, 3, 2, 2), p('plant1', 'plant', 'Entrance plant', 2, 15)); bathroom();
  } else {
    counter('Kirana checkout', 4, 10, 7);
    add(p('desk', 'desk', 'Orders and accounts', 3, 3, 2), p('workbench', 'workbench', 'Pack customer groceries', 15, 10, 3), p('fridge', 'fridge', 'Cold drinks and dairy', 19, 3, 2, 2));
    for (let i = 0; i < 3; i++) add(p(`shelf${i}`, 'shelf', ['Staples and grains', 'Snacks and spices', 'Household essentials'][i], 4 + i * 5, 5, 3, 1));
    add(p('plant1', 'plant', 'Doorstep planter', 2, 15)); bathroom();
  }
  return a.map(prop => ({ ...prop, id: `${id}:${prop.id}` }));
}
// Address-specific homes: kitchens, bedrooms and studies occupy different wings.
// V2 stays intact above so existing decorated saves can migrate without losing edits.
function furnishV4(id: string, kind: string): Prop[] {
  if (kind !== 'home' && kind !== 'playerhome') return furnishV2(id, kind);
  type XY = [number, number];
  type Plan = { beds: XY[]; kitchen: XY; bath: XY; bathLeft?: boolean; sofa: XY; table: XY; desk: XY; wardrobe: XY; walls?: [number, number, number, number][]; extras?: Prop[] };
  const plans: Record<string, Plan> = {
    playerhome: { beds: [[3,3]], kitchen: [16,3], bath: [19,9], sofa: [4,10], table: [8,11], desk: [12,3], wardrobe: [6,7] },
    home_office: { beds: [[15,3],[18,3],[15,7]], kitchen: [2,3], bath: [0,9], bathLeft: true, sofa: [10,12], table: [9,8], desk: [8,3], wardrobe: [18,8], walls: [[14,2,.35,8]], extras: [p('family-shelf','shelf','Family photographs and books',9,2,3)] },
    home_cafe: { beds: [[2,3],[2,8]], kitchen: [14,2], bath: [19,9], sofa: [9,9], table: [10,12], desk: [6,7], wardrobe: [5,3], walls: [[7,2,.35,4]], extras: [p('family-shelf','shelf','Tea tins and family photographs',9,3,3)] },
    home_medical: { beds: [[2,10],[6,10]], kitchen: [15,3], bath: [0,1], bathLeft: true, sofa: [14,10], table: [13,13], desk: [10,3], wardrobe: [6,6], walls: [[1,8,8,.35]], extras: [p('books','shelf','Medical reference books',10,7,3)] },
    home_police: { beds: [[15,10],[19,10]], kitchen: [2,3], bath: [19,1], sofa: [4,10], table: [9,9], desk: [11,3], wardrobe: [17,7], walls: [[14,9,.35,5]], extras: [p('family-shelf','shelf','Family albums and case journals',10,6,3)] },
    home_shop: { beds: [[2,3],[6,3]], kitchen: [13,10], bath: [19,1], sofa: [5,12], table: [9,10], desk: [16,4], wardrobe: [2,7], walls: [[1,8,8,.35]], extras: [p('family-shelf','shelf','Family photographs and books',10,3,3)] },
    home_craft: { beds: [[2,3],[5,3],[2,8]], kitchen: [15,3], bath: [19,9], sofa: [10,12], table: [10,7], desk: [16,12], wardrobe: [5,8], walls: [[8,2,.35,10]], extras: [p('hobby','workbench','Repair hobby bench',10,3,4)] },
    home_river: { beds: [[16,3],[19,3],[16,7]], kitchen: [3,10], bath: [0,1], bathLeft: true, sofa: [10,4], table: [9,11], desk: [10,8], wardrobe: [19,8], walls: [[15,2,.35,8]], extras: [p('family-shelf','shelf','Family photographs and books',10,2,3)] },
    home_vendor: { beds: [[18,3],[18,8]], kitchen: [2,3], bath: [0,9], bathLeft: true, sofa: [8,10], table: [12,11], desk: [11,3], wardrobe: [18,12], walls: [[16,2,.35,10]], extras: [p('pantry','shelf','Spice and grain pantry',8,3,2)] },
    home_elite: { beds: [[2,3],[5,3],[2,8]], kitchen: [15,10], bath: [19,1], sofa: [11,6], table: [10,11], desk: [12,3], wardrobe: [5,8], walls: [[8,2,.35,10]], extras: [p('books','shelf','Books and records',15,6,3),p('armchair','chair','Reading chair',16,8)] },
    home_courier: { beds: [[2,3],[8,3],[14,3]], kitchen: [2,10], bath: [19,9], sofa: [10,9], table: [10,12], desk: [15,12], wardrobe: [18,3], walls: [[1,7,18,.35]], extras: [p('family-shelf','shelf','Route books and family photographs',15,9,3)] },
    home_market: { beds: [[2,3],[5,3],[8,3],[11,3]], kitchen: [16,2], bath: [19,9], sofa: [3,11], table: [8,11], desk: [12,9], wardrobe: [15,8], extras: [p('books','shelf','Neighbourhood library',2,8,3)] },
    home_garden: { beds: [[2,2],[5,2],[8,2],[11,2]], kitchen: [16,3], bath: [19,9], sofa: [3,10], table: [8,11], desk: [12,10], wardrobe: [15,8], extras: [p('garden','plant','Apartment garden',2,14,3)] },
    home_station: { beds: [[8,3],[11,3],[14,3],[17,3]], kitchen: [2,3], bath: [0,9], bathLeft: true, sofa: [6,11], table: [10,11], desk: [14,10], wardrobe: [20,8], extras: [p('records','shelf','Household photographs',7,8,3)] },
    home_lake: { beds: [[8,3],[11,3],[14,3],[17,3]], kitchen: [2,2], bath: [19,9], sofa: [3,11], table: [8,11], desk: [12,10], wardrobe: [4,8], extras: [p('reading','shelf','Shared reading shelf',15,8,3)] },
    home_sale: { beds: [[2,3],[18,3]], kitchen: [9,2], bath: [19,9], sofa: [4,11], table: [10,10], desk: [4,7], wardrobe: [16,7], walls: [[7,2,.35,4],[16,2,.35,4]], extras: [p('reading','shelf','Courtyard reading shelf',15,13,3),p('garden','plant','Indoor courtyard planter',14,10,2,2)] },
  };
  const plan = plans[id] || plans.playerhome;
  const a: Prop[] = [p('exit','door','Exit to street',12,17)];
  plan.beds.forEach(([x,y],i) => a.push(p(`bed${i+1}`,'bed',id === 'playerhome' ? 'Your bed' : i === 2 ? 'Guest bedroom bed' : 'Bedroom bed',x,y,2,3)));
  a.push(p('wardrobe','wardrobe','Clothes and personal things',...plan.wardrobe,2,1));
  for (const [i,wall] of (plan.walls || []).entries()) a.push(p(i === 0 ? 'bedroom-wall' : `bedroom-wall${i}`,'wall','Bedroom partition',...wall));
  const [kx,ky] = plan.kitchen, [bx,by] = plan.bath;
  a.push(p('fridge','fridge','Food storage',kx,ky,2,2),p('stove','stove','Cook a meal',kx+3,ky,2),p('kitchen-counter','counter','Kitchen preparation counter',kx,ky+3,5));
  a.push(p('toilet','toilet','Toilet',bx+1,by+1),p('sink','sink','Wash hands',bx+2.4,by+1),p('shower','shower','Shower',bx+1,by+4,2,2),p('bath-top','wall','Washroom partition',bx,by,4,.35),p('bath-side','wall','Washroom partition',plan.bathLeft ? bx+3.6 : bx,by,.35,4));
  a.push(p('sofa','sofa','Relax together',...plan.sofa,3,1),p('table','table','Dining table',...plan.table,2,2),p('desk','desk',['home_craft','home_courier'].includes(id) ? 'Household accounts' : 'Home laptop',...plan.desk,2),p('chair','chair','Desk chair',plan.desk[0]+.4,plan.desk[1]+1.4));
  const overlapsAny = (x: number, y: number, w = 1, h = 1) => a.some(prop =>
    x < prop.x + (prop.w || 1) && x + w > prop.x && y < prop.y + (prop.h || 1) && y + h > prop.y);
  const p1 = !overlapsAny(2, 1.8) && bx !== 0 ? [2, 1.8] : !overlapsAny(10, 15.5) ? [10, 15.5] : [4.5, 1.8];
  const p2 = !overlapsAny(21, 1.8) && bx !== 19 ? [21, 1.8] : !overlapsAny(14, 15.5) ? [14, 15.5] : [18, 1.8];
  a.push(p('plant1','plant','Money plant',p1[0],p1[1]),p('plant2','plant','Window plant',p2[0],p2[1]),...(plan.extras || []));
  return a.map(prop => ({...prop,id:`${id}:${prop.id}`}));
}
// Fully enclosed washrooms retain a generous doorway in the inward-facing side.
function furnishV5(id: string, kind: string): Prop[] {
  const previous = furnishV4(id, kind);
  const top = previous.find(prop => prop.id === `${id}:bath-top`);
  if (!top) return previous;
  const x = top.x, y = top.y, width = 4, height = 7, thickness = .35;
  const left = x < 10, innerX = left ? x + width - thickness : x;
  const outerX = left ? x : x + width - thickness;
  const wall = (name: string, wx: number, wy: number, w: number, h: number): Prop => ({ id: `${id}:${name}`, kind: 'wall', name: 'Tiled washroom wall', x: wx, y: wy, w, h });
  return [
    ...previous.filter(prop => !prop.id.startsWith(`${id}:bath-`)),
    wall('bath-top',x,y,width,thickness),
    wall('bath-outer',outerX,y,thickness,height),
    wall('bath-bottom',x,y+height-thickness,width,thickness),
    wall('bath-side',innerX,y,thickness,2.3),
    wall('bath-side-lower',innerX,y+4.5,thickness,height-4.5),
    { id: `${id}:bath-door`, kind: 'door', name: 'Washroom doorway', x: innerX, y: y+2.3, w: thickness, h: 2.2 },
  ];
}
function furnishV6(id: string, kind: string): Prop[] {
  return furnishV5(id, kind).map(prop => id === 'office' && prop.id === 'office:sofa' ? { ...prop, x: 15, y: 13 } : prop);
}
function furnishV7(id: string, kind: string): Prop[] {
  const props = furnishV6(id, kind);
  if (id === 'playerhome') return [
    ...props.map(prop => prop.id === 'playerhome:desk' ? { ...prop, x: 12, y: 8 }
      : prop.id === 'playerhome:chair' ? { ...prop, x: 12.4, y: 9.4 }
      : prop.id === 'playerhome:wardrobe' ? { ...prop, x: 15, y: 8 } : prop),
    ...[6,9,12].map((x,i) => ({id:`playerhome:bed${i+2}`,kind:'bed',name:'Household bed',x,y:3,w:2,h:3})),
  ];
  if (id === 'cafe') {
    const furniture = [
      ...props.filter(prop => prop.id.startsWith('cafe:bath-') || ['toilet','sink','shower'].includes(prop.kind)),
      p('espresso','espresso','Coffee and chai station',2,2,2),
      p('stove','stove','Restaurant kitchen',6,2,3),
      p('stove2','stove','Restaurant cooking station',9,2,2),
      p('stove3','stove','Restaurant cooking station',14,3,2),
      p('fridge','fridge','Fresh ingredients',11,2,2,2),
      p('shelf','shelf','Cups, plates and supplies',15,2,3),
      p('counter','counter','Restaurant order and collection counter',2,6,15),
      p('exit','door','Exit to street',12,17),
    ];
    let index=0;
    for (const y of [9,13]) for (const x of [2,6,10,14]) {
      furniture.push(p(`table${index}`,'table','Restaurant dining table',x,y,2,2));
      for (const [side,dx,dy] of [['left',-.7,1],['right',2.7,1],['top',1,-.7],['bottom',1,2.7]] as const) furniture.push(p(`seat${index}-${side}`,'chair','Restaurant seat',x+dx,y+dy));
      index++;
    }
    for (let i=0;i<8;i++) furniture.push(p(`counter-seat${i}`,'chair','Counter dining seat',2+i*2,7.7));
    return furniture.map(prop => ({...prop,id:prop.id.startsWith('cafe:')?prop.id:`cafe:${prop.id}`}));
  }
  if (id === 'home_office' || id === 'home_river') return props.map(prop => prop.id === `${id}:bed3` ? {...prop,y:8}:prop);
  if (id === 'home_shop') return props.map(prop => prop.id === 'home_shop:wardrobe' ? {...prop,x:10,y:7}:prop);
  if (id === 'home_vendor') return props.map(prop => prop.id === 'home_vendor:wardrobe' ? {...prop,y:13}:prop);
  if (id === 'home_courier') return [...props.map(prop => prop.id === 'home_courier:bedroom-wall' ? {...prop,y:8,w:9}:prop.id === 'home_courier:sofa' ? {...prop,x:12,y:10}:prop),
    {...p('bedroom-wall1','wall','Bedroom partition',13,8,6,.35),id:'home_courier:bedroom-wall1'},
    {...p('bedroom-door','door','Bedroom doorway',10,8,3,.35),id:'home_courier:bedroom-door'}];
  if (id === 'office') return [...props, {...p('desk4','desk','Developer workstation',8,8,2),id:'office:desk4'}, {...p('chair4','chair','Office chair',8.4,9.4),id:'office:chair4'}];
  if (id === 'hospital') return [...props.map(prop => prop.id === 'hospital:bench' ? {...prop,x:8,y:14}:prop), {...p('medical4','medical','Treatment bed',8,9,2,3),id:'hospital:medical4'}];
  if (id === 'garage' || id === 'firestation') return [...props, {...p('workbench2','workbench','Service workstation',15,7,3),id:`${id}:workbench2`}, {...p('workbench3','workbench','Equipment workstation',9,10,3),id:`${id}:workbench3`}, {...p('workbench4','workbench','Repair workstation',6,8,2),id:`${id}:workbench4`}];
  return props;
}
// A compact dining room needs space for people and table service, not just seats.
// Keep V7 above as the canonical source when updating existing decorated saves.
function furnishV8(id: string, kind: string): Prop[] {
  const props = furnishV7(id, kind);
  if (id === 'cafe') {
    const furniture = [
      ...props.filter(prop => prop.id.startsWith('cafe:bath-') || ['toilet','sink','shower'].includes(prop.kind)).map(prop => ({...prop,x:prop.x+8,y:prop.y+8})),
      p('espresso','espresso','Coffee and chai station',2,2,2),
      p('stove','stove','Restaurant kitchen',6,2,2),
      p('stove2','stove','Restaurant cooking station',10,2,2),
      p('stove3','stove','Restaurant cooking station',14,2,2),
      p('fridge','fridge','Fresh ingredients',18,2,2,2),
      p('shelf','shelf','Cups, plates and supplies',20.5,2,2),
      p('counter','counter','Kitchen pickup and collection counter',4,6,4),
      p('counter2','counter','Restaurant order counter',10,6,15),
      p('plant1','plant','Kitchen herb planter',1.5,4),
      p('plant2','plant','Dining room plant',29,7),
      p('exit','door','Exit to street',16,25),
    ];
    let index = 0;
    for (const y of [9.5,15,20.5]) for (const x of [3,12,21]) {
      furniture.push(p(`table${index}`,'table',`Restaurant dining table ${index+1}`,x,y,2,2));
      for (const [side,dx,dy,rotation] of [['north',.6,-1.3,0],['east',2.3,.6,90],['south',.6,2.3,180],['west',-1.3,.6,270]] as const) {
        furniture.push({...p(`seat${index}-${side}`,'chair',`Table ${index+1} ${side} seat`,x+dx,y+dy,.8,.8),rotation});
      }
      index++;
    }
    return furniture.map(prop => ({...prop,id:prop.id.startsWith('cafe:')?prop.id:`cafe:${prop.id}`}));
  }
  if (id === 'home_market') return [
    ...props.map(prop => prop.id === 'home_market:books' ? {...prop,x:14,y:6}
      : prop.id === 'home_market:sofa' ? {...prop,x:3,y:12}
      : prop.id === 'home_market:table' ? {...prop,x:10,y:12} : prop),
    ...[2,5,8].map((x,i) => ({id:`home_market:bed${i+5}`,kind:'bed',name:'Restaurant staff bedroom bed',x,y:7.5,w:2,h:3})),
  ];
  if (id === 'home_garden') return [...props,{id:'home_garden:bed5',kind:'bed',name:'Restaurant rider bedroom bed',x:2,y:6.5,w:2,h:3}];
  if (id === 'home_station') return [...props,{id:'home_station:bed5',kind:'bed',name:'Restaurant rider bedroom bed',x:17,y:7.5,w:2,h:3}];
  return props;
}
/** Add enough accessible desks for the office team and every co-op player. */
function officeWorkstations(props: Prop[]): Prop[] {
  const desks: Prop[] = [
    p('desk5','desk','Developer laptop',15,8,2),
    p('desk6','desk','Developer laptop',3,13,2),
    p('desk7','desk','Developer laptop',8,13,2),
    p('desk8','desk','Developer laptop',13,13,2),
    p('desk9','desk','Developer laptop',3,11,2),
  ].flatMap((desk,index) => [
    {...desk,id:`office:${desk.id}`},
    {...p(`chair${index+5}`,'chair','Office chair',desk.x+.4,desk.y+1.4),id:`office:chair${index+5}`},
  ]);
  return [...props,...desks.filter(prop=>!props.some(existing=>existing.id===prop.id))];
}
const APARTMENT_WINGS = ['home_market','home_garden','home_station','home_lake'];
/** New bedrooms occupy previously unused interior space, leaving existing rooms intact. */
// Every apartment block gets a lift and a stairwell beside its flats,
// south of the bedroom wing so neither blocks the entrance aisle.
function apartmentAccess(id: string): Prop[] {
  if (id === "playerhome") return [{ id: id + ":lift", kind: "lift", name: "Lift to flats", x: 25, y: 13, w: 2, h: 2 }, { id: id + ":stairs", kind: "stairs", name: "Stairs to flats", x: 29, y: 13, w: 5, h: 2 }];
  if (!APARTMENT_WINGS.includes(id)) return [];
  return [{ id: id + ":lift", kind: "lift", name: "Lift to flats", x: 34, y: 14, w: 2, h: 2 }, { id: id + ":stairs", kind: "stairs", name: "Stairs to flats", x: 38, y: 14, w: 5, h: 2 }];
}
function apartmentWing(id: string): Prop[] {
  if (!APARTMENT_WINGS.includes(id)) return [];
  return [
    ...[[25,3],[29,3],[25,9],[29,9]].map(([x,y],i) => ({ id:`${id}:resident-bed${i+1}`,kind:'bed',name:'Apartment bedroom bed',x,y,w:2,h:3 })),
    { id:`${id}:resident-wardrobe`,kind:'wardrobe',name:'Shared apartment storage',x:29,y:14,w:2,h:1 },
    { id:`${id}:resident-plant`,kind:'plant',name:'Bedroom wing palm',x:25,y:1.5,w:1,h:1 },
  ];
}
// The showroom and apartment bedrooms are additive to canonical V8 rooms.
function furnish(id: string, kind: string): Prop[] {
  if (id !== 'showroom') {
    const props = furnishV8(id, kind);
    return [...(id === 'office' ? officeWorkstations(props) : props).map(prop => {
      if(id!=='playerhome'||prop.kind!=='bed')return prop;
      const index=Number(prop.id.match(/bed(\d+)$/)?.[1])-2;
      return {...prop,bedReservedFor:AANGAN_ROOMMATES[index]||'players'};
    }),...apartmentWing(id),...addedBedrooms(id),...apartmentAccess(id)];
  }
  const previous = furnishV8(id, 'shop');
  const furniture = [
    ...previous.filter(prop => prop.id.startsWith('showroom:bath-') || ['toilet','sink','shower'].includes(prop.kind)),
    p('exit','door','Exit to street',12,17),
    p('counter','counter','Vehicle sales and registration counter',3,12,6),
    p('display-car','vehicle','City car display',4,3.5,3,4.5),
    p('display-bike','vehicle','Roadster motorcycle display',10,4,2,3),
    p('display-scooter','vehicle','City scooter display',14,4,2,3),
    p('chair1','chair','Customer waiting chair',13,12),
    p('chair2','chair','Customer waiting chair',15,12),
    p('plant1','plant','Showroom palm',2,2),
    p('plant2','plant','Showroom plant',17,8),
  ];
  return furniture.map(prop => ({...prop,id:prop.id.startsWith('showroom:')?prop.id:'showroom:'+prop.id}));
}
function nightlifeFurniture(id: string): Prop[] {
  const club = id === 'nightclub';
  const props: Prop[] = [
    p('exit','door','Exit to street',club?16:12,club?23:17),
    p('counter','counter','Drinks and service counter',3,4,club?17:12),
    p('shelf','shelf','Bottles and glassware',3,1.5,10),
    p('sink','sink','Drinking water',club?28:21,3),
    p('toilet','toilet','Restroom',club?28:21,club?19:13),p('bath-top','wall','Washroom partition',club?27:20,club?18:12,4,.35),p('bath-side','wall','Washroom partition',club?27:20,club?18:12,.35,2),p('bath-side-low','wall','Washroom partition',club?27:20,club?21.5:15.5,.35,.5),p('bath-bottom','wall','Washroom partition',club?27:20,club?22:16,1.2,.35),{id:'bath-door',kind:'door',name:'Washroom doorway',x:club?28.2:21.2,y:club?22:16,w:.8,h:.35},
    p('plant1','plant','Entrance palm',2,club?20:15),
    p('sofa','sofa','Lounge seating',club?24:17,club?13:8,4),
  ];
  const tables = club ? [[4,10],[25,9]] : [[4,9],[11,9],[18,9]];
  tables.forEach(([x,y], index) => {
    props.push(p(`table${index+1}`,'table','Social table',x,y,2,2),
      p(`chair${index*2+1}`,'chair','Table seat',x+.5,y+2.4,.8,.8),
      p(`chair${index*2+2}`,'chair','Table seat',x+.5,y-1.3,.8,.8));
  });
  if (club) props.push(p('dj','dj','DJ mixing booth',25,4,3,2),p('dancefloor','dancefloor','Dance floor',10,9,10,8));
  return props.map(prop=>({...prop,id:`${id}:${prop.id}`}));
}
function b(id: string, name: string, kind: string, x: number, y: number, w: number, h: number): Building {
  const nightclub = id === 'nightclub';
  return { id, name, kind, x, y, w, h, door: { x: x + w / 2, y: y + h + .8 }, interior: { width: id === 'cafe' || nightclub ? 32 : APARTMENT_WINGS.includes(id) ? 47 : id==='playerhome'?38:24, height: id === 'cafe' ? 26 : nightclub?24:18, spawn: id === 'cafe' ? { x: 16, y: 24 } : nightclub?{x:16,y:22}:{ x: 12, y: 16 }, props: ['bar','pub','nightclub'].includes(id)?nightlifeFurniture(id):furnish(id, kind) } };
}
const buildings: Building[] = [
  b('hospital', 'Indore Community Hospital', 'hospital', 5, 7, 15, 12),
  b('firestation', 'Nagar Fire Station', 'firestation', 24, 6, 12, 10),
  b('rajwada', 'Rajwada Courtyard', 'landmark', 50, 3, 19, 14),
  b('office', 'Narmada Tech', 'office', 76, 5, 15, 12),
  b('police', 'Rajwada Police Station', 'police', 96, 6, 14, 12),
  b('bank', 'Nagar Bank & ATM', 'bank', 113, 11, 11, 10),
  b('cafe', 'Aangan Family Restaurant', 'cafe', 51, 33, 11, 9),
  b('grocer', 'Gupta Kirana', 'shop', 65, 33, 11, 9),
  b('poha', 'Joshi Craft Market', 'shop', 31, 45, 11, 8),
  b('sarafa', 'Sarafa Community Hall', 'landmark', 51, 45, 14, 8),
  b('bar', 'Sarafa Social', 'bar', 68, 45, 8, 7),
  b('pub', 'Nagar Taproom', 'pub', 96, 63, 12, 10),
  b('nightclub', 'Pulse Nightclub', 'nightclub', 84, 45, 10, 9),
  b('gunshop', 'Malwa Sporting Arms', 'gunshop', 86, 33, 11, 9),
  b('garage', 'Patel Motors', 'garage', 96, 45, 12, 9),
  b('petrol','Indore Petrol Pump','petrol',110,2,10,9),
  b('showroom', 'Nagar Auto & Bike Showroom', 'showroom', 115, 63, 10, 10),
  b('pharmacy', 'Sehat Pharmacy', 'shop', 3, 33, 11, 9),
  b('tailor', 'Rang Tailors', 'shop', 3, 45, 11, 9),
  b('utility', 'Nagar Electric Works', 'utility', 3, 63, 11, 10),
  b('cleaner', 'Swachh Nagar Depot', 'utility', 31, 63, 10, 9),
 b('community_aid', 'Community Aid Bhavan', 'utility', 16, 63, 10, 9),
 b('road_depot', 'Nagar Road Depot', 'utility', 16, 83, 10, 8),
  b('home_office', 'Mehta House', 'home', 38, 9, 8, 7),
  b('home_cafe', 'Verma House', 'home', 31, 33, 10, 7),
  b('home_medical', 'Sehat Residency', 'home', 3, 83, 10, 8),
  b('home_police', 'Sharma House', 'home', 31, 83, 10, 7),
  b('home_shop', 'Gupta House', 'home', 45, 63, 9, 8),
  b('home_craft', 'Patel House', 'home', 59, 83, 10, 8),
  b('home_river', 'Khan House', 'home', 84, 83, 10, 8),
  b('home_vendor', 'Joshi House', 'home', 57, 63, 9, 8),
  b('home_elite', 'Rao House', 'home', 84, 63, 11, 8),
  b('home_courier', 'Yadav House', 'home', 97, 83, 10, 8),
  b('playerhome', 'Aangan Rental Apartments', 'playerhome', 45, 83, 10, 8),
  b('home_market', 'Sukh Sagar Apartments', 'home', 16, 33, 7, 8),
  b('home_garden', 'Gulmohar Apartments', 'home', 16, 45, 7, 8),
  b('home_station', 'Surya Residency', 'home', 115, 33, 10, 8),
  b('home_lake', 'Neelam Apartments', 'home', 115, 45, 10, 8),
  b('home_sale', 'Tulsi Courtyard Home · For Sale', 'home', 115, 83, 11, 8),

];

// These fixtures are additive so established towns keep their decorated rooms.
// The dealer occupies a walled stockroom behind the ordinary tailoring shop;
// its only usable entrance is the side-alley gate, never the public storefront.
function underworldFixtures(room: Building, props: Prop[]): Prop[] {
  const fixtures: Prop[] = room.id === 'tailor' ? [
    { id:'tailor:underworld-wall', kind:'wall', name:'Stockroom partition', x:19.1, y:1, w:.35, h:7.65 },
    { id:'tailor:underworld-bottom', kind:'wall', name:'Stockroom partition', x:19.1, y:8.3, w:3.9, h:.35 },
    { id:'tailor:underworld-fence', kind:'fence', name:'Underworld exchange counter', x:20, y:4, w:2, h:1 },
    { id:'tailor:underworld-exit', kind:'secretGate', name:'Secret alley gate', x:21, y:7.8, w:.8, h:.5 },
  ] : [];
  if (room.id === 'playerhome' || props.some(prop => prop.id === `${room.id}:underworld-loot`)) return fixtures;
  const all = [...props,...fixtures], {width,height,spawn} = room.interior;
  const open = (x:number,y:number) => x>=1 && y>=1 && x<=width-2 && y<=height-1.1 && !all.some(prop =>
    !['door','chair','plant','cell','loot','secretGate'].includes(prop.kind) && x>=prop.x-.3 && x<prop.x+(prop.w||1)-.1 && y>=prop.y-.3 && y<prop.y+(prop.h||1)-.1);
  const queue = [{x:Math.round(spawn.x),y:Math.round(spawn.y)}], seen = new Set<string>(), reachable: {x:number;y:number}[] = [];
  for(let i=0;i<queue.length;i++) {
    const point=queue[i],key=`${point.x},${point.y}`;
    if(seen.has(key)||!open(point.x,point.y))continue;
    seen.add(key);reachable.push(point);
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])queue.push({x:point.x+dx,y:point.y+dy});
  }
  // Put the modest stash deeper in the room, on connected floor, clear of beds,
  // workstations and doorways. A searched cache stays visible but becomes empty.
  const at=reachable.sort((a,b)=>Math.hypot(a.x-3,a.y-7)-Math.hypot(b.x-3,b.y-7))[0];
  if(at)fixtures.push({id:`${room.id}:underworld-loot`,kind:'loot',name:'Small valuables stash',x:at.x-.3,y:at.y-.3,w:.6,h:.6});
  return fixtures;
}
for(const room of buildings)room.interior.props.push(...underworldFixtures(room,room.interior.props));

/** Add night-gameplay fixtures without replacing furniture in existing saves. */
export function ensureUnderworldFixtures(state: WorldState): boolean {
  let changed=false;
  for(const room of buildings) {
    const props=state.furniture[room.id];if(!props)continue;
    const additions=underworldFixtures(room,props).filter(prop=>!props.some(existing=>existing.id===prop.id));
    if(additions.length){props.push(...additions);changed=true;}
  }
  return changed;
}
// A short-lived V3 save could retain the medical household's obstructing wardrobe.
function furnishV3(id: string, kind: string): Prop[] {
  return furnishV4(id, kind).map(prop => id === 'home_medical' && prop.id === 'home_medical:wardrobe' ? { ...prop, x: 2, y: 7 } : prop);
}
export const INTERIOR_LAYOUT_VERSION = 12;
export function migrateLayouts(state: WorldState): boolean {
  const versioned = state as WorldState & { interiorLayoutVersion?: number };
  const same = (a: Prop, b: Prop) => a.kind === b.kind && a.name === b.name && a.x === b.x && a.y === b.y && (a.w || 1) === (b.w || 1) && (a.h || 1) === (b.h || 1) && (a.rotation || 0) === (b.rotation || 0) && a.bedReservedFor === b.bedReservedFor;
  // A short-lived build added the office's extra desks to every furnished room.
  // Remove only untouched generated fixtures; keep moved, renamed or bought items.
  const officeExtras = new Map(officeWorkstations([]).map(prop => [prop.id, prop]));
  let repaired = false;
  for (const [id, props] of Object.entries(state.furniture)) {
    if (id === 'office') continue;
    const retained = props.filter(prop => { const generated = officeExtras.get(prop.id); return !generated || !same(prop, generated); });
    if (retained.length !== props.length) { state.furniture[id] = retained; repaired = true; }
  }
  if ((versioned.interiorLayoutVersion || 0) >= INTERIOR_LAYOUT_VERSION) return repaired;
  // Showroom, office workstations and apartment wings only add fixtures; keep decorated rooms.
  if ([8,9,10,11].includes(versioned.interiorLayoutVersion || 0)) {
    for (const room of buildings) if (!state.furniture[room.id]) state.furniture[room.id] = structuredClone(room.interior.props);
    state.furniture.office ||= structuredClone(building('office')!.interior.props);
    state.furniture.office = officeWorkstations(state.furniture.office);
    for (const id of APARTMENT_WINGS) for (const prop of apartmentWing(id)) {
      if (!state.furniture[id].some(saved => saved.id === prop.id)) state.furniture[id].push(structuredClone(prop));
    }
    extendResidentRooms(state);
    versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    return true;
  }
  for (const room of buildings) {
    const saved = state.furniture[room.id]; if (!saved) { state.furniture[room.id] = structuredClone(room.interior.props); continue; }
    const previousKind = ['poha','sarafa'].includes(room.id) ? 'food' : room.kind;
    const legacy = versioned.interiorLayoutVersion === 8 ? furnishV8(room.id, previousKind) : versioned.interiorLayoutVersion === 7 ? furnishV7(room.id, previousKind) : versioned.interiorLayoutVersion === 6 ? furnishV6(room.id, previousKind) : versioned.interiorLayoutVersion === 5 ? furnishV5(room.id, previousKind) : versioned.interiorLayoutVersion === 4 ? furnishV4(room.id, previousKind) : versioned.interiorLayoutVersion === 3 ? furnishV3(room.id, previousKind) : versioned.interiorLayoutVersion === 2 ? furnishV2(room.id, previousKind) : furnishLegacy(room.id, previousKind), old = new Map(legacy.map(prop => [prop.id, prop]));
    // A just-created world already contains the new layout.
    if (saved.length === room.interior.props.length && saved.every(prop => { const match = room.interior.props.find(v => v.id === prop.id); return !!match && same(prop, match); })) continue;
    const custom = saved.filter(prop => !old.has(prop.id) || !same(prop, old.get(prop.id)!));
    const removed = new Set(legacy.filter(prop => !saved.some(v => v.id === prop.id)).map(prop => prop.id));
    const customIds = new Set(custom.map(prop => prop.id));
    const overlap = (a: Prop, b: Prop) => !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(a.kind) && !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(b.kind) && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    state.furniture[room.id] = [...room.interior.props.filter(prop => !removed.has(prop.id) && !customIds.has(prop.id) && !custom.some(v => overlap(v, prop))).map(prop => structuredClone(prop)), ...custom.map(prop => structuredClone(prop))];
  }
  versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
  return true;
}
const roads: Town['roads'] = [
    { width: 5, points: [{x:3,y:27},{x:125,y:27}] },
    { width: 4, points: [{x:3,y:58},{x:125,y:58}] },
    { width: 3, points: [{x:3,y:79},{x:125,y:79}] },
    { width: 3, points: [{x:3,y:99},{x:125,y:99}] },
    { width: 4, points: [{x:27,y:27},{x:27,y:99}] },
    { width: 4, points: [{x:80,y:27},{x:80,y:99}] },
    { width: 3, points: [{x:112,y:27},{x:112,y:99}] },
];
function roadDistance(point: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}
// Fixed additive wings are shared by server collision and browser room rendering.
for(const [id,height] of Object.entries({home_market:65,home_police:46,home_medical:41,home_craft:41})){const room=buildings.find(b=>b.id===id);if(room)room.interior.height=Math.max(room.interior.height,height);}
export const TOWN: Town = {
  width: 128, height: 104, buildings, roads,
  trees: Array.from({length: 96}, (_, i) => ({ x: 2 + (i * 37.7 % 123), y: 2 + (i * 23.3 % 99) })).filter(t =>
    !buildings.some(v => t.x > v.x - 2 && t.x < v.x + v.w + 2 && t.y > v.y - 2 && t.y < v.y + v.h + 3) &&
    !roads.some(road => road.points.slice(1).some((point, i) => roadDistance(t, road.points[i], point) < road.width / 2 + 2))),
};
export const STREET_PROPS: Prop[] = [
  p('street-atm', 'atm', 'Nagar Bank street ATM', 120, 22, 1, 1),
  p('rajwada-bench', 'sofa', 'Rajwada garden bench', 58, 22, 3, 1),
  p('sarafa-bench', 'sofa', 'Sarafa street seating', 68, 53, 3, 1),
  p('community-notice', 'sign', 'Mohalla notice board', 47, 94, 1, 1),
];

type Resident = [string, string, 'male' | 'female', string, string, string, string?, number?, number?];
const residents: Resident[] = [
  ['rahul','Rahul Mehta','male','Software developer','office','home_office',undefined,540,1020],
  ['ananya','Ananya Rao','female','Software developer','office','home_elite',undefined,540,1020],
  ['vikram','Vikram Rao','male','Office manager','office','home_elite',undefined,540,1020],
  ['sunita','Sunita Verma','female','Barista','cafe','home_cafe',undefined,360,960],
  ['kabir','Kabir Khan','male','Barista','cafe','home_river',undefined,840,1440],
  ['priya','Priya Joshi','female','Restaurant chef','cafe','home_vendor',undefined,360,960],
  ['mohan','Mohan Joshi','male','Restaurant chef','cafe','home_vendor',undefined,840,1440],
  ['rajesh','Rajesh Sharma','male','Police officer','police','home_police',undefined,360,840],
  ['kavita','Kavita Sharma','female','Police officer','police','home_police',undefined,840,1320],
  ['arjun','Arjun Singh','male','Police officer','police','home_courier',undefined,1320,1800],
  ['neha','Dr Neha Mehta','female','Doctor','hospital','home_office',undefined,540,1020],
  ['farah','Farah Khan','female','Nurse','hospital','home_river',undefined,780,1260],
  ['imran','Imran Khan','male','Paramedic','hospital','home_river',undefined,360,1080],
  ['pooja','Pooja Yadav','female','Paramedic','hospital','home_medical',undefined,1080,1800],
  ['suresh','Suresh Patel','male','Firefighter','firestation','home_craft',undefined,360,1080],
  ['meena','Meena Patel','female','Firefighter','firestation','home_craft',undefined,1080,1800],
  ['amit','Amit Gupta','male','Grocer','grocer','home_shop',undefined,780,1260],
  ['dev','Dev Rathore','male','Arms dealer','gunshop','home_elite','malwa',780,1260],
  ['rohan','Rohan Patel','male','Mechanic','garage','home_craft','malwa',780,1260],
  ['deepak','Deepak Yadav','male','Courier','garage','home_courier','sarafa',780,1260],
  ['isha','Isha Mehta','female','Banker','bank','home_office',undefined,540,1020],
  ['lata','Lata Verma','female','Cleaner','cleaner','home_cafe',undefined,360,840],
  ['ravi','Ravi Yadav','male','Electrician','utility','home_courier','sarafa',780,1260],
  ['rekha','Rekha Gupta','female','Tailor','tailor','home_shop',undefined,780,1260],
  ['aisha','Aisha Khan','female','Pharmacist','pharmacy','home_medical',undefined,780,1260],
  ['food_courier','Nitin Joshi','male','Food delivery rider','cafe','home_market',undefined,360,960],
  ['food_courier2','Sana Sheikh','female','Food delivery rider','cafe','home_market',undefined,840,1440],
  ['aarav','Aarav Verma','male','Restaurant chef','cafe','home_market',undefined,360,960],
  ['diya','Diya Kapoor','female','Restaurant server','cafe','home_market',undefined,840,1440],
  ['alok','Alok Sharma','male','Police officer','police','home_garden',undefined,360,840],
  ['sneha','Sneha Desai','female','Police officer','police','home_garden',undefined,840,1320],
  ['yash','Yash Shah','male','Software developer','office','home_garden',undefined,540,1020],
  ['tanya','Tanya Jain','female','Software developer','office','home_garden',undefined,540,1020],
  ['manoj','Manoj Soni','male','Mechanic','garage','home_station',undefined,360,840],
  ['ritu','Ritu Soni','female','Mechanic','garage','home_station',undefined,840,1320],
  ['harish','Harish Tiwari','male','Paramedic','hospital','home_station',undefined,360,1080],
  ['simran','Simran Kaur','female','Paramedic','hospital','home_station',undefined,1080,1800],
  ['vinod','Vinod Dubey','male','Firefighter','firestation','home_lake',undefined,360,1080],
  ['geeta','Geeta Dubey','female','Firefighter','firestation','home_lake',undefined,1080,1800],
  ['om','Om Agrawal','male','Shop assistant','grocer','home_lake',undefined,780,1260],
  ['restaurant_server_day','Ramesh Solanki','male','Restaurant server','cafe','home_market',undefined,360,960],
  ['restaurant_server_day2','Nisha Bansal','female','Restaurant server','cafe','home_market',undefined,360,960],
  ['restaurant_server_evening','Karan Saxena','male','Restaurant server','cafe','home_market',undefined,840,1440],
  ['restaurant_chef_evening','Leela Saxena','female','Restaurant chef','cafe','home_lake',undefined,840,1440],
  ['food_courier3','Adil Qureshi','male','Food delivery rider','cafe','home_garden',undefined,360,960],
  ['food_courier4','Tara Soni','female','Food delivery rider','cafe','home_station',undefined,420,1020],
  ['pihu','Pihu Saxena','female','Tailor','tailor','home_market',undefined,540,1020],
  ['kushal','Kushal Gupta','male','Shop assistant','grocer','home_market',undefined,360,840],
  ['sonal','Sonal Jain','female','Banker','bank','home_market',undefined,540,1020],
  ['ajay','Ajay Joshi','male','Bartender','bar','home_market',undefined,960,1440],
  ['manav','Manav Rathore','male','Police officer','police','home_garden',undefined,360,840],
  ['aditi','Aditi Shah','female','Software developer','office','home_garden',undefined,540,1020],
  ['pushpa','Pushpa Pawar','female','Cleaner','cleaner','home_garden',undefined,360,840],
  ['chetan','Chetan Pawar','male','Bartender','','home_garden','pub',1080,1560],
  ['aparna','Aparna Nair','female','Police officer','police','home_station',undefined,840,1320],
  ['viren','Dr Viren Kulkarni','male','Doctor','hospital','home_station',undefined,780,1260],
  ['anil','Anil Mishra','male','Electrician','utility','home_station',undefined,360,840],
  ['jatin','Jatin Yadav','male','Courier','garage','home_station',undefined,540,1020],
  ['imtiyaz','Imtiyaz Ali','male','Police officer','police','home_lake',undefined,1320,1800],
  ['bhavna','Bhavna Dubey','female','Pharmacist','pharmacy','home_lake',undefined,360,840],
  ['rhea','Rhea Malhotra','female','Vehicle salesperson','showroom','home_lake',undefined,540,1020],
  ['varun','Varun Malhotra','male','Bartender','nightclub','home_lake',undefined,1200,1680],
  ['bar_bartender','Kunal Sethi','male','Bartender','bar','home_market',undefined,960,1440],
  ['bar_server1','Sia Menon','female','Bar server','bar','home_market',undefined,960,1440],
  ['bar_server2','Arnav Bhat','male','Bar server','bar','home_market',undefined,960,1440],
  ['pub_bartender','Zeenat Sheikh','female','Bartender','pub','home_market',undefined,1080,1560],
  ['pub_server1','Vivek Mehra','male','Pub server','pub','home_market',undefined,1080,1560],
  ['pub_bouncer','Rudra Singh','male','Bouncer','pub','home_market',undefined,1080,1560],
  ['club_bartender','Tanvi Rane','female','Bartender','nightclub','home_garden',undefined,1200,1680],
  ['club_server','Rohit Bedi','male','Club server','nightclub','home_garden',undefined,1200,1680],
  ['club_bouncer','Anika Rana','female','Bouncer','nightclub','home_garden',undefined,1200,1680],
  ['club_dj','DJ Naman','male','DJ','nightclub','home_garden',undefined,1200,1680],
  ['petrol_day1','Suresh','male','Petrol pump attendant','petrol','home_garden',undefined,360,1200],['bus_day1','Imran','male','Bus driver','garage','home_garden',undefined,360,840],['taxi_day1','Ganesh More','male','Taxi driver','garage','home_garden',undefined,360,840],
  ['taxi_day2','Reshma Ali','female','Taxi driver','garage','home_garden',undefined,840,1320],
  ['taxi_night1','Pranav Rao','male','Taxi driver','garage','home_station',undefined,1320,1800],
  ['taxi_night2','Hina Mirza','female','Taxi driver','garage','home_station',undefined,360,840],
  ['taxi_relief','Sanjay Mali','male','Taxi driver','garage','home_station',undefined,1320,1800],
  ['restaurant_chef_relief','Chhaya Desai','female','Restaurant chef','cafe','home_station',undefined,960,1440],
  ['food_courier_relief','Dinesh Kale','male','Food delivery rider','cafe','home_station',undefined,960,1440],
  ['police_relief','Nandita Bose','female','Police officer','police','home_station',undefined,1320,1800],
  ['paramedic_relief','Rakesh Sen','male','Paramedic','hospital','home_lake',undefined,1320,1800],
  ['fire_relief','Suman Rao','female','Firefighter','firestation','home_lake',undefined,1320,1800],
  ['ward_nurse_day','Leena Paul','female','Nurse','hospital','home_lake',undefined,360,840],
  ['ward_nurse_night','Abhay Paul','male','Nurse','hospital','home_lake',undefined,1320,1800],
  ['arms_assistant','Naveen Jain','male','Arms shop assistant','gunshop','home_lake',undefined,600,1080],
  ['showroom_relief','Sakshi Das','female','Vehicle salesperson','showroom','home_lake',undefined,600,1080],
  ['aangan_grocer','Mira Sethi','female','Shop assistant','grocer','playerhome',undefined,600,1080],
  ['aangan_server','Nikhil Mehra','male','Pub server','pub','playerhome',undefined,1080,1560],
  ['aangan_taxi','Sahil Qureshi','male','Taxi driver','garage','playerhome',undefined,1320,1800],
];
/** Includes the twelve permanent residents of the two underground households. */
export const NPC_POPULATION_COUNT = residents.length + 56;
export const freshNeeds = (): Actor['needs'] => ({ hunger: 85, water: 85, energy: 90, hygiene: 85, health: 100, social: 75 });
export const building = (id: string) => TOWN.buildings.find(v => v.id === id) || UNDERGROUND_ROOMS.find(v=>v.id===id);
function createResidents(): Record<string, Actor> {
  const npcs: Record<string, Actor> = {};
  residents.forEach((v,i) => {
    const white = ['Software developer','Office manager','Doctor','Banker'].includes(v[3]);
    const employed = v[3] !== 'Unemployed', newOfficer = ['manav','aparna','imtiyaz'].includes(v[0]);
      npcs[v[0]] = { id:v[0],name:v[1],gender:v[2],job:v[3],workplace:v[4],home:v[5],zone:v[5],x:10 + (i%3),y:14,
      gang:v[6],...(employed ? {shift:[v[7]!,v[8]!] as [number,number],workdays:v[0].startsWith('food_courier')||newOfficer ? 7 : white ? 5 : 6,salary:newOfficer ? 1150 : white ? 1400 : 930} : {workdays:0}),color:[0x5583bc,0xbd6c79,0x6b9775,0xd49a4f,0x8d78ac][i%5],skin:[0xb77852,0xcb946d,0xd9ae87,0xa56c46][i%4],hair:i%6===0 ? 0x514139 : 0x252129,
      facing:'down',activity:employed?'Getting ready at home':'Spending the morning at home',cash:employed?1000+i*85:650,bank:employed?3000+i*100:2200,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,lastPaidDay:-1,taskProgress:0,rentDue:480+7*1440 };
  });
  const staffBeds:Record<string,string>={restaurant_server_day:'home_market:bed5',restaurant_server_day2:'home_market:bed6',restaurant_server_evening:'home_market:bed7',restaurant_chef_evening:'home_lake:bed4',food_courier3:'home_garden:bed5',food_courier4:'home_station:bed5'};
  for(const [id,bed]of Object.entries(staffBeds))npcs[id].sleepBedId=bed;
  const wingResidents:Record<string,string[]>={home_market:['pihu','kushal','sonal','ajay'],home_garden:['manav','aditi','pushpa','chetan'],home_station:['aparna','viren','anil','jatin'],home_lake:['imtiyaz','bhavna','rhea','varun']};
  for(const [home,ids]of Object.entries(wingResidents))ids.forEach((id,i)=>npcs[id].sleepBedId=`${home}:resident-bed${i+1}`);
  for(const [home,ids]of Object.entries(ADDED_HOUSEHOLDS))ids.forEach((id,i)=>npcs[id].sleepBedId=`${home}:nightlife-bed${i+1}`);
  AANGAN_ROOMMATES.forEach((id,i)=>npcs[id].sleepBedId=`playerhome:bed${i+2}`);
  const relation = (a:string,c:string,status:string,affection=25) => {
    npcs[a].relationships[c] = { trust:80, affection, attraction: status==='married' ? 80 : 0, status, memories:[`We are ${status}. We live in Indore.`] };
    npcs[c].relationships[a] = { ...npcs[a].relationships[c], memories:[`We are ${status}. We live in Indore.`] };
  };
  relation('rajesh','kavita','married',85); relation('amit','rekha','married',85); relation('mohan','priya','siblings'); relation('rahul','neha','siblings'); relation('suresh','meena','married',80); relation('imran','farah','siblings'); relation('kabir','farah','siblings'); relation('rahul','ananya','friends',40); relation('sunita','lata','family');
  relation('pushpa','chetan','siblings');relation('rhea','varun','siblings');relation('pihu','ajay','friends',35);relation('manav','aparna','colleagues',30);relation('aparna','imtiyaz','colleagues',30);
  return npcs;
}
function initialStock(kind: string): Record<string,number> {
  return {poha:120,jalebi:120,chai:150,coffee:150,water:150,nimbupani:120,lassi:120,thali:120,dosa:120,idli:120,noodles:120,friedrice:120,pizza:120,pasta:120,samosa:120,paneer_tikka:120,biryani:120,gulab_jamun:120,groceries:80,medicine:40,petfood:40,pistol:3,revolver:3,shotgun:2,rifle:2,smg:1,ammo:40,riot_shield:2,kevlar_vest:2,smoke_grenade:12,night_goggles:3,ingredients:250,cash:kind==='bank'?2500:kind==='home'?350:600};
}
export const POPULATION_VERSION = 2;
function extendResidentRooms(state: WorldState): boolean {
  let changed = false;
  for(const id of [...APARTMENT_WINGS,'playerhome']) {
    const saved = state.furniture[id] ||= structuredClone(building(id)!.interior.props);
    for(const prop of [...addedBedrooms(id),...apartmentAccess(id)]) { const existing=saved.find(old=>old.id===prop.id); if(!existing) { saved.push(structuredClone(prop)); changed=true; } else if(existing.x!==prop.x||existing.y!==prop.y) { existing.x=prop.x; existing.y=prop.y; changed=true; } }
  }
  const home = state.furniture.playerhome;
  for(const prop of home.filter(prop=>/^playerhome:bed[1-4]$/.test(prop.id))) {
    if (prop.bedReservedFor) continue;
    // Freeze the old household before finding room for the new roommates.
    const occupants=[...Object.values(state.npcs),...Object.values(state.players||{})].filter(actor=>actor.home==='playerhome'&&actor.sleepBedId===prop.id);
    const npc=occupants.find(actor=>state.npcs[actor.id]);
    const index=Number(prop.id.match(/bed(\d+)$/)?.[1])-2;
    prop.bedReservedFor=npc?.id|| (occupants.length?'players':AANGAN_ROOMMATES[index]||'players');changed=true;
  }
  return changed;
}
/** Extend existing towns without resetting any established resident or household. */
export function migrateResidents(state: WorldState): boolean {
  let changed = false;
  state.npcs ||= {};
  state.stock ||= {};
  state.furniture ||= {};
  for(const id of APARTMENT_WINGS) {
    if(!state.furniture[id]) {state.furniture[id]=structuredClone(building(id)!.interior.props);changed=true;}
  }
  // Freeze existing household assignments before adding anyone to a shared home.
  const established=[...Object.values(state.npcs),...Object.values(state.players||{})];
  for(const actor of established) if(!actor.sleepBedId) {
    const bed=assignedBed(actor,state.furniture[actor.home]||building(actor.home)?.interior.props||[],established);
    if(bed){actor.sleepBedId=bed.id;changed=true;}
  }
  changed=extendResidentRooms(state)||changed;
  if((state.populationVersion||0)<POPULATION_VERSION) {
    for(const [id,workplace,start]of [['ajay','bar',960],['varun','nightclub',1200]] as const) {
      const actor=state.npcs[id];
      if(actor&&actor.job==='Unemployed')Object.assign(actor,{job:'Bartender',workplace,shift:[start,start+480],workdays:5,salary:1550});
    }
    state.populationVersion=POPULATION_VERSION;changed=true;
  }
  for (const resident of Object.values(createResidents())) if (!state.npcs[resident.id]) {
    resident.rentDue = state.minutes + 7*1440;
    const roommate=AANGAN_ROOMMATES.indexOf(resident.id);
    if(roommate>=0) {
      const incumbent=established.find(actor=>actor.home==='playerhome'&&actor.sleepBedId===resident.sleepBedId);
      const preferred=state.furniture.playerhome.find(prop=>prop.id===resident.sleepBedId);
      if(incumbent||!preferred) {
        const id=`playerhome:roommate-bed${roommate+1}`;
        if(!state.furniture.playerhome.some(prop=>prop.id===id))state.furniture.playerhome.push({id,kind:'bed',name:'Roommate bedroom bed',x:26+roommate*4,y:9,w:2,h:3,bedReservedFor:resident.id});
        resident.sleepBedId=id;
      } else preferred.bedReservedFor=resident.id;
    }
    state.npcs[resident.id] = resident;
    changed = true;
  }
  for (const room of buildings) {
    if (!state.stock[room.id]) {state.stock[room.id] = initialStock(room.kind);changed = true;} else {const defaults=initialStock(room.kind);for(const [key,value] of Object.entries(defaults))if(!Number.isFinite(state.stock[room.id][key])){state.stock[room.id][key]=value;changed=true;}}
    if (!state.furniture[room.id]) {state.furniture[room.id]=structuredClone(room.interior.props);changed=true;}
  }
  // New residents and newly extended rooms need stable beds on the first load too.
  const residents=[...Object.values(state.npcs),...Object.values(state.players||{})];
  for(const actor of residents)if(!actor.sleepBedId){const bed=assignedBed(actor,state.furniture[actor.home]||building(actor.home)?.interior.props||[],residents);if(bed){actor.sleepBedId=bed.id;changed=true;}}
  changed=applyNpcRosters(state)||changed;
  return changed;
}
export function createState(): WorldState {
  const npcs = createResidents();
  const stock: WorldState['stock'] = {};
  for (const v of buildings) stock[v.id] = initialStock(v.kind);
  const state:WorldState = { roomId:'',name:'Indore Life',hostId:'',minutes:480,speed:1,revision:0,npcs,players:{},furniture:Object.fromEntries(buildings.map(v=>[v.id,structuredClone(v.interior.props)])),stock,
    vehicles:[
      {id:'ambulance',kind:'ambulance',name:'Ambulance',x:15,y:21,color:0xe9eeee,facing:'down',zone:'town',fuel:100,health:100},
      {id:'fireengine',kind:'fireengine',name:'Fire engine',x:30,y:19,color:0xd24c43,facing:'down',zone:'town',fuel:100,health:100},
      {id:'policecar',kind:'police',name:'Police patrol',x:102,y:22,color:0xe3e9ef,facing:'up',zone:'town',fuel:100,health:100},
      {id:'hatchback',kind:'car',name:'Maruti hatchback',x:70,y:29,color:0x6e93bb,facing:'down',zone:'town',fuel:85,health:100},
      {id:'scooter',kind:'scooter',name:'City scooter',x:49,y:93,color:0xd5b365,facing:'up',zone:'town',fuel:80,health:100},
      {id:'traffic1',kind:'car',name:'Town taxi',x:8,y:27,color:0xc6b366,facing:'down',zone:'town',fuel:100,health:100},
    ],
    animals:[{id:'moti',name:'Moti',kind:'dog',zone:'town',x:46,y:33,home:{x:46,y:33},activity:'Sniffing',hunger:80,facing:'down'},{id:'sheru',name:'Sheru',kind:'dog',zone:'town',x:73,y:44,home:{x:73,y:44},activity:'Resting',hunger:80,facing:'up'},{id:'billi',name:'Billi',kind:'cat',zone:'town',x:61,y:73,home:{x:61,y:73},activity:'Watching the market',hunger:85,facing:'down'}],
    appointments:[],messages:[],news:[{id:'welcome',title:'Welcome to your Indore mohalla',body:'Rajwada wakes up. Poha is hot, office shifts begin at 9, and Sarafa lights up after sunset.',at:480}],incidents:[],ledger:[],eventsEnabled:true,lastEventDay:0,pvp:false };
  state.populationVersion=POPULATION_VERSION;
  applyNpcRosters(state);
  return state;
}
