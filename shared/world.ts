import type { Actor, Building, Prop, Role, Town, WorldState } from './types';
import { UNDERGROUND_ROOMS } from './gang-world';
import { assignedBed } from './beds';
import { applyNpcRosters } from './rosters';
import { showroomDisplayProps } from './showroom-display';
import { homeLivingProps } from './home-life';
import { RAJWADA_GARDEN_NAME, RAJWADA_GARDEN_PROPS } from './rajwada-garden';
import { apartmentLayout, apartmentProps, flatAssignment, flatZones, isApartmentBuilding } from './flats';
import { BUS_STOPS, educationFurniture } from './education-district';
import { ensurePhase2Stock } from './town-phase2';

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
  wedding_ring: { name: 'Wedding ring', price: 2500, hunger: 0 },
  gold_ring: { name: 'Gold ring', price: 1800, hunger: 0 },
  mangalsutra: { name: 'Mangalsutra', price: 2200, hunger: 0 },
  necklace: { name: 'Gold necklace (haar)', price: 3500, hunger: 0 },
  earrings: { name: 'Jhumke earrings', price: 900, hunger: 0 },
  bangles: { name: 'Gold bangles (choodiyan)', price: 700, hunger: 0 },
  bracelet: { name: 'Bracelet', price: 1200, hunger: 0 },
  craft: { name: 'Handicraft souvenir', price: 150, hunger: 0 },
  medicine: { name: 'Medicine', price: 80, hunger: 0 },
  petfood: { name: 'Pet food', price: 40, hunger: 0 }, umbrella: { name: 'Umbrella (baarish ke liye)', price: 199, hunger: 0 },
  pistol: { name: 'Sporting pistol', price: 5000, hunger: 0 }, revolver: { name: 'Revolver', price: 7500, hunger: 0 }, shotgun: { name: 'Shotgun', price: 12000, hunger: 0 }, rifle: { name: 'Rifle', price: 18000, hunger: 0 }, smg: { name: 'SMG', price: 25000, hunger: 0 },
  ammo: { name: 'Ammunition', price: 200, hunger: 0 }, riot_shield: { name: 'Riot shield', price: 4500, hunger: 0 }, kevlar_vest: { name: 'Kevlar vest', price: 6000, hunger: 0 }, smoke_grenade: { name: 'Smoke grenade', price: 800, hunger: 0 }, night_goggles: { name: 'Night-vision goggles', price: 3500, hunger: 0 },
  dom_margherita: { name: 'Margherita', price: 199, hunger: 65 },
  dom_farmhouse: { name: 'Farmhouse', price: 299, hunger: 72 },
  dom_peppy_paneer: { name: 'Peppy Paneer', price: 329, hunger: 72 },
  dom_veggie_paradise: { name: 'Veggie Paradise', price: 299, hunger: 68 },
  dom_garlic_breadsticks: { name: 'Garlic Breadsticks', price: 129, hunger: 42 },
  dom_thick_shake_oreo: { name: 'Oreo Thick Shake', price: 149, hunger: 30, water: 35 },
  dom_thick_shake_kitkat: { name: 'KitKat Thick Shake', price: 149, hunger: 30, water: 35 },
  dom_thick_shake_chocolate: { name: 'Chocolate Thick Shake', price: 139, hunger: 30, water: 35 },
  dom_thick_shake_strawberry: { name: 'Strawberry Thick Shake', price: 139, hunger: 28, water: 35 },
  wen_daves_single: { name: "Dave's Single", price: 249, hunger: 70 },
  wen_daves_double: { name: "Dave's Double", price: 349, hunger: 85 },
  wen_baconator: { name: 'Baconator', price: 399, hunger: 88 },
  wen_spicy_chicken: { name: 'Spicy Chicken Sandwich', price: 229, hunger: 66 },
  wen_crispy_nuggets: { name: 'Crispy Chicken Nuggets', price: 179, hunger: 52 },
  wen_sea_salt_fries: { name: 'Sea Salt Fries', price: 119, hunger: 40 },
  wen_chocolate_frosty: { name: 'Chocolate Frosty', price: 129, hunger: 30, water: 30 },
  wen_vanilla_frosty: { name: 'Vanilla Frosty', price: 129, hunger: 30, water: 30 },
  wen_pretzel_veggie_burger: { name: 'Pretzel Veggie Burger', price: 199, hunger: 62 },
  wen_apple_pecan_salad: { name: 'Apple Pecan Salad', price: 219, hunger: 48 },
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
  teacher: { name: 'Teacher', buildingId: 'school', salary: 1700, shift: [510, 870], workdays: 6, task: 'Lecture at the classroom podium, take attendance and check notebooks', prop: 'counter' },
};
export const FURNITURE_PRICES: Record<string, number> = { bed: 500, king_bed: 750, kids_bunk: 450, desk: 350, chair: 100, sofa: 450, stove: 600, fridge: 700, shower: 400, toilet: 300, plant: 80, table: 180 };
/** Buyable furniture catalogue (Phase 1 adds the family beds). */
export const FURNITURE_CATALOG: Record<string, { name: string; price: number; kind: string; bedCapacity?: number; bedVariant?: 'king' | 'bunk' | 'single'; w: number; h: number }> = {
  bed: { name: 'Bed', price: 500, kind: 'bed', bedCapacity: 1, bedVariant: 'single', w: 2, h: 3 },
  king_bed: { name: 'King Family Double Bed', price: 750, kind: 'bed', bedCapacity: 3, bedVariant: 'king', w: 2, h: 3 },
  kids_bunk: { name: 'Kids Bunk Bed', price: 450, kind: 'bed', bedCapacity: 2, bedVariant: 'bunk', w: 2, h: 3 },
  desk: { name: 'Desk', price: 350, kind: 'desk', w: 2, h: 1 },
  chair: { name: 'Chair', price: 100, kind: 'chair', w: 1, h: 1 },
  sofa: { name: 'Sofa', price: 450, kind: 'sofa', w: 3, h: 1 },
  stove: { name: 'Stove', price: 600, kind: 'stove', w: 2, h: 1 },
  fridge: { name: 'Fridge', price: 700, kind: 'fridge', w: 1, h: 2 },
  shower: { name: 'Shower', price: 400, kind: 'shower', w: 1, h: 2 },
  toilet: { name: 'Toilet', price: 300, kind: 'toilet', w: 1, h: 1 },
  plant: { name: 'Plant', price: 80, kind: 'plant', w: 1, h: 1 },
  table: { name: 'Table', price: 180, kind: 'table', w: 2, h: 2 },
};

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
  } else if (kind === 'aid') {
    add(p('counter', 'counter', 'Community Aid service desk', 4, 12, 7), p('desk', 'desk', 'Aid application desk', 15, 11, 2), p('bench', 'sofa', 'Waiting benches', 4, 14, 3));
    for (let i = 0; i < 6; i++) add(p(`bed${i + 1}`, 'bed', 'Dormitory bed', 2 + i * 3, 3, 2, 3));
  } else if (kind === 'garage' || kind === 'firestation' || kind === 'utility') {
    add(p('workbench', 'workbench', 'Service tools', 3, 4, 4), p('counter', 'counter', 'Service desk', 5, 12, 4), p('shelf', 'shelf', 'Parts and equipment', 18, 3, 3, 2), p('bed1', 'bed', 'On-call bed', 18, 8, 2, 3), p('vehicle', 'vehicle', kind === 'firestation' ? 'Fire equipment bay' : 'Repair bay', 9, 5, 4, 5));
  } else if (kind === 'mandir' || kind === 'masjid') {
    const mandir = kind === 'mandir';
    add(p('prayer', 'prayer', mandir ? 'Aarti and quiet prayer' : 'Namaz and quiet prayer', 10, 3, 4, 2));
    add(p('bench', 'sofa', 'Resting bench', 3, 8, 3), p('bench2', 'sofa', 'Resting bench', 18, 8, 3));
    add(p('shelf', 'shelf', mandir ? 'Prasad and flowers' : 'Prayer mats and books', 3, 3, 3), p('plant1', 'plant', 'Courtyard plant', 2, 13), p('plant2', 'plant', 'Courtyard plant', 21, 13));
    add(p('counter','counter',mandir?'Mandir office':'Masjid office',16,12,4),p('toilet','toilet','Toilet',20,10),p('sink','sink','Wash hands',21.4,10));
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
    add(p('desk3', 'desk', 'Open developer workstation', 3, 8, 2), p('chair3', 'chair', 'Office chair', 3.4, 9.4), p('meeting', 'table', 'Sprint planning table', 10, 10, 4, 2), p('meeting1', 'chair', 'Meeting seat', 10.3, 12.3), p('meeting2', 'chair', 'Meeting seat', 11.8, 12.3), p('meeting3', 'chair', 'Meeting seat', 8.7, 10.5), p('meeting4', 'chair', 'Meeting seat', 14.3, 10.5));
    counter('Office tea point', 16, 5, 3); add(p('fridge', 'fridge', 'Office refrigerator', 19.5, 3, 2, 2), p('sofa', 'sofa', 'Break sofa', 15, 13, 3), p('records', 'shelf', 'Project records', 16, 2, 3), p('plant1', 'plant', 'Office palm', 2, 2));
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
    add(p('ward-divider', 'wall', 'Ward privacy partition', 7, 2, .35, 5), p('bed1', 'bed', 'On-call rest bed', 15, 11, 2, 3), p('bench', 'sofa', 'Waiting seats', 8, 12, 3), p('plant1', 'plant', 'Reception plant', 2, 15));
    add(p('doctor-chair', 'chair', 'Doctor chair', 3.5, 1.7), p('reception-chair', 'chair', 'Reception chair', 3.5, 10.6), p('ward-sink', 'sink', 'Ward handwash', 20.5, 6)); bathroom();
  } else if (kind === 'police') {
    add(p('desk', 'desk', 'Duty desk', 3, 4, 3), p('desk2', 'desk', 'Case reports desk', 8, 4, 2), p('chair', 'chair', 'Duty chair', 3.5, 5.4), p('records', 'shelf', 'Case files', 3, 2, 5), p('cell', 'cell', 'Holding cell', 17, 3, 4, 5), p('bed1', 'bed', 'On-call bed', 12, 3, 2, 3), p('bed2', 'bed', 'Holding-cell bed', 18, 4, 2, 3), p('locker', 'wardrobe', 'Equipment locker', 12, 8, 2));
    add(p('chair2', 'chair', 'Case reports chair', 8.4, 5.4), p('desk3', 'desk', 'Interview and reports desk', 8, 8, 2), p('chair3', 'chair', 'Interview chair', 8.4, 9.4), p('cell-toilet', 'toilet', 'Holding-cell toilet', 20, 3, .8, .8));
    counter('Public assistance desk', 4, 12, 6); add(p('bench', 'sofa', 'Public waiting seats', 14, 12, 3)); bathroom();
  } else if (kind === 'aid') {
    // Community Aid Bhavan (Phase 1): 60-bed dormitory north (10 rows x
    // 6 beds, one reserved per resident, lockers and ten washrooms on
    // the east wall); south is the common room, kitchen/dining and the
    // aid office. Spawn/exit at the south door (12,65)/(12,67).
    let bedIndex = 0;
    const dormRows = [2, 7, 12, 17, 22, 27, 32, 37, 42, 47];
    for (const y of dormRows) for (const x of [2, 5, 8, 11, 14, 17]) {
      bedIndex++;
      add({ ...p(`dorm-bed${bedIndex}`, 'bed', `Dormitory bed ${bedIndex}`, x, y, 2, 3), bedCapacity: 1, bedVariant: 'dorm' as const });
    }
    for (const [i, y] of dormRows.entries()) {
      const n = i + 1, showerRow = [12, 22, 32, 42].includes(y);
      add(p(`toilet${n}`, 'toilet', 'Toilet', 20, y), p(`sink${n}`, 'sink', 'Wash hands', 21.4, y),
        showerRow ? p(`shower${n}`, 'shower', 'Shower', 20, y + 1.8, 2, 1.8)
          : p(`locker${n}`, 'wardrobe', 'Resident lockers', 20.5, y + 2.6, 2, 1.2),
        p(`wash-top${n}`, 'wall', 'Washroom wall', 19.6, y - .4, 4, .35),
        p(`wash-outer${n}`, 'wall', 'Washroom wall', 23.25, y - .4, .35, 4.8),
        p(`wash-bottom${n}`, 'wall', 'Washroom wall', 19.6, y + 4.05, 4, .35),
        p(`wash-wall${n}`, 'wall', 'Washroom wall', 19.6, y - .4, .35, 1.4),
        p(`wash-door${n}`, 'door', 'Washroom doorway', 19.6, y + 1, .35, 2),
        p(`wash-wall-lower${n}`, 'wall', 'Washroom wall', 19.6, y + 3, .35, 1.4));
    }
    add(p('dorm-wall', 'wall', 'Dormitory partition', 1, 52.5, 10, .35),
      p('dorm-wall-east', 'wall', 'Dormitory partition', 13, 52.5, 10, .35),
      p('dorm-door', 'door', 'Dormitory doorway', 11, 52.5, 2, .35),
      p('dorm-stairs', 'stairs', 'Stairs to dormitory', 11, 53, 2, 1.6));
    add(p('television', 'television', 'Common room television', 5, 53.6, 2, 1), p('sofa', 'sofa', 'Common room sofa', 3, 56, 3), p('sofa2', 'sofa', 'Common room sofa', 6, 56, 3), p('common-table', 'table', 'Common room table', 5, 58, 2, 1));
    add(p('job-desk', 'desk', 'Job help desk', 3, 60, 2), p('job-chair', 'chair', 'Job help chair', 3.4, 61.4), p('books', 'shelf', 'Community library and aid records', 7, 60, 3));
    add(p('fridge', 'fridge', 'Community kitchen fridge', 20, 53.6, 2, 2), p('stove', 'stove', 'Community kitchen stove', 17, 53.6, 2), p('stove2', 'stove', 'Community kitchen stove', 14.5, 53.6, 2), p('kitchen-counter', 'counter', 'Kitchen counter', 16, 56, 6));
    add(p('dining-table', 'table', 'Dining table', 14, 58.5, 2, 2), p('dining-table2', 'table', 'Dining table', 18, 58.5, 2, 2),
      p('dining-chair', 'chair', 'Dining chair', 14.5, 61), p('dining-chair2', 'chair', 'Dining chair', 18.5, 61),
      p('dining-chair3', 'chair', 'Dining chair', 15.5, 61), p('dining-chair4', 'chair', 'Dining chair', 19.5, 61),
      p('dining-chair5', 'chair', 'Dining chair', 14.5, 57.2), p('dining-chair6', 'chair', 'Dining chair', 18.5, 57.2));
    counter('Community Aid service desk', 3, 63, 7);
    add(p('desk', 'desk', 'Aid application desk', 13, 63, 2), p('notice-board', 'sign', 'Fund and tax notice board', 16.5, 63, 2, 1),
      p('records', 'shelf', 'Aid application records', 19.5, 63, 3), p('water', 'sink', 'Drinking water', 21.5, 65.5));
    add(p('bench', 'sofa', 'Waiting benches', 3, 65.2, 3), p('bench2', 'sofa', 'Waiting benches', 7, 65.2, 3), p('plant1', 'plant', 'Entrance planter', 2, 65.2));
    a[0] = p('exit', 'door', 'Exit to street', 12, 67);
  } else if (kind === 'garage' || kind === 'firestation' || kind === 'utility') {
    const fire = kind === 'firestation', depot = id === 'cleaner';
    add(p('workbench', 'workbench', fire ? 'Breathing apparatus inspection' : depot ? 'Cleaning equipment bench' : id === 'utility' ? 'Electrical repair station' : id === 'road_depot' ? 'Road repair equipment bench' : 'Vehicle service tools', 3, 4, 4), p('shelf', 'shelf', fire ? 'Hose and rescue equipment' : depot ? 'Detergent, bins and cleaning supplies' : id === 'utility' ? 'Cables, meters and electrical equipment' : id === 'road_depot' ? 'Road repair materials' : 'Parts and equipment', 18, 3, 3, 2), p('vehicle', 'vehicle', fire ? 'Fire equipment bay' : depot ? 'Cleaning cart and bin store' : id === 'utility' ? 'Transformer and cable inspection bay' : id === 'road_depot' ? 'Road roller and materials bay' : 'Repair bay', 9, 4, 4, 5), p('locker', 'wardrobe', fire ? 'Turnout equipment locker' : id === 'utility' ? 'PPE and staff locker' : 'Staff locker', 3, 8, 2));
    counter(fire ? 'Watch room' : depot ? 'Depot sign-in' : id === 'utility' ? 'Electricity bill and service desk' : id === 'road_depot' ? 'Depot sign-in and works desk' : 'Service desk', 4, 12, 4);
    if (fire) add(p('bed1', 'bed', 'On-call rest bed', 16, 11, 2, 3), p('bed2', 'bed', 'On-call rest bed', 13, 11, 2, 3), p('watch-chair', 'chair', 'Watch room chair', 4.4, 10.6));
    else {
      add(p('desk', 'desk', depot ? 'Route and roster desk' : id === 'utility' ? 'Metering and dispatch desk' : id === 'road_depot' ? 'Pothole reports and dispatch desk' : 'Orders and dispatch', 15, 11, 2));
      // The garage already gains its extra benches in furnishV7; adding
      // workbench2 here too would duplicate the prop id.
      if (kind === 'utility') add(p('workbench2', 'workbench', depot ? 'Waste sorting bench' : id === 'utility' ? 'Meter testing bench' : 'Signage and barrier bench', 15, 7, 3),
        p('desk-chair', 'chair', 'Dispatch chair', 15.4, 12.4));
    }
    add(p('plant1', 'plant', 'Entrance planter', 2, 15)); bathroom();
  } else if (kind === 'mandir' || kind === 'masjid') {
    const mandir = kind === 'mandir';
    add(p('prayer', 'prayer', mandir ? 'Aarti and quiet prayer' : 'Namaz and quiet prayer', 10, 3, 4, 2));
    // bench2 sits west of the washroom wall so its seats' stand-up point
    // is not inside the washroom.
    add(p('bench', 'sofa', 'Resting bench', 3, 8, 3), p('bench2', 'sofa', 'Resting bench', 15, 8, 3));
    add(p('shelf', 'shelf', mandir ? 'Prasad and flowers' : 'Prayer mats and books', 3, 3, 3), p('plant1', 'plant', 'Courtyard plant', 2, 13), p('plant2', 'plant', 'Courtyard plant', 21, 13));
    add(p('shoe-rack', 'wardrobe', 'Shoe rack', 3, 11, 3));
    if (mandir) add(p('diya-stand', 'table', 'Diya and incense stand', 15, 5.5, 2, 1));
    else add(p('wudu', 'sink', 'Wudu washing taps', 15.5, 5.5));
    counter(mandir ? 'Mandir office' : 'Masjid office', 16, 12, 4);
    bathroom();
  } else if (kind === 'mayor_house') {
    // Mayor's bedroom + study north, guard dormitory north-east (four
    // reserved guard beds), living hall centre, kitchen south-east,
    // security lobby by the entrance and an enclosed washroom south-west.
    // Spawn/exit (12,16)/(12,17) and the central aisle stay clear.
    add(p('bed1', 'bed', 'Mayor bedroom bed', 2, 2, 2, 3), p('wardrobe', 'wardrobe', 'Mayor wardrobe', 5, 2, 2), p('bedroom-wall', 'wall', 'Bedroom partition', 8, 1.5, .35, 4));
    add(p('study-desk', 'desk', 'Mayor study desk', 10, 2, 2), p('study-chair', 'chair', 'Study chair', 10.4, 3.4), p('bookshelf', 'shelf', 'Study bookshelf', 13, 2, 3), p('guard-wall', 'wall', 'Guard dormitory partition', 16.5, 1.5, .35, 4));
    [[18, 1.8], [21, 1.8], [18, 6.2], [21, 6.2]].forEach(([x, y], i) => add({ ...p(`guard-bed${i + 1}`, 'bed', `Guard bedroom bed ${i + 1}`, x, y, 2, 3), bedReservedFor: `mayor_guard_${i + 1}` }));
    add(p('dining-table', 'table', 'Dining table', 8.5, 7, 2, 2), p('dining-chair', 'chair', 'Dining chair', 11, 7.5), p('dining-chair-west', 'chair', 'Dining chair', 7.2, 7.5), p('guard-locker', 'wardrobe', 'Guard lockers', 17.5, 10.5, 2));
    add(p('sofa', 'sofa', 'Living hall sofa', 8, 12, 3), p('living-table', 'table', 'Living hall table', 8, 14, 2, 1), p('armchair', 'chair', 'Living hall armchair', 12.2, 12));
    add(p('security-desk', 'desk', 'Security lobby desk', 14, 12.5, 3), p('security-bench', 'sofa', 'Security lobby bench', 14, 14.5, 3));
    add(p('fridge', 'fridge', 'Kitchen fridge', 20, 12, 2, 2), p('stove', 'stove', 'Kitchen stove', 17.5, 12, 2), p('kitchen-counter', 'counter', 'Kitchen counter', 17, 15, 4), p('kitchen-sink', 'sink', 'Kitchen sink', 21.2, 15));
    add(p('plant1', 'plant', 'Living hall plant', 6, 15), p('plant2', 'plant', 'Guard dormitory plant', 20, 10.5), p('plant3', 'plant', 'Bedroom plant', 6.8, 4));
    bathroom('left');
  } else if (kind === 'election') {
    // Polling hall: backdrop/banners north, counting stage behind four
    // privacy booths (EVM inside each), presiding officer's desk centre,
    // stanchion queue lane to the south entrance. Aisles, spawn and the
    // washroom (east) stay clear; voters stand south of the officer desk.
    add(p('backdrop', 'election_backdrop', 'Election Commission backdrop', 7, 1.2, 10, 1), p('banner', 'banner', 'Tricolour banner', 2, 1.2, 4, 1), p('banner2', 'banner', 'Tricolour banner', 18, 1.2, 4, 1));
    add(p('stage', 'table', 'Counting stage', 9, 3, 6, 2), p('records', 'shelf', 'Voter list records', 18, 3, 3));
    [2, 6, 14, 18].forEach((x, i) => add(p(`booth${i + 1}`, 'voting_booth', `Voting booth ${i + 1}`, x, 6, 2.4, 2), p(`evm${i + 1}`, 'evm', `EVM ${i + 1}`, x + .7, 6.6, 1, 1)));
    add(p('officer-desk', 'officer_desk', 'Presiding officer desk', 10, 9.5, 4, 1.2), p('ballot_box', 'ballot_box', 'Ballot box', 14.6, 9.5, 1, 1.2), p('ink_bottle', 'ink_bottle', 'Indelible ink bottle', 10.4, 9.7, .6, .6), p('voter_roll', 'voter_roll', 'Voter roll', 12.6, 9.7, 1.2, .6));
    [[8.7, 12], [14.8, 12], [8.7, 14.5], [14.8, 14.5]].forEach(([x, y], i) => add(p(`stanchion${i + 1}`, 'stanchion', `Queue stanchion ${i + 1}`, x, y, .5, .5)));
    add(p('officer-chair', 'chair', 'Presiding officer chair', 11.5, 8.4), p('bench', 'sofa', 'Voter waiting bench', 2, 13, 3), p('bench2', 'sofa', 'Party agent bench', 15.8, 13, 3), p('plant1', 'plant', 'Entrance planter', 2, 15), p('plant2', 'plant', 'Entrance planter', 17, 15));
    bathroom();
  } else if (kind === 'landmark') {
    add(p('fountain', 'fountain', 'Rajwada courtyard fountain', 10, 6, 3, 3), p('counter', 'counter', 'Heritage information', 3, 3, 3), p('bench', 'sofa', 'Courtyard seating', 4, 11, 4), p('bench2', 'sofa', 'Courtyard seating', 16, 11, 4), p('garden', 'plant', 'Courtyard garden', 18, 4, 2, 2), p('garden2', 'plant', 'Courtyard garden', 3, 7, 2, 2));
    bathroom();
  } else if (kind === 'bank') {
    counter('Teller service counter', 4, 10, 8);
    add(p('desk', 'desk', 'Accounts desk', 4, 3, 2), p('desk2', 'desk', 'Customer manager', 9, 3, 2), p('workbench', 'workbench', 'Cash processing station', 16, 4, 3), p('vault', 'wardrobe', 'Secure cash safe', 19, 3, 2, 2), p('bench', 'sofa', 'Customer waiting seats', 4, 13, 3), p('plant1', 'plant', 'Lobby palm', 2, 2)); bathroom();
  } else if (id === 'tailor') {
    counter('Alterations and collection', 4, 10, 6);
    add(p('desk', 'desk', 'Tailoring order book', 3, 4, 2), p('workbench', 'workbench', 'Sewing and cutting table', 14, 9, 4, 2), p('shelf0', 'shelf', 'Folded fabrics', 8, 3, 3), p('shelf1', 'wardrobe', 'Ready garments', 13, 3, 2, 2), p('shelf2', 'wardrobe', 'Fitting room wardrobe', 17, 3, 2, 2), p('chair', 'chair', 'Fitting seat', 16, 12), p('plant1', 'plant', 'Window plant', 2, 2)); bathroom();
  } else if (id === 'pharmacy' || id === 'pharmacy2') {
    counter('Prescriptions and medicines', 4, 10, 8);
    for (let i = 0; i < 3; i++) add(p(`shelf${i}`, 'shelf', ['Prescriptions', 'First aid supplies', 'Health essentials'][i], 3 + i * 6, 3, 4, 2));
    add(p('desk', 'desk', 'Prescription records', 3, 6, 2), p('workbench', 'workbench', 'Dispensing station', 16, 10, 2), p('bench', 'sofa', 'Waiting seats', 4, 13, 3), p('plant1', 'plant', 'Reception plant', 2, 2)); bathroom();
  } else if (kind === 'gunshop') {
    counter('Licensed sporting arms counter', 4, 10, 8);
    add(p('desk', 'desk', 'Licence and safety records', 3, 3, 2), p('workbench', 'workbench', 'Safety inspection station', 15, 10, 3), p('shelf0', 'shelf', 'Secured sporting equipment', 8, 3, 3), p('shelf1', 'wardrobe', 'Locked equipment cabinet', 13, 3, 2, 2), p('shelf2', 'wardrobe', 'Safety equipment', 17, 3, 2, 2), p('plant1', 'plant', 'Entrance plant', 2, 15)); bathroom();
  } else if (kind === 'petrol') {
    // Pump office, not a shop: the forecourt dispensers are outside, so the
    // interior is the attendant's duty desk, fuel payment counter and the
    // oils/accessories wall. (This used to fall through to the kirana
    // layout below, so the pump interior showed Gupta Kirana shelves.)
    counter('Fuel payment counter', 4, 10, 7);
    add(p('desk', 'desk', 'Duty log and fuel accounts', 3, 3, 2), p('chair', 'chair', 'Attendant seat', 3.4, 4.4), p('workbench', 'workbench', 'Pump maintenance station', 15, 10, 3), p('locker', 'wardrobe', 'Attendant locker', 15, 14, 2));
    add(p('shelf0', 'shelf', 'Engine oils and lubricants', 8, 3, 3), p('shelf1', 'shelf', 'Helmets and travel accessories', 13, 3, 3));
    add(p('bench', 'sofa', 'Driver waiting seats', 4, 13, 3), p('plant1', 'plant', 'Entrance planter', 2, 15)); bathroom();
  } else if (id === 'supermart') {
    counter('Supermart checkout', 4, 12, 9);
    for (let i = 0; i < 4; i++) add(p(`shelf${i}`, 'shelf', ['Rice, atta and dal aisle', 'Snacks and biscuits aisle', 'Dairy and bakery aisle', 'Household and cleaning aisle'][i], 3 + i * 5, 4, 3, 2));
    add(p('fridge', 'fridge', 'Cold drinks and dairy', 20, 8, 2, 2), p('desk', 'desk', 'Store office desk', 3, 8, 2), p('bench', 'sofa', 'Customer waiting bench', 15, 14, 3), p('plant1', 'plant', 'Entrance planter', 2, 15)); bathroom();
  } else if (kind === 'lot') {
    // Phase 2 venue lot stub: fenced plot with a sign and site office
    // desk; the restaurant fit-out arrives in Phase 2.
    add(p('sign', 'sign', id === 'east_taxi_bay' ? 'East Tech Taxi Bay' : 'Phase 2 venue lot · coming soon', 8, 3, 6, 1),
      p('desk', 'desk', 'Site office desk', 4, 8, 2), p('bench', 'sofa', 'Waiting bench', 10, 10, 3),
      p('plant1', 'plant', 'Plot planter', 3, 13), p('plant2', 'plant', 'Plot planter', 19, 13),
      p('counter', 'counter', id === 'east_taxi_bay' ? 'Taxi dispatch counter' : 'Site hoarding counter', 14, 8, 5));
    bathroom();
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
  if (id === 'garage' || id === 'firestation') { const fire = id === 'firestation'; return [...props, {...p('workbench2','workbench',fire?'Hose and ladder check bench':'Service workstation',15,7,3),id:`${id}:workbench2`}, {...p('workbench3','workbench',fire?'Rescue tools bench':'Equipment workstation',9,10,3),id:`${id}:workbench3`}, {...p('workbench4','workbench',fire?'PPE service bench':'Repair workstation',6,8,2),id:`${id}:workbench4`}]; }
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
      p('stove','stove','Tawa and curry station',6,2,2),
      p('stove2','stove','Dosa and idli station',10,2,2),
      p('stove3','stove','Rice and biryani station',14,2,2),
      p('fridge','fridge','Fresh ingredients',18,2,2,2),
      p('shelf','shelf','Cups, plates and supplies',20.5,2,2),
      p('sign','sign','Aangan menu board',24,2,3),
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
    // Phase 2 expansion: 9 -> 12 tables in the aisle gaps, original
    // table/seat ids and positions untouched for saves and seating.
    for (const [x,y] of [[7.5,9.5],[16.5,15],[7.5,20.5]] as const) {
      furniture.push(p(`table${index}`,'table',`Restaurant dining table ${index+1}`,x,y,2,2));
      for (const [side,dx,dy,rotation] of [['north',.6,-1.3,0],['east',2.3,.6,90],['south',.6,2.3,180],['west',-1.3,.6,270]] as const) {
        furniture.push({...p(`seat${index}-${side}`,'chair',`Table ${index+1} ${side} seat`,x+dx,y+dy,.8,.8),rotation});
      }
      index++;
    }
    return furniture.map(prop => ({...prop,id:prop.id.startsWith('cafe:')?prop.id:`cafe:${prop.id}`}));
  }
  if (id === 'hospital') {
    // Phase 2 ward expansion: 5 -> 12 treatment beds (medical0-3 + medical4
    // from V7, plus medical5-11) and doctor/nurse workstations, clear of
    // the reception counter (y=12) and spawn aisle (x=12).
    const beds = [[5,2],[10.5,8],[13,8],[15.5,8],[3.5,14.5],[14,14.5],[16.5,14.5]]
      .map(([x,y],i)=>({...p(`medical${5+i}`,'medical',`Treatment bed ${6+i}`,x,y,2,3),id:`hospital:medical${5+i}`}));
    return [...props, ...beds];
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
    p('desk9','desk','Developer laptop',3,10.5,2),
  ].flatMap((desk,index) => [
    {...desk,id:`office:${desk.id}`},
    {...p(`chair${index+5}`,'chair','Office chair',desk.x+.4,desk.y+1.4),id:`office:chair${index+5}`},
  ]);
  return [...props,...desks.filter(prop=>!props.some(existing=>existing.id===prop.id))];
}
const APARTMENT_WINGS = ['home_market','home_garden','home_lake'];
/** New bedrooms occupy previously unused interior space, leaving existing rooms intact. */
// Every apartment block gets a lift and a stairwell beside its flats,
// south of the bedroom wing so neither blocks the entrance aisle.
function apartmentAccess(id: string): Prop[] {
  if (id === "playerhome") return [{ id: id + ":lift", kind: "lift", name: "Lift to flats", x: 25, y: 13, w: 2, h: 2 }, { id: id + ":stairs", kind: "stairs", name: "Stairs to flats", x: 29, y: 13, w: 5, h: 2 }];
  if (!APARTMENT_WINGS.includes(id)) return [];
  return [{ id: id + ":stairs", kind: "stairs", name: "Stairs to flats", x: 34, y: 14, w: 5, h: 2 }, { id: id + ":lift", kind: "lift", name: "Lift to flats", x: 40, y: 14, w: 2, h: 2 }];
}
function apartmentWing(id: string): Prop[] {
  if (!APARTMENT_WINGS.includes(id)) return [];
  return [
    ...[[25,3],[29,3],[25,9],[29,9]].map(([x,y],i) => ({ id:`${id}:resident-bed${i+1}`,kind:'bed',name:'Apartment bedroom bed',x,y,w:2,h:3 })),
    { id:`${id}:resident-wardrobe`,kind:'wardrobe',name:'Shared apartment storage',x:29,y:14,w:2,h:1 },
    { id:`${id}:resident-plant`,kind:'plant',name:'Bedroom wing palm',x:25,y:1.5,w:1,h:1 },
  ];
}
// Tall homes house expansion residents in a south wing. That wing used to
// be an empty void with beds only (no washroom, kitchen or seats), and the
// exit prop sat mid-room while the drawn door and leave prompt were at the
// far south wall. The wing is now furnished common space and the entrance
// (spawn + exit) is at its south end, like every other building.
export const TALL_HOMES: Record<string, { height: number }> = {
  home_market: { height: 58 }, home_police: { height: 40 },
  home_medical: { height: 40 }, home_craft: { height: 33 },
};
const wingProp = (id: string, name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1): Prop =>
  ({ id: `${id}:${name}`, kind, name: label, x, y, w, h });
