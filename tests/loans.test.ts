import {describe,expect,it} from 'vitest';
import {Simulation} from '../shared/sim';
import {creditBand,creditScore,loanLimit,loanQuote,loanTick} from '../shared/loans';
const hooks=(sim:Simulation)=>({transaction:(a:any,amt:number,r:string)=>{(sim as any).transaction(a,amt,r)},say:()=>{}});
describe('bank loan and EMI',()=>{
 it('quotes flat daily interest',()=>{expect(loanQuote(10000,14)).toEqual({interest:280,total:10280,emi:735});});
 it('needs salary, applies from the phone anywhere, then credits bank and debits bank cash',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');
  expect(p.zone).not.toBe('bank');
  expect(sim.command('p1',{type:'loanTake',amount:5000,termDays:14})).toContain('regular salary');
  p.salary=1000;sim.state.stock.bank.loanFund=200000;const bankCash=sim.state.stock.bank.loanFund,before=p.bank;
  expect(sim.command('p1',{type:'loanTake',amount:5000,termDays:14})).toContain('Loan approved');
  expect(p.bank).toBe(before+5000);expect(sim.state.stock.bank.loanFund).toBe(bankCash-5000);
  expect(p.loan?.emi).toBe(loanQuote(5000,14).emi);
  expect(sim.command('p1',{type:'loanTake',amount:1000,termDays:7})).toContain('already have a loan');
 });
 it('EMI auto-debits daily and a miss adds late fee to debt',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='bank';p.salary=1000;
  sim.command('p1',{type:'loanTake',amount:1400,termDays:7});
  const emi=p.loan!.emi,balance=p.loan!.balance;
  sim.state.minutes+=1440;loanTick(sim.state,hooks(sim));
  expect(p.loan!.balance).toBe(balance-emi);expect(p.loan!.paidCount).toBe(1);
  p.bank=0;p.cash=0;sim.state.minutes+=1440;loanTick(sim.state,hooks(sim));
  expect(p.loan!.missedCount).toBe(1);expect(p.debt).toBeGreaterThan(0);
 });
 it('credit score drives limit and interest, EMI paid raises and missed lowers',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='bank';p.salary=1000;
  expect(creditScore(p)).toBe(650);expect(creditBand(650)).toBe('Good');expect(loanLimit(p)).toBe(20000);
  p.creditScore=800;expect(loanLimit(p)).toBe(30000);expect(loanQuote(10000,14,800).interest).toBeLessThan(loanQuote(10000,14,650).interest);
  p.creditScore=400;expect(loanLimit(p)).toBe(10000);expect(loanQuote(10000,14,400).interest).toBeGreaterThan(loanQuote(10000,14,650).interest);
  expect(sim.command('p1',{type:'loanTake',amount:1000,termDays:7})).toContain('credit score is 400');
  p.creditScore=650;sim.command('p1',{type:'loanTake',amount:1400,termDays:7});
  sim.state.minutes+=1440;loanTick(sim.state,hooks(sim));expect(p.creditScore).toBe(655);
  p.bank=0;p.cash=0;sim.state.minutes+=1440;loanTick(sim.state,hooks(sim));expect(p.creditScore).toBe(630);
 });
 it('prepay clears the loan',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');p.zone='bank';p.salary=1000;
  sim.command('p1',{type:'loanTake',amount:1000,termDays:7});
  expect(sim.command('p1',{type:'loanPrepay',amount:99999})).toContain('fully cleared');
  expect(p.loan).toBeUndefined();
 });
 it('regression: limit ₹11,700 (salary ₹585, score 650) approves ₹11,500 for 7 days from the phone',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');
  p.salary=585;p.debt=0;p.creditScore=650;sim.state.stock.bank.loanFund=200000;
  expect(p.zone).not.toBe('bank');expect(loanLimit(p)).toBe(11700);expect(p.loan).toBeUndefined();
  const before=p.bank;
  const result=sim.command('p1',{type:'loanTake',amount:11500,termDays:7});
  expect(result).toContain('Loan approved');expect(result).toContain('EMI ₹1666/day');
  expect(p.bank).toBe(before+11500);
  expect(p.loan).toMatchObject({principal:11500,balance:11661,emi:1666,termDays:7,paidCount:0,missedCount:0});
  expect(sim.state.stock.bank.loanFund).toBe(200000-11500);
 });
 it('over-limit and too-small amounts are rejected with the exact limit, no money moves',()=>{
  const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');
  p.salary=585;p.debt=0;p.creditScore=650;sim.state.stock.bank.loanFund=200000;const before=p.bank;
  expect(sim.command('p1',{type:'loanTake',amount:11701,termDays:7})).toContain('over your ₹11700 loan limit');
  expect(sim.command('p1',{type:'loanTake',amount:0,termDays:7})).toContain('between ₹500 and your ₹11700 limit');
  expect(sim.command('p1',{type:'loanTake',amount:499,termDays:7})).toContain('between ₹500 and your ₹11700 limit');
  expect(p.bank).toBe(before);expect(p.loan).toBeUndefined();
  // exactly at the shown limit must succeed: shown limit == server limit
  expect(sim.command('p1',{type:'loanTake',amount:11700,termDays:7})).toContain('Loan approved');
 });
});
