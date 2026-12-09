import {describe,it,expect} from 'vitest';
import {createState,migrateResidents} from '../shared/world';
describe('shop stock migration',()=>{
 it('fills missing and NaN stock keys from defaults',()=>{
  const s=createState();s.stock.gunshop.pistol=1;delete s.stock.gunshop.kevlar_vest;s.stock.gunshop.smoke_grenade=Number.NaN;s.stock.pharmacy.medicine=Number.NaN;
  expect(migrateResidents(s)).toBe(true);
  expect(s.stock.gunshop.pistol).toBe(1);expect(s.stock.gunshop.kevlar_vest).toBe(2);expect(s.stock.gunshop.smoke_grenade).toBe(12);expect(s.stock.pharmacy.medicine).toBe(40);
  for(const stock of Object.values(s.stock))for(const value of Object.values(stock))expect(Number.isFinite(value)).toBe(true);
 });
});
