import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountHydration(page: Page, cafe = false) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async inCafe => {
    const load = new Function('path','return import(path)');
    const [{GameUI},{Simulation},restaurant] = await Promise.all([load('/client/ui.ts'),load('/shared/sim.ts'),load('/shared/restaurant.ts')]);
    const sim = new Simulation(); sim.addPlayer('water-ui','Thirsty visitor','female');
    sim.state.minutes = 500; sim.state.eventsEnabled = false;
    for (const npc of Object.values(sim.state.npcs) as any[]) npc.lastMeal = 999;
    const player = sim.state.players['water-ui'];
    Object.assign(player,{zone:inCafe ? 'cafe' : 'playerhome',x:12,y:16,cash:1000,inventory:{water:2,nimbupani:1,lassi:1,coffee:1,poha:1}});
    Object.assign(player.needs,{water:10,hunger:20,energy:30});
    if(inCafe)Object.assign(player,restaurant.restaurantSeatPoint(sim.state.furniture.cafe.find((p:any)=>p.kind==='chair')));
    const listeners:Function[]=[];let ui:any;
    const control:any={sim,player,restaurant,commands:[],emit:()=>{listeners.forEach(fn=>fn({state:sim.state,playerId:player.id}));ui?.renderPhone(true);}};
    const api={getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},send:(command:any)=>{control.commands.push(command);control.result=sim.command(player.id,command);control.emit();}};
    ui=new GameUI(api);(window as any).__HYDRATION_TEST__=control;
  },cafe);
}

test('water has its own HUD need and carried drinks restore it through the bag',async({page})=>{
  await mountHydration(page);
  await expect(page.locator('[data-need="water"]')).toHaveAttribute('title','Water');
  await expect(page.locator('[data-need="water"] small')).toHaveText('10');
  await page.keyboard.press('i');
  await expect(page.locator('[data-inventory-item="water"]')).toContainText('Water +55');
  await expect(page.locator('[data-inventory-item="lassi"]')).toContainText('Water +30');
  await page.getByRole('button',{name:'Drink Water bottle',exact:true}).click();
  expect(await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__;return {water:t.player.needs.water,hunger:t.player.needs.hunger,carried:t.player.inventory.water};})).toEqual({water:65,hunger:20,carried:1});
  await expect(page.locator('[data-need="water"] small')).toHaveText('65');
  await page.getByRole('button',{name:'Drink Coffee',exact:true}).click();
  expect(await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__;return {water:t.player.needs.water,hunger:t.player.needs.hunger};})).toEqual({water:77,hunger:32});
  await expect(page.getByRole('button',{name:'Eat Poha',exact:true})).toBeEnabled();
  await page.screenshot({path:`test-results/hydration-inventory-${test.info().project.name}.png`,animations:'disabled',scale:'css'});
});

test('food delivery quotes grow with route distance and the placed receipt keeps its original fee',async({page})=>{
  await mountHydration(page,true);
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Food',exact:true}).click();
  const quote=page.getByRole('status',{name:'Delivery quote'});
  await expect(quote).toHaveAttribute('data-delivery-fee','10');
  await expect(page.locator('[data-food-item="water"]')).toContainText('₹12 + ₹10 delivery = ₹22');
  await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__;Object.assign(t.player,{zone:'town',x:100,y:75});t.emit();});
  const distant=await quote.evaluate(el=>({fee:Number((el as HTMLElement).dataset.deliveryFee),distance:Number((el as HTMLElement).dataset.deliveryDistance)}));
  expect(distant.fee).toBeGreaterThan(10);expect(distant.distance).toBeGreaterThan(10);
  await page.locator('[data-food-item="water"]').getByRole('button',{name:'Add Water bottle',exact:true}).click();
  await page.locator('[data-food-item="lassi"]').getByRole('button',{name:'Add Sweet lassi',exact:true}).click();
  const basketTotal=62+distant.fee;
  await expect(page.getByRole('region',{name:'Current food order'})).toContainText(`₹${basketTotal} including delivery`);
  await page.getByRole('button',{name:`Place order · ₹${basketTotal}`,exact:true}).click();
  const charged=await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__,order=t.sim.state.foodOrders[0];return {cash:t.player.cash,inventory:t.player.inventory.water,water:t.player.needs.water,fee:order.deliveryFee,distance:order.deliveryDistance,total:order.total,items:order.items};});
  expect(charged).toEqual({cash:1000-12-50-distant.fee,inventory:2,water:10,fee:distant.fee,distance:distant.distance,total:12+50+distant.fee,items:[{item:'water',quantity:1},{item:'lassi',quantity:1}]});
  await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__;Object.assign(t.player,{zone:'cafe',x:16,y:24});t.emit();});
  await expect(quote).toHaveAttribute('data-delivery-fee','10');
  await expect(page.locator('[data-food-order]')).toContainText(`Delivery ₹${distant.fee}`);
  await expect(page.locator('[data-food-order]')).toContainText('Sweet lassi × 1');
  await expect(page.locator('[data-food-item="water"] button')).toBeDisabled();
  await page.screenshot({path:`test-results/hydration-delivery-${test.info().project.name}.png`,animations:'disabled',scale:'css'});
});

test('the dine-in drinks menu shows water benefits and served drinks use a Drink action',async({page})=>{
  await mountHydration(page,true);
  await page.evaluate(()=>window.dispatchEvent(new Event('restaurant-menu')));
  const menu=page.getByRole('region',{name:'Aangan dine-in menu'});
  await expect(menu.getByRole('heading',{name:'Drinks',exact:true})).toBeVisible();
  await expect(menu.locator('.dining-dish').filter({hasText:'Water bottle'})).toContainText('Water +55');
  await menu.getByRole('button',{name:'Add one Water bottle',exact:true}).click();
  await menu.getByRole('button',{name:'Place dine-in order for Rs 12',exact:true}).click();
  // Service itself is covered in the simulation suite; give the UI a served
  // snapshot, preserving the same inventory portion the server supplies.
  await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__,order=t.sim.state.dineInOrders.find((o:any)=>o.customerId===t.player.id);Object.assign(order,{status:'served',paidAt:t.sim.state.minutes,foodGivenAt:t.sim.state.minutes,servedAt:t.sim.state.minutes});order.stockReserved=false;t.player.inventory.water++;t.emit();});
  await expect(menu.locator('.dining-order-status')).toContainText('Water bottle × 1');
  await expect(menu.locator('.dining-order-status')).toContainText('Choose Eat to enjoy everything you ordered');
  await menu.getByRole('button',{name:'Eat entire order',exact:true}).click();
  expect(await page.evaluate(()=>{const t=(window as any).__HYDRATION_TEST__;return {water:t.player.needs.water,last:t.commands.at(-1)};})).toEqual({water:65,last:{type:'restaurantEat'}});
});
