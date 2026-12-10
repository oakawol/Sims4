import {describe,it,expect} from 'vitest';
import {createState,migrateResidents} from '../shared/world';
describe('shop stock migration',()=>{
 it('migrates missing and NaN stock keys to 0 without resurrecting sold-out stock',()=>{
  // b9cd1c5: a missing/NaN key in an existing shop must become 0, not the
  // default quantity, or every reload would refill sold-out items for free.
  // Only a wholly missing shop stock record (new building) gets defaults.
  const s=createState();s.stock.gunshop.pistol=1;delete s.stock.gunshop.kevlar_vest;s.stock.gunshop.smoke_grenade=Number.NaN;s.stock.pharmacy.medicine=Number.NaN;delete s.stock.cafe;
  expect(migrateResidents(s)).toBe(true);
  expect(s.stock.gunshop.pistol).toBe(1);expect(s.stock.gunshop.kevlar_vest).toBe(0);expect(s.stock.gunshop.smoke_grenade).toBe(0);expect(s.stock.pharmacy.medicine).toBe(0);
  expect(s.stock.cafe.chai).toBe(150);expect(s.stock.cafe.water).toBe(150);
  for(const stock of Object.values(s.stock))for(const value of Object.values(stock))expect(Number.isFinite(value)).toBe(true);
 });
});