/** One furnished common band for a 24-wide wing at baseY (kitchen west,
 *  dining centre, sofa+TV, enclosed washroom east, lockers). */
function wingCommon(id: string, tag: string, baseY: number, xOff = 0): Prop[] {
  const q = (name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1) =>
    wingProp(id, `${tag}-${name}`, kind, label, x + xOff, y, w, h);
  return [
    q('fridge', 'fridge', 'Wing kitchen fridge', 2, baseY, 2, 2),
    q('stove', 'stove', 'Wing kitchen stove', 5, baseY, 2),
    q('kitchen-counter', 'counter', 'Wing kitchen counter', 2, baseY + 2.5, 5),
    q('locker1', 'wardrobe', 'Resident lockers', 2, baseY + 4.2, 2),
    q('locker2', 'wardrobe', 'Resident lockers', 5, baseY + 4.2, 2),
    q('dining-table', 'table', 'Wing dining table', 9, baseY + 1, 2, 2),
    q('dining-chair1', 'chair', 'Wing dining chair', 9.3, baseY + 3.3, .8, .8),
    q('dining-chair2', 'chair', 'Wing dining chair', 10.3, baseY + 3.3, .8, .8),
    q('dining-chair3', 'chair', 'Wing dining chair', 9.3, baseY - .1, .8, .8),
    q('dining-chair4', 'chair', 'Wing dining chair', 10.3, baseY - .1, .8, .8),
    q('television', 'television', 'Wing television', 14.5, baseY + 1.5, 2),
    q('sofa', 'sofa', 'Wing sofa', 14, baseY + 3.5, 3),
    q('plant', 'plant', 'Wing plant', 17.5, baseY + 4.2),
    q('toilet', 'toilet', 'Wing toilet', 20, baseY + 1),
    q('sink', 'sink', 'Wing wash basin', 21.4, baseY + 1),
    q('shower', 'shower', 'Wing shower', 20, baseY + 3.5, 2, 2),
    q('bath-top', 'wall', 'Wing washroom wall', 19, baseY, 4, .35),
    q('bath-outer', 'wall', 'Wing washroom wall', 22.65, baseY, .35, 6),
    q('bath-bottom', 'wall', 'Wing washroom wall', 19, baseY + 5.65, 4, .35),
    q('bath-side', 'wall', 'Wing washroom wall', 19, baseY, .35, 2.3),
    q('bath-side-lower', 'wall', 'Wing washroom wall', 19, baseY + 4.5, .35, 1.5),
    q('bath-door', 'door', 'Wing washroom doorway', 19, baseY + 2.3, .35, 2.2),
  ];
}
function wingPartition(id: string, tag: string, y: number, width: number): Prop[] {
  // Partition with a central doorway gap on the entrance aisle (x 10-14,
  // plus x 34-38 in the 47-wide market block).
  const props = [wingProp(id, `${tag}-partition-w`, 'wall', 'Wing partition', 1, y, 9, .35),
    wingProp(id, `${tag}-partition-e`, 'wall', 'Wing partition', 14, y, width > 30 ? 20 : 9, .35),
    wingProp(id, `${tag}-doorway`, 'door', 'Wing doorway', 10, y, 4, .35)];
  if (width > 30) props.push(wingProp(id, `${tag}-partition-e2`, 'wall', 'Wing partition', 38, y, 8, .35),
    wingProp(id, `${tag}-doorway2`, 'door', 'Wing doorway', 34, y, 4, .35));
  return props;
}
/** Entrance lounge at the south end of a tall home, clear of spawn/exit. */
function entranceLounge(id: string, baseY: number): Prop[] {
  const q = (name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1) =>
    wingProp(id, `entrance-${name}`, kind, label, x, y, w, h);
  return [
    q('dining-table', 'table', 'Entrance dining table', 4, baseY, 2, 2),
    q('dining-chair1', 'chair', 'Entrance dining chair', 4.3, baseY + 2.3, .8, .8),
    q('dining-chair2', 'chair', 'Entrance dining chair', 5.3, baseY + 2.3, .8, .8),
    q('dining-chair3', 'chair', 'Entrance dining chair', 4.3, baseY - 1.1, .8, .8),
    q('dining-chair4', 'chair', 'Entrance dining chair', 5.3, baseY - 1.1, .8, .8),
    q('television', 'television', 'Entrance television', 15.5, baseY - .5, 2),
    q('sofa', 'sofa', 'Entrance sofa', 15, baseY + 1.5, 3),
    q('locker1', 'wardrobe', 'Entrance lockers', 20, baseY, 2),
    q('plant', 'plant', 'Entrance plant', 2, baseY + 2.5),
  ];
}
function apartmentEastWingProps(id: string): Prop[] {
    const q = (name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1) =>
      wingProp(id, name, kind, label, x, y, w, h);
    return [
      q('toilet2', 'toilet', 'Apartment wing toilet', 44, 14),
      q('sink2', 'sink', 'Apartment wing wash basin', 45.4, 14),
      q('shower2', 'shower', 'Apartment wing shower', 44, 15.6, 1.8, 2),
      q('bath2-top', 'wall', 'Apartment wing washroom wall', 43, 13.2, 4, .35),
      q('bath2-outer', 'wall', 'Apartment wing washroom wall', 46.65, 13.2, .35, 4.75),
      q('bath2-bottom', 'wall', 'Apartment wing washroom wall', 43, 17.6, 4, .35),
      q('bath2-side', 'wall', 'Apartment wing washroom wall', 43, 13.2, .35, .4),
      q('bath2-side-lower', 'wall', 'Apartment wing washroom wall', 43, 15.6, .35, 2.35),
      q('bath2-door', 'door', 'Apartment wing washroom doorway', 43, 13.6, .35, 2),
      q('dining-table2', 'table', 'Apartment dining table', 24.5, 14, 2, 2),
      q('dining2-chair1', 'chair', 'Apartment dining chair', 24.8, 16.3, .8, .8),
      q('dining2-chair2', 'chair', 'Apartment dining chair', 25.8, 16.3, .8, .8),
      q('dining2-chair3', 'chair', 'Apartment dining chair', 24.8, 12.9, .8, .8),
      q('dining2-chair4', 'chair', 'Apartment dining chair', 25.8, 12.9, .8, .8),
      q('television2', 'television', 'Apartment wing television', 31, 13.8, 2),
      q('sofa2', 'sofa', 'Apartment wing sofa', 30.5, 15.8, 3),
    ];
}
function residentialWingProps(id: string): Prop[] {
  if (id === 'home_police' || id === 'home_medical') return [
    ...wingPartition(id, 'wing', 18.3, 24), ...wingCommon(id, 'wing', 19.5),
    ...entranceLounge(id, 36),
  ];
  if (id === 'home_craft') return [
    ...wingPartition(id, 'wing', 18.3, 24), ...wingCommon(id, 'wing', 19.5),
    wingProp(id, 'entrance-sofa', 'sofa', 'Entrance sofa', 15, 30, 3),
    wingProp(id, 'entrance-television', 'television', 'Entrance television', 15.5, 28, 2),
    wingProp(id, 'entrance-locker', 'wardrobe', 'Entrance lockers', 20, 30, 2),
    wingProp(id, 'entrance-plant', 'plant', 'Entrance plant', 2, 30.5),
  ];
  if (id === 'home_market') return [
    ...wingPartition(id, 'wing1', 18.9, 47),
    ...wingCommon(id, 'wing1', 20), ...wingCommon(id, 'wing1e', 20, 24),
    ...wingPartition(id, 'wing2', 30.3, 47),
    ...wingCommon(id, 'wing2', 32), ...wingCommon(id, 'wing2e', 32, 24),
    ...wingPartition(id, 'wing3', 42.3, 47),
    ...wingCommon(id, 'wing3e', 44, 24),
    wingProp(id, 'wing3-locker1', 'wardrobe', 'Resident lockers', 2, 44, 2),
    wingProp(id, 'wing3-locker2', 'wardrobe', 'Resident lockers', 5, 44, 2),
    wingProp(id, 'wing3-sofa', 'sofa', 'Wing sofa', 9, 45.5, 3),
    wingProp(id, 'wing3-television', 'television', 'Wing television', 9.5, 43.8, 2),
    ...entranceLounge(id, 54.1),
    ...apartmentEastWingProps(id),
  ];
  if (APARTMENT_WINGS.includes(id)) return apartmentEastWingProps(id);
  if (id === 'playerhome') {
    // Guest wing (east) gets its own washroom, wardrobe and lounge so
    // roommates/guests are not all sharing the west flat's one bathroom.
    const q = (name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1) =>
      wingProp(id, name, kind, label, x, y, w, h);
    return [
      q('toilet2', 'toilet', 'Guest wing toilet', 35, 8.4),
      q('sink2', 'sink', 'Guest wing wash basin', 36.4, 8.4),
      q('shower2', 'shower', 'Guest wing shower', 35, 10.8, 1.8, 2),
      q('bath2-top', 'wall', 'Guest wing washroom wall', 34, 7.6, 4, .35),
      q('bath2-outer', 'wall', 'Guest wing washroom wall', 37.65, 7.6, .35, 6.4),
      q('bath2-bottom', 'wall', 'Guest wing washroom wall', 34, 13.65, 4, .35),
      q('bath2-side', 'wall', 'Guest wing washroom wall', 34, 7.6, .35, 2.2),
      q('bath2-side-lower', 'wall', 'Guest wing washroom wall', 34, 12, .35, 2),
      q('bath2-door', 'door', 'Guest wing washroom doorway', 34, 9.8, .35, 2.2),
      q('wardrobe2', 'wardrobe', 'Guest wing wardrobe', 25, 7.6, 2),
      q('television2', 'television', 'Guest wing television', 27.5, 9.6, 2),
      q('sofa2', 'sofa', 'Guest wing sofa', 27, 11.6, 3),
      q('plant3', 'plant', 'Guest wing plant', 25, 10.5),
    ];
  }
  return [];
}
// Food / landmark venues (layout V14). Joshi used to fall through to the
// kirana-shop template and Sarafa Community Hall was a copy of Rajwada
// (Rajwada fountain, heritage counter, bench inside the washroom doorway).
// Each room below keeps its established washroom footprint and exit/spawn,
// a clear central aisle, and chairs that face their table (rotation is the
// dining-chair facing: north seat 0, east 90, south 180, west 270).
function washroomProps(): Prop[] {
  // Same enclosed washroom every 24x18 room already had (east wall).
  return [
    p('toilet', 'toilet', 'Toilet', 20, 10), p('sink', 'sink', 'Wash hands', 21.4, 10), p('shower', 'shower', 'Shower', 20, 13, 2, 2),
    p('bath-top', 'wall', 'Tiled washroom wall', 19, 9, 4, .35), p('bath-outer', 'wall', 'Tiled washroom wall', 22.65, 9, .35, 7),
    p('bath-bottom', 'wall', 'Tiled washroom wall', 19, 15.65, 4, .35), p('bath-side', 'wall', 'Tiled washroom wall', 19, 9, .35, 2.3),
    p('bath-side-lower', 'wall', 'Tiled washroom wall', 19, 13.5, .35, 2.5),
    { id: 'bath-door', kind: 'door', name: 'Washroom doorway', x: 19, y: 11.3, w: .35, h: 2.2 },
  ];
}
function diningTable(props: Prop[], index: number, name: string, x: number, y: number, w = 2, chairStart = index * 4) {
  props.push(p(`table${index + 1}`, 'table', name, x, y, w, 2));
  const seats: [number, number, number][] = w > 2
    ? [[x + .6, y - 1.3, 0], [x + w - 1.4, y - 1.3, 0], [x + .6, y + 2.3, 180], [x + w - 1.4, y + 2.3, 180]]
    : [[x + .6, y - 1.3, 0], [x + 2.3, y + .6, 90], [x + .6, y + 2.3, 180], [x - 1.3, y + .6, 270]];
  seats.forEach(([cx, cy, rotation], i) => props.push({ ...p(`chair${chairStart + i + 1}`, 'chair', `${name} seat`, cx, cy, .8, .8), rotation }));
}
function foodLandmarkFurniture(id: string): Prop[] {
  const props: Prop[] = [p('exit', 'door', 'Exit to street', 12, 17), ...washroomProps()];
  if (id === 'poha') {
    // Joshi Jewellery & Craft Market: glass display counters north (jeweller
    // behind them), ring/necklace showcases centre, craft shelves south.
    // No food here — khana sirf Aangan Restaurant me milta hai.
    props.push(
      p('shelf', 'shelf', 'Gold necklace (haar) showcase', 3, 2, 3), p('shelf3', 'shelf', 'Mangalsutra showcase', 7, 2, 2),
      p('shelf4', 'shelf', 'Jhumke earrings showcase', 10, 2, 2), p('shelf5', 'shelf', 'Bangles (choodiyan) showcase', 13, 2, 2, 2),
      p('shelf6', 'shelf', 'Bracelet showcase', 16, 2, 3), p('sign', 'sign', 'Joshi Jewellery · Sona Chandi sign', 20, 2, 3),
      p('counter', 'counter', 'Jewellery display counter', 4, 6, 12), p('desk', 'desk', 'Billing desk', 17, 6, 2),
      p('shelf0', 'shelf', 'Craft goods', 2, 13.5, 3), p('shelf1', 'shelf', 'Handicraft souvenirs', 8, 14, 3),
      p('shelf2', 'shelf', 'Gift wrapping', 14, 14, 3), p('plant1', 'plant', 'Doorstep planter', 2, 15.5),
      p('bench', 'sofa', 'Customer waiting bench', 3, 10, 4), p('bench2', 'sofa', 'Customer waiting bench', 13, 10, 4),
    );
  } else if (id === 'sarafa') {
    // Sarafa Community Hall: stage north, night-food stall west, hall
    // booking desk east, dining tables centre, benches facing the stage.
    props.push(
      p('sign', 'sign', 'Sarafa Community Hall sign', 2, 1.8, 4), p('stage', 'table', 'Community hall stage', 7, 2, 10, 2),
      p('shelf', 'shelf', 'Night food stall supplies', 2, 3.5, 3), p('stove', 'stove', 'Night kitchen stove', 5, 4, 2),
      p('counter', 'counter', 'Night food stall counter', 4, 6, 5),
      p('shelf2', 'shelf', 'Event records and decorations', 17.5, 3, 3), p('desk', 'desk', 'Hall booking desk', 17, 5.5, 2),
      p('plant1', 'plant', 'Hall planter', 21, 7.5), p('garden', 'plant', 'Hall planter', 2, 13),
      p('garden2', 'plant', 'Hall planter', 17, 11.5),
      p('bench', 'sofa', 'Hall bench facing the stage', 3, 14, 4), p('bench2', 'sofa', 'Hall bench facing the stage', 13, 14, 4),
    );
    diningTable(props, 0, 'Hall dining table 1', 4, 9.5);
    diningTable(props, 1, 'Hall dining table 2', 10, 9.5);
  } else {
    // Rajwada Courtyard: fountain centre, heritage desk north-west,
    // benches clear of the washroom doorway, gardens in the corners.
    props.push(
      p('counter', 'counter', 'Heritage information', 3, 3, 3), p('shelf', 'shelf', 'Guidebooks and souvenirs', 7, 3, 3),
      p('sign', 'sign', 'Rajwada Courtyard heritage sign', 14, 2, 4), p('garden', 'plant', 'Courtyard garden', 18, 4, 2, 2),
      p('fountain', 'fountain', 'Rajwada courtyard fountain', 10, 6, 3, 3), p('garden2', 'plant', 'Courtyard garden', 15, 7, 2, 2),
      p('bench', 'sofa', 'Courtyard seating', 4, 11, 4), p('bench2', 'sofa', 'Courtyard seating', 13, 11, 4),
      p('plant1', 'plant', 'Courtyard planter', 2, 14), p('plant2', 'plant', 'Courtyard planter', 17, 14),
    );
  }
  return props.map(prop => ({ ...prop, id: `${id}:${prop.id}` }));
}
// Shop essentials missing from the V8 templates (V14): a seat at each staff
// desk, waiting seats, the bank's indoor ATM, refrigerated medicines, a
// fuel price board and a showroom paperwork desk. Every piece sits clear of
// the spawn/exit aisle (x=12), counters and the washroom doorway (x=19).
const SHOP_ESSENTIALS: Record<string, Prop[]> = {
  grocer: [p('desk-chair','chair','Orders desk chair',2.8,4.3), p('bench','sofa','Customer waiting bench',14,13,3)],
  pharmacy: [p('desk-chair','chair','Prescription desk chair',3.4,7.4), p('fridge','fridge','Refrigerated medicines',17,6,2,2)],
  tailor: [p('desk-chair','chair','Order book chair',3.4,5.4)],
  gunshop: [p('desk-chair','chair','Licence desk chair',3.4,4.4), p('bench','sofa','Customer waiting seats',4,13,3)],
  bank: [p('chair1','chair','Accounts desk chair',4.4,4.4), p('chair2','chair','Customer manager chair',9.4,4.4),
    p('records','shelf','Account forms and records',12.5,3,3), p('atm','atm','Nagar Bank ATM',16,12)],
  petrol: [p('price-board','sign','Fuel price and safety board',2,12)],
  garage: [p('bench','sofa','Customer waiting seats',4,15,3)],
  showroom: [p('desk','desk','Sales paperwork desk',11,10.8,2), p('desk-chair','chair','Sales desk chair',11.4,9.4),
    p('brochure-table','table','Brochures table',14,12)],
};
// The showroom and apartment bedrooms are additive to canonical V8 rooms.
// This is the pre-flats (V14) layout, kept so migration can tell untouched
// generated furniture in apartment blocks from a player's own edits.
function furnishPreFlats(id: string, kind: string): Prop[] {
  // Rajwada is an open-air courtyard garden, not an indoor landmark room.
  if (id === 'rajwada') return RAJWADA_GARDEN_PROPS.map(prop => ({ ...prop }));
  if (['poha', 'sarafa'].includes(id)) return foodLandmarkFurniture(id);
  if (id !== 'showroom') {
    const props = furnishV8(id, kind);
    return [...(id === 'office' ? officeWorkstations(props) : props).map(prop => {
      // The mandir/masjid office counter at x=16 (width 4) sat in the
      // washroom doorway (x=19, y=11.3-13.5), blocking entry; the second
      // courtyard plant was inside the washroom. Shift both clear.
      if((id==='mandir'||id==='masjid')&&prop.id===`${id}:counter`)return {...prop,x:14};
      if((id==='mandir'||id==='masjid')&&prop.id===`${id}:plant2`)return {...prop,x:17,y:15};
      if(TALL_HOMES[id]&&prop.id===`${id}:exit`)return {...prop,y:TALL_HOMES[id].height-1};
      // Patel Motors: the equipment workstation sat in the repair bay's
      // drive-out lane under the KEEP CLEAR sign; move it beside dispatch.
      // The bay vehicle faces the entrance, like a car ready to leave.
      if(id==='garage'&&prop.id==='garage:workbench3')return {...prop,x:14.5,y:13.5};
      if(id==='garage'&&prop.id==='garage:vehicle')return {...prop,rotation:180};
      // Rang's east wardrobe is a garment rail by the fitting seat, not a
      // second fitting room (there is no enclosed fitting room).
      if(id==='tailor'&&prop.id==='tailor:shelf2')return {...prop,name:'Fitting garment rail'};
      if(id!=='playerhome'||prop.kind!=='bed')return prop;
      const index=Number(prop.id.match(/bed(\d+)$/)?.[1])-2;
      return {...prop,bedReservedFor:AANGAN_ROOMMATES[index]||'players'};
    }),...(SHOP_ESSENTIALS[id]||[]).map(prop=>({...prop,id:`${id}:${prop.id}`})),...apartmentWing(id),...addedBedrooms(id),...apartmentAccess(id),
    // Living room: TV in front of the sofa, dining/reading chairs,
    // bookshelf and bedside table, placed clear of existing furniture.
    ...(['home','playerhome','mayor_house'].includes(kind) ? homeLivingProps(id, props) : []),
    ...residentialWingProps(id)];
  }
  const previous = furnishV8(id, 'shop');
  const furniture = [
    ...previous.filter(prop => prop.id.startsWith('showroom:bath-') || ['toilet','sink','shower'].includes(prop.kind)),
    p('exit','door','Exit to street',12,17),
    p('counter','counter','Vehicle sales and registration counter',3,12,6),
    ...showroomDisplayProps(),
    p('chair1','chair','Customer waiting chair',13,12),
    p('chair2','chair','Customer waiting chair',15,12),
    ...SHOP_ESSENTIALS.showroom,
    p('plant1','plant','Showroom palm',0.5,10.5),
    p('plant2','plant','Showroom plant',17.4,3),
  ];
  return furniture.map(prop => ({...prop,id:prop.id.startsWith('showroom:')?prop.id:'showroom:'+prop.id}));
}

