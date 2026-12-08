import {describe,expect,it} from 'vitest';
import {weatherForDay,townEventForDay,createAnimals,tickAnimals,townNews} from '../shared/town-life';
describe('town life',()=>{it('weather events animals news',()=>{expect(weatherForDay(1).tempC).toBeGreaterThan(0);expect(townEventForDay(3)?.revenueBoost).toBe(1.25);const a=createAnimals();expect(a.length).toBe(12);tickAnimals(a,1);expect(townNews(3,['Mayor review']).length).toBeGreaterThan(1)})});
