import {describe,it,expect} from 'vitest';
import {civicStaffIds,monthlyElectricityDue,rechargeActive,buyRecharge,civicPayroll} from '../shared/civic-state';
import {TOWN_WORKER_JOBS} from '../shared/town-services';
import {building} from '../shared/world';
describe('civic state',()=>{it('staff only civic, workplaces real',()=>{expect(civicStaffIds([{id:'civic_mayor'},{id:'rahul'}])).toEqual(['civic_mayor']);for(const j of TOWN_WORKER_JOBS)expect(building(j.workplace),j.workplace).toBeTruthy();});it('electricity monthly recharge gate',()=>{expect(monthlyElectricityDue(30)).toBe(true);expect(monthlyElectricityDue(7)).toBe(false);expect(rechargeActive(40,30)).toBe(true);expect(buyRecharge(500,149,28,10)).toEqual({ok:true,cash:351,rechargeUntil:38});});it('payroll tax',()=>{expect(civicPayroll(2200)).toEqual({gross:2200,tax:110,net:2090});});});
