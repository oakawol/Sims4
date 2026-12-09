import {describe,expect,it} from 'vitest';
import {TOWN_WORKER_JOBS,electricityBill,recharge,venueEvent,prayerTimes,nightAmbience,SUPPORT_PER_DAY} from '../shared/town-services';
describe('town services',()=>it('workers bills venue prayer night',()=>{expect(SUPPORT_PER_DAY).toBe(400);expect(TOWN_WORKER_JOBS.length).toBe(6);expect(electricityBill(2,true)).toBeGreaterThan(electricityBill(1,false));expect(recharge(500,0).ok).toBe(true);expect(venueEvent(4)).toBeTruthy();expect(prayerTimes().namaz.length).toBe(5);expect(nightAmbience(23).whistle).toBe(true)}))

describe('venue event rotation',()=>{it('rotates wedding birthday party festival',()=>{expect(venueEvent(4)).toEqual({kind:'wedding',decoration:'wedding decor',gift:50});expect(venueEvent(8)?.kind).toBe('birthday');expect(venueEvent(12)).toEqual({kind:'party',decoration:'party decor',gift:50});expect(venueEvent(16)?.kind).toBe('festival');expect(venueEvent(20)?.kind).toBe('wedding');expect(venueEvent(5)).toBeNull()})})