// Open-plan houses (user rule 2026-12-10): only buildings whose NAME says
// "Apartments" get flat compartments. Patel/Sharma House and Surya/Sehat
// Residency are single shared homes — one open living+kitchen+dining area,
// shared bedrooms (a bed per resident, couples side by side), shared
// enclosed bathrooms, no numbered flats, no corridor, no lift/stairs.
export const OPEN_HOMES: Record<string, { width: number; height: number; residents: string[] }> = {
  home_craft: { width: 30, height: 30, residents: ['suresh', 'meena', 'rohan', 'civic_safai_2', 'civic_road_1', 'freelancer_1', 'freelancer_2'] },
  home_police: { width: 30, height: 38, residents: ['rajesh', 'kavita', ...Array.from({ length: 11 }, (_, i) => `police_officer_${i + 1}`)] },
  home_medical: { width: 30, height: 38, residents: ['pooja', 'aisha', 'civic_bijli_1', ...Array.from({ length: 10 }, (_, i) => `paramedic_${i + 1}`)] },
  home_station: { width: 30, height: 38, residents: ['manoj', 'ritu', 'harish', 'simran', 'food_courier4', 'aparna', 'viren', 'anil', 'jatin', 'taxi_night1', 'taxi_night2', 'taxi_relief', 'restaurant_chef_relief', 'food_courier_relief', 'police_relief'] },
};
export const isOpenHome = (id: string) => id in OPEN_HOMES;

