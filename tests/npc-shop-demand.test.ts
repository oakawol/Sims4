import {describe,it,expect} from 'vitest';
import {Simulation} from '../shared/sim';
import {pinWorkplaceOnDuty} from './helpers/roster';
import {clothingKey,uniformForRole} from '../shared/clothing';
function setup(minutes=600){const s=new Simulation();s.state.minutes=minutes;s.state.eventsEnabled=false;for(const n of Object.values(s.state.npcs)){n.needs.health=100;n.needs.hunger=90;n.needs.energy=90;n.needs.hygiene=90;n.inventory.groceries=5;n.inventory.medicine=1;n.cash=0;n.bank=0;}return s;}
function revenue(s:any,zone:string){return Object.entries(s.state.businessRevenue).filter(([k])=>k.endsWith(':'+zone)).reduce((a,[,v])=>a+(v as number),0);}
describe('NPC shop demand',()=>{
 it('sick NPC buys medicine at the pharmacy and recovers',()=>{
  const s=setup();pinWorkplaceOnDuty(s.state,'pharmacy');for(const n of Object.values(s.state.npcs))if(n.workplace==='pharmacy')n.zone='pharmacy';
  const a=Object.values(s.state.npcs).find(n=>n.workplace!=='pharmacy'&&n.workplace!=='tailor'&&!n.gangId) as any;a.workplace='none';a.job='Unemployed';delete a.npcRoster;a.zone='pharmacy';a.needs.health=40;a.inventory.medicine=0;a.cash=1000;const stock=s.state.stock.pharmacy.medicine;
  delete a.leisure;delete a.following;delete a.homeActivity;delete a.urgentNeed;delete a.leisureReturnUntil;a.engagedUntil=0;a.appointments=[];delete a.seatedAt;delete a.conversation;delete a.medical;(s as any).goals?.delete(a.id);expect((s as any).activeShift(a)).toBe(false);expect((s as any).shopStaff(a.zone)).toBeTruthy();(s as any).think(a);
  expect(s.state.stock.pharmacy.medicine).toBe(stock-2);expect(a.inventory.medicine).toBe(1);expect(a.needs.health).toBeGreaterThanOrEqual(65);expect(a.cash).toBe(840);expect(revenue(s,'pharmacy')).toBe(160);
 });
 it('NPC buys a missing work uniform at the tailor',()=>{
  const s=setup();pinWorkplaceOnDuty(s.state,'tailor');for(const n of Object.values(s.state.npcs))if(n.workplace==='tailor')n.zone='tailor';
  const a=Object.values(s.state.npcs).find(n=>uniformForRole(n.role)&&n.workplace!=='tailor'&&!n.gangId) as any;const uniform=uniformForRole(a.role) as any;delete a.inventory[clothingKey(uniform.id)];a.workplace='none';a.job='Unemployed';delete a.npcRoster;a.zone='tailor';a.cash=5000;
  delete a.leisure;delete a.following;delete a.homeActivity;delete a.urgentNeed;delete a.leisureReturnUntil;a.engagedUntil=0;a.appointments=[];delete a.seatedAt;delete a.conversation;delete a.medical;(s as any).goals?.delete(a.id);expect((s as any).activeShift(a)).toBe(false);expect((s as any).shopStaff(a.zone)).toBeTruthy();(s as any).think(a);
  expect(a.inventory[clothingKey(uniform.id)]).toBe(1);expect(a.outfitId).toBe(uniform.id);expect(a.cash).toBe(5000-uniform.price);expect(revenue(s,'tailor')).toBe(uniform.price);
 });
});
