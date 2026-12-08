import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('player sits in Aangan, chooses from the dine-in menu and receives a real table meal',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  // Keep concurrent source edits from reloading this session; the game uses /ws.
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const [{GameUI},{Simulation},{restaurantSeatPoint}]=await Promise.all([load('/client/ui.ts'),load('/shared/sim.ts'),load('/shared/restaurant.ts')]);
    const sim=new Simulation();sim.addPlayer('dining-ui','Restaurant guest','female');
    sim.state.minutes=500;sim.state.eventsEnabled=false;
    for(const n of Object.values(sim.state.npcs) as any[])n.lastMeal=999;
    const player=sim.state.players['dining-ui'],listeners:Function[]=[];
    const chair=sim.state.furniture.cafe.find((p:any)=>p.kind==='chair');
    Object.assign(player,{zone:'cafe',...restaurantSeatPoint(chair),inventory:{},cash:500});
    player.needs.hunger=20;player.needs.water=20;
    const t:any={sim,player};
    t.emit=()=>listeners.forEach(fn=>fn({state:sim.state,playerId:player.id}));
    const api={getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',
      onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},
      send:(command:any)=>{t.result=sim.command(player.id,command);t.emit();}};
    new GameUI(api);(window as any).__PLAYER_DINING_TEST__=t;
  });
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Food',exact:true}).click();
  await page.getByRole('button',{name:'Sit and open dine-in menu',exact:true}).click();
  const menu=page.getByRole('region',{name:'Aangan dine-in menu'});
  // Section landmarks need an explicit label and are announced as regions.
  await expect(page.locator('#restaurant-menu')).toBeVisible();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  for(const name of ['Indian','South Indian','Chinese','Italian','Drinks'])await expect(page.locator('#restaurant-menu').getByRole('heading',{name,exact:true})).toBeVisible();
  await expect(page.locator('#restaurant-menu [data-dining-action=add]')).toHaveCount(18);
  await expect(page.locator('#restaurant-menu [data-dining-action=remove]')).toHaveCount(18);
  const dishes = page.locator('#restaurant-menu .dining-dish img.product-sprite');
  await expect(dishes).toHaveCount(18);
  await expect.poll(() => dishes.evaluateAll(images => images.map(image => {
    const img = image as HTMLImageElement;
    return {item:img.dataset.artItem,complete:img.complete,width:img.naturalWidth,height:img.naturalHeight};
  }).filter(img => !img.complete || img.width !== 64 || img.height !== 64)), {timeout:15000}).toEqual([]);
  expect(await dishes.evaluateAll(images => new Set(images.map(image => (image as HTMLImageElement).currentSrc)).size)).toBe(18);
  expect(await page.locator('#restaurant-menu [data-art-item="water"]').getAttribute('src')).toContain('/food/water.svg');
  expect(await page.locator('#restaurant-menu [data-art-item="water"]').getAttribute('src')).not.toContain('noodles');
  expect(await dishes.evaluateAll(images => images.every(image => image.getBoundingClientRect().width >= 40))).toBe(true);
  await page.locator('#restaurant-menu').screenshot({path:'artifacts/dine-in-menu-images-'+test.info().project.name+'.png',animations:'disabled'});

  expect(await page.evaluate(()=>{const t=(window as any).__PLAYER_DINING_TEST__;return t.sim.state.dineInOrders.find((o:any)=>o.customerId===t.player.id).status;})).toBe('choosing');
  const pizza=page.getByRole('button',{name:'Add one Margherita pizza',exact:true});
  await pizza.focus();
  const scrollBefore=await page.locator('.dining-menu-content').evaluate(element=>element.scrollTop);
  await page.evaluate(()=>{const t=(window as any).__PLAYER_DINING_TEST__;t.sim.state.stock.cafe.chai--;t.emit();});
  await expect(pizza).toBeFocused();
  expect(await page.locator('.dining-menu-content').evaluate(element=>element.scrollTop)).toBe(scrollBefore);
  await page.locator('#restaurant-menu').getByRole('button',{name:'Add one Masala dosa',exact:true}).click();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Add one Water bottle',exact:true}).click();
  await expect(page.locator('.dining-cart-status')).toContainText('2/5 portions');
  await page.locator('#restaurant-menu').getByRole('button',{name:'Add one Masala dosa',exact:true}).click();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Add one Water bottle',exact:true}).click();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Add one Masala dosa',exact:true}).click();
  await expect(page.locator('.dining-cart-status')).toContainText('5/5 portions');
  await expect(page.locator('.dining-cart-status')).toContainText('Total Rs 189');
  await expect(page.getByRole('button',{name:'Add one Masala dosa',exact:true})).toBeDisabled();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Remove one Masala dosa',exact:true}).click();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Remove one Masala dosa',exact:true}).click();
  await page.locator('#restaurant-menu').getByRole('button',{name:'Remove one Water bottle',exact:true}).click();
  await expect(page.locator('.dining-cart-status')).toContainText('2/5 portions');
  await expect(page.locator('.dining-cart-status')).toContainText('Total Rs 67');
  await expect(page.getByRole('button',{name:'Place dine-in order for Rs 67',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Place dine-in order for Rs 67',exact:true}).click();
  await expect(page.locator('.dining-order-status')).toContainText('Masala dosa × 1');
  await expect(page.locator('.dining-order-status')).toContainText('Water bottle × 1');
  const orderedDishPaths=await page.locator('.dining-order-status [data-art-item]').evaluateAll(images=>images.map(image=>({id:(image as HTMLElement).dataset.artItem,path:image.getAttribute('src')})));
  expect(orderedDishPaths).toContainEqual({id:'dosa',path:'/assets/food/dosa.svg'});
  expect(orderedDishPaths).toContainEqual({id:'water',path:'/assets/food/water.svg'});
  await expect(page.locator('.dining-order-status')).toContainText('due when served');
  expect(await page.evaluate(()=>(window as any).__PLAYER_DINING_TEST__.player.cash)).toBe(500);
  await page.getByRole('button',{name:'Close dine-in menu',exact:true}).click();
  await expect(page.locator('#restaurant-menu')).toBeHidden();
  await page.evaluate(()=>{
    const t=(window as any).__PLAYER_DINING_TEST__;
    for(let i=0;i<150;i++){t.sim.tick(.5);const order=t.sim.state.dineInOrders.find((o:any)=>o.customerId===t.player.id);if(order?.status==='served')break;}
    t.emit();window.dispatchEvent(new Event('restaurant-menu'));
  });
  await expect(page.locator('.dining-order-status')).toContainText('paid');
  await expect(page.locator('.dining-order-status')).toContainText('Choose Eat to enjoy everything you ordered');
  expect(await page.evaluate(()=>(window as any).__PLAYER_DINING_TEST__.player.cash)).toBe(433);
  await page.screenshot({path:'test-results/player-dining-'+test.info().project.name+'.png',animations:'disabled',scale:'css'});
  await page.evaluate(()=>{const t=(window as any).__PLAYER_DINING_TEST__;for(let i=0;i<26;i++)t.sim.tick(1);t.emit();});
  expect(await page.evaluate(()=>(window as any).__PLAYER_DINING_TEST__.player.inventory.dosa)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__PLAYER_DINING_TEST__.player.inventory.water)).toBe(1);
  await page.getByRole('button',{name:'Eat entire order',exact:true}).click();
  const result=await page.evaluate(()=>{const t=(window as any).__PLAYER_DINING_TEST__;return{zone:t.player.zone,cash:t.player.cash,hunger:t.player.needs.hunger,water:t.player.needs.water,dosa:t.player.inventory.dosa,bottle:t.player.inventory.water,order:t.sim.state.dineInOrders.find((o:any)=>o.customerId===t.player.id&&o.status==='completed')?.status};});
  expect(result.zone).toBe('cafe');expect(result.cash).toBe(433);expect(result.hunger).toBeGreaterThan(50);expect(result.water).toBeGreaterThan(20);expect(result.dosa).toBe(0);expect(result.bottle).toBe(0);expect(result.order).toBe('completed');
  expect(errors).toEqual([]);
});
