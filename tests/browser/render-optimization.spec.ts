import { expect, test, type Page } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { openNewSave } from './startup';

async function renderFixture(page: Page) {
  const sim = new Simulation();
  const player = sim.addPlayer('render-player', 'Render tester', 'female');
  sim.state.eventsEnabled = false; sim.state.speed = 0; sim.state.minutes = 600;
  Object.assign(player, { zone:'town', x:80, y:27, activity:'Exploring' });
  for (const actor of Object.values(sim.state.npcs)) actor.zone = actor.home;
  Object.assign(sim.state.npcs.rahul, { zone:'town', x:82, y:27, activity:'Meeting a neighbour', vehicle:undefined });
  Object.assign(sim.state.npcs.ananya, { zone:'town', x:12, y:27, activity:'Waiting across town', vehicle:undefined });
  await page.route('**/api/rooms', route => route.fulfill({ json:{token:'render-fixture',roomId:'RENDER',playerId:player.id,code:'RENDER'} }));
  await page.routeWebSocket(/\/ws\?token=render-fixture$/, socket => socket.send(JSON.stringify({type:'snapshot',state:sim.state,playerId:player.id})));
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', {name:'Start a new life',exact:true}).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors.get('rahul')?.visible;
  });
  await page.evaluate(() => {
    const app = (window as any).__INDORE__;
    (window as any).__RENDER_EMIT__ = () => {
      app.api.state = structuredClone(app.api.state);
      app.api.listeners.forEach((listener:Function) => listener({state:app.api.state,playerId:app.api.getPlayerId()}));
    };
  });
}

test('offscreen NPCs keep receiving state and reappear when approaching or panning the map', async ({page}) => {
  const errors:string[]=[]; page.on('pageerror', error => errors.push(error.message));
  await renderFixture(page);
  const calls = await page.evaluate(() => new Promise<Record<string,number>>(resolve => {
    const scene = (window as any).__INDORE__.game.scene.getScene('town'), original = scene.drawActor;
    const calls:Record<string,number> = {};
    scene.drawActor = function(actor:any,...args:any[]) { calls[actor.id] = (calls[actor.id] || 0) + 1; return original.call(this,actor,...args); };
    let frames = 0;
    const record = () => { if (++frames < 12) return; scene.events.off('postupdate',record); scene.drawActor = original; resolve(calls); };
    scene.events.on('postupdate',record);
  }));
  expect(calls['render-player']).toBeGreaterThan(5);
  expect(calls.rahul).toBeGreaterThan(5);
  expect(calls.ananya || 0).toBe(0);

  await page.evaluate(() => {
    const app=(window as any).__INDORE__;
    Object.assign(app.api.state.npcs.ananya,{x:81,y:28,activity:'Arrived from across town',facing:'left'});
    (window as any).__RENDER_EMIT__();
  });
  await page.waitForFunction(() => {
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    return scene.actors.get('ananya')?.visible && scene.thoughts.get('ananya')?.text === 'Arrived from across town';
  });
  const nearby = await page.evaluate(() => {
    const app=(window as any).__INDORE__, scene=app.game.scene.getScene('town'), sprite=scene.actors.get('ananya');
    (window as any).__NEARBY_SPRITE__=sprite;
    return {x:sprite.x/16,y:sprite.y/16,texture:sprite.texture.key};
  });
  expect(nearby).toMatchObject({x:81,y:28}); expect(nearby.texture).toContain('metro-');
  await page.evaluate(() => {
    const app=(window as any).__INDORE__;
    Object.assign(app.api.state.npcs.ananya,{x:12,y:27,activity:'Still receiving state offscreen'});
    (window as any).__RENDER_EMIT__();
  });
  await page.waitForFunction(() => {
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    return !scene.actors.get('ananya')?.visible && !scene.thoughts.get('ananya')?.visible && !scene.labels.get('ananya')?.visible;
  });
  await page.evaluate(() => {
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    scene.toggleTownView(true); scene.cameras.main.centerOn(12*16,27*16);
  });
  await page.waitForFunction(() => {
    const scene=(window as any).__INDORE__.game.scene.getScene('town');
    return scene.actors.get('ananya')?.visible && Math.abs(scene.actors.get('ananya').x/16-12)<.01;
  });
  expect(await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').actors.get('ananya') === (window as any).__NEARBY_SPRITE__)).toBe(true);
  expect(errors).toEqual([]);
});

test('minimap reuses scenery while markers move and refreshes scenery after furniture edits and resizing', async ({page}) => {
  const errors:string[]=[]; page.on('pageerror',error=>errors.push(error.message));
  await renderFixture(page);
  await page.waitForFunction(() => !!(window as any).__INDORE__.game.scene.getScene('town').minimap.backgroundKey);
  await page.evaluate(() => {
    const app=(window as any).__INDORE__, mini=app.game.scene.getScene('town').minimap, original=mini.drawBackground;
    (window as any).__BASE_DRAWS__=0;
    mini.drawBackground=function(...args:any[]) { (window as any).__BASE_DRAWS__++; return original.apply(this,args); };
    app.api.state.players[app.api.getPlayerId()].x=81;
    (window as any).__RENDER_EMIT__();
  });
  await page.waitForFunction(() => Math.abs((window as any).__INDORE__.game.scene.getScene('town').minimap.view.player.x-81)<.05);
  expect(await page.evaluate(() => (window as any).__BASE_DRAWS__)).toBe(0);
  await page.evaluate(() => {
    const app=(window as any).__INDORE__;
    Object.assign(app.api.state.players[app.api.getPlayerId()],{zone:'playerhome',x:10,y:15});
    (window as any).__RENDER_EMIT__();
  });
  await page.waitForFunction(() => (window as any).__INDORE__.game.scene.getScene('town').minimap.view?.zone==='playerhome');
  const before=await page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').minimap.background.toDataURL());
  await page.evaluate(() => {
    const app=(window as any).__INDORE__;
    app.api.state.furniture.playerhome.push({id:'map-preview',kind:'wall',name:'Preview wall',x:9,y:12,w:3,h:2});
    (window as any).__RENDER_EMIT__();
  });
  await expect.poll(() => page.evaluate(() => (window as any).__INDORE__.game.scene.getScene('town').minimap.background.toDataURL())).not.toBe(before);
  const originalWidth=await page.locator('#hud-minimap canvas').evaluate(canvas=>(canvas as HTMLCanvasElement).width);
  await page.locator('#hud-minimap').evaluate(element=>(element as HTMLElement).style.width='300px');
  await page.waitForFunction(originalWidth => {
    const mini=(window as any).__INDORE__.game.scene.getScene('town').minimap, bounds=mini.canvas.getBoundingClientRect();
    return bounds.width>0 && mini.canvas.width !== originalWidth && mini.canvas.width === Math.round(bounds.width*Math.min(2,devicePixelRatio)) && mini.background.width === mini.canvas.width;
  },originalWidth);
  expect(errors).toEqual([]);
});
