import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function privateNight(page:Page) {
  await page.goto('/'); await openNewSave(page);
  await page.getByLabel('Your name').fill('Night visitor');
  await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>{
    const app=(window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  await page.evaluate(async()=>{
    const app=(window as any).__INDORE__,api=app.api;
    api.socket.onmessage=()=>{};api.state=structuredClone(api.getState());
    const state=api.state,player=state.players[api.getPlayerId()];
    const load=new Function('path','return import(path)');
    const [{building},{nightId}]=await Promise.all([load('/shared/world.ts'),load('/shared/underworld.ts')]);
    state.minutes=1350;state.speed=0;state.eventsEnabled=false;
    state.underworld={opened:{},loot:{},attempts:{},deliveries:[]};
    for(const npc of Object.values(state.npcs) as any[])npc.zone=npc.home;
    Object.assign(player,{zone:'town',...building('grocer').door,inventory:{lockpick:1},activity:'Night visitor'});
    const commands:any[]=[],events:string[]=[];
    api.send=(command:any)=>commands.push(command);
    const emit=()=>api.listeners.forEach((fn:Function)=>fn({state,playerId:player.id}));
    window.addEventListener('open-underworld',()=>events.push('open-underworld'));
    (window as any).__UNDERWORLD_WORLD__={state,player,commands,events,emit,night:nightId(state.minutes)};
    emit();document.querySelector('#world-notices')?.replaceChildren();
  });
}

test('night doors, progress, loot and hidden gate expose the correct physical actions',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await privateNight(page);
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().breakInBuilding)).toBe('grocer');
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').doorLocks.get('grocer')?.visible)).toBe(true);
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.find((c:any)=>c.type==='breakIn'))).toMatchObject({type:'breakIn',buildingId:'grocer',tool:'lockpick'});
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__;
    t.state.underworld.attempts[t.player.id]={buildingId:'grocer',tool:'lockpick',startedAt:1344,completeAt:1356,origin:{x:t.player.x,y:t.player.y},night:t.night};t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().text)).toContain('50%');
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.some((c:any)=>c.type==='cancelBreakIn'))).toBe(true);
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__;
    t.state.underworld.attempts={};t.state.underworld.opened.grocer={night:t.night,by:[t.player.id]};
    const cache=t.state.furniture.grocer.find((p:any)=>p.kind==='loot');if(!cache)throw new Error('Every saved interior must receive a valuables cache');
    Object.assign(t.player,{zone:'grocer',x:cache.x+(cache.w||1)/2,y:cache.y+(cache.h||1)+.5});t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().searchLoot)).toBe(true);
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.find((c:any)=>c.type==='searchLoot'))).toMatchObject({type:'searchLoot',buildingId:'grocer'});
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_WORLD__;t.state.underworld.loot.grocer={night:t.night,remaining:0};t.emit();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().text)).toContain('nothing else');

  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_WORLD__;Object.assign(t.player,{zone:'town',x:14.8,y:48});t.emit();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().secretEntrance)).toBe(true);
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.find((c:any)=>c.type==='underworldGate'))).toMatchObject({type:'underworldGate',action:'enter'});
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_WORLD__;Object.assign(t.player,{zone:'tailor',x:20,y:7,underworldAccess:true});t.emit();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().underworldShop)).toBe(true);
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.events)).toContain('open-underworld');
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__;Object.assign(t.player,{x:21.2,y:8});t.emit();
    const scene=(window as any).__INDORE__.game.scene.getScene('town');(document.activeElement as HTMLElement)?.blur();scene.act();
  });
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.some((c:any)=>c.type==='underworldGate'&&c.action==='leave'))).toBe(true);
  expect(errors).toEqual([]);
});

test('stash prompt searches beside a sleeping resident and never selects their bed',async({page})=>{
  await privateNight(page);
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__,zone='home_shop';
    Object.assign(t.player,{zone,x:4.5,y:7.4});
    t.state.underworld.opened[zone]={night:t.night,by:[t.player.id]};
    const resident=t.state.npcs.yash;
    Object.assign(resident,{zone,home:zone,x:3,y:5,activity:'Sleeping',sleepBedId:`${zone}:bed1`});
    t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().text)).toContain('Search the small stash');
  await page.keyboard.press('e');
  const result=await page.evaluate(async()=>{
    const t=(window as any).__UNDERWORLD_WORLD__,command=t.commands.findLast((entry:any)=>entry.type!=='move');
    const load=new Function('path','return import(path)'),{Simulation}=await load('/shared/sim.ts');
    const sim=new Simulation(structuredClone(t.state));sim.state.speed=1;
    return {command,notice:sim.command(t.player.id,command)};
  });
  expect(result.command).toMatchObject({type:'searchLoot',buildingId:'home_shop',propId:'home_shop:underworld-loot'});
  expect(result.notice).toMatch(/^Found /);
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__;Object.assign(t.player,{x:3,y:9});t.commands.length=0;t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().text)).toContain('Move around the furniture');
  await page.keyboard.press('e');
  expect(await page.evaluate(()=>(window as any).__UNDERWORLD_WORLD__.commands.filter((entry:any)=>entry.type!=='move'))).toEqual([]);
});

test('skull navigation and visiting couriers render without creating permanent residents',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await privateNight(page);
  await page.getByRole('button',{name:'Navigate to underworld shop',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').waypoint?.kind)).toBe('underworld');
  await expect(page.locator('.minimap-destination')).toContainText('Rang Tailors');
  expect(await page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').waypoint)).toMatchObject({x:14.8,y:48,zone:'town'});
  await page.getByRole('button',{name:'Town overview',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').underworldMapMarker?.text)).toBe('💀');
  await page.getByRole('button',{name:'Town overview',exact:true}).click();
  const residentCount=await page.evaluate(()=>Object.keys((window as any).__UNDERWORLD_WORLD__.state.npcs).length);
  await page.evaluate(()=>{
    const t=(window as any).__UNDERWORLD_WORLD__;
    t.state.underworld.deliveries=[{id:'private-delivery',playerId:t.player.id,item:'lockpick',quantity:1,total:75,status:'outbound',createdAt:1349,updatedAt:1349,expiresAt:1590,courier:{id:'private-visitor',name:'Unknown courier',zone:'town',x:t.player.x+1,y:t.player.y,facing:'left'}}];t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').underworldCouriers.size)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').actors.has('private-visitor'))).toBe(false);
  await page.evaluate(()=>(window as any).__INDORE__.game.loop.sleep());
  try {await page.screenshot({path:`test-results/underworld-world-${test.info().project.name}.png`,animations:'disabled',scale:'css'});}
  finally {await page.evaluate(()=>(window as any).__INDORE__.game.loop.wake());}
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_WORLD__;t.state.underworld.deliveries[0].status='leaving';t.emit();});
  await expect.poll(()=>page.evaluate(()=>{
    const group=(window as any).__INDORE__.game.scene.getScene('town').underworldCouriers.get('private-visitor');return group?.getAt(2).text;
  })).toContain('leaving');
  await page.evaluate(()=>{const t=(window as any).__UNDERWORLD_WORLD__;delete t.state.underworld.deliveries[0].courier;t.state.underworld.deliveries[0].status='delivered';t.emit();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').underworldCouriers.size)).toBe(0);
  expect(await page.evaluate(()=>Object.keys((window as any).__UNDERWORLD_WORLD__.state.npcs).length)).toBe(residentCount);
  expect(errors).toEqual([]);
});
