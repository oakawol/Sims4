import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountPrivateTown(page: Page) {
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, underworld] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/underworld.ts'),
    ]);
    const sim = new Simulation(); sim.addPlayer('night-ui', 'Night visitor', 'female');
    sim.state.minutes = 1320; sim.state.eventsEnabled = false;
    for (const resident of Object.values(sim.state.npcs) as any[]) resident.lastMeal = 999;
    const player = sim.state.players['night-ui'];
    Object.assign(player, { zone:'town', x:25, y:28, cash:1000, inventory:{poha:2,medicine:1,petfood:2,lockpick:1,stolen_watch:2} });
    Object.assign(player.needs, {hunger:20,energy:80,health:50});
    Object.assign(sim.state.animals[0], {zone:player.zone,x:player.x+1,y:player.y,owner:player.id,hunger:20});
    const listeners: Function[] = [];
    let ui: any;
    const control: any = {sim,player,underworld,commands:[],result:'',emit:()=>{
      listeners.forEach(fn => fn({state:sim.state,playerId:player.id}));
      ui?.renderPhone(true);
    }};
    const api = {getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',
      onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},
      send:(command:any)=>{control.commands.push(command);control.result=sim.command(player.id,command);control.emit();}};
    ui = new GameUI(api); (window as any).__UNDERWORLD_UI__ = control;
  });
}

test('I opens the bag and food, medicine and pet food are usable directly without stealing text focus', async ({page}) => {
  await mountPrivateTown(page);
  await page.keyboard.press('i');
  await expect(page.locator('#phone-wrap')).toBeVisible();
  await expect(page.locator('#phone-app-title')).toHaveText('Inventory');
  await page.keyboard.press('i');
  await expect(page.locator('#phone-wrap')).toBeHidden();
  await page.getByRole('button',{name:'Open inventory bag',exact:true}).click();
  await page.getByRole('button',{name:'Eat Poha',exact:true}).click();
  await expect(page.locator('[data-inventory-item="poha"]')).toContainText('1 carried');
  await page.getByRole('button',{name:'Feed Moti from inventory',exact:true}).click();
  await expect(page.locator('[data-inventory-item="petfood"]')).toContainText('1 carried');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_UI__.sim.state.animals[0].hunger)).toBe(100);
  await page.getByRole('button',{name:'Use Medicine',exact:true}).click();
  await expect(page.locator('[data-inventory-item="medicine"]')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_UI__.player.needs.health)).toBeGreaterThan(50);
  await expect(page.getByRole('button',{name:'Sell Second-hand watch',exact:true})).toBeDisabled();
  await page.evaluate(() => {
    const input = document.createElement('input'); input.id='private-typing-check'; input.setAttribute('aria-label','Keyboard focus check');
    document.getElementById('phone-content')!.prepend(input);
  });
  const composer=page.getByRole('textbox',{name:'Keyboard focus check'});
  await composer.pressSequentially('i am still typing');
  await expect(composer).toHaveValue('i am still typing');
  await expect(page.locator('#phone-app-title')).toHaveText('Inventory');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_UI__.commands)).toEqual([
    {type:'eat',item:'poha'},{type:'pet',animalId:'moti'},{type:'useItem',item:'medicine'},
  ]);
});

