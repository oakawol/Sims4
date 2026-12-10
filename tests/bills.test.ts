import { describe, expect, it } from 'vitest';
import { ELECTRICITY_BILL_AMOUNT, ELECTRICITY_BILL_PERIOD, payPlayerBill, playerBills, recordPlayerBill, recordWorkplaceFine, settleElectricityBill } from '../shared/bills';
import { Simulation } from '../shared/sim';
import { STREET_PROPS } from '../shared/world';
import { settleRent } from '../shared/housing';

describe('Paisa and the personal Bills app', () => {
  it('withdraws and deposits at the real street ATM and rejects remote transactions', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');
    const p=sim.state.players.p;p.bank=650;p.cash=50;
    // Stand at the real street ATM wherever the town layout puts it;
    // hard-coded coordinates went stale when the bank moved.
    const atm=STREET_PROPS.find(prop=>prop.kind==='atm')!;
    Object.assign(p,{zone:'town',x:atm.x+0.5,y:atm.y+1.5});
    expect(sim.command(p.id,{type:'bank',action:'withdraw',amount:200})).toContain('Withdrew ₹200');
    expect(p).toMatchObject({cash:250,bank:450});
    expect(sim.command(p.id,{type:'bank',action:'deposit',amount:100})).toContain('Deposited ₹100');
    expect(p).toMatchObject({cash:150,bank:550});
    expect(sim.state.ledger.filter(entry=>entry.actor===p.id).map(entry=>entry.reason)).toEqual(['ATM withdrawal','Bank deposit']);
    p.zone='home_office';
    expect(sim.command(p.id,{type:'bank',action:'withdraw',amount:100})).toContain('Visit Nagar Bank');
    expect(p).toMatchObject({cash:150,bank:550});
    expect(sim.command(p.id,{type:'bank',action:'withdraw',amount:0})).toContain('Visit Nagar Bank');
  });

  it('requires an integer amount and rejects withdrawals above the available balance', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');const p=sim.state.players.p;
    p.zone='bank';p.bank=50;
    expect(sim.command(p.id,{type:'bank',action:'withdraw',amount:100})).toContain('Not enough money');
    expect(sim.command(p.id,{type:'bank',action:'withdraw',amount:1.5})).toContain('whole amount');
    expect(p.cash).toBe(2500);expect(p.bank).toBe(50);
  });

  it('pays the upcoming rent from bank once, advances the due date and retains a paid receipt', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');const p=sim.state.players.p;
    p.bank=5000;const landlord=sim.state.npcs[p.rental!.landlordId], landlordStart=landlord.bank;
    const bill=playerBills(sim.state,p).find(item=>item.source==='rent_due')!;
    const due=p.rentDue!;
    expect(sim.command(p.id,{type:'payBill',billId:bill.id,source:'bank'})).toContain('Paid ₹1,800');
    expect(p.bank).toBe(3200);expect(p.rentDue).toBe(due+7*1440);expect(landlord.bank).toBe(landlordStart+1800);
    expect(sim.command(p.id,{type:'payBill',billId:bill.id,source:'bank'})).toContain('Choose one');
    const history=playerBills(sim.state,p).filter(item=>item.status==='paid'&&item.category==='rent');
    expect(history).toHaveLength(1);expect(history[0].paidAmount).toBe(1800);
  });

  it('archives a missed rent as one debt-backed bill and pays it without double-counting debt', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');const p=sim.state.players.p;
    p.cash=0;p.bank=0;sim.state.minutes=p.rentDue!;
    settleRent(sim.state,p,{transaction:(actor,amount,reason)=>{actor.cash+=amount;sim.state.ledger.push({at:sim.state.minutes,actor:actor.id,amount,reason});},say:()=>{}});
    expect(p.debt).toBe(1800);
    let bills=playerBills(sim.state,p).filter(item=>item.status==='unpaid');
    expect(bills.filter(item=>item.category==='rent'&&item.debtBacked)).toHaveLength(1);
    expect(bills.filter(item=>item.source==='rent_due')).toHaveLength(1);
    expect(bills.filter(item=>item.title==='Other outstanding debt')).toHaveLength(0);
    p.cash=1800;
    expect(sim.command(p.id,{type:'payBill',billId:bills.find(item=>item.category==='rent')!.id,source:'cash'})).toContain('Paid ₹1,800');
    expect(p.debt).toBe(0);expect(playerBills(sim.state,p).filter(item=>item.status==='unpaid'&&!item.upcoming)).toHaveLength(0);
    expect(playerBills(sim.state,p).some(item=>item.category==='rent'&&item.status==='paid')).toBe(true);
  });

  it('records and clears only the unpaid company fine, preserving the debt-free amount already deducted', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');const p=sim.state.players.p;
    p.cash=0;p.bank=300;p.debt=160;p.employment={role:'coder',day:0,hiredAt:0,attendanceMinutes:0,scheduledMinutes:0,tasks:0,misses:2,fines:240,extraShift:30,extraWorkdays:0,reviewEligible:true};
    recordWorkplaceFine(sim.state,p,'workplace-fine-one','Workplace absence fine',240,80);
    const unpaid=playerBills(sim.state,p).filter(item=>item.status==='unpaid'&&!item.upcoming);
    expect(unpaid.filter(item=>item.category==='workplace_fine')).toHaveLength(1);
    expect(unpaid.find(item=>item.category==='workplace_fine')).toMatchObject({amount:240,paidAmount:80,outstanding:160,debtBacked:true});
    expect(unpaid.some(item=>item.title==='Other outstanding debt')).toBe(false);
    expect(payPlayerBill(sim.state,p,'workplace-fine-one','bank',(actor,amount,reason)=>{actor.cash+=amount;sim.state.ledger.push({at:sim.state.minutes,actor:actor.id,amount,reason});})).toContain('Paid ₹160');
    expect(p.debt).toBe(0);expect(p.employment.fineDebt).toBe(0);
    expect(playerBills(sim.state,p).find(item=>item.id==='workplace-fine-one')).toMatchObject({paidAmount:240,outstanding:0,status:'paid'});
  });

  it('keeps legacy debt payable once as an uncategorized bill', () => {
    const sim=new Simulation();sim.addPlayer('p','Resident','male');const p=sim.state.players.p;
    p.debt=125;p.cash=200;
    const bill=playerBills(sim.state,p).find(item=>item.source==='legacy_debt')!;
    expect(bill.outstanding).toBe(125);
    expect(sim.command(p.id,{type:'payBill',billId:bill.id,source:'cash'})).toContain('Repaid ₹125');
    expect(p.debt).toBe(0);expect(p.cash).toBe(75);
    expect(sim.command(p.id,{type:'payBill',billId:bill.id,source:'cash'})).toContain('Choose one');
  });

  it('restores earlier workplace fines already deducted from an old save without charging again', () => {
    const sim=new Simulation();const p=sim.addPlayer('worker','Worker','male');
    sim.command(p.id,{type:'job',role:'coder'});
    p.employment!.fines=200;p.employment!.fineDebt=0;p.debt=0;
    p.bills=[{id:'workplace-uniform-8',category:'workplace_fine',title:'Work uniform fine',amount:60,
      paidAmount:60,outstanding:0,createdAt:12654.5,paidAt:12654.5,status:'paid',debtBacked:false}];
    sim.state.minutes=13000;
    const restored=new Simulation(structuredClone(sim.state));const worker=restored.state.players[p.id];
    const earlier=playerBills(restored.state,worker).find(bill=>bill.title==='Earlier workplace fines')!;
    expect(earlier).toMatchObject({amount:140,paidAmount:140,outstanding:0,status:'paid',debtBacked:false});
    expect(worker).toMatchObject({cash:p.cash,bank:p.bank,debt:0,workplaceFinesAccounted:200});
    expect(restored.command(p.id,{type:'payBill',billId:earlier.id,source:'cash'})).toContain('Choose one');
    const reloaded=new Simulation(structuredClone(restored.state));
    expect(reloaded.state.players[p.id].bills).toEqual(worker.bills);
    // Worker-scoped: reloading at day 9 legitimately catches up unrelated
    // NPC Community Aid (₹400/day bank credit), which must not be mistaken
    // for re-charging this worker's restored fines.
    expect(reloaded.state.ledger.filter(entry=>entry.actor===p.id))
      .toEqual(sim.state.ledger.filter(entry=>entry.actor===p.id));
  });

  it('restores earlier workplace fines with known unpaid debt and pays only that balance once', () => {
    const sim=new Simulation();const p=sim.addPlayer('worker','Worker','male');
    sim.command(p.id,{type:'job',role:'coder'});
    p.employment!.fines=240;p.employment!.fineDebt=160;p.debt=350;p.bank=300;
    const restored=new Simulation(structuredClone(sim.state));const worker=restored.state.players[p.id];
    const earlier=playerBills(restored.state,worker).find(bill=>bill.title==='Earlier workplace fines')!;
    expect(earlier).toMatchObject({amount:240,paidAmount:80,outstanding:160,status:'unpaid',debtBacked:true});
    expect(worker.debt).toBe(350);
    expect(restored.command(p.id,{type:'payBill',billId:earlier.id,source:'bank'})).toContain('Paid ₹160');
    expect(worker).toMatchObject({bank:140,debt:190,employment:{fineDebt:0}});
    expect(playerBills(restored.state,worker).find(bill=>bill.source==='legacy_debt')?.outstanding).toBe(190);
    expect(restored.command(p.id,{type:'payBill',billId:earlier.id,source:'bank'})).toContain('Choose one');
    expect(new Simulation(structuredClone(restored.state)).state.players[p.id].bills).toEqual(worker.bills);
  });

  it('keeps uncertain earlier workplace fines visible and does not recreate trimmed fine receipts', () => {
    const sim=new Simulation();const p=sim.addPlayer('worker','Worker','male');
    sim.command(p.id,{type:'job',role:'coder'});
    p.employment!.fines=80;delete p.employment!.fineDebt;p.debt=1800;
    const restored=new Simulation(structuredClone(sim.state));const worker=restored.state.players[p.id];
    const earlier=playerBills(restored.state,worker).find(bill=>bill.title==='Earlier workplace fines')!;
    expect(earlier).toMatchObject({amount:80,status:'recorded',outstanding:0,debtBacked:false});
    expect(playerBills(restored.state,worker).find(bill=>bill.source==='legacy_debt')?.outstanding).toBe(1800);
    expect(restored.command(p.id,{type:'payBill',billId:earlier.id,source:'cash'})).toContain('Choose one');
    worker.employment!.fines+=60;
    recordWorkplaceFine(restored.state,worker,'new-fine','Work uniform fine',60,60);
    for(let i=0;i<65;i++)recordPlayerBill(worker,{id:`paid-rent-${i}`,category:'rent',title:'Rent and utilities',
      amount:1800,paidAmount:1800,outstanding:0,createdAt:1000+i,paidAt:1000+i,status:'paid',debtBacked:false});
    expect(worker.bills?.some(bill=>bill.id==='new-fine')).toBe(false);
    const reloaded=new Simulation(structuredClone(restored.state));const saved=reloaded.state.players[p.id];
    expect(saved).toMatchObject({cash:p.cash,bank:p.bank,debt:1800,workplaceFinesAccounted:140});
    expect(saved.bills).toEqual(worker.bills);
  });
});
describe('monthly electricity bill', () => {
  it('issues bijli once per 30 days and lets the player pay it', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    const p = sim.state.players.p; p.cash = 10000;
    p.electricityDue = sim.state.minutes + ELECTRICITY_BILL_PERIOD;
    sim.state.minutes = p.electricityDue - 1; settleElectricityBill(sim.state, p);
    expect(playerBills(sim.state, p).filter(b => b.category === 'electricity' && !b.upcoming)).toHaveLength(0);
    expect(playerBills(sim.state, p).some(b => b.category === 'electricity' && b.upcoming)).toBe(true);
    sim.state.minutes = p.electricityDue; settleElectricityBill(sim.state, p); settleElectricityBill(sim.state, p);
    const due = playerBills(sim.state, p).filter(b => b.category === 'electricity' && !b.upcoming && b.status === 'unpaid');
    expect(due).toHaveLength(1); expect(due[0].amount).toBe(ELECTRICITY_BILL_AMOUNT);
    expect(due[0].title).toContain('Electricity'); const before = p.cash;
    expect(sim.command(p.id, { type: 'payBill', billId: due[0].id, source: 'cash' })).toContain('Paid');
    expect(p.cash).toBe(before - ELECTRICITY_BILL_AMOUNT);
    expect(sim.state.ledger.some(e => e.actor === p.id && e.reason === 'Electricity bill payment')).toBe(true);
    expect(playerBills(sim.state, p).filter(b => b.category === 'electricity' && !b.upcoming && b.status === 'unpaid')).toHaveLength(0);
    sim.state.minutes += ELECTRICITY_BILL_PERIOD; settleElectricityBill(sim.state, p);
    expect(playerBills(sim.state, p).filter(b => b.category === 'electricity' && !b.upcoming && b.status === 'unpaid')).toHaveLength(1);
  });
});
