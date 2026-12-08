import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { createState } from '../../shared/world';
import { ensureGangWorld, GANGS } from '../../shared/gang-world';
import { openNewSave } from './startup';

async function undergroundTown(page:Page){
  const state=createState();ensureGangWorld(state);state.minutes=1380;state.speed=0;
  const player={...structuredClone(state.npcs.rahul),id:'gang-world-visitor',name:'Night visitor',zone:'town',
    ...GANGS.malwa.entrance,online:true,discoveredGangs:['malwa','sarafa'] as ('malwa'|'sarafa')[],
    gangCareer:{gang:'malwa' as const,joinedAt:1300},gang:'malwa',role:undefined,job:'Gang operative',activity:'Night operations'};
  state.players={[player.id]:player};
  let socket:WebSocketRoute;
  await page.route('**/api/rooms',route=>route.fulfill({status:201,json:{roomId:'GANGWORLD',code:'GANGWORLD',playerId:player.id,token:'gang-world-private'}}));
  await page.routeWebSocket('**/ws?token=gang-world-private',route=>{socket=route;route.send(JSON.stringify({type:'snapshot',state,playerId:player.id}));});
  await page.goto('/');await openNewSave(page);
  await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>{
    const app=(window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has('gang-world-visitor');
  });
  await page.evaluate(()=>{
    const app=(window as any).__INDORE__,commands:any[]=[];
    app.api.send=(command:any)=>commands.push(command);
    (window as any).__GANG_WORLD_TEST__={commands};
    document.querySelector('#world-notices')?.replaceChildren();
  });
  return {state,player,emit:async()=>{
    state.revision++;socket.send(JSON.stringify({type:'snapshot',state,playerId:player.id}));
    await page.waitForFunction(revision=>(window as any).__INDORE__.api.getState().revision===revision,state.revision);
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  }};
}
async function interact(page:Page){
  if(test.info().project.name==='mobile')await page.getByRole('button',{name:'Interact',exact:true}).click();
  else await page.keyboard.press('e');
}

test('both underground homes render and expose physical hatch, lab and stair actions',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const town=await undergroundTown(page);
  for(const gang of Object.values(GANGS)){
    Object.assign(town.player,{zone:'town',...gang.entrance,gang:gang.id,gangCareer:{gang:gang.id,joinedAt:1300}});await town.emit();
    await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().gangGateAction)).toBe('enter');
    expect(await page.evaluate(id=>(window as any).__INDORE__.game.scene.getScene('town').children.getByName(`gang-hatch-${id}`)?.visible,gang.id)).toBe(true);
    await interact(page);
    expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangGate').at(-1))).toMatchObject({type:'gangGate',gangId:gang.id,action:'enter'});
    Object.assign(town.player,{zone:gang.roomId,x:16,y:22});await town.emit();
    await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').zone)).toBe(gang.roomId);
    await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().gangGateAction)).toBe('leave');
    await interact(page);
    expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangGate').at(-1))).toMatchObject({type:'gangGate',gangId:gang.id,action:'leave'});
    const lab=town.state.furniture[gang.roomId].find(prop=>prop.id.endsWith(':lab'))!;
    Object.assign(town.player,{x:lab.x+1,y:lab.y+(lab.h||1)+.7});await town.emit();
    await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().gangAction)).toBe('lab');
    expect(await page.evaluate(id=>{
      const scene=(window as any).__INDORE__.game.scene.getScene('town');
      return {lab:!!scene.children.getByName(`${id}:lab`),stairs:!!scene.children.getByName(`${id}:stairs`),
        labels:scene.children.list.filter((child:any)=>child.type==='Text').map((child:any)=>child.text)};
    },gang.roomId)).toMatchObject({lab:true,stairs:true});
    await interact(page);
    expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangJob').at(-1))).toMatchObject({type:'gangJob',kind:'lab',action:'accept'});
    await page.evaluate(mobile=>{
      const scene=(window as any).__INDORE__.game.scene.getScene('town'),camera=scene.cameras.main;
      camera.stopFollow();camera.setZoom(mobile?.72:1.55);camera.centerOn(256,192);
    },test.info().project.name==='mobile');
    await page.locator('#game canvas').screenshot({path:`artifacts/gang-${gang.id}-world-${test.info().project.name}.png`,animations:'disabled'});
  }
  expect(errors).toEqual([]);
});

