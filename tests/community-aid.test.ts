import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {createCommunityAid,paySalaryThroughAid,payBusinessTax,payUnemployedSupport,isEligibleForSupport,communityAidAppData,reviewWithAi} from '../shared/community-aid';
import {DEALERSHIP_CARS} from '../shared/vehicle-service';
describe('community aid',()=>{it('single tax and app data',async()=>{const s=new Simulation();const aid=createCommunityAid();const a=s.state.npcs.rajesh;expect(paySalaryThroughAid(aid,1,a,1000)).toBe(950);expect(payBusinessTax(aid,1,'cafe',1000)).toBe(300);const unemployed={...s.state.npcs.chetan,job:'Unemployed'};expect(isEligibleForSupport(unemployed)).toBe(true);payUnemployedSupport(aid,1,unemployed);await reviewWithAi(aid,2,100000,async()=>null);const app=communityAidAppData(aid);expect(app.salaryTax).toBe(50);expect(app.businessTax).toBe(300);expect(DEALERSHIP_CARS.length).toBe(5)})});
