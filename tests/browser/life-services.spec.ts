import { expect, test } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { openNewSave } from './startup';
import { createSnapshot } from '../../server/snapshot';
import { npcCareerTick } from '../../shared/resident-life';

test('emergency Contacts remain usable while injured and show authoritative call feedback', async ({ page }) => {
  const sim = new Simulation(), player = sim.addPlayer('emergency-ui', 'Emergency resident', 'female');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'town', x: 50, y: 58 }); player.needs.health = 20;
  const resident = sim.state.npcs.rahul;
  npcCareerTick(sim.state, resident, 1, false, () => {});
  Object.assign(resident.npcCareer!, { title: 'Senior software developer', dailyRate: 1234, recentPay: 321 });
  const snapshot = () => createSnapshot(sim.state, player.id, undefined);
  expect(snapshot().state.npcs.rahul.npcCareer).toBeUndefined();
  expect(snapshot().state.npcs.rahul.careerSummary).toEqual({ title: 'Senior software developer', dailyRate: 1234, recentPay: 321 });
  const errors: string[] = [], commands: unknown[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('**/api/rooms', route => route.fulfill({ status: 201, json: { roomId: 'SERVICES', code: 'SERVICES', playerId: player.id, token: 'emergency-fixture' } }));
  await page.routeWebSocket('**/ws?token=emergency-fixture', socket => {
    socket.onMessage(raw => {
      const packet = JSON.parse(String(raw));
      if (packet.type !== 'command') return;
      commands.push(packet.command);
      const text = sim.command(player.id, packet.command);
      socket.send(JSON.stringify(snapshot()));
      if (packet.requestId) socket.send(JSON.stringify({ type: 'commandResult', requestId: packet.requestId, ok: true, text }));
    });
    socket.send(JSON.stringify(snapshot()));
  });
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life', exact: true }).click();
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  await page.locator('.app-tile[data-app="contacts"]').click();
  const callPolice = page.locator('[data-action="emergency-call"][data-service="police"]');
  const callAmbulance = page.locator('[data-action="emergency-call"][data-service="ambulance"]');
  await expect(callPolice).toBeVisible(); await expect(callAmbulance).toBeEnabled();
  await callAmbulance.click();
  await expect.poll(() => commands.some((c: any) => c.type === 'emergencyCall' && c.service === 'ambulance')).toBe(true);
  await expect(page.getByRole('region',{name:'Emergency contacts'})).toContainText(/dispatch|queued|respond|Waiting for an ambulance crew/i);
  expect(await page.locator('#phone-content').evaluate(el => el.scrollWidth > el.clientWidth + 1)).toBe(false);
  await page.getByRole('button', { name: 'Close phone', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('select-npc', { detail: 'rahul' })));
  const career = page.getByLabel('Resident career');
  await expect(career).toContainText('Senior software developer');
  await expect(career).toContainText(/1,234.*day.*321/);
  expect(errors).toEqual([]);
});

test('ambulance pickup, passenger travel and hospital escort show medical controls on desktop and touch screens',async({page})=>{
  let sim=new Simulation(),player=sim.addPlayer('ambulance-ui','Ambulance patient','female');
  sim.state.minutes=600;sim.state.eventsEnabled=false;sim.state.gangs!.nextClashAt=1e9;
  Object.assign(player,{zone:'town',x:50,y:58});player.needs.health=60;
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  let push=()=>{};
  await page.route('**/api/rooms',route=>route.fulfill({status:201,json:{roomId:'AMBULANCE',code:'AMBULANCE',playerId:player.id,token:'ambulance-fixture'}}));
  await page.routeWebSocket('**/ws?token=ambulance-fixture',socket=>{
    push=()=>{sim.state.revision++;socket.send(JSON.stringify(createSnapshot(sim.state,player.id,undefined)));};
    socket.onMessage(raw=>{
      const packet=JSON.parse(String(raw));if(packet.type!=='command')return;
      const text=sim.command(player.id,packet.command);push();
      if(packet.requestId)socket.send(JSON.stringify({type:'commandResult',requestId:packet.requestId,ok:true,text}));
    });push();
    const timer=setInterval(push,200);socket.onClose(()=>clearInterval(timer));
  });
  await page.goto('/');await openNewSave(page);
  await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.locator('.app-tile[data-app="contacts"]').click();
  await page.locator('[data-action="emergency-call"][data-service="ambulance"]').click();
  await expect.poll(()=>sim.state.emergencyCalls?.length).toBe(1);
  (sim as any).incidents(.25);
  let incident=sim.state.incidents.find(i=>i.actorId===player.id)!;
  let medic=sim.state.npcs[incident.responderId!],van=sim.state.vehicles.find(v=>v.id===incident.vehicleId)!;
  Object.assign(van,{zone:'town',x:50,y:58});delete van.driver;
  Object.assign(medic,{zone:'town',x:51,y:58});delete medic.vehicle;
  incident.status='arrived';incident.progress=0;(sim as any).incidents(7);push();
  await page.evaluate(()=>window.dispatchEvent(new Event('open-travel')));
  await expect(page.locator('[data-medical-status]')).toContainText('carrying you');
  await expect(page.locator('[data-taxi-booking],[data-action="taxi-stop"],[data-action="taxi-cancel"]')).toHaveCount(0);
  (sim as any).incidents(.25);push();
  await expect(page.locator('[data-medical-status]')).toContainText('riding in the ambulance');
  expect(player.ridingVehicleId).toBe(van.id);
  await expect.poll(()=>page.evaluate(()=>{
    const app=(window as any).__INDORE__,scene=app.game.scene.getScene('town');
    const p=app.api.getState().players[app.api.getPlayerId()],sprite=scene.vehicles.get(p.ridingVehicleId);
    return {hidden:scene.actors.get(p.id)?.visible===false,vanVisible:sprite?.visible===true,locked:scene.movementLocked()};
  })).toEqual({hidden:true,vanVisible:true,locked:true});
  sim=new Simulation(structuredClone(sim.state));player=sim.state.players[player.id];
  incident=sim.state.incidents.find(i=>i.id===incident.id)!;medic=sim.state.npcs[incident.responderId!];van=sim.state.vehicles.find(v=>v.id===incident.vehicleId)!;
  sim.tick(1);push();
  await expect(page.locator('[data-medical-status]')).toContainText('riding in the ambulance');
  await page.getByRole('button',{name:'Close phone',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>{
    const app=(window as any).__INDORE__,scene=app.game.scene.getScene('town'),p=app.api.getState().players[app.api.getPlayerId()];
    const sprite=scene.vehicles.get(p.ridingVehicleId);
    return !!sprite&&scene.cameras.main.worldView.contains(sprite.x,sprite.y);
  })).toBe(true);
  await page.keyboard.press('e');
  await expect(page.locator('[data-medical-status]')).toContainText('riding in the ambulance');
  // Exercise the authoritative handoff state separately from the road route covered by Vitest.
  incident.status='escorting';delete player.ridingVehicleId;delete medic.vehicle;delete van.driver;
  Object.assign(medic,{zone:'hospital',x:10,y:12});Object.assign(player,{zone:'hospital',x:10.5,y:12.5,activity:'Being carried on a stretcher'});push();
  await expect(page.locator('[data-medical-status]')).toContainText('inside for treatment');
  await expect.poll(()=>page.evaluate(()=>{
    const app=(window as any).__INDORE__,scene=app.game.scene.getScene('town');return {zone:scene.zone,visible:scene.actors.get(app.api.getPlayerId())?.visible};
  })).toEqual({zone:'hospital',visible:true});
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
  expect(errors).toEqual([]);
});