test('street hatch opens recruitment for visitors and invited recruits without granting entry',async({page})=>{
  const town=await undergroundTown(page);
  Object.assign(town.player,{zone:'town',...GANGS.malwa.entrance,gang:undefined,gangCareer:undefined,discoveredGangs:[]});
  town.player.gangRecruitment={};await town.emit();await interact(page);
  const recruitment=page.getByRole('region',{name:'Gang recruitment',exact:true});
  await expect(recruitment).toBeVisible();
  await expect(recruitment.locator('[data-gang-choice="malwa"]')).toContainText('Earn an invitation');
  expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangGate'))).toHaveLength(0);
  town.player.gangRecruitment={malwa:{status:'invited',startedAt:1300,expiresAt:2000,targetId:'malwa_runner1'}};
  await town.emit();
  await expect(recruitment.locator('[data-gang-choice="malwa"]')).toContainText('The crew offered you a place');
});

test('clicking a gang meeting point opens recruitment before membership',async({page})=>{
  const town=await undergroundTown(page);
  Object.assign(town.player,{zone:'town',...GANGS.malwa.entrance,gang:undefined,gangCareer:undefined,discoveredGangs:[]});
  await town.emit();
  await page.evaluate(()=>{
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    scene.clickWorld({x:scene.scale.width/2,y:scene.scale.height/2});
  });
  await expect(page.getByRole('region',{name:'Gang recruitment',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangGate'))).toHaveLength(0);
});

test('E hands the introductory package to its nearby target before furniture interaction',async({page})=>{
  const town=await undergroundTown(page),target=town.state.npcs.dev;
  Object.assign(town.player,{zone:target.zone,x:target.x+.35,y:target.y,gang:undefined,gangCareer:undefined,
    inventory:{gang_intro:1},gangRecruitment:{malwa:{status:'accepted',startedAt:1300,expiresAt:2000,targetId:target.id}}});
  await town.emit();
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').context().gangRecruit?.action)).toBe('deliver');
  await interact(page);
  expect(await page.evaluate(()=>(window as any).__GANG_WORLD_TEST__.commands.filter((command:any)=>command.type==='gangRecruit').at(-1)))
    .toMatchObject({type:'gangRecruit',gangId:'malwa',action:'deliver'});
});

test('WASD walks off the underground stairs and stops at the same partition as the server',async({page})=>{
  test.skip(test.info().project.name!=='desktop','Keyboard movement is checked on desktop.');
  await undergroundTown(page);
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)'),{Simulation}=await load('/shared/sim.ts');
    const app=(window as any).__INDORE__,sim=new Simulation(structuredClone(app.api.getState()));
    sim.state.speed=1;sim.state.npcs={};sim.state.eventsEnabled=false;
    const player=sim.state.players[app.api.getPlayerId()];
    Object.assign(player,{zone:'gang_malwa',x:16,y:22});
    const emit=()=>{app.api.state=sim.state;app.api.listeners.forEach((fn:Function)=>fn({state:sim.state,playerId:player.id}));};
    app.api.send=(command:any)=>sim.command(player.id,command);
    const timer=setInterval(()=>{sim.tick(.1);emit();},100);
    (window as any).__GANG_WALK__={sim,player,emit,timer};emit();
  });
  try{
    await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').zone)).toBe('gang_malwa');
    await page.keyboard.down('w');
    await page.waitForFunction(()=>(window as any).__GANG_WALK__.player.y<19.7);
    await page.keyboard.up('w');
    const pose=await page.evaluate(()=>{
      const test=(window as any).__GANG_WALK__,scene=(window as any).__INDORE__.game.scene.getScene('town');
      return {server:test.player.y,predicted:scene.localMovement.pose.y};
    });
    expect(Math.abs(pose.server-pose.predicted)).toBeLessThan(.5);
    await page.evaluate(()=>{
      const test=(window as any).__GANG_WALK__;
      Object.assign(test.player,{x:11,y:6});test.start=test.sim.state.minutes;test.emit();
    });
    await page.keyboard.down('d');
    await page.waitForFunction(()=>{
      const test=(window as any).__GANG_WALK__;return test.sim.state.minutes>test.start+1.5;
    });
    await page.keyboard.up('d');
    const blocked=await page.evaluate(()=>{
      const test=(window as any).__GANG_WALK__,scene=(window as any).__INDORE__.game.scene.getScene('town');
      return {server:test.player.x,predicted:scene.localMovement.pose.x};
    });
    expect(blocked.server).toBeLessThan(11.75);expect(blocked.predicted).toBeLessThan(11.75);
    expect(Math.abs(blocked.server-blocked.predicted)).toBeLessThan(.1);
  }finally{
    await page.keyboard.up('w');await page.keyboard.up('d');
    await page.evaluate(()=>clearInterval((window as any).__GANG_WALK__.timer));
  }
});