function openHouseProps(id: string): Prop[] {
  const spec = OPEN_HOMES[id];
  const H = spec.height;
  const props: Prop[] = [];
  const add = (name: string, kind: string, label: string, x: number, y: number, w = 1, h = 1, extra?: Partial<Prop>) =>
    props.push({ id: `${id}:${name}`, kind, name: label, x, y, w, h, ...extra });
  // Shared bedrooms north: rows of beds (one reserved bed per resident),
  // wardrobes along the east wall, bathrooms enclosed on the east side.
  const bedXs = [2, 5, 8, 11, 14, 17];
  spec.residents.forEach((resident, i) => {
    const x = bedXs[i % bedXs.length], y = 2 + Math.floor(i / bedXs.length) * 6;
    add(`bed${i + 1}`, 'bed', 'Bedroom bed', x, y, 2, 3, { bedReservedFor: resident });
  });
  const bedRows = Math.ceil(spec.residents.length / bedXs.length);
  for (let row = 0; row < bedRows; row++) {
    add(`wardrobe${row + 1}`, 'wardrobe', 'Shared wardrobe', 20.5, 2 + row * 6, 2, 1);
    add(`bedside${row + 1}`, 'table', 'Bedside table', 20.5, 3.6 + row * 6, 1, 1);
  }
  add('bedside', 'table', 'Bedside table', 20.5, 5.2, 1, 1);
  // Enclosed shared bathrooms (east column, normal rooms with doorways).
  const bathroom = (tag: string, y: number) => {
    add(`${tag}-toilet`, 'toilet', 'Toilet', 25, y + 1);
    add(`${tag}-sink`, 'sink', 'Wash basin', 26.4, y + 1, .9, 1);
    add(`${tag}-shower`, 'shower', 'Shower', 25, y + 4, 2, 2);
    add(`${tag}-top`, 'wall', 'Bathroom wall', 24, y, 4, .35);
    add(`${tag}-outer`, 'wall', 'Bathroom wall', 27.65, y, .35, 7);
    add(`${tag}-bottom`, 'wall', 'Bathroom wall', 24, y + 6.65, 4, .35);
    add(`${tag}-side`, 'wall', 'Bathroom wall', 24, y, .35, 2.3);
    add(`${tag}-side-lower`, 'wall', 'Bathroom wall', 24, y + 4.5, .35, 2.5);
    add(`${tag}-door`, 'door', 'Bathroom doorway', 24, y + 2.3, .35, 2.2);
  };
  bathroom('bath', 1);
  if (spec.residents.length > 6) bathroom('wash2', 8);
  if (spec.residents.length > 12) bathroom('wash3', 15);
  // One normal bedroom wall with a wide open doorway — a house room
  // divider, not flat partitions/corridor.
  const livingY = 2 + bedRows * 6 + 1;
  add('bedroom-wall-w', 'wall', 'Bedroom wall', 1, livingY, 10, .35);
  add('bedroom-wall-e', 'wall', 'Bedroom wall', 15, livingY, 8, .35);
  add('bedroom-door', 'door', 'Bedroom doorway', 11, livingY, 4, .35);
  // Open-plan living + kitchen + dining south, all shared.
  const y = livingY + 2;
  add('fridge', 'fridge', 'Food storage', 2, y, 2, 2);
  add('stove', 'stove', 'Cook a meal', 5, y, 2, 1);
  add('kitchen-counter', 'counter', 'Kitchen preparation counter', 2, y + 2.6, 6, 1);
  // Each open house gets its own living-area arrangement (Sharma House and
  // Sehat Residency have the same resident count, so the plain template
  // made them identical copies of each other).
  const variant = ({
    home_craft: { pantryX: 17, plant1X: 24, deskX: 2, booksX: 6 },
    home_medical: { pantryX: 17, plant1X: 24, deskX: 2, booksX: 6 },
    home_police: { pantryX: 20, plant1X: 26, deskX: 10, booksX: 16 },
    home_station: { pantryX: 17, plant1X: 25.5, deskX: 16, booksX: 2 },
  } as Record<string, { pantryX: number; plant1X: number; deskX: number; booksX: number }>)[id]
    || { pantryX: 17, plant1X: 24, deskX: 2, booksX: 6 };
  add('pantry', 'shelf', 'Spice and grain pantry', variant.pantryX, y + 4.4, 3, 1);
  add('table', 'table', 'Dining table', 10, y + .6, 2, 2);
  add('dining-chair1', 'chair', 'Dining chair', 10.3, y + 2.9, .8, .8);
  add('dining-chair2', 'chair', 'Dining chair', 11.3, y + 2.9, .8, .8);
  add('dining-chair3', 'chair', 'Dining chair', 10.3, y - .5, .8, .8);
  add('dining-chair4', 'chair', 'Dining chair', 11.3, y - .5, .8, .8);
  add('table2', 'table', 'Dining table', 14, y + .6, 2, 2);
  add('dining2-chair1', 'chair', 'Dining chair', 14.3, y + 2.9, .8, .8);
  add('dining2-chair2', 'chair', 'Dining chair', 15.3, y + 2.9, .8, .8);
  add('television', 'television', 'Living room television', 21.5, y, 2, 1);
  add('sofa', 'sofa', 'Relax together', 20, y + 2, 5, 1);
  add('plant1', 'plant', 'Money plant', variant.plant1X, y, 1, 1);
  add('plant2', 'plant', 'Window plant', 27.5, y + 4.4, 1, 1);
  add('desk', 'desk', 'Home laptop', variant.deskX, H - 4.4, 2, 1);
  add('chair', 'chair', 'Desk chair', variant.deskX + .4, H - 3, .8, .8);
  add('bookshelf', 'shelf', 'Family bookshelf', variant.booksX, H - 4.4, 3, 1);
  add('reading-chair', 'chair', 'Reading armchair', variant.booksX + .4, H - 3, 1, 1);
  add('wardrobe', 'wardrobe', 'Clothes and personal things', 24, H - 4.4, 2, 1);
  add('exit', 'door', 'Exit to street', 14, H - 1, 1, 1);
  return props;
}
/** Phase 1 family homes: 14 new west-colony houses. With the 12 older
 *  family houses the town has 26 family homes, each sleeping 5
 *  (King Family Double Bed cap 3 + Kids Bunk cap 2). */
export const FAMILY_HOME_IDS = [
  'home_office', 'home_cafe', 'home_shop', 'home_river', 'home_vendor',
  'home_elite', 'home_courier', 'home_sale',
  'family_home_1', 'family_home_2', 'family_home_3', 'family_home_4',
  'family_home_5', 'family_home_6', 'family_home_7', 'family_home_8',
  'family_home_9', 'family_home_10', 'family_home_11', 'family_home_12',
  'family_home_13', 'family_home_14',
];
/** Open-plan shared houses (many residents) are not family homes. */
export const isFamilyHome = (id: string) => FAMILY_HOME_IDS.includes(id);

function familyHomeProps(id: string): Prop[] {
  const n = Number(id.split('_').pop()) || 1;
  const mirror = n % 2 === 0;
  const bx = mirror ? 16 : 3, kx = mirror ? 2 : 16, bathX = mirror ? 1 : 19;
  const props: Prop[] = [
    p('exit', 'door', 'Exit to street', 12, 17),
    { ...p('bed1', 'bed', 'King Family Double Bed', bx, 3, 2, 3), bedCapacity: 3, bedVariant: 'king' as const },
    { ...p('kids-bunk', 'bed', 'Kids Bunk Bed', bx + 3, 3, 2, 3), bedCapacity: 2, bedVariant: 'bunk' as const },
    p('wardrobe', 'wardrobe', 'Clothes and personal things', bx, 7.5, 2, 1),
    p('fridge', 'fridge', 'Food storage', kx, 3, 2, 2),
    p('stove', 'stove', 'Cook a meal', kx + 3, 3, 2),
    p('kitchen-counter', 'counter', 'Kitchen preparation counter', kx, 6, 5),
    p('sofa', 'sofa', 'Relax together', mirror ? 14 : 4, 11, 3),
    p('television', 'television', 'Living room television', mirror ? 14.5 : 4.5, 9, 2),
    p('table', 'table', 'Dining table', 10, 11, 2, 2),
    p('dining-chair1', 'chair', 'Dining chair', 10.3, 13.3, .8, .8),
    p('dining-chair2', 'chair', 'Dining chair', 11.3, 13.3, .8, .8),
    p('desk', 'desk', 'Home laptop', 10 + (n % 3), 3, 2),
    p('chair', 'chair', 'Desk chair', 10.4 + (n % 3), 4.4, .8, .8),
    p('plant1', 'plant', 'Money plant', (mirror ? 12.2 : 11.2) + Math.floor((n - 1) / 6) * .4, 14.5),
    p('books', 'shelf', 'Family bookshelf', mirror ? 8 : 13, 14.5, 3),
    p('reading-chair', 'chair', 'Reading chair', mirror ? 12.8 : 12.2, 13.2, .8, .8),
    p('bedside', 'table', 'Bedside table', bx, 6.3),
    // Enclosed bathroom on the opposite side from the bedrooms.
    p('toilet', 'toilet', 'Toilet', bathX + 1, 10),
    p('sink', 'sink', 'Wash hands', bathX + 2.4, 10),
    p('shower', 'shower', 'Shower', bathX + 1, 13, 2, 2),
    p('bath-top', 'wall', 'Washroom partition', bathX, 9, 4, .35),
    p('bath-outer', 'wall', 'Washroom partition', mirror ? bathX : bathX + 3.65, 9, .35, 7),
    p('bath-bottom', 'wall', 'Washroom partition', bathX, 15.65, 4, .35),
    p('bath-side', 'wall', 'Washroom partition', mirror ? bathX + 3.65 : bathX, 9, .35, 2.3),
    p('bath-side-lower', 'wall', 'Washroom partition', mirror ? bathX + 3.65 : bathX, 13.5, .35, 2.5),
    { id: 'bath-door', kind: 'door', name: 'Washroom doorway', x: mirror ? bathX + 3.65 : bathX, y: 11.3, w: .35, h: 2.2 },
  ];
  return props.map(prop => ({ ...prop, id: `${id}:${prop.id}` }));
}

/** Upgrade an older family house to Phase 1 beds: first bed becomes the
 *  King Family Double Bed (cap 3), second becomes the Kids Bunk (cap 2);
 *  any further beds stay as singles for larger established households. */
function upgradeFamilyBeds(id: string, props: Prop[]): Prop[] {
  if (!isFamilyHome(id) || id.startsWith('family_home_')) return props;
  let bedIndex = 0;
  return props.map(prop => {
    if (prop.kind !== 'bed') return prop;
    bedIndex++;
    if (bedIndex === 1) return { ...prop, name: 'King Family Double Bed', w: 2, bedCapacity: 3, bedVariant: 'king' as const };
    if (bedIndex === 2) return { ...prop, name: 'Kids Bunk Bed', w: 2, bedCapacity: 2, bedVariant: 'bunk' as const };
    return { ...prop, bedCapacity: prop.bedCapacity || 1, bedVariant: prop.bedVariant || 'single' as const };
  });
}

