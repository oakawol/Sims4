import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {NPC_POPULATION_COUNT,TOWN} from '../shared/world';
import {SHOP_LOCATIONS} from '../shared/restaurant';
import {recharge} from '../shared/town-services';
import {buyRecharge} from '../shared/civic-state';
import {createCommunityAid,payBusinessTax} from '../shared/community-aid';
import {gangInvitationCode} from '../shared/gang-apps';
describe('parallel-b slice',()=>{
it('population is 145 with no added enforcers',()=>{const s=new Simulation().state;expect(Object.keys(s.npcs)).toHaveLength(145);expect(NPC_POPULATION_COUNT).toBe(145);for(const id of ['malwa_enforcer3','malwa_enforcer4','sarafa_enforcer3','sarafa_enforcer4'])expect(s.npcs[id]).toBeUndefined();});
it('civic beds washroom petrol exist',()=>{const s:any=new Simulation().state;const kinds=(id:string)=>(s.furniture[id]||[]).map((p:any)=>p.kind);expect(kinds('hospital')).toContain('medical');expect(kinds('police')).toContain('bed');expect(kinds('petrol')).toContain('toilet');expect(kinds('hospital')).toContain('toilet');});
it('gunshop sells all gear',()=>{for(const k of ['pistol','revolver','shotgun','rifle','smg','ammo'])expect(SHOP_LOCATIONS[k]).toContain('gunshop');});
it('recharge packs are server validated',()=>{expect(recharge(1000,99).ok).toBe(false);expect(recharge(1000,1.5).ok).toBe(false);expect(buyRecharge(1000,-5,999,1).ok).toBe(false);expect(buyRecharge(1000,299,56,1)).toMatchObject({ok:true,cash:701});});
it('business tax is capped to cash available',()=>{const aid=createCommunityAid();const before=aid.balance;expect(payBusinessTax(aid,1,'cafe',10000,10)).toBe(10);expect(aid.balance).toBe(before+10);});
it('gang app download generates a stable invitation code that unlocks',()=>{const sim:any=new Simulation();sim.addPlayer('p1','P');sim.command('p1',{type:'appDownload',gang:'malwa'});const player=sim.state.players.p1;const code=player.gangApp.codes.malwa;expect(code).toBe(gangInvitationCode('malwa','p1'));sim.command('p1',{type:'appDownload',gang:'malwa'});expect(player.gangApp.codes.malwa).toBe(code);expect(sim.command('p1',{type:'gangAppUnlock',gang:'malwa',code:'wrong'})).toContain('Invalid');sim.command('p1',{type:'gangAppUnlock',gang:'malwa',code});expect(player.gangApp.unlocked).toContain('malwa');});
it('heist invitation accept makes player participate once',()=>{const sim:any=new Simulation();sim.addPlayer('p1','P');const player=sim.state.players.p1;player.gangCareer={gang:'malwa'};player.cash=5000;sim.state.minutes=3*1440+1200;sim.state.communityAid={balance:100000,ledger:[]};const before=player.cash;const msg=sim.command('p1',{type:'gangHeistRespond',accept:true});expect(msg).toMatch(/Heist (succeeded|failed)/);expect(player.lastHeistDay).toBe(3);expect(player.cash).not.toBe(before);const after=player.cash;expect(sim.command('p1',{type:'gangHeistRespond',accept:true})).toContain('already took part');expect(player.cash).toBe(after);});
it('civic Mayor road and clerk work at real civic buildings',()=>{const s:any=new Simulation().state;const ids=new Set(TOWN.buildings.map((b:any)=>b.id));expect(s.npcs.civic_mayor.workplace).toBe('community_aid');expect(s.npcs.civic_clerk_1.workplace).toBe('utility');for(const id of ['civic_road_1','civic_road_2'])expect(s.npcs[id].workplace).toBe('road_depot');for(const a of Object.values(s.npcs) as any[])if(a.id.startsWith('civic_'))expect(ids.has(a.workplace)).toBe(true);});
});
