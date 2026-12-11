import type { Actor, Prop, Role, WorldState } from './types';
import { onShift, propDistance } from './work';

export interface Outfit { id: string; name: string; price: number; color: number; role?: Role; gang?: 'malwa'|'sarafa'; reserved?: boolean; festival?: string; description: string }
export const OUTFITS: readonly Outfit[] = [
  { id: 'teal-linen', name: 'Teal linen shirt', price: 180, color: 0x518681, description: 'An easy everyday linen shirt.' },
  { id: 'brick-kurta', name: 'Brick red kurta', price: 220, color: 0xb7584c, description: 'A warm red kurta with a stitched placket.' },
  { id: 'denim-shirt', name: 'Denim overshirt', price: 260, color: 0x557eab, description: 'Indigo denim with two front pockets.' },
  { id: 'cream-kurta', name: 'Cream cotton kurta', price: 240, color: 0xe7d6b3, description: 'Soft cotton with a neat embroidered collar.' },
  { id: 'lilac-shirt', name: 'Lilac shirt', price: 200, color: 0xa47db0, description: 'A relaxed shirt in dusty lilac.' },
  { id: 'festival-kurta-pajama', name: 'Festive kurta pajama', price: 450, color: 0xf59e0b, festival: 'diwali', description: 'Tyohar wala kurta pajama — festival par social/IndoreGram charm bonus.' },
  { id: 'festival-chaniya-choli', name: 'Chaniya choli (Garba)', price: 650, color: 0xe91e63, festival: 'garba', description: 'Navratri Garba ke liye rang-birangi chaniya choli.' },
  { id: 'festival-sherwani', name: 'Festive sherwani', price: 900, color: 0x7c2d12, festival: 'diwali', description: 'Diwali shaam ke liye shandaar sherwani.' },
  { id: 'festival-rangpanchami-kurta', name: 'Rangpanchami white kurta', price: 350, color: 0xf8fafc, festival: 'rangpanchami', description: 'Safed kurta — gulal ke rang ispar sabse mast lagte hain.' },
  { id: 'uniform-coder', name: 'Office shirt and ID', price: 300, color: 0x8cadc9, role: 'coder', description: 'Office shirt, tie and staff ID for Narmada Tech.' },
  { id: 'uniform-barista', name: 'Barista apron', price: 250, color: 0x85604d, role: 'barista', description: 'A café apron with a cream shirt underneath.' },
  { id: 'uniform-bartender', name: 'Bartender waistcoat', price: 280, color: 0x644666, role: 'bartender', description: 'A plum waistcoat, white shirt and service apron for Sarafa Social.' },
  { id: 'uniform-shop', name: 'Shop staff waistcoat', price: 220, color: 0x668d70, role: 'shop', description: 'Green waistcoat with a shop staff badge.' },
  { id: 'uniform-courier', name: 'Delivery jacket', price: 280, color: 0xe5a34d, role: 'courier', description: 'A delivery jacket with reflective strips.' },
  { id: 'uniform-mechanic', name: 'Mechanic overalls', price: 320, color: 0x536d8f, role: 'mechanic', description: 'Durable blue overalls and a utility belt.' },
  { id: 'uniform-police', name: 'Police khaki uniform', price: 380, color: 0xb79b68, role: 'police', description: 'Khaki shirt, shoulder tabs, badge and belt.' },
  { id: 'uniform-paramedic', name: 'Paramedic uniform', price: 340, color: 0xd9e8e4, role: 'paramedic', description: 'Medical whites with a red cross and teal trim.' },
  { id: 'gang-malwa', name: 'Malwa crimson kurta & saffron gamcha', price: 0, color: 0xb91c1c, gang: 'malwa', description: 'Malwa Riders colours: crimson kurta, black jeans, saffron gamcha.' },
  { id: 'gang-sarafa', name: 'Sarafa navy jacket & silver chain', price: 0, color: 0x1e3a8a, gang: 'sarafa', description: 'Sarafa Crew colours: navy jacket, grey trousers, silver chain.' },
  { id: 'pujari-dhoti', name: 'Pujari dhoti, kurta and angavastram', price: 0, color: 0xf59e0b, reserved: true, description: 'Saffron kurta, white dhoti, angavastram and tilak worn by the mandir pujari.' },
  { id: 'uniform-zplus', name: 'Z+ black suit and tactical vest', price: 0, color: 0x111111, reserved: true, description: 'Black suit, white shirt, dark tie, earpiece and tactical vest worn by the Mayor Z+ security detail.' },
  { id: 'uniform-teacher', name: 'Teacher formal shirt and ID', price: 300, color: 0x4a6b8a, role: 'teacher', description: 'Formal shirt, staff ID and register for Indore Public School / Holkar College.' },
  { id: 'uniform-firefighter', name: 'Firefighter turnout coat', price: 400, color: 0xa98b4d, role: 'firefighter', description: 'A protective coat with bright reflective bands.' },
];
export const clothingKey = (id: string) => `clothing:${id}`;
export const ownedOutfits = (actor: Actor): Outfit[] => OUTFITS.filter(outfit => actor.inventory[clothingKey(outfit.id)] > 0);
export const currentOutfit = (actor: Actor): Outfit | undefined => OUTFITS.find(outfit => outfit.id === actor.outfitId && actor.inventory[clothingKey(outfit.id)] > 0);
export function givePujariOutfit(actor:Actor){const outfit=OUTFITS.find(o=>o.id==='pujari-dhoti')!;actor.inventory??={};actor.inventory[clothingKey(outfit.id)]=1;actor.baseOutfitColor??=actor.color;actor.outfitId=outfit.id;actor.casualOutfitId=outfit.id;actor.color=outfit.color;}
export const gangOutfit=(gang?:string)=>OUTFITS.find(o=>o.gang===gang);
export function giveGangOutfit(actor:Actor,gang:'malwa'|'sarafa'){const outfit=gangOutfit(gang)!;actor.inventory??={};actor.inventory[clothingKey(outfit.id)]=1;actor.baseOutfitColor??=actor.color;actor.outfitId=outfit.id;actor.casualOutfitId=outfit.id;actor.color=outfit.color;}
const UNIFORM_BY_ROLE = new Map<Role, Outfit>(OUTFITS.filter(outfit => outfit.role).map(outfit => [outfit.role!, outfit]));
export const uniformForRole = (role?: Role): Outfit | undefined => role === undefined ? undefined : UNIFORM_BY_ROLE.get(role);
export const isTailorDisplay = (prop: Prop): boolean => ['counter', 'desk', 'wardrobe', 'workbench', 'shelf'].includes(prop.kind);
export function tailorPurchaseProblem(state: WorldState, actor: Actor): string | undefined {
  if (state.speed <= 0) return 'Resume the town before buying clothes.';
  if (actor.zone !== 'tailor' || actor.underworldAccess) return 'Visit the public shop at Rang Tailors to buy clothes.';
  const displays = state.furniture.tailor?.filter(isTailorDisplay) || [];
  if (!displays.some(prop => propDistance(actor, prop) <= 2.5)) return 'Move beside the front counter or a clothing display at Rang Tailors.';
  const staff = Object.values(state.npcs).some((npc, index) => npc.workplace === 'tailor' && npc.zone === 'tailor' && npc.needs.health > 20 && !npc.hospitalUntil && !npc.jailUntil && onShift(npc, state.minutes, index));
  if (!staff) return 'Rang Tailors is closed. Visit while a tailor is working.';
}
type Hooks = { transaction: (actor: Actor, amount: number, reason: string) => void };
export function buyClothing(state: WorldState, actor: Actor, id: string, hooks: Hooks): string {
  const outfit = OUTFITS.find(item => item.id === id);
  if (!outfit) return 'Choose a listed outfit.';
  if (outfit.gang) return 'Gang colours are issued by the gang, not sold at Rang Tailors.';
  if (outfit.reserved) return 'The pujari outfit is issued at the mandir, not sold at Rang Tailors.';
  const problem = tailorPurchaseProblem(state, actor); if (problem) return problem;
  if (actor.inventory[clothingKey(id)] > 0) return 'You already own this outfit. Find it in Wardrobe.';
  if (actor.cash < outfit.price) return `You need ₹${outfit.price} for ${outfit.name}.`;
  hooks.transaction(actor, -outfit.price, `Clothing: ${outfit.name}`);
  actor.inventory[clothingKey(id)] = 1;
  syncWorkOutfit(actor, state.minutes);
  return `Bought ${outfit.name}. It is now in your Inventory and Wardrobe.`;
}
function equip(actor: Actor, outfit?: Outfit) {
  actor.baseOutfitColor ??= actor.color;
  actor.outfitId = outfit?.id;
  actor.color = outfit?.color ?? actor.baseOutfitColor;
}
export function wearClothing(actor: Actor, id: string, at: number): string {
  const outfit = OUTFITS.find(item => item.id === id);
  if (id && (!outfit || !(actor.inventory[clothingKey(id)] > 0))) return 'Buy this outfit at Rang Tailors before wearing it.';
  const required = uniformForRole(actor.role);
  if (onShift(actor, at) && required && actor.inventory[clothingKey(required.id)] > 0) {
    equip(actor, required); actor.autoWorkOutfit = true;
    return 'Your work uniform is worn automatically during your shift. Change casual clothes after work.';
  }
  actor.casualOutfitId = outfit?.id; actor.autoWorkOutfit = false; equip(actor, outfit);
  return outfit ? `Wearing ${outfit.name}.` : 'Wearing your original outfit.';
}
/** Called for online players only. Restores their own outfit after the shift. */
export function syncWorkOutfit(actor: Actor, at: number): boolean {
  const required = uniformForRole(actor.role);
  if (required && onShift(actor, at) && actor.inventory[clothingKey(required.id)] > 0) {
    if (!actor.autoWorkOutfit) actor.casualOutfitId = actor.outfitId;
    equip(actor, required); actor.autoWorkOutfit = true; return true;
  }
  if (actor.autoWorkOutfit) {
    const casual = OUTFITS.find(outfit => outfit.id === actor.casualOutfitId && actor.inventory[clothingKey(outfit.id)] > 0);
    equip(actor, casual); actor.autoWorkOutfit = false;
  }
  return false;
}
