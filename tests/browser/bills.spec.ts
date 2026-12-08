import { expect, test } from '@playwright/test';
import { openNewSave } from './startup';

test('Bills restores old work fines as receipts and pays only an outstanding fine', async ({ page }) => {
  const errors: string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');await openNewSave(page);
  await page.evaluate(async () => {
    const load=new Function('path','return import(path)');
    const [{GameUI},{Simulation},{recordWorkplaceFine}]=await Promise.all([
      load('/client/ui.ts'),load('/shared/sim.ts'),load('/shared/bills.ts'),
    ]);
    const old=new Simulation();const resident=old.addPlayer('bills-ui','Worker','male');
    old.command(resident.id,{type:'job',role:'coder'});
    resident.employment.fines=200;resident.debt=0;
    resident.bills=[{id:'recent-fine',category:'workplace_fine',title:'Work uniform fine',amount:60,
      paidAmount:60,outstanding:0,createdAt:500,paidAt:500,status:'paid',debtBacked:false}];
    const sim=new Simulation(structuredClone(old.state)),player=sim.state.players[resident.id];
    sim.state.speed=1;player.bank=300;player.debt=80;player.employment.fines+=80;
    recordWorkplaceFine(sim.state,player,'unpaid-fine','Workplace absence fine',80,0);
    const listeners: Function[]=[];let ui: any;
    const control: any={sim,player,commands:[],emit:()=>{
      listeners.forEach(fn=>fn({state:sim.state,playerId:player.id}));ui?.renderPhone(true);
    }};
    const api={getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',
      onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},
      send:(command:any)=>{control.commands.push(command);sim.command(player.id,command);control.emit();},
    };
    ui=new GameUI(api);(window as any).__BILLS_TEST__=control;
  });
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Bills',exact:true}).click();
  const earlier=page.locator('[data-bill-id="workplace-earlier-bills-ui-60"]');
  await expect(earlier).toContainText('Earlier workplace fines');
  await expect(earlier).toContainText('₹140 paid');
  await expect(earlier.getByRole('button')).toHaveCount(0);
  const unpaid=page.locator('article[data-bill-id="unpaid-fine"]');
  await expect(unpaid).toContainText('₹80 outstanding');
  await unpaid.getByRole('button',{name:'Pay with bank · ₹80',exact:true}).click();
  await expect(unpaid).toContainText('₹80 paid');
  await expect(unpaid.getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(()=>{
    const t=(window as any).__BILLS_TEST__;
    return {bank:t.player.bank,debt:t.player.debt,commands:t.commands};
  })).toEqual({bank:220,debt:0,commands:[{type:'payBill',billId:'unpaid-fine',source:'bank'}]});
  expect(errors).toEqual([]);
});
