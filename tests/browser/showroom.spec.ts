import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('showroom catalogue gates purchases and registers a real paid vehicle',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const [{GameUI},{Simulation}]=await Promise.all([load('/client/ui.ts'),load('/shared/sim.ts')]);
    const sim=new Simulation(),player=sim.addPlayer('showroom-customer','Showroom guest','female');
    Object.assign(player,{zone:'showroom',x:6,y:14,cash:1000,bank:6000});
    sim.state.eventsEnabled=false;
    const listeners:Function[]=[],t:any={sim,player,commands:[]};
    t.emit=()=>listeners.forEach(fn=>fn({state:sim.state,playerId:player.id}));
    const api={getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',
      onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},
      send:(command:any)=>{t.commands.push(command);t.result=sim.command(player.id,command);t.emit();}};
    new GameUI(api);(window as any).__SHOWROOM_TEST__=t;
    window.addEventListener('waypoint',(event:any)=>t.waypoint=event.detail);
    window.dispatchEvent(new Event('showroom-catalogue'));
  });
  const catalogue=page.getByRole('region',{name:'Car and bike showroom'});
  await expect(catalogue).toBeVisible();
  await expect(catalogue.locator('.showroom-model')).toHaveCount(7);
  await expect(catalogue).toContainText('6,500');
  await expect(catalogue).toContainText('12,500');
  await expect(catalogue).toContainText('28,000');
  await expect(catalogue).toContainText('42,000');
  await expect(page.getByRole('button',{name:'Buy City commuter scooter',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Buy Roadster motorcycle',exact:true})).toBeDisabled();
  await expect(catalogue.locator('[data-model-id="roadster-bike"] .showroom-model-status')).toContainText('5,500 more');
  await page.getByRole('button',{name:'Find the showroom',exact:true}).click();
  await expect(page.locator('#phone-wrap')).toBeHidden();
  expect(await page.evaluate(()=>(window as any).__SHOWROOM_TEST__.waypoint.buildingId)).toBe('showroom');
  await page.evaluate(()=>{
    const t=(window as any).__SHOWROOM_TEST__;t.player.zone='playerhome';t.emit();
    window.dispatchEvent(new Event('showroom-catalogue'));
  });
  await expect(page.getByRole('button',{name:'Buy City commuter scooter',exact:true})).toBeDisabled();
  await expect(catalogue).toContainText('Visit the car and bike showroom');
  await page.evaluate(()=>{
    const t=(window as any).__SHOWROOM_TEST__;Object.assign(t.player,{zone:'showroom',x:12,y:16});t.emit();
    window.dispatchEvent(new Event('showroom-catalogue'));
  });
  await expect(page.getByRole('button',{name:'Buy City commuter scooter',exact:true})).toBeDisabled();
  await expect(catalogue).toContainText('Speak to the showroom sales counter');
  await page.evaluate(()=>{
    const t=(window as any).__SHOWROOM_TEST__;Object.assign(t.player,{x:6,y:14});t.sim.state.speed=0;t.emit();
    window.dispatchEvent(new Event('showroom-catalogue'));
  });
  await expect(page.getByRole('button',{name:'Buy City commuter scooter',exact:true})).toBeDisabled();
  await page.evaluate(()=>{
    const t=(window as any).__SHOWROOM_TEST__;t.sim.state.speed=1;t.emit();
    window.dispatchEvent(new Event('showroom-catalogue'));
  });
  await page.getByRole('button',{name:'Buy City commuter scooter',exact:true}).click();
  await page.evaluate(()=>window.dispatchEvent(new Event('showroom-catalogue')));
  await expect(page.getByRole('button',{name:'Owned City commuter scooter',exact:true})).toBeDisabled();
  const purchased=await page.evaluate(()=>{
    const t=(window as any).__SHOWROOM_TEST__,owned=t.sim.state.vehicles.filter((v:any)=>v.ownerId===t.player.id&&v.modelId==='city-scooter');
    return {cash:t.player.cash,bank:t.player.bank,owned:owned.map((v:any)=>({id:v.id,zone:v.zone,building:v.parking?.buildingId})),purchases:t.commands.filter((c:any)=>c.type==='vehiclePurchase'),result:t.result};
  });
  expect(purchased.cash).toBe(0);expect(purchased.bank).toBe(500);
  expect(purchased.owned).toHaveLength(1);expect(purchased.owned[0]).toMatchObject({zone:'town',building:'showroom'});
  expect(purchased.purchases).toEqual([{type:'vehiclePurchase',modelId:'city-scooter'}]);
  await expect(page.locator(`[data-vehicle-id="${purchased.owned[0].id}"]`)).toContainText('Owned by you');
  const fits=await catalogue.evaluate(node=>node.scrollWidth<=node.clientWidth+1);expect(fits).toBe(true);
  await page.screenshot({path:`test-results/showroom-catalogue-${test.info().project.name}.png`,animations:'disabled',scale:'css'});
  expect(errors).toEqual([]);
});

test('showroom displays real car, motorcycle and scooter sprites and opens its sales catalogue',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/'); await openNewSave(page);await page.getByRole('button',{name:'Start a new life'}).click();
  await page.waitForFunction(()=>{
    const app=(window as any).__INDORE__;return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(()=>{
    const app=(window as any).__INDORE__,api=app.api;
    api.socket.onmessage=()=>{};api.send=()=>{};api.state=structuredClone(api.getState());
    api.state.speed=0;
    Object.assign(api.state.players[api.getPlayerId()],{zone:'showroom',x:6,y:14,vehicle:undefined});
    api.listeners.forEach((listener:Function)=>listener({state:api.state,playerId:api.getPlayerId()}));
  });
  await page.waitForFunction(()=>(window as any).__INDORE__.game.scene.getScene('town').zone==='showroom');
  const displays=await page.evaluate(()=>{
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    const visit=(objects:any[]):any[]=>objects.flatMap(o=>o.list?visit(o.list):o.name?.startsWith('showroom:display-')?[{name:o.name,texture:o.texture.key}]:[]);
    return visit(scene.children.list);
  });
  expect(displays).toHaveLength(7);
  expect(displays.find(d=>d.name==='showroom:display-city-hatchback')?.texture).toContain('vehicle-art-hatchback');
  expect(displays.find(d=>d.name==='showroom:display-family-sedan')?.texture).toContain('vehicle-art-sedan');
  expect(displays.find(d=>d.name==='showroom:display-performance-coupe')?.texture).toContain('vehicle-art-sports');
  expect(displays.find(d=>d.name==='showroom:display-v8-muscle')?.texture).toContain('vehicle-art-muscle');
  expect(displays.find(d=>d.name==='showroom:display-apex-supercar')?.texture).toContain('vehicle-art-supercar');
  expect(displays.find(d=>d.name==='showroom:display-roadster-bike')?.texture).toContain('vehicle-art-motorcycle');
  expect(displays.find(d=>d.name==='showroom:display-city-scooter')?.texture).toContain('vehicle-art-scooter');
  await page.screenshot({path:`test-results/showroom-interior-${test.info().project.name}.png`,animations:'disabled',scale:'css'});
  await page.keyboard.press('e');
  await expect(page.getByRole('region',{name:'Car and bike showroom'})).toBeVisible();
  expect(errors).toEqual([]);
});
