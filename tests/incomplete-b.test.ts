import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { SHOP_LOCATIONS } from '../shared/restaurant';
import { SHOP_ITEMS, building } from '../shared/world';
import { restaurantOwnerPayout, RESTAURANT_TILL_RESERVE } from '../shared/vehicle-economy';
import { settleTaxiFare, type TaxiRide } from '../shared/taxis';
import { enforceElectricity, payPlayerBill, settleElectricityBill, ELECTRICITY_BILL_AMOUNT } from '../shared/bills';

describe('restaurant owner daily payout', () => {
  it('pays half of after-tax revenue from the till once per day', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Owner', 'female');
    const p = sim.state.players.p;
    sim.state.businesses = { cafe: { ownerId: 'p', purchasedAt: 0, price: 90000 } };
    sim.state.stock.cafe.cash = 10000;
    const bank = p.bank;
    // Revenue 4000, tax 1200 (30%) -> owner share = 1400.
    expect(restaurantOwnerPayout(sim.state, 3, 4000, 1200)).toBe(1400);
    expect(p.bank).toBe(bank + 1400);
    expect(sim.state.stock.cafe.cash).toBe(8600);
    expect(sim.state.ledger.some(l => l.actor === 'p' && l.amount === 1400 && /owner payout/.test(l.reason))).toBe(true);
    // Same revenue day never pays twice.
    expect(restaurantOwnerPayout(sim.state, 3, 4000, 1200)).toBe(0);
    expect(p.bank).toBe(bank + 1400);
  });

  it('caps payout at the till above its working reserve', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Owner', 'male');
    sim.state.businesses = { cafe: { ownerId: 'p', purchasedAt: 0, price: 90000 } };
    sim.state.stock.cafe.cash = RESTAURANT_TILL_RESERVE + 100;
    expect(restaurantOwnerPayout(sim.state, 1, 100000, 30000)).toBe(100);
    expect(sim.state.stock.cafe.cash).toBe(RESTAURANT_TILL_RESERVE);
  });

  it('settles through the daily economy tick with business tax', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Owner', 'female');
    const p = sim.state.players.p;
    sim.state.businesses = { cafe: { ownerId: 'p', purchasedAt: 0, price: 90000 } };
    sim.state.stock.cafe.cash = 20000;
    sim.state.businessRevenue = { '0:cafe': 4000 };
    sim.state.minutes = 1440 + 600; // day 1: yesterday settles
    const bank = p.bank;
    sim.tick(1);
    // Business tax at the current Mayor rate, owner gets half the rest.
    const tax = Math.round(4000 * sim.state.communityAid.businessTaxRate);
    expect(p.bank).toBe(bank + Math.floor((4000 - tax) / 2));
    expect(sim.state.businessRevenue['0:cafe']).toBeUndefined();
  });
});

describe('taxi fare settlement', () => {
  it('splits a completed fare 70% driver / 30% company till', () => {
    const sim = new Simulation();
    const driver = sim.state.npcs.taxi_day1;
    const bank = driver.bank, till = sim.state.stock.garage.cash || 0;
    const ride = { id: 'r1', driverId: driver.id } as TaxiRide;
    const { driverShare, companyShare } = settleTaxiFare(sim.state, 100, ride);
    expect(driverShare).toBe(70); expect(companyShare).toBe(30);
    expect(driver.bank).toBe(bank + 67); // 70 gross, BJP 4% salary tax = 3 to Community Aid
    expect(sim.state.stock.garage.cash).toBe(till + 30);
    expect(sim.state.ledger.some(l => l.actor === driver.id && /Taxi fare earnings/.test(l.reason))).toBe(true);
    // Every rupee is accounted: driver 70 + company till 30 = full fare,
    // with a ledger entry for both shares.
    const company = sim.state.ledger.find(l => l.actor === 'garage' && /Taxi fare company share/.test(l.reason));
    expect(company?.amount).toBe(30);
    expect(driverShare + companyShare).toBe(100);
  });
});

describe('electricity late fee and power cut', () => {
  it('adds one late fee, cuts power after grace, restores on payment', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    const p = sim.state.players.p; p.cash = 10000;
    // Issue the monthly bill.
    sim.state.minutes = p.electricityDue!;
    expect(settleElectricityBill(sim.state, p)).toBe(1);
    const bill = p.bills!.find(b => b.category === 'electricity')!;
    expect(bill.outstanding).toBe(ELECTRICITY_BILL_AMOUNT);
    // Before pay-by date: nothing happens.
    expect(enforceElectricity(sim.state, p)).toEqual({ lateFees: 0, powerCut: false, restored: false });
    // Past pay-by date: one late fee, no cut yet.
    sim.state.minutes = bill.dueAt! + 60;
    const first = enforceElectricity(sim.state, p);
    expect(first.lateFees).toBe(Math.max(50, Math.round(ELECTRICITY_BILL_AMOUNT * .1)));
    expect(first.powerCut).toBe(false); expect(p.powerCut).toBeFalsy();
    expect(bill.outstanding).toBe(ELECTRICITY_BILL_AMOUNT + first.lateFees);
    // Idempotent: no second fee.
    expect(enforceElectricity(sim.state, p).lateFees).toBe(0);
    // After 3-day grace: power cut.
    sim.state.minutes = bill.dueAt! + 3 * 1440;
    expect(enforceElectricity(sim.state, p).powerCut).toBe(true);
    expect(p.powerCut).toBe(true);
    // Paying restores power.
    const reply = payPlayerBill(sim.state, p, bill.id, 'cash',
      (actor, amount, reason) => { actor.cash += amount; sim.state.ledger.push({ at: sim.state.minutes, actor: actor.id, amount, reason }); });
    expect(reply).toContain('power restored');
    expect(p.powerCut).toBe(false);
    expect(bill.status).toBe('paid');
  });
});

describe('Joshi Jewellery stock', () => {
  it('sells jewellery and craft, no food, with jeweller on shift', () => {
    expect(SHOP_LOCATIONS.poha).toEqual(['cafe']);
    expect(SHOP_LOCATIONS.wedding_ring).toEqual(['poha']);
    expect(SHOP_LOCATIONS.necklace).toEqual(['poha']);
    expect(SHOP_LOCATIONS.craft).toEqual(['poha']);
    expect(SHOP_ITEMS.craft.price).toBeGreaterThan(0);

    const sim = new Simulation(); sim.addPlayer('p', 'Buyer', 'female');
    const p = sim.state.players.p; p.cash = 20000;
    const vendor = sim.state.npcs.kushal;
    expect(vendor.job).toBe('Jeweller'); expect(vendor.workplace).toBe('poha');
    // Stand both at the Joshi counter during the vendor shift.
    const counter = sim.state.furniture.poha.find(prop => prop.kind === 'counter')!;
    Object.assign(vendor, { zone: 'poha', x: counter.x + 2, y: counter.y - 1 });
    Object.assign(p, { zone: 'poha', x: counter.x + 2, y: counter.y + 2 });
    sim.state.minutes = 600; // 10:00, inside 08:00-20:00 shift
    for (const item of ['wedding_ring', 'gold_ring', 'earrings', 'craft']) {
      const before = p.inventory[item] || 0, stock = sim.state.stock.poha[item];
      expect(stock, item).toBeGreaterThan(0);
      const reply = sim.command(p.id, { type: 'buy', item, quantity: 1 });
      expect(reply, item).toContain('Bought 1');
      expect(p.inventory[item]).toBe(before + 1);
      expect(sim.state.stock.poha[item]).toBe(stock - 1);
    }
    expect(building('poha')?.name).toBe('Joshi Jewellery & Craft Market');
  });
});
