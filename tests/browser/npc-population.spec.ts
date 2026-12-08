import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('new resident uniforms, matching portraits and apartment bedroom wing render', async ({page}) => {
  const errors:string[]=[], failed:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{if(response.url().includes('/metrocity/')&&response.status()>=400)failed.push(response.url());});
  await page.goto('/'); await openNewSave(page);await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>{
    const app=(window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
  });
  const preview=await page.evaluate(async()=>{
    const app=(window as any).__INDORE__,api=app.api,scene=app.game.scene.getScene('town');
    api.socket.onmessage=()=>{};api.state=structuredClone(api.getState());
    const state=api.state,player=state.players[api.getPlayerId()];state.speed=0;state.minutes=540;
    for(const actor of Object.values(state.npcs) as any[])actor.zone=actor.home;
    Object.assign(player,{zone:'town',x:103,y:25,activity:'Meeting the new neighbours'});
    const ids=['manav','aparna','imtiyaz','viren','aditi','anil','ajay','bhavna','rhea','pihu','pushpa','varun'];
    ids.forEach((id,index)=>Object.assign(state.npcs[id],{zone:'town',x:99+(index%4)*2.5,y:23+Math.floor(index/4)*2.3,facing:'down',activity:index<3?'Patrolling the neighbourhood':'Meeting neighbours',vehicle:undefined}));
    const emit=()=>api.listeners.forEach((fn:Function)=>fn({state,playerId:player.id}));
    emit();scene.selected='manav';scene.localMovement.receive(player,state,performance.now());scene.remoteMovement.receive([...Object.values(state.npcs),player],performance.now());scene.setZone('town');
    const load=new Function('path','return import(path)');
    const {actorPortrait}=await load('/client/actor-art.ts');
    (window as any).__POPULATION_PREVIEW__={state,player,emit,ids,portrait:await actorPortrait(state.npcs.manav)};
    return {count:Object.keys(state.npcs).length,ids};
  });
  expect(preview.count).toBeGreaterThanOrEqual(62);
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').actors.get('manav')?.texture.key)).toContain('metro-police');
  const art=await page.evaluate(async()=>{
    const scene=(window as any).__INDORE__.game.scene.getScene('town'),fixture=(window as any).__POPULATION_PREVIEW__;
    const art=scene.actors.get('manav').texture,canvas=document.createElement('canvas');canvas.width=16;canvas.height=32;
    const ctx=canvas.getContext('2d')!;ctx.drawImage(art.getSourceImage(),18*16,0,16,32,0,0,16,32);
    const expected=ctx.getImageData(0,0,16,32).data;
    const portrait=new Image();portrait.src=fixture.portrait;await portrait.decode();ctx.clearRect(0,0,16,32);ctx.drawImage(portrait,0,0);
    const actual=ctx.getImageData(0,0,16,32).data;
    return {body:[scene.textures.get('metro-body').getSourceImage().width,scene.textures.get('metro-body').getSourceImage().height],uniform:[scene.textures.get('metro-uniforms').getSourceImage().width,scene.textures.get('metro-uniforms').getSourceImage().height],world:[art.getSourceImage().width,art.getSourceImage().height],visible:fixture.ids.every((id:string)=>scene.actors.get(id)?.visible),portraitMatches:actual.every((v,i)=>v===expected[i]),player:scene.actors.get(fixture.player.id).texture.key};
  });
  expect(art).toMatchObject({body:[768,192],uniform:[768,128],world:[384,32],visible:true,portraitMatches:true});
  expect(art.player).not.toContain('metro-');
  await page.locator('#ui').evaluate(el=>(el as HTMLElement).style.display='none');
  await page.screenshot({path:`test-results/new-resident-sprites-${test.info().project.name}.png`});
  await page.evaluate(()=>{
    const app=(window as any).__INDORE__,scene=app.game.scene.getScene('town'),t=(window as any).__POPULATION_PREVIEW__;
    Object.assign(t.player,{zone:'home_garden',x:27.5,y:10,activity:'Visiting the apartment bedroom wing'});
    for(const [index,id] of ['manav','aditi','pushpa','chetan'].entries())Object.assign(t.state.npcs[id],{zone:'home_garden',x:25+index*2,y:11,facing:'down',activity:'Relaxing at home'});
    t.emit();scene.localMovement.receive(t.player,t.state,performance.now());scene.remoteMovement.receive([...Object.values(t.state.npcs),t.player],performance.now());scene.setZone('home_garden');
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').zone)).toBe('home_garden');
  const wing=await page.evaluate(()=>{
    const t=(window as any).__POPULATION_PREVIEW__,scene=(window as any).__INDORE__.game.scene.getScene('town');
    return {beds:t.state.furniture.home_garden.filter((p:any)=>p.id.includes(':resident-bed')).length,residents:['manav','aditi','pushpa','chetan'].every(id=>scene.actors.get(id)?.visible)};
  });
  expect(wing).toEqual({beds:4,residents:true});
  await page.screenshot({path:`test-results/apartment-wing-${test.info().project.name}.png`});
  expect(failed).toEqual([]);expect(errors).toEqual([]);
});