function furnish(id: string, kind: string): Prop[] {
  // Multi-household blocks are separate flats/quarters per household
  // (own bed, bathroom, kitchenette and living area behind a numbered
  // door), not one shared room. See shared/flats.ts.
  const education=educationFurniture(id); if(education)return education;
  if (isApartmentBuilding(id)) return apartmentProps(id);
  if (isOpenHome(id)) return openHouseProps(id);
  if (id.startsWith('family_home_')) return familyHomeProps(id);
  return upgradeFamilyBeds(id, furnishPreFlats(id, kind));
}
// Pre-V14 nightlife layout, kept only so migration can tell untouched
// generated furniture from a player's own edits. Bar and pub were identical
// and the lounge sofa sat on top of the third table's north chair, making
// that seat unusable; chairs had no facing and the washroom had no basin.
function nightlifeFurnitureV13(id: string): Prop[] {
  const club = id === 'nightclub';
  const props: Prop[] = [
    p('exit','door','Exit to street',club?16:12,club?23:17),
    p('counter','counter','Drinks and service counter',3,4,club?17:12),
    p('shelf','shelf','Bottles and glassware',3,1.5,10),
    p('sink','sink','Drinking water',club?28:21,3),
    p('toilet','toilet','Restroom',club?28:21,club?17:11.5),p('bath-top','wall','Washroom partition',club?27:20,club?16:10.5,4,.35),p('bath-outer','wall','Washroom partition',club?30.65:23.65,club?16:10.5,.35,7),p('bath-bottom','wall','Washroom partition',club?27:20,club?22.65:17.15,4,.35),p('bath-side','wall','Washroom partition',club?27:20,club?16:10.5,.35,2.3),p('bath-side-lower','wall','Washroom partition',club?27:20,club?20.5:15,.35,2.5),{id:'bath-door',kind:'door',name:'Washroom doorway',x:club?27:20,y:club?18.3:12.8,w:.35,h:2.2},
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
// Layout V14: each venue gets its own room. Staff stay behind the north
// counter (bottles/taps on the back shelf), customers get counter stools
// plus four-seat tables with facing chairs, the washroom gains a basin,
// and no seat sits inside another prop. Seated capacity now matches the
// nightlife visitor cap (bar/pub 18, club 28) instead of 5 usable chairs.
function nightlifeFurniture(id: string): Prop[] {
  const club = id === 'nightclub', pub = id === 'pub';
  const venue = club ? 'Pulse Nightclub' : pub ? 'Nagar Taproom' : 'Sarafa Social';
  const props: Prop[] = [
    p('exit', 'door', 'Exit to street', club ? 16 : 12, club ? 23 : 17),
    p('counter', 'counter', club ? 'Pulse club bar counter' : pub ? 'Nagar Taproom beer counter' : 'Sarafa Social cocktail counter', 3, 4, club ? 17 : pub ? 10 : 12),
    p('shelf', 'shelf', pub ? 'Beer taps and glassware' : 'Bottles and glassware', 3, 1.5, pub ? 8 : 10),
    p('sign', 'sign', `${venue} menu sign`, club ? 21 : pub ? 15 : 16, 1.5, 3),
    p('sink', 'sink', 'Drinking water', club ? 22 : 21, 3),
    p('toilet', 'toilet', 'Restroom', club ? 28 : 21, club ? 17 : 11.5),
    p('washbasin', 'sink', 'Washbasin', club ? 29.4 : 22.4, club ? 17 : 13.8),
    p('bath-top', 'wall', 'Washroom partition', club ? 27 : 20, club ? 16 : 10.5, 4, .35),
    p('bath-outer', 'wall', 'Washroom partition', club ? 30.65 : 23.65, club ? 16 : 10.5, .35, 7),
    p('bath-bottom', 'wall', 'Washroom partition', club ? 27 : 20, club ? 22.65 : 17.15, 4, .35),
    p('bath-side', 'wall', 'Washroom partition', club ? 27 : 20, club ? 16 : 10.5, .35, 2.3),
    p('bath-side-lower', 'wall', 'Washroom partition', club ? 27 : 20, club ? 20.5 : 15, .35, 2.5),
    { id: 'bath-door', kind: 'door', name: 'Washroom doorway', x: club ? 27 : 20, y: club ? 18.3 : 12.8, w: .35, h: 2.2 },
  ];
  if (club) {
    props.push(
      p('dj', 'dj', 'DJ mixing booth', 25, 4, 3, 2), p('shelf2', 'shelf', 'Club speakers', 28.5, 4, 2),
      p('dancefloor', 'dancefloor', 'Dance floor', 10, 9, 10, 8),
      p('sofa', 'sofa', 'Club lounge seating', 3, 20, 4),
      p('plant1', 'plant', 'Entrance palm', 8, 20), p('plant2', 'plant', 'Club planter', 26, 21.5),
      { ...p('chair17', 'chair', 'Club lounge chair', 21, 20, .8, .8), rotation: 180 },
      { ...p('chair18', 'chair', 'Club lounge chair', 24, 20, .8, .8), rotation: 180 },
    );
    diningTable(props, 0, 'Club table 1', 4, 9.5);
    diningTable(props, 1, 'Club table 2', 4, 15);
    diningTable(props, 2, 'Club table 3', 24, 9);
    diningTable(props, 3, 'Club table 4', 24, 14);
  } else if (pub) {
    // Taproom: two long communal tables, one small table, games shelf.
    props.push(
      p('sofa', 'sofa', 'Taproom lounge seating', 14, 14, 4),
      p('shelf2', 'shelf', 'Pub games and glassware', 3, 13.5, 3),
      p('plant1', 'plant', 'Entrance palm', 2, 15), p('plant2', 'plant', 'Taproom planter', 8, 14.5),
    );
    diningTable(props, 0, 'Communal taproom table 1', 3, 9.5, 4);
    diningTable(props, 1, 'Communal taproom table 2', 10, 9.5, 4);
    diningTable(props, 2, 'Taproom table 3', 16, 9.5);
  } else {
    // Cocktail bar: three intimate tables and a lounge sofa south-west.
    props.push(
      p('sofa', 'sofa', 'Lounge seating', 3, 14.5, 4),
      p('plant1', 'plant', 'Entrance palm', 2, 15), p('plant2', 'plant', 'Lounge planter', 17, 14),
    );
    diningTable(props, 0, 'Sarafa Social table 1', 3, 9.5);
    diningTable(props, 1, 'Sarafa Social table 2', 9, 9.5);
    diningTable(props, 2, 'Sarafa Social table 3', 15, 9.5);
  }
  const stools = club ? [4, 7, 10, 13, 16, 19] : pub ? [4, 7, 10] : [4, 7, 10, 13];
  stools.forEach((x, i) => props.push({ ...p(`stool${i + 1}`, 'chair', 'Counter stool', x, 5.7, .8, .8), rotation: 180 }));
  return props.map(prop => ({ ...prop, id: `${id}:${prop.id}` }));
}
function b(id: string, name: string, kind: string, x: number, y: number, w: number, h: number): Building {
  const nightclub = id === 'nightclub';
  const flats = isApartmentBuilding(id) ? apartmentLayout(id) : undefined;
  const open = OPEN_HOMES[id];
  const education = id === 'school' || id === 'college';
  return { id, name, kind, x, y, w, h, door: { x: x + w / 2, y: y + h + .8 }, labelAnchor: { x: x + w / 2, y: y + h * .45 }, interior: { width: flats ? flats.width : open ? open.width : education ? 48 : id === 'cafe' || nightclub || id === 'multiplex' ? 32 : 24, height: flats ? flats.height : open ? open.height : education ? 32 : id === 'cafe' ? 26 : nightclub || id === 'multiplex' ? 24 : id === 'community_aid' ? 68 : TALL_HOMES[id]?.height || 18, spawn: flats ? flats.spawn : open ? { x: 14, y: open.height - 2 } : education ? { x: 24, y: 29 } : id === 'cafe' ? { x: 16, y: 24 } : nightclub || id === 'multiplex' ? { x: 16, y: 22 } : id === 'community_aid' ? { x: 12, y: 65 } : TALL_HOMES[id] ? { x: 12, y: TALL_HOMES[id].height - 2 } : { x: 12, y: 16 }, props: ['bar','pub','nightclub'].includes(id) ? nightlifeFurniture(id) : furnish(id, kind) } };
}
const buildings: Building[] = [
  // ---- Phase 1 three-zone masterplan (450-NPC blueprint) ----
  // West Residential (x < 80): apartments, family homes, school/college,
  // Community Aid dorm, Rajwada park, mandir/masjid.
  // Center Commercial (80 <= x < 160): Aangan, Domino/Wendy lots,
  // Supermart, Kirana, two pharmacies, hospital, Patel, tailor, police,
  // three nightlife venues.
  // East Tech (x >= 160): four tech offices, parking and taxi bays.
  b('hospital', 'Indore Community Hospital', 'hospital', 76, 10, 15, 12),
  b('firestation', 'Nagar Fire Station', 'firestation', 110, 12, 12, 10),
  b('rajwada', RAJWADA_GARDEN_NAME, 'landmark', 4, 113, 15, 11),
  b('office', 'Narmada Tech', 'office', 212, 58, 15, 12),
  b('indoregram_hq', 'IndoreGram HQ', 'office', 210, 134, 15, 12),
  b('dilse_labs', 'DilSe Labs', 'office', 190, 58, 12, 11),
  b('indore_maps_hq', 'Indore Maps Office', 'office', 174, 58, 13, 11),
  b('east_taxi_bay', 'East Tech Taxi Bay', 'lot', 175, 89, 12, 9),
  b('police', 'Rajwada Police Station', 'police', 144, 10, 14, 12),
  b('bank', 'Nagar Bank & ATM', 'bank', 175, 116, 11, 8),
  b('cafe', 'Aangan Family Restaurant', 'cafe', 142, 61, 11, 9),
  b('dominos', "Domino's Pizza", 'cafe', 120, 117, 8, 7),
  b('wendys', "Wendy's", 'cafe', 118, 142, 8, 7),
  b('supermart', 'Indore Supermart', 'shop', 112, 37, 12, 9),
  b('grocer', 'Gupta Kirana', 'shop', 112, 89, 10, 9),
  b('poha', 'Joshi Jewellery & Craft Market', 'shop', 80, 90, 11, 8),
  b('sarafa', 'Sarafa Community Hall', 'landmark', 112, 62, 14, 8),
  b('bar', 'Sarafa Social', 'bar', 156, 90, 7, 7),
  b('pub', 'Nagar Taproom', 'pub', 89, 57, 8, 9),
  b('nightclub', 'Pulse Nightclub', 'nightclub', 154, 136, 10, 9),
  b('gunshop', 'Malwa Sporting Arms', 'gunshop', 214, 89, 11, 9),
  b('garage', 'Patel Motors', 'garage', 140, 136, 11, 9),
  b('petrol', 'Indore Petrol Pump', 'petrol', 192, 116, 11, 8),
  b('showroom', 'Nagar Auto & Bike Showroom', 'showroom', 193, 88, 10, 10),
  b('pharmacy', 'Sehat Pharmacy', 'shop', 78, 57, 8, 9),
  b('pharmacy2', 'Arogya Pharmacy', 'shop', 125, 90, 7, 7),
  b('tailor', 'Rang Tailors', 'shop', 142, 89, 11, 9),
  b('utility', 'Nagar Electric Works', 'utility', 176, 156, 11, 10),
  b('cleaner', 'Swachh Nagar Depot', 'utility', 210, 157, 10, 9),
  b('community_aid', 'Community Aid Bhavan', 'aid', 38, 113, 14, 11),
  b('road_depot', 'Nagar Road Depot', 'utility', 140, 158, 7, 8),
  b('home_office', 'Mehta House', 'home', 72, 117, 8, 7),
  b('home_cafe', 'Verma House', 'home', 106, 117, 10, 7),
  b('home_medical', 'Sehat Residency', 'home', 6, 142, 10, 8),
  b('home_police', 'Sharma House', 'home', 40, 13, 10, 7),
  b('home_shop', 'Gupta House', 'home', 72, 142, 9, 8),
  b('home_craft', 'Patel House', 'home', 40, 142, 10, 8),
  b('home_river', 'Khan House', 'home', 72, 158, 10, 8),
  b('home_vendor', 'Joshi House', 'home', 106, 142, 8, 8),
  b('home_elite', 'Rao House', 'home', 6, 12, 11, 8),
  b('home_courier', 'Yadav House', 'home', 106, 158, 10, 8),
  b('playerhome', 'Aangan Rental Apartments', 'playerhome', 6, 38, 10, 8),
  b('home_market', 'Sukh Sagar Apartments', 'home', 40, 38, 7, 8),
  b('home_garden', 'Gulmohar Apartments', 'home', 6, 62, 7, 8),
  b('home_station', 'Surya Residency', 'home', 40, 62, 10, 8),
  b('home_lake', 'Neelam Apartments', 'home', 40, 158, 10, 8),
  b('home_sale', 'Tulsi Courtyard Home · For Sale', 'home', 6, 158, 11, 8),
  b('kamal_apartments', 'Kamal Apartments', 'home', 20, 38, 10, 8),
  b('saraswati_apartments', 'Saraswati Apartments', 'home', 51, 38, 10, 8),
  b('family_home_1', 'Chouhan Family Home', 'home', 4, 3, 8, 7),
  b('family_home_2', 'Dubey Family Home', 'home', 20, 3, 8, 7),
  b('family_home_3', 'Tiwari Family Home', 'home', 38, 3, 8, 7),
  b('family_home_4', 'Pandey Family Home', 'home', 54, 3, 8, 7),
  b('family_home_5', 'Saxena Family Home', 'home', 21, 12, 8, 7),
  b('family_home_6', 'Bhargava Family Home', 'home', 54, 12, 8, 7),
  b('family_home_7', 'Kulkarni Family Home', 'home', 17, 62, 8, 7),
  b('family_home_8', 'Deshpande Family Home', 'home', 54, 62, 8, 7),
  b('family_home_9', 'Agrawal Family Home', 'home', 22, 115, 8, 7),
  b('family_home_10', 'Soni Family Home', 'home', 55, 115, 8, 7),
  b('family_home_11', 'Mali Family Home', 'home', 20, 142, 8, 7),
  b('family_home_12', 'Pawar Family Home', 'home', 54, 142, 8, 7),
  b('family_home_13', 'Rawat Family Home', 'home', 21, 158, 8, 7),
  b('family_home_14', 'Bose Family Home', 'home', 54, 158, 8, 7),
  b('mandir', 'Shri Ganesh Mandir', 'mandir', 21, 89, 9, 8),
  b('masjid', 'Jama Masjid', 'masjid', 55, 89, 8, 8),
  b('election_bhavan', 'Election Bhavan', 'election', 80, 37, 11, 9),
  b('mayor_house', 'Mayor House', 'mayor_house', 150, 37, 11, 9),
  b('multiplex', 'Indore Multiplex', 'multiplex', 176, 138, 16, 12),
  b('school', 'Indore Public School', 'school', 4, 88, 14, 10),
  b('college', 'Holkar / DAVV College', 'college', 38, 88, 13, 10),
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
  const stashAt = room.id === 'community_aid' ? { x: 11, y: 38 } : isApartmentBuilding(room.id) ? { x: 4, y: height - 3 } : { x: 3, y: 7 };
  const at=reachable.sort((a,b)=>Math.hypot(a.x-stashAt.x,a.y-stashAt.y)-Math.hypot(b.x-stashAt.x,b.y-stashAt.y))[0];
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
export const INTERIOR_LAYOUT_VERSION = 17;
/**
 * Phase 1 save upgrade (interior v16 -> v17): 60-bed Aid dorm, 50-seat
 * school/college, King Family Double Bed in every flat, king+bunk in
 * family homes, furniture/stock for the new buildings. Canonical props
 * are merged by id (positions/capacity refreshed, bed reservations
 * kept); custom/bought furniture, actor cash, bank, home and home
 * ownership are never touched.
 */
export function migrateTownPhase1(state: WorldState): boolean {
  let changed = false;
  state.furniture ||= {};
  state.stock ||= {};
  for (const room of buildings) {
    if (!state.furniture[room.id]) { state.furniture[room.id] = structuredClone(room.interior.props); changed = true; }
    if (!state.stock[room.id]) { state.stock[room.id] = initialStock(room.kind, room.id); changed = true; }
  }
  const mergeCanonical = (id: string) => {
    const room = buildings.find(v => v.id === id)!;
    const saved = state.furniture[id];
    const byId = new Map(saved.map(prop => [prop.id, prop]));
    for (const canonical of room.interior.props) {
      const existing = byId.get(canonical.id);
      if (!existing) { saved.push(structuredClone(canonical)); changed = true; continue; }
      const reserved = existing.bedReservedFor;
      if (existing.x !== canonical.x || existing.y !== canonical.y
        || existing.name !== canonical.name || existing.bedCapacity !== canonical.bedCapacity) {
        Object.assign(existing, structuredClone(canonical));
        if (reserved) existing.bedReservedFor = reserved;
        changed = true;
      }
    }
    state.furniture[id] = saved.slice();
  };
  mergeCanonical('community_aid');
  mergeCanonical('school');
  mergeCanonical('college');
  // Every flat: one king bed (cap 3); old per-member beds 2+ retire and
  // sleepers pinned to them move to the king bed in the same flat.
  for (const room of buildings) {
    if (!isApartmentBuilding(room.id)) continue;
    const saved = state.furniture[room.id];
    const retired = new Set<string>();
    const kept = saved.filter(prop => {
      const match = prop.id.match(/:(flat\d+)-bed([2-9])$/);
      if (match && prop.kind === 'bed') { retired.add(prop.id); return false; }
      return true;
    });
    if (kept.length !== saved.length) { state.furniture[room.id] = kept; changed = true; }
    for (const canonical of room.interior.props.filter(prop => prop.kind === 'bed')) {
      const existing = state.furniture[room.id].find(prop => prop.id === canonical.id);
      if (!existing) { state.furniture[room.id].push(structuredClone(canonical)); changed = true; }
      else if (existing.bedCapacity !== 3 || existing.name !== canonical.name || (existing.w || 1) !== 2) {
        const reserved = existing.bedReservedFor;
        Object.assign(existing, structuredClone(canonical));
        if (reserved) existing.bedReservedFor = reserved;
        changed = true;
      }
    }
    for (const actor of [...Object.values(state.npcs || {}), ...Object.values(state.players || {})]) {
      if (actor.sleepBedId && retired.has(actor.sleepBedId))
        actor.sleepBedId = actor.sleepBedId.replace(/-bed[2-9]$/, '-bed1');
    }
  }
  for (const id of FAMILY_HOME_IDS) {
    if (id.startsWith('family_home_') || !state.furniture[id]) continue;
    const before = JSON.stringify(state.furniture[id].filter(prop => prop.kind === 'bed'));
    state.furniture[id] = upgradeFamilyBeds(id, state.furniture[id]);
    if (JSON.stringify(state.furniture[id].filter(prop => prop.kind === 'bed')) !== before) changed = true;
  }
  return changed;
}
export function migrateLayouts(state: WorldState): boolean {
  const versioned = state as WorldState & { interiorLayoutVersion?: number };
  // Phase 1 upgrade runs after the legacy layout migrations below, so
  // ancient saves first convert to flats/canonical rooms as before.
  const phase1Upgraded = false;
  const same = (a: Prop, b: Prop) => a.kind === b.kind && a.name === b.name && a.x === b.x && a.y === b.y && (a.w || 1) === (b.w || 1) && (a.h || 1) === (b.h || 1) && (a.rotation || 0) === (b.rotation || 0) && a.bedReservedFor === b.bedReservedFor && a.flatId === b.flatId;
  // A short-lived build added the office's extra desks to every furnished room.
  // Remove only untouched generated fixtures; keep moved, renamed or bought items.
  const officeExtras = new Map(officeWorkstations([]).map(prop => [prop.id, prop]));
  let repaired = false;
  // East-wing expansion: Bank, Mayor House and Election Bhavan moved to
  // x>=131. Staff/residents standing at their old plots, and idle vehicles
  // parked for them there, relocate to the new doors. Interiors, beds and
  // furniture are keyed by building id and carry over untouched.
  for (const [id, old] of [['bank', { x: 110, y: 0, w: 16, h: 12 }],
    ['mayor_house', { x: 38, y: 34, w: 16, h: 24 }],
    ['election_bhavan', { x: 66, y: 80, w: 13, h: 14 }]] as const) {
    const door = buildings.find(room => room.id === id)!.door;
    for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
      if (actor.zone === 'town' && !actor.vehicle && (actor.home === id || actor.workplace === id)
        && actor.x > old.x && actor.x < old.x + old.w && actor.y > old.y && actor.y < old.y + old.h) {
        actor.x = door.x; actor.y = door.y + 1.5; delete actor.target; delete actor.targetZone; repaired = true;
      }
    }
    for (const vehicle of state.vehicles) {
      if (vehicle.zone === 'town' && !vehicle.driver && vehicle.parking?.buildingId === id && vehicle.x < 128) {
        vehicle.x = door.x + 3.4; vehicle.y = door.y + 2.6; vehicle.facing = 'down';
        vehicle.parking = { x: vehicle.x, y: vehicle.y, road: { x: vehicle.x, y: vehicle.y }, facing: 'down', buildingId: id };
        delete vehicle.parkingTarget; repaired = true;
      }
    }
  }
  for (const [id, props] of Object.entries(state.furniture)) {
    if (id === 'office') continue;
    const retained = props.filter(prop => { const generated = officeExtras.get(prop.id); return !generated || !same(prop, generated); });
    if (retained.length !== props.length) { state.furniture[id] = retained; repaired = true; }
  }
  // Untouched mandir/masjid counters block the washroom doorway in saves
  // made before the counter moved west; relocate only the generated spots.
  for (const id of ['mandir','masjid']) {
    let movedProp = false;
    for (const prop of state.furniture[id] || []) {
      if (prop.id === `${id}:counter` && prop.x === 16 && prop.y === 12) { prop.x = 14; repaired = true; movedProp = true; }
      if (prop.id === `${id}:plant2` && prop.x === 21 && prop.y === 13) { prop.x = 17; prop.y = 15; repaired = true; movedProp = true; }
    }
    // Fresh array identity so pathfinding collision caches rebuild.
    if (movedProp) state.furniture[id] = state.furniture[id].slice();
  }
  // Flat kitchen counters used to run to the east wall, sealing the
  // fridge/stove pocket so residents could not path to the fridge.
  // Shorten untouched generated counters in existing saves too.
  for (const props of Object.values(state.furniture)) {
    for (const prop of props) {
      if (prop.kind === 'counter' && /-kitchen-counter$/.test(prop.id)
        && prop.w === 3.1 && Math.abs(prop.x % 12 - 8.6) < .01) {
        prop.w = 1.4; repaired = true;
      }
    }
  }
  // The petrol pump used to fall through to the kirana layout, so existing
  // saves store Gupta Kirana shelves/checkout inside the pump. Swap only
  // those untouched generated props for the pump-office ones; custom or
  // moved items and the loot cache stay.
  const kiranaNames = new Set(['Kirana checkout', 'Orders and accounts', 'Pack customer groceries', 'Cold drinks and dairy', 'Staples and grains', 'Snacks and spices', 'Household essentials']);
  const pumpProps = state.furniture.petrol || [];
  if (pumpProps.some(prop => kiranaNames.has(prop.name))) {
    const canonical = buildings.find(room => room.id === 'petrol')!.interior.props;
    const kept = pumpProps.flatMap(prop => {
      if (!kiranaNames.has(prop.name)) return [prop];
      const replacement = canonical.find(v => v.id === prop.id);
      return replacement ? [structuredClone(replacement)] : [];
    });
    for (const prop of canonical) if (!kept.some(v => v.id === prop.id)) kept.push(structuredClone(prop));
    state.furniture.petrol = kept;
    repaired = true;
  }
  // Showroom floor used to display only 3 of the catalogue models. Swap the
  // untouched generated display props for the full catalogue row, keeping
  // custom/moved furniture and every other room exactly as saved.
  if (state.furniture.showroom && showroomDisplayProps().some(display => !state.furniture.showroom.some(prop => prop.id === display.id))) {
    const displays = showroomDisplayProps();
    const legacyIds = new Set(['showroom:display-car','showroom:display-bike','showroom:display-scooter', ...displays.map(prop => prop.id)]);
    const kept = state.furniture.showroom.filter(prop => !legacyIds.has(prop.id));
    state.furniture.showroom = [...kept, ...displays.map(prop => structuredClone(prop))];
    repaired = true;
  }
  // Community Aid Bhavan used to reuse the utility/garage template, so
  // saves store a Patel Motors repair bay, vehicle tools and one pujari
  // bed inside it. Swap those generated props for the dormitory + aid
  // office layout, keeping the loot cache and any custom items that do
  // not overlap the canonical room.
  const aidProps = state.furniture.community_aid || [];
  if (!aidProps.some(prop => prop.id === 'community_aid:counter' && prop.name === 'Community Aid service desk')) {
    const canonical = buildings.find(room => room.id === 'community_aid')!.interior.props;
    const legacyNames = new Set(['Vehicle service tools', 'Parts and equipment', 'Repair bay', 'Staff locker', 'Service desk', 'Orders and dispatch', 'Pujari reserved bed', 'Electrical repair station', 'Electrical inspection bay']);
    const overlap = (a: Prop, b: Prop) => !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(a.kind) && !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(b.kind) && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    const kept = aidProps.filter(prop => !legacyNames.has(prop.name) && prop.kind !== 'vehicle' && prop.kind !== 'workbench'
      && !canonical.some(v => v.id === prop.id) && !canonical.some(v => overlap(prop, v)));
    state.furniture.community_aid = [...canonical.map(prop => structuredClone(prop)), ...kept];
    repaired = true;
  }
  // Community Aid dormitory partition used to be one full-width wall
  // (x=1,w=22) with the door prop painted over it, sealing all 36 beds
  // away from the entrance. Split untouched legacy walls into segments
  // with a doorway gap + stairs; custom furniture is untouched.
  {
    const props = state.furniture.community_aid || [];
    const legacyWall = props.find(prop => prop.id === 'community_aid:dorm-wall'
      && prop.kind === 'wall' && prop.x === 1 && prop.y === 32.5 && (prop.w || 1) >= 20);
    const canonical = buildings.find(room => room.id === 'community_aid')!.interior.props;
    const wanted = ['community_aid:dorm-wall', 'community_aid:dorm-wall-east', 'community_aid:dorm-door', 'community_aid:dorm-stairs'];
    if (legacyWall || (props.length && wanted.some(id => !props.some(prop => prop.id === id)))) {
      const kept = props.filter(prop => !wanted.includes(prop.id));
      const additions = canonical.filter(prop => wanted.includes(prop.id)).map(prop => structuredClone(prop));
      state.furniture.community_aid = [...kept, ...additions];
      repaired = true;
    }
  }
  // Community Aid had 36 beds but only 2 toilets. Add the four extra
  // east-wall washrooms to existing saves: untouched generated lockers in
  // those rows are replaced by the canonical cubicle (locker kept inside),
  // beds and custom furniture are preserved, and a cubicle is skipped
  // where a kept custom item overlaps it.
  {
    const props = state.furniture.community_aid || [];
    const toilets = props.filter(prop => prop.kind === 'toilet').length;
    if (props.length && toilets < 6) {
      const canonical = buildings.find(room => room.id === 'community_aid')!.interior.props;
      const legacyLockers = new Set([2, 7, 17, 27].map(y => `community_aid:locker${[2, 7, 17, 27].indexOf(y) + 1}@${y}`));
      // Untouched legacy washroom fixtures (rows 12/22, old ids toilet1/2
      // etc.) are replaced by the canonical six-row set below.
      const legacyFixture = (prop: Prop) => {
        const m = prop.id.match(/^community_aid:(toilet|sink|shower|wash-top|wash-outer|wash-bottom|wash-wall|wash-door|wash-wall-lower)([12])$/);
        if (!m) return false;
        const rowY = m[2] === '1' ? 12 : 22;
        return prop.y >= rowY - .5 && prop.y <= rowY + 2.1 && prop.x >= 19.5;
      };
      const kept = props.filter(prop => !legacyFixture(prop) && !(prop.kind === 'wardrobe' && prop.name === 'Resident lockers'
        && prop.x === 20.5 && [2, 7, 17, 27].includes(prop.y) && legacyLockers.has(`${prop.id}@${prop.y}`)));
      const overlaps = (a: Prop, b: Prop) => !['door', 'loot'].includes(a.kind) && !['door', 'loot'].includes(b.kind)
        && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
      const additions = canonical.filter(prop => /:(toilet|sink|locker|shower|wash-)[1-6]$/.test(prop.id) || /:wash-(top|outer|bottom|wall|door|wall-lower)[1-6]$/.test(prop.id))
        .filter(prop => !kept.some(v => v.id === prop.id) && !kept.some(v => overlaps(v, prop)));
      // Old toilet1/2 + shower1/2 sit at rows 12/22 under new ids toilet3/6
      // etc.; drop untouched legacy fixtures the canonical set replaces.
      const legacyFixtures = kept.filter(prop => ['community_aid:toilet1','community_aid:toilet2','community_aid:sink1','community_aid:sink2','community_aid:shower1','community_aid:shower2'].includes(prop.id)
        && additions.some(v => v.kind === prop.kind && v.x === prop.x && v.y === prop.y));
      const finalProps = [...kept.filter(prop => !legacyFixtures.includes(prop)), ...additions.map(prop => structuredClone(prop))];
      if (finalProps.filter(prop => prop.kind === 'toilet').length > toilets) {
        state.furniture.community_aid = finalProps; repaired = true;
      }
    }
  }
  // Civic interiors audit: fix overlapping office furniture, garage-template
  // labels in the fire station/depots, the mandir/masjid bench in the
  // washroom wall, and add missing essentials (second depot bench, on-call
  // bed, officer/doctor/dispatch chairs, shoe racks). Only untouched
  // generated props (exact id/kind/name/position) are moved, renamed or
  // removed; a new fixture is skipped where a kept custom item overlaps it.
  {
    const exact = (room: string, id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1): Prop =>
      ({ id: `${room}:${id}`, kind, name, x, y, w, h });
    const patches: [Prop, Partial<Prop>][] = [
      [exact('office', 'meeting2', 'chair', 'Meeting seat', 12.3, 12.3), { x: 11.8 }],
      [exact('firestation', 'workbench2', 'workbench', 'Service workstation', 15, 7, 3), { name: 'Hose and ladder check bench' }],
      [exact('firestation', 'workbench3', 'workbench', 'Equipment workstation', 9, 10, 3), { name: 'Rescue tools bench' }],
      [exact('firestation', 'workbench4', 'workbench', 'Repair workstation', 6, 8, 2), { name: 'PPE service bench' }],
      [exact('utility', 'shelf', 'shelf', 'Parts and equipment', 18, 3, 3, 2), { name: 'Cables, meters and electrical equipment' }],
      [exact('utility', 'vehicle', 'vehicle', 'Electrical inspection bay', 9, 4, 4, 5), { name: 'Transformer and cable inspection bay' }],
      [exact('utility', 'locker', 'wardrobe', 'Staff locker', 3, 8, 2), { name: 'PPE and staff locker' }],
      [exact('utility', 'counter', 'counter', 'Service desk', 4, 12, 4), { name: 'Electricity bill and service desk' }],
      [exact('utility', 'desk', 'desk', 'Orders and dispatch', 15, 11, 2), { name: 'Metering and dispatch desk' }],
      [exact('cleaner', 'shelf', 'shelf', 'Cleaning supplies', 18, 3, 3, 2), { name: 'Detergent, bins and cleaning supplies' }],
      [exact('cleaner', 'vehicle', 'vehicle', 'Street cleaning trolley', 9, 4, 4, 5), { name: 'Cleaning cart and bin store' }],
      [exact('cleaner', 'desk', 'desk', 'Orders and dispatch', 15, 11, 2), { name: 'Route and roster desk' }],
      [exact('road_depot', 'vehicle', 'vehicle', 'Road repair vehicle bay', 9, 4, 4, 5), { name: 'Road roller and materials bay' }],
      [exact('road_depot', 'counter', 'counter', 'Service desk', 4, 12, 4), { name: 'Depot sign-in and works desk' }],
      [exact('road_depot', 'desk', 'desk', 'Orders and dispatch', 15, 11, 2), { name: 'Pothole reports and dispatch desk' }],
      [exact('mandir', 'bench2', 'sofa', 'Resting bench', 18, 8, 3), { x: 15 }],
      [exact('masjid', 'bench2', 'sofa', 'Resting bench', 18, 8, 3), { x: 15 }],
    ];
    for (const [old, patch] of patches) {
      const room = old.id.split(':')[0];
      const prop = (state.furniture[room] || []).find(v => same(v, old));
      if (prop) { Object.assign(prop, patch); repaired = true; }
    }
    // office:chair9 overlapped desk6; shift desk9/chair9 north to clear it.
    for (const [old, patch] of [
      [exact('office', 'desk9', 'desk', 'Developer laptop', 3, 11, 2), { y: 10.5 }],
      [exact('office', 'chair9', 'chair', 'Office chair', 3.4, 12.4), { y: 11.9 }],
    ] as [Prop, Partial<Prop>][]) {
      const prop = (state.furniture.office || []).find(v => same(v, old));
      if (prop) { Object.assign(prop, patch); repaired = true; }
    }
    const additions: Record<string, string[]> = {
      hospital: ['doctor-chair', 'reception-chair', 'ward-sink'],
      police: ['chair2', 'desk3', 'chair3', 'cell-toilet'],
      firestation: ['bed2', 'watch-chair'],
      office: ['meeting3', 'meeting4'],
      utility: ['workbench2', 'desk-chair'],
      cleaner: ['workbench2', 'desk-chair'],
      road_depot: ['workbench2', 'desk-chair'],
      mandir: ['shoe-rack', 'diya-stand'],
      masjid: ['shoe-rack', 'wudu'],
      election_bhavan: ['officer-chair'],
    };
    const overlaps = (a: Prop, b: Prop) => !['door', 'loot', 'cell'].includes(a.kind) && !['door', 'loot', 'cell'].includes(b.kind)
      && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    for (const [room, ids] of Object.entries(additions)) {
      const saved = state.furniture[room];
      if (!saved) continue;
      const canonical = buildings.find(v => v.id === room)!.interior.props;
      for (const id of ids) {
        const prop = canonical.find(v => v.id === `${room}:${id}`);
        if (!prop || saved.some(v => v.id === prop.id) || saved.some(v => overlaps(v, prop))) continue;
        saved.push(structuredClone(prop)); repaired = true;
      }
    }
  }

  // V15: separate flats/quarters per household in every apartment block.
  // Untouched V14 generated furniture (one shared room, one bathroom) is
  // replaced by the canonical flats; bought/moved/renamed custom items are
  // preserved, relocated into the player's own flat (or the lobby in NPC
  // blocks) where they fit without overlapping the new flats. Residents
  // keep their household: sleepBedId is remapped to their flat's bed and
  // anyone standing in what is now another household's flat (or a wall)
  // is moved to their own flat entrance.
  const migrateApartmentFlats = () => {
    const everyone = [...Object.values(state.npcs || {}), ...Object.values(state.players || {})];
    for (const room of buildings) {
      if (!isApartmentBuilding(room.id)) continue;
      const canonical = room.interior.props;
      const saved = state.furniture[room.id];
      if (saved) {
        const previous = furnishPreFlats(room.id, room.kind);
        const untouched = (prop: Prop) => [...previous, ...canonical]
          .some(v => v.id === prop.id && same(prop, v));
        const canonicalIds = new Set(canonical.map(prop => prop.id));
        const previousIds = new Set(previous.map(prop => prop.id));
        // Old generated essential fixtures (shared beds/bathroom/kitchen)
        // are replaced by each flat's own; moved desks/wardrobes and
        // bought items are preserved below.
        const replacedFixtures = new Set(['bed', 'toilet', 'shower', 'sink', 'stove', 'fridge', 'sofa', 'television']);
        const custom = saved.filter(prop => !untouched(prop) && prop.kind !== 'loot' && !canonicalIds.has(prop.id)
          && !(previousIds.has(prop.id) && replacedFixtures.has(prop.kind)));
        const layout = apartmentLayout(room.id);
        const homeZone = room.id === 'playerhome'
          ? layout.flats[0]
          : { x: 0, y: layout.height - 6, w: layout.width - 5, h: 6 };
        const placed: Prop[] = [...canonical];
        const overlaps = (a: Prop, b: Prop) => !['door', 'loot'].includes(a.kind) && !['door', 'loot'].includes(b.kind)
          && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x
          && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
        const relocated: Prop[] = [];
        for (const item of custom) {
          const copy = structuredClone(item);
          const fitsAt = (x: number, y: number) => {
            const candidate = { ...copy, x, y };
            return !placed.some(other => overlaps(candidate, other))
              && layout.flats.every(flat => Math.hypot(x - flat.entrance.x, y - flat.entrance.y) > 1.1
                && Math.hypot(x - flat.bathroomDoor.x, y - flat.bathroomDoor.y) > 1.1);
          };
          let spot: { x: number; y: number } | undefined;
          if (copy.x >= homeZone.x && copy.y >= homeZone.y
            && copy.x + (copy.w || 1) <= homeZone.x + homeZone.w
            && copy.y + (copy.h || 1) <= homeZone.y + homeZone.h && fitsAt(copy.x, copy.y)) {
            spot = { x: copy.x, y: copy.y };
          } else {
            // Flat first, then the lobby strip: bought furniture must
            // survive even when the king bed leaves no clear floor.
            const zones = [homeZone, { x: 0, y: layout.height - 6, w: layout.width - 5, h: 6 }];
            outer: for (const zone of zones) {
              for (let y = zone.y + .5; y + (copy.h || 1) <= zone.y + zone.h - .3; y += .5) {
                for (let x = zone.x + .5; x + (copy.w || 1) <= zone.x + zone.w - .3; x += .5) {
                  if (fitsAt(x, y)) { spot = { x, y }; break outer; }
                }
              }
            }
          }
          if (!spot) continue; // no clear floor left in the flat/lobby
          copy.x = spot.x; copy.y = spot.y;
          if (room.id === 'playerhome') copy.flatId = layout.flats[0].id;
          else delete copy.flatId;
          placed.push(copy); relocated.push(copy);
        }
        state.furniture[room.id] = [...canonical.map(prop => structuredClone(prop)), ...relocated];
      } else {
        state.furniture[room.id] = structuredClone(canonical);
      }
      // Remap residents to their own flat's bed and entrance.
      const props = state.furniture[room.id];
      const assignment = flatAssignment(room.id, props, everyone);
      const takenBeds = new Set<string>();
      for (const actor of everyone.filter(a => a.home === room.id)) {
        const flat = flatZones(room.id).find(f => f.id === assignment.get(actor.id));
        if (!flat) continue;
        const beds = props.filter(prop => prop.kind === 'bed' && prop.flatId === flat.id);
        const bed = beds.find(prop => prop.bedReservedFor === actor.id)
          || beds.find(prop => !takenBeds.has(prop.id)
            && (!prop.bedReservedFor || prop.bedReservedFor === 'players'));
        if (bed) { actor.sleepBedId = bed.id; takenBeds.add(bed.id); }
        if (actor.homeActivity) {
          delete actor.homeActivity.spotId; delete actor.homeActivity.spotKind;
          delete actor.homeActivity.seat; delete actor.homeActivity.until;
          delete actor.homeActivity.televisionId;
        }
        if (actor.zone === room.id) {
          const inOwnFlat = actor.x >= flat.x && actor.x < flat.x + flat.w
            && actor.y >= flat.y && actor.y < flat.y + flat.h;
          const inOtherFlat = flatZones(room.id).some(other => other.id !== flat.id
            && actor.x >= other.x && actor.x < other.x + other.w
            && actor.y >= other.y && actor.y < other.y + other.h);
          if (!inOwnFlat && inOtherFlat) { actor.x = flat.entrance.x; actor.y = flat.entrance.y; }
          delete actor.target; delete actor.targetZone;
        }
      }
      repaired = true;
    }
  };

  // V16: House/Residency-named homes are open-plan single houses, not
  // flat compartments (only "Apartments"-named buildings keep flats).
  // Replace the V15 flat layout in Patel/Sharma House and Surya/Sehat
  // Residency with the shared open-plan home; bought/moved custom items
  // (non-generated, no flatId) are preserved where they fit, residents
  // remap to their reserved bed and anyone standing in the old flat
  // geometry moves to the entrance. Idempotent: also runs if a save
  // somehow still carries flat props in these houses.
  const migrateOpenHouses = () => {
    const everyone = [...Object.values(state.npcs || {}), ...Object.values(state.players || {})];
    for (const room of buildings) {
      if (!isOpenHome(room.id)) continue;
      const canonical = room.interior.props;
      const saved = state.furniture[room.id] || [];
      const canonicalIds = new Set(canonical.map(prop => prop.id));
      const generated = (prop: Prop) => !!prop.flatId
        || prop.id.startsWith(`${room.id}:flat`) || prop.id.startsWith(`${room.id}:core-`)
        || prop.id.startsWith(`${room.id}:lobby-`) || prop.id.startsWith(`${room.id}:expansion-bed-`)
        || prop.id.startsWith(`${room.id}:wing`) || prop.id.startsWith(`${room.id}:entrance-`)
        || [`${room.id}:lift`, `${room.id}:stairs`].includes(prop.id)
        || canonical.some(v => v.id === prop.id && same(prop, v));
      const custom = saved.filter(prop => !generated(prop) && !canonicalIds.has(prop.id));
      const placed: Prop[] = [...canonical];
      const overlaps = (a: Prop, b: Prop) => !['door', 'loot'].includes(a.kind) && !['door', 'loot'].includes(b.kind)
        && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x
        && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
      const kept: Prop[] = [];
      for (const item of custom) {
        const copy = structuredClone(item);
        delete copy.flatId;
        const fitsAt = (x: number, y: number) => x >= .5 && y >= .5
          && x + (copy.w || 1) <= room.interior.width - .5
          && y + (copy.h || 1) <= room.interior.height - .5
          && !placed.some(other => overlaps({ ...copy, x, y }, other));
        if (!fitsAt(copy.x, copy.y)) {
          let spot: { x: number; y: number } | undefined;
          outer: for (let y = room.interior.height - 8; y + (copy.h || 1) <= room.interior.height - 1; y += .5) {
            for (let x = 1; x + (copy.w || 1) <= room.interior.width - 1; x += .5) {
              if (fitsAt(x, y)) { spot = { x, y }; break outer; }
            }
          }
          if (!spot) continue;
          copy.x = spot.x; copy.y = spot.y;
        }
        placed.push(copy); kept.push(copy);
      }
      state.furniture[room.id] = [...canonical.map(prop => structuredClone(prop)), ...kept];
      const props = state.furniture[room.id];
      for (const actor of everyone.filter(a => a.home === room.id)) {
        const bed = props.find(prop => prop.kind === 'bed' && prop.bedReservedFor === actor.id);
        if (bed) actor.sleepBedId = bed.id;
        if (actor.homeActivity) {
          delete actor.homeActivity.spotId; delete actor.homeActivity.spotKind;
          delete actor.homeActivity.seat; delete actor.homeActivity.until;
          delete actor.homeActivity.televisionId;
        }
        if (actor.zone === room.id
          && (actor.x < 0 || actor.y < 0 || actor.x >= room.interior.width || actor.y >= room.interior.height)) {
          actor.x = room.interior.spawn.x; actor.y = room.interior.spawn.y;
          delete actor.target; delete actor.targetZone;
        }
      }
      repaired = true;
    }
  };
  const openHousesNeedMigration = buildings.some(room => isOpenHome(room.id)
    && (state.furniture[room.id] || []).some(prop => prop.flatId || prop.kind === 'lift'));
  if ((versioned.interiorLayoutVersion || 0) < INTERIOR_LAYOUT_VERSION) {
    if ((versioned.interiorLayoutVersion || 0) < 15) migrateApartmentFlats();
    migrateOpenHouses();
    if ((versioned.interiorLayoutVersion || 0) >= 14) {
      migrateTownPhase1(state);
      versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
      return true;
    }
  } else if (openHousesNeedMigration) {
    migrateOpenHouses();
    return true;
  }
  if ((versioned.interiorLayoutVersion || 0) >= INTERIOR_LAYOUT_VERSION) return repaired || phase1Upgraded;
  // V13: Election Bhavan polling-hall redesign + new Mayor House. Replace
  // untouched generated fixtures with the canonical layout while keeping
  // bought/moved/renamed items (and the loot cache); a canonical prop that
  // would overlap a kept custom item, or share its id, is dropped.
  function refreshRoom(id: string, previous: Prop[]) {
    const canonical = buildings.find(room => room.id === id)!.interior.props;
    const saved = state.furniture[id];
    if (!saved) { state.furniture[id] = structuredClone(canonical); return; }
    const room = buildings.find(v => v.id === id)!;
    const untouched = (prop: Prop) => [...previous, ...canonical].some(v => v.id === prop.id && same(prop, v))
      // Generated bedside tables used to sit half inside the outer wall.
      || (prop.id === `${id}:bedside` && (prop.x < 1 || prop.x + (prop.w || 1) > room.interior.width - 1));
    const custom = saved.filter(prop => !untouched(prop));
    const customIds = new Set(custom.map(prop => prop.id));
    const overlap = (a: Prop, b: Prop) => !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(a.kind) && !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(b.kind) && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    state.furniture[id] = [...canonical.filter(prop => !customIds.has(prop.id) && !custom.some(v => overlap(v, prop))).map(prop => structuredClone(prop)), ...custom.map(prop => structuredClone(prop))];
  }
  // V14: food/nightlife interiors (Aangan station labels + menu board,
  // Joshi poha/craft room instead of the kirana template, Sarafa hall with
  // stage instead of a Rajwada copy, Rajwada bench out of the washroom
  // doorway, distinct bar/pub/club rooms with usable facing seats and a
  // washroom basin). Previous layouts are reproduced exactly so only
  // untouched generated props are swapped; custom items stay.
  const oldLoot = (id: string): Prop => ({ id: `${id}:underworld-loot`, kind: 'loot', name: 'Small valuables stash', x: 2.7, y: 6.7, w: .6, h: .6 });
  const refreshFoodNightlife = () => {
    const cafe = buildings.find(room => room.id === 'cafe')!.interior.props;
    refreshRoom('cafe', cafe.filter(prop => prop.id !== 'cafe:sign').map(prop =>
      prop.id === 'cafe:stove' ? { ...prop, name: 'Restaurant kitchen' }
        : ['cafe:stove2', 'cafe:stove3'].includes(prop.id) ? { ...prop, name: 'Restaurant cooking station' } : prop));
    refreshRoom('poha', [...furnishV8('poha', 'shop'), oldLoot('poha')]);
    refreshRoom('rajwada', [...furnishV8('rajwada', 'landmark'), oldLoot('rajwada')]);
    refreshRoom('sarafa', [...furnishV8('sarafa', 'landmark'), oldLoot('sarafa')]);
    for (const id of ['bar', 'pub', 'nightclub']) refreshRoom(id, [...nightlifeFurnitureV13(id), oldLoot(id)]);
  };
  if ((versioned.interiorLayoutVersion || 0) >= INTERIOR_LAYOUT_VERSION) return repaired || phase1Upgraded;
  // V13: Election Bhavan polling-hall redesign + new Mayor House.
  const oldElection: Prop[] = [
    p('exit', 'door', 'Exit to street', 12, 17), p('counter', 'counter', 'Ballot paper counter', 4, 10, 7), p('stage', 'table', 'Counting stage', 9, 3, 6, 2),
    p('booth1', 'desk', 'Voting booth 1', 3, 5, 2), p('booth2', 'desk', 'Voting booth 2', 6, 5, 2), p('booth3', 'desk', 'Voting booth 3', 15, 5, 2),
    p('records', 'shelf', 'Voter list records', 18, 3, 3), p('bench', 'sofa', 'Voter waiting seats', 3, 13, 3), p('bench2', 'sofa', 'Party agent seats', 14, 13, 3),
    p('plant1', 'plant', 'Entrance planter', 2, 15), p('toilet', 'toilet', 'Toilet', 20, 10), p('sink', 'sink', 'Wash hands', 21.4, 10), p('shower', 'shower', 'Shower', 20, 13, 2, 2),
    p('bath-top', 'wall', 'Tiled washroom wall', 19, 9, 4, .35), p('bath-outer', 'wall', 'Tiled washroom wall', 22.65, 9, .35, 7), p('bath-bottom', 'wall', 'Tiled washroom wall', 19, 15.65, 4, .35),
    p('bath-side', 'wall', 'Tiled washroom wall', 19, 9, .35, 2.3), p('bath-side-lower', 'wall', 'Tiled washroom wall', 19, 13.5, .35, 2.5),
    { id: 'bath-door', kind: 'door', name: 'Washroom doorway', x: 19, y: 11.3, w: .35, h: 2.2 },
  ].map(prop => ({ ...prop, id: `election_bhavan:${prop.id}` }));
  const refreshElectionAndMayor = () => { refreshRoom('election_bhavan', oldElection); refreshRoom('mayor_house', []); refreshRoom('rajwada', furnishV8('rajwada', 'landmark')); };
  // V14: furnished residential wings (apartments, playerhome guest wing,
  // tall-home south wings), tall-home entrance at the south wall, Mayor
  // guard lockers/kitchen sink and Community Aid dining seats. Refresh
  // only untouched generated fixtures; bought/moved/renamed items, loot
  // and expansion beds stay exactly as saved.
  const oldMayor: Prop[] = [
    p('plant2', 'plant', 'Guard dormitory plant', 17, 10), p('plant3', 'plant', 'Bedroom plant', 7.2, 4),
    p('kitchen-counter', 'counter', 'Kitchen counter', 17, 15, 5),
  ].map(prop => ({ ...prop, id: `mayor_house:${prop.id}` }));
  const oldHomeProps = (id: string): Prop[] => [
    ...(TALL_HOMES[id] ? [{ ...p('exit', 'door', 'Exit to street', 12, 17), id: `${id}:exit` }] : []),
    ...(APARTMENT_WINGS.includes(id) ? [
      { id: `${id}:lift`, kind: 'lift', name: 'Lift to flats', x: 34, y: 14, w: 2, h: 2 },
      { id: `${id}:stairs`, kind: 'stairs', name: 'Stairs to flats', x: 38, y: 14, w: 5, h: 2 },
    ] : []),
    ...(id === 'mayor_house' ? oldMayor : []),
    ...(id === 'community_aid' ? [
      { ...p('television', 'television', 'Common room television', 4, 33.6, 2, 1), id: 'community_aid:television' },
      { ...p('sofa2', 'sofa', 'Common room sofa', 7.5, 36, 3), id: 'community_aid:sofa2' },
      { ...p('wash-wall1', 'wall', 'Washroom partition', 19.6, 11.6, .35, 4.4), id: 'community_aid:wash-wall1' },
      { ...p('wash-wall2', 'wall', 'Washroom partition', 19.6, 21.6, .35, 4.4), id: 'community_aid:wash-wall2' },
    ] : []),
  ];
  const HOME_ROOMS = ['home_office','home_cafe','home_medical','home_police','home_shop','home_craft','home_river','home_vendor','home_elite','home_courier','playerhome','home_market','home_garden','home_station','home_lake','home_sale','mayor_house','community_aid'];
  const refreshHomes = () => { for (const id of HOME_ROOMS) refreshRoom(id, oldHomeProps(id)); };
  // V14 shop interiors: add the missing essentials and apply the garage /
  // tailor / showroom-facing fixes. Unlike refreshRoom, a generated prop the
  // player sold or removed stays removed; only genuinely new fixtures (ids
  // absent from the previous layout) are added, and moved/renamed/custom
  // items are kept exactly, dropping any canonical prop that would overlap.
  const refreshShop = (id: string, previous: Prop[]) => {
    const canonical = buildings.find(room => room.id === id)!.interior.props;
    const saved = state.furniture[id];
    if (!saved) { state.furniture[id] = structuredClone(canonical); return; }
    const untouched = (prop: Prop) => [...previous, ...canonical].some(v => v.id === prop.id && same(prop, v));
    const custom = saved.filter(prop => !untouched(prop));
    const customIds = new Set(custom.map(prop => prop.id));
    const removed = new Set(previous.filter(prop => !saved.some(v => v.id === prop.id)).map(prop => prop.id));
    const overlap = (a: Prop, b: Prop) => !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(a.kind) && !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(b.kind) && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    state.furniture[id] = [...canonical.filter(prop => !removed.has(prop.id) && !customIds.has(prop.id) && !custom.some(v => overlap(v, prop))).map(prop => structuredClone(prop)), ...custom.map(prop => structuredClone(prop))];
  };
  const refreshShops = () => {
    for (const id of ['grocer','pharmacy','tailor','gunshop','bank','petrol','garage'])
      refreshShop(id, furnishV8(id, buildings.find(room => room.id === id)!.kind));
    const essentialIds = new Set(SHOP_ESSENTIALS.showroom.map(prop => `showroom:${prop.id}`));
    refreshShop('showroom', buildings.find(room => room.id === 'showroom')!.interior.props
      .filter(prop => !essentialIds.has(prop.id))
      .map(prop => prop.kind === 'vehicle' ? { ...prop, rotation: undefined } : prop));
  };
  if (versioned.interiorLayoutVersion === 13) {
    for (const room of buildings) if (!state.furniture[room.id]) state.furniture[room.id] = structuredClone(room.interior.props);
    refreshHomes();
    refreshFoodNightlife();
    refreshShops();
    migrateTownPhase1(state);
    versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    return true;
  }
  // Showroom, office workstations and apartment wings only add fixtures; keep decorated rooms.
  if ([8,9,10,11,12].includes(versioned.interiorLayoutVersion || 0)) {
    for (const room of buildings) if (!state.furniture[room.id]) state.furniture[room.id] = structuredClone(room.interior.props);
    state.furniture.office ||= structuredClone(building('office')!.interior.props);
    state.furniture.office = officeWorkstations(state.furniture.office);
    for (const id of APARTMENT_WINGS) for (const prop of apartmentWing(id)) {
      if (!state.furniture[id].some(saved => saved.id === prop.id)) state.furniture[id].push(structuredClone(prop));
    }
    extendResidentRooms(state);
    refreshElectionAndMayor();
    refreshHomes();
    refreshFoodNightlife();
    refreshShops();
    migrateTownPhase1(state);
    versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    return true;
  }
  for (const room of buildings) {
    const saved = state.furniture[room.id]; if (!saved) { state.furniture[room.id] = structuredClone(room.interior.props); continue; }
    const previousKind = ['poha','sarafa'].includes(room.id) ? 'food' : room.kind;
    const legacyBase = versioned.interiorLayoutVersion === 8 ? furnishV8(room.id, previousKind) : versioned.interiorLayoutVersion === 7 ? furnishV7(room.id, previousKind) : versioned.interiorLayoutVersion === 6 ? furnishV6(room.id, previousKind) : versioned.interiorLayoutVersion === 5 ? furnishV5(room.id, previousKind) : versioned.interiorLayoutVersion === 4 ? furnishV4(room.id, previousKind) : versioned.interiorLayoutVersion === 3 ? furnishV3(room.id, previousKind) : versioned.interiorLayoutVersion === 2 ? furnishV2(room.id, previousKind) : furnishLegacy(room.id, previousKind);
    // V14 venues may already carry their V13 room in an older-version save;
    // recognise those generated props too instead of keeping them as custom.
    const legacyExtras = ['bar', 'pub', 'nightclub'].includes(room.id) ? [...nightlifeFurnitureV13(room.id), oldLoot(room.id)]
      : room.id === 'poha' ? [...furnishV8('poha', 'shop'), oldLoot('poha')]
      : ['rajwada', 'sarafa'].includes(room.id) ? [...furnishV8(room.id, 'landmark'), oldLoot(room.id)] : [];
    const legacy = [...legacyBase, ...legacyExtras];
    // A just-created world already contains the new layout.
    if (saved.length === room.interior.props.length && saved.every(prop => { const match = room.interior.props.find(v => v.id === prop.id); return !!match && same(prop, match); })) continue;
    const custom = saved.filter(prop => !legacy.some(v => v.id === prop.id && same(prop, v)));
    const removed = new Set(legacyBase.filter(prop => !saved.some(v => v.id === prop.id)).map(prop => prop.id));
    const customIds = new Set(custom.map(prop => prop.id));
    const overlap = (a: Prop, b: Prop) => !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(a.kind) && !['chair', 'plant', 'door', 'loot', 'secretGate'].includes(b.kind) && a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
    state.furniture[room.id] = [...room.interior.props.filter(prop => !removed.has(prop.id) && !customIds.has(prop.id) && !custom.some(v => overlap(v, prop))).map(prop => structuredClone(prop)), ...custom.map(prop => structuredClone(prop))];
  }
  refreshElectionAndMayor();
  migrateTownPhase1(state);
  versioned.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
  return true;
}
// 240x180 masterplan avenues: 4-tile carriageways, 2-tile footpaths each
// side (road-art pavement), buildings set back with green buffers. Every
// avenue is named; label anchors sit on the centreline clear of junctions
// (horizontal labels at x=20/85/120/188/222, vertical at y=15/90/140/165)
// so map renderers can stamp the name repeatedly along the road.
const avenueH = (id: string, name: string, y: number): Town['roads'][number] => ({
  id, name, width: 4, points: [{ x: 3, y }, { x: 237, y }],
  labelAnchors: [20, 85, 120, 188, 222].map(x => ({ x, y, angle: 0 })),
});
const avenueV = (id: string, name: string, x: number): Town['roads'][number] => ({
  id, name, width: 4, points: [{ x, y: 3 }, { x, y: 177 }],
  labelAnchors: [15, 90, 140, 165].map(y => ({ x, y, angle: -90 })),
});
const roads: Town['roads'] = [
  avenueH('residency-road', 'Residency Road', 28),
  avenueH('rajwada-marg', 'Rajwada Marg', 52),
  // Phase 1 divided expressway: 4 lanes (2+2) with a 1-tile median,
  // replacing MG Road and linking West / Center / East zones.
  { id: 'indore-expressway', name: 'Indore Expressway', width: 8, lanes: 4, lanesPerDirection: 2, medianWidth: 1, divided: true,
    points: [{ x: 3, y: 76 }, { x: 237, y: 76 }],
    labelAnchors: [20, 85, 120, 188, 222].map(x => ({ x, y: 76, angle: 0 })) },
  avenueH('jawahar-marg', 'Jawahar Marg', 102),
  avenueH('bhawarkuan-main-rd', 'Bhawarkuan Main Rd', 128),
  avenueH('south-ring-road', 'South Ring Road', 154),
  avenueH('bypass-road', 'Bypass Road', 172),
  avenueV('station-road', 'Station Road', 34),
  avenueV('navlakha-link-rd', 'Navlakha Link Rd', 68),
  avenueV('rajmohalla-marg', 'Rajmohalla Marg', 102),
  avenueV('sarafa-lane', 'Sarafa Lane', 136),
  avenueV('ab-road', 'AB Road', 170),
  avenueV('palasia-link-rd', 'Palasia Link Rd', 206),
];

/** District watermarks for the full-town map: bounds/label in town tiles.
    Bounds follow the avenue grid so each watermark sits over its own
    quarter; alpha is the suggested (very faint) watermark opacity. */
export const TOWN_ZONES = [
  { id: 'west', name: 'West Residential', x: 0, y: 0, w: 80, h: 180 },
  { id: 'center', name: 'Center Commercial', x: 80, y: 0, w: 80, h: 180 },
  { id: 'east', name: 'East Tech', x: 160, y: 0, w: 80, h: 180 },
] as const;
export type TownZoneId = typeof TOWN_ZONES[number]['id'];
/** Zone of a town x coordinate / building centre (Phase 1 thirds). */
export const zoneOfX = (x: number): TownZoneId => x < 80 ? 'west' : x < 160 ? 'center' : 'east';
export const zoneOfBuilding = (building: { x: number; w: number }): TownZoneId =>
  zoneOfX(building.x + building.w / 2);
export const TOWN_DISTRICTS: NonNullable<Town['districts']> = TOWN_ZONES.map(zone => ({
  id: `${zone.id}-zone`, name: zone.name.toUpperCase(),
  x: zone.x, y: zone.y, w: zone.w, h: zone.h,
  label: { x: zone.x + zone.w / 2, y: 90 }, alpha: .16,
}));
function roadDistance(point: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}
// Fixed additive wings are shared by server collision and browser room rendering.
export const TOWN: Town = {
  width: 240, height: 180, buildings, roads, busStops: BUS_STOPS, districts: TOWN_DISTRICTS,
  // Original tree scatter is unchanged (parking bays were validated
  // against it); the east wing gets its own additional trees.
  trees: Array.from({ length: 520 }, (_, i) => ({ x: 2 + (i * 37.7 % 235), y: 2 + (i * 23.3 % 175) })).filter(t =>
    !buildings.some(v => t.x > v.x - 2 && t.x < v.x + v.w + 2 && t.y > v.y - 2 && t.y < v.y + v.h + 3) &&
    !roads.some(road => road.points.slice(1).some((point, i) => roadDistance(t, road.points[i], point) < road.width / 2 + 2))),
};
/** Flat road-name label data for map renderers: one entry per anchor. */
export const ROAD_NAME_LABELS = roads.flatMap(road =>
  (road.labelAnchors || []).map(anchor => ({ roadId: road.id!, name: road.name!, ...anchor })));
/** Every building's map label anchor (town tiles), keyed by building id. */
export const BUILDING_LABEL_ANCHORS: Record<string, { x: number; y: number }> =
  Object.fromEntries(buildings.map(b => [b.id, b.labelAnchor!]));
export const TOWN_LAYOUT_VERSION = 3;
const layoutHash = (id: string) => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const insidePlot = (x: number, y: number) => buildings.some(b => x > b.x - .4 && x < b.x + b.w + .4 && y > b.y - .4 && y < b.y + b.h + .4);
const doorSlot = (id: string, buildingId?: string) => {
  const room = buildings.find(b => b.id === buildingId) || buildings.find(b => b.id === 'playerhome')!;
  const h = layoutHash(id);
  return { x: room.door.x + (h % 7) - 3, y: room.door.y + 1 + (h % 3) };
};
/** Layout v2 (240x180 spaced masterplan): relocate anyone/anything a legacy
 *  save left inside a moved building footprint (or off-map) onto a valid
 *  doorway slot of their home/workplace, and drop stale town targets. */
export function migrateTownLayout(state: WorldState): boolean {
  if ((state.layoutVersion ?? 1) >= TOWN_LAYOUT_VERSION) return false;
  const bad = (x: number, y: number) => !Number.isFinite(x) || !Number.isFinite(y)
    || x < 1 || y < 1 || x >= TOWN.width - 1 || y >= TOWN.height - 1 || insidePlot(x, y);
  for (const actor of [...Object.values(state.npcs || {}), ...Object.values(state.players || {})]) {
    if (actor.zone === 'town' && bad(actor.x, actor.y) && !actor.vehicle)
      Object.assign(actor, doorSlot(actor.id, actor.home || actor.workplace));
    if (actor.targetZone === 'town' || (actor.target && bad(actor.target.x, actor.target.y))) {
      delete actor.target; delete actor.targetZone;
    }
  }
  for (const vehicle of state.vehicles || []) {
    if (vehicle.zone === 'town' && bad(vehicle.x, vehicle.y)) {
      const slot = doorSlot(vehicle.id, vehicle.parking?.buildingId);
      vehicle.x = slot.x + 2.5; vehicle.y = slot.y + 1.5;
      if (vehicle.parking) vehicle.parking = { ...vehicle.parking, x: vehicle.x, y: vehicle.y, road: { x: vehicle.x, y: vehicle.y } };
    }
    delete vehicle.parkingTarget;
  }
  for (const animal of state.animals || []) {
    if (animal.zone === 'town' && bad(animal.x, animal.y)) Object.assign(animal, doorSlot(animal.id, 'rajwada'));
    if (animal.home && bad(animal.home.x, animal.home.y)) animal.home = doorSlot(animal.id, 'rajwada');
  }
  state.layoutVersion = TOWN_LAYOUT_VERSION;
  return true;
}
export const STREET_PROPS: Prop[] = [...BUS_STOPS.map(stop=>p(stop.id,'sign',stop.name,stop.x,stop.y,1,1)),
  p('street-atm', 'atm', 'Nagar Bank street ATM', 188.5, 120, 1, 1),
  p('rajwada-bench', 'sofa', 'Rajwada garden bench', 8, 120, 3, 1),
  p('sarafa-bench', 'sofa', 'Sarafa street seating', 106, 69, 3, 1),
  p('community-notice', 'sign', 'Mohalla notice board', 4, 44, 1, 1),
  // East Tech parking / taxi bays (Phase 1).
  p('tech-taxi-bay-1', 'sign', 'East Tech taxi bay 1', 189, 92, 1, 1),
  p('tech-taxi-bay-2', 'sign', 'East Tech taxi bay 2', 189, 95, 1, 1),
  p('tech-parking-sign', 'sign', 'Tech Park parking', 188, 69, 1, 1),
  p('tech-parking-sign-2', 'sign', 'Narmada Tech parking', 230, 69, 1, 1),
  // Green pocket parks in the spaced-out blocks between districts.
  p('mohalla-park-sign', 'sign', 'Mohalla Park', 62, 42, 1, 1),
  p('mohalla-park-bench1', 'sofa', 'Mohalla Park bench', 61, 47, 3, 1),
  p('mohalla-park-bench2', 'sofa', 'Mohalla Park bench', 61, 44, 3, 1),
  p('mohalla-park-plant1', 'plant', 'Mohalla Park planter', 60, 47, 1, 1),
  p('bank-park-sign', 'sign', 'Nagar Pocket Park', 220, 116, 1, 1),
  p('bank-park-bench', 'sofa', 'Pocket park bench', 218, 119, 3, 1),
  p('bank-park-plant', 'plant', 'Pocket park planter', 224, 117, 1, 1),
  p('election-park-sign', 'sign', 'Loktantra Pocket Park', 20, 84, 1, 1),
  p('election-park-bench', 'sofa', 'Pocket park bench', 19, 86, 3, 1),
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
  ['kushal','Kushal Gupta','male','Jeweller','poha','home_market',undefined,480,1200],
  ['sonal','Sonal Jain','female','Banker','bank','home_market',undefined,540,1020],
  ['ajay','Ajay Joshi','male','Bartender','bar','home_market',undefined,960,1440],
  ['manav','Manav Rathore','male','Police officer','police','home_garden',undefined,360,840],
  ['aditi','Aditi Shah','female','Software developer','office','home_garden',undefined,540,1020],
  ['pushpa','Pushpa Pawar','female','Cleaner','cleaner','home_garden',undefined,360,840],
  ['chetan','Chetan Pawar','male','Bartender','pub','home_garden',undefined,1080,1560],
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
  ['club_dj','Naman Verma','male','DJ','nightclub','home_garden',undefined,1200,1680],
  ['petrol_day1','Suresh Rawat','male','Petrol pump attendant','petrol','home_garden',undefined,360,1200],['bus_day1','Imran Ansari','male','Taxi driver','garage','home_garden',undefined,360,840],['taxi_day1','Ganesh More','male','Taxi driver','garage','home_garden',undefined,360,840],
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
/** Phase 3 blueprint: a fresh town seeds ~450 named residents (the
 * established cast plus town450 family households; see shared/town450.ts).
 * Marriage/birth/newcomer replacement keeps the town inside 420-480. */
export const NPC_POPULATION_COUNT = 450;
export const freshNeeds = (): Actor['needs'] => ({ hunger: 85, water: 85, energy: 90, hygiene: 85, health: 100, social: 75 });
const buildingById = new Map<string, Building | undefined>();
export const building = (id: string) => {
  // The town layout is static; this lookup runs on every sim step.
  if (!buildingById.has(id))
    buildingById.set(id, TOWN.buildings.find(v => v.id === id) || UNDERGROUND_ROOMS.find(v => v.id === id));
  return buildingById.get(id);
};
function createResidents(): Record<string, Actor> {
  const npcs: Record<string, Actor> = {};
  residents.forEach((v,i) => {
    const white = ['Software developer','Office manager','Doctor','Banker'].includes(v[3]);
    const employed = v[3] !== 'Unemployed', newOfficer = ['manav','aparna','imtiyaz'].includes(v[0]);
      npcs[v[0]] = { id:v[0],name:v[1],gender:v[2],job:v[3],workplace:v[4],home:v[5],zone:v[5],x:10 + (i%3),y:14,
      gang:v[6],...(employed ? {shift:[v[7]!,v[8]!] as [number,number],workdays:v[0].startsWith('food_courier')||newOfficer ? 7 : white ? 5 : 6,salary:newOfficer ? 1150 : white ? 1400 : 930} : {workdays:0}),color:[0x5583bc,0xbd6c79,0x6b9775,0xd49a4f,0x8d78ac][i%5],skin:[0xb77852,0xcb946d,0xd9ae87,0xa56c46][i%4],hair:i%6===0 ? 0x514139 : 0x252129,
      facing:'down',activity:employed?'Getting ready at home':'Spending the morning at home',cash:employed?1000+i*85:650,bank:employed?3000+i*100:2200,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,lastPaidDay:-1,taskProgress:0,rentDue:480+7*1440 };
  });
  // Apartment residents sleep in their own flat: pin each canonical
  // household member to their flat's reserved bed and start them at
  // their flat entrance, not stacked in one shared room.
  for (const room of buildings) {
    if (!isApartmentBuilding(room.id)) continue;
    for (const flat of flatZones(room.id)) {
      if (!Array.isArray(flat.household)) continue;
      flat.household.forEach((id, i) => {
        const npc = npcs[id];
        if (!npc) return;
        npc.sleepBedId = `${room.id}:${flat.id}-bed1`; // king bed, cap 3
        npc.x = flat.entrance.x; npc.y = flat.entrance.y;
      });
    }
  }
  const relation = (a:string,c:string,status:string,affection=25) => {
    npcs[a].relationships[c] = { trust:80, affection, attraction: status==='married' ? 80 : 0, status, memories:[`We are ${status}. We live in Indore.`] };
    npcs[c].relationships[a] = { ...npcs[a].relationships[c], memories:[`We are ${status}. We live in Indore.`] };
  };
  relation('rajesh','kavita','married',85); relation('amit','rekha','married',85); relation('mohan','priya','siblings'); relation('rahul','neha','siblings'); relation('suresh','meena','married',80); relation('imran','farah','siblings'); relation('kabir','farah','siblings'); relation('rahul','ananya','friends',40); relation('sunita','lata','family');
  relation('pushpa','chetan','siblings');relation('rhea','varun','siblings');relation('pihu','ajay','friends',35);relation('manav','aparna','colleagues',30);relation('aparna','imtiyaz','colleagues',30);
  return npcs;
}
function initialStock(kind: string, id = ''): Record<string,number> {
  const base = {poha:120,jalebi:120,chai:150,coffee:150,water:150,nimbupani:120,lassi:120,thali:120,dosa:120,idli:120,noodles:120,friedrice:120,pizza:120,pasta:120,samosa:120,paneer_tikka:120,biryani:120,gulab_jamun:120,groceries:80,medicine:40,petfood:40,craft:40,wedding_ring:6,gold_ring:8,mangalsutra:6,necklace:5,earrings:12,bangles:12,bracelet:8,pistol:3,revolver:3,shotgun:2,rifle:2,smg:1,ammo:40,riot_shield:2,kevlar_vest:2,smoke_grenade:12,night_goggles:3,dom_margherita:80,dom_farmhouse:80,dom_peppy_paneer:80,dom_veggie_paradise:80,dom_garlic_breadsticks:80,dom_thick_shake_oreo:80,dom_thick_shake_kitkat:80,dom_thick_shake_chocolate:80,dom_thick_shake_strawberry:80,wen_daves_single:80,wen_daves_double:80,wen_baconator:80,wen_spicy_chicken:80,wen_crispy_nuggets:80,wen_sea_salt_fries:80,wen_chocolate_frosty:80,wen_vanilla_frosty:80,wen_pretzel_veggie_burger:80,wen_apple_pecan_salad:80,ingredients:250,cash:kind==='bank'?2500:kind==='home'?350:600};
  if (id === 'supermart') Object.assign(base, { groceries: 200, petfood: 200, water: 200, chai: 200, coffee: 200, umbrella: 200, cash: 60000 });
  if (id === 'pharmacy2') Object.assign(base, { medicine: 200, cash: 80000 });
  if (id === 'dominos' || id === 'wendys') base.cash = 30000;
  if (['indoregram_hq','dilse_labs','indore_maps_hq'].includes(id)) base.cash = 80000;
  return base;
}
export const POPULATION_VERSION = 2;
function extendResidentRooms(state: WorldState): boolean {
  // Apartment blocks are separate flats now (shared/flats.ts); the old
  // shared bedroom-wing beds must not be re-added on load. Layout
  // migration V15 converts old saves and remaps sleepBedId.
  void state;
  return false;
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
    // Aangan neighbours have their own reserved flat bed; layout
    // migration remaps sleepBedId if this save predates flats.
    state.npcs[resident.id] = resident;
    changed = true;
  }
  for (const room of buildings) {
    if (!state.stock[room.id]) {state.stock[room.id] = initialStock(room.kind, room.id);changed = true;} else {const defaults=initialStock(room.kind, room.id);for(const [key,value] of Object.entries(defaults))if(!Number.isFinite(state.stock[room.id][key])){state.stock[room.id][key]=0;changed=true;}}
    if (!state.furniture[room.id]) {state.furniture[room.id]=structuredClone(room.interior.props);changed=true;}
  }
  // New residents and newly extended rooms need stable beds on the first load too.
  const residents=[...Object.values(state.npcs),...Object.values(state.players||{})];
  for(const actor of residents)if(!actor.sleepBedId){const bed=assignedBed(actor,state.furniture[actor.home]||building(actor.home)?.interior.props||[],residents);if(bed){actor.sleepBedId=bed.id;changed=true;}}
  // Phase 2: seed tills/stock for venues whose lots may not be merged yet,
  // and additively top up Aangan tables / hospital beds in old saves.
  changed=ensurePhase2Stock(state)||changed;
  for(const roomId of ((state as WorldState & {interiorLayoutVersion?:number}).interiorLayoutVersion||0)>=INTERIOR_LAYOUT_VERSION?['cafe','hospital']:[]){
    const canonical=building(roomId)?.interior.props||[], saved=state.furniture[roomId];
    if(saved){let added=false;
      for(const prop of canonical)
        if(/:(table(9|10|11)|seat(9|10|11)-|medical([5-9]|1[01])$|doctor-desk2|nurse-station)/.test(prop.id)&&!saved.some(v=>v.id===prop.id)){saved.push(structuredClone(prop));added=true;changed=true;}
      if(added){const order=new Map(canonical.map((prop,i)=>[prop.id,i]));
        saved.sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9));}}
  }
  changed=applyNpcRosters(state)||changed;
  return changed;
}
export function createState(): WorldState {
  const npcs = createResidents();
  const stock: WorldState['stock'] = {};
  for (const v of buildings) stock[v.id] = initialStock(v.kind, v.id);
  const state:WorldState = { roomId:'',name:'Indore Life',hostId:'',minutes:480,speed:1,revision:0,npcs,players:{},furniture:Object.fromEntries(buildings.map(v=>[v.id,structuredClone(v.interior.props)])),stock,
    vehicles:[
      {id:'ambulance',kind:'ambulance',name:'Ambulance',x:94.5,y:13,color:0xe9eeee,facing:'down',zone:'town',fuel:100,health:100},
      {id:'fireengine',kind:'fireengine',name:'Fire engine',x:112,y:24.2,color:0xd24c43,facing:'right',zone:'town',fuel:100,health:100},
      {id:'policecar',kind:'police',name:'Police patrol',x:148,y:24.2,color:0xe3e9ef,facing:'up',zone:'town',fuel:100,health:100},
      {id:'hatchback',kind:'car',name:'Maruti hatchback',x:147,y:74.6,color:0x6e93bb,facing:'right',zone:'town',fuel:85,health:100},
      {id:'scooter',kind:'scooter',name:'City scooter',x:11,y:48.6,color:0xd5b365,facing:'right',zone:'town',fuel:80,health:100},
      {id:'traffic1',kind:'car',name:'Town taxi',x:124,y:74.6,color:0xc6b366,facing:'right',zone:'town',fuel:100,health:100},
    ],
    animals:[{id:'moti',name:'Moti',kind:'dog',zone:'town',x:10,y:120,home:{x:10,y:120},activity:'Sniffing',hunger:80,facing:'down'},{id:'sheru',name:'Sheru',kind:'dog',zone:'town',x:106,y:69,home:{x:106,y:69},activity:'Resting',hunger:80,facing:'up'},{id:'billi',name:'Billi',kind:'cat',zone:'town',x:63,y:23,home:{x:63,y:23},activity:'Watching the market',hunger:85,facing:'down'}],
    appointments:[],messages:[],news:[{id:'welcome',title:'Welcome to your Indore mohalla',body:'Rajwada wakes up. Poha is hot, office shifts begin at 9, and Sarafa lights up after sunset.',at:480}],incidents:[],ledger:[],eventsEnabled:true,lastEventDay:0,pvp:false };
  ensurePhase2Stock(state);
  state.populationVersion=POPULATION_VERSION; state.layoutVersion=TOWN_LAYOUT_VERSION;
  // Fresh towns are built at the current layout; without this stamp every
  // construct re-ran the ancient-save interior migrations on canonical
  // furniture. Old saves keep their saved version and still migrate.
  (state as WorldState & { interiorLayoutVersion?: number }).interiorLayoutVersion=INTERIOR_LAYOUT_VERSION;
  applyNpcRosters(state);
  return state;
}
