import {describe,it,expect} from 'vitest';
import {ambulanceWatchdog,floorNeeds} from '../shared/ambulance-watchdog';
describe('ambulance watchdog',()=>{it('replan 10 release 20',()=>{expect(ambulanceWatchdog(undefined,0)).toBe('start');expect(ambulanceWatchdog(0,10)).toBe('replan');expect(ambulanceWatchdog(0,20)).toBe('release');});it('needs floor',()=>{expect(floorNeeds({hunger:0,energy:50})).toEqual({hunger:20,energy:50});});});