test('underworld orders await a visiting courier and stolen goods sell only at the secret counter', async ({page}) => {
  await mountPrivateTown(page);
  const residentIds=await page.evaluate(()=>Object.keys((window as any).__UNDERWORLD_UI__.sim.state.npcs).sort());
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;t.player.inventory.lockpick=0;t.emit();});
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Underworld',exact:true}).click();
  await expect(page.locator('[data-underworld-item]')).toHaveCount(2);
  await expect(page.locator('#phone-content')).toContainText('Night locks · 22:00–06:00');
  await page.getByRole('button',{name:'Order Lockpick set',exact:true}).click();
  await expect(page.locator('[data-underworld-delivery]')).toContainText('Courier on the way');
  await expect(page.getByRole('button',{name:'Order Worn crowbar',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;return {cash:t.player.cash,tools:t.player.inventory.lockpick,npcs:Object.keys(t.sim.state.npcs).sort()};})).toEqual({cash:925,tools:0,npcs:residentIds});
  const sell = page.getByRole('button',{name:'Sell Second-hand watch to fence',exact:true});
  await expect(sell).toBeDisabled();
  await expect(page.getByRole('button',{name:'Enter secret gate',exact:true})).toBeDisabled();
  // A normal visit to the clothing shop does not unlock its secret trade.
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;Object.assign(t.player,{zone:'tailor',...t.underworld.FENCE_POINT,underworldAccess:false});t.emit();});
  await expect(sell).toBeDisabled();
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;Object.assign(t.player,{zone:'town',...t.underworld.SECRET_ENTRANCE});t.emit();});
  await page.getByRole('button',{name:'Enter secret gate',exact:true}).click();
  await expect(sell).toBeEnabled();
  await sell.click();
  await expect(page.locator('[data-fence-item="stolen_watch"]')).toContainText('1 carried');
  expect(await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;return {cash:t.player.cash,zone:t.player.zone,secret:t.player.underworldAccess};})).toEqual({cash:980,zone:'tailor',secret:true});
  await page.screenshot({path:`test-results/underworld-shop-${test.info().project.name}.png`,animations:'disabled',scale:'css'});
  await page.getByRole('button',{name:'Mark secret side gate',exact:true}).click();
  expect(await page.evaluate(() => (window as any).__UNDERWORLD_UI__.commands.filter((c:any)=>c.type==='underworldOrder'))).toEqual([{type:'underworldOrder',item:'lockpick',quantity:1}]);
});

test('the carried lockpick acts at a real night lock and the map marks the secret side gate', async ({page}) => {
  await mountPrivateTown(page);
  await page.evaluate(async()=>{
    const t=(window as any).__UNDERWORLD_UI__,load=new Function('path','return import(path)'),{building}=await load('/shared/world.ts');
    Object.assign(t.player,{zone:'town',...building('office').door});t.emit();
  });
  await page.keyboard.press('i');
  await expect(page.getByRole('button',{name:'Use Lockpick set',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Use Lockpick set',exact:true}).click();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  expect(await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;return t.sim.state.underworld.attempts[t.player.id]?.buildingId;})).toBe('office');
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Back to phone home',exact:true}).click();
  await page.getByRole('button',{name:'Underworld',exact:true}).click();
  await expect(page.getByRole('progressbar',{name:'Break-in progress'})).toBeVisible();
  await page.getByRole('button',{name:'Cancel attempt',exact:true}).click();
  expect(await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_UI__;return t.sim.state.underworld.attempts[t.player.id];})).toBeUndefined();
  await page.getByRole('button',{name:'Back to phone home',exact:true}).click();
  await page.getByRole('button',{name:'Indore Maps',exact:true}).click();
  await expect(page.locator('[data-map-underworld]')).toHaveText('💀');
});

test('the Police app keeps a saved history when wanted stars have cleared', async ({page}) => {
  await mountPrivateTown(page);
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Police',exact:true}).click();
  await expect(page.locator('#phone-content')).toContainText('No prior cases on file.');
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_UI__;
    t.player.wanted=0;
    t.player.crimeMemory=[{id:'case-saved',kind:'burglary at Gupta Kirana',at:t.sim.state.minutes-42,identified:true,witnessIds:['manav']}];
    t.emit();
  });
  await expect(page.locator('.police-status h2')).toHaveText('Record on file');
  await expect(page.locator('#phone-content')).toContainText('burglary at Gupta Kirana');
  await expect(page.locator('#phone-content')).toContainText('Witnessed by Manav Rathore.');
  await expect(page.locator('#phone-content')).toContainText('IDENTIFIED');
});
