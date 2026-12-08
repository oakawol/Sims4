import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { freshNeeds } from '../../shared/world';
import type { AcknowledgedCommand, Command, CommandResult } from '../../shared/types';
import { openNewSave, continueSave } from './startup';

const id='gameplay-regression',token='gameplay-regression';
test.afterEach(async({page})=>{await page.unrouteAll({behavior:'ignoreErrors'});});
async function mount(page:Page,origin?:string) {
  const sim=new Simulation(),player=sim.addPlayer(id,'Regression resident','female');
  sim.state.minutes=600;sim.state.eventsEnabled=false;sim.state.speed=1;
  Object.assign(player,{zone:'town',x:50,y:58,needs:freshNeeds()});
  const commands:Command[]=[],packets:any[]=[],errors:string[]=[],sockets=new Set<WebSocketRoute>();
  const pending:Array<{socket:WebSocketRoute;result:CommandResult}>=[];
  const control={sim,player,commands,packets,errors,sockets,defer:false,depleteFoodOnOrder:false,
    emit:()=>{for(const socket of sockets)socket.send(JSON.stringify({type:'snapshot',state:sim.state,playerId:id}));},
    acknowledge:()=>{for(const item of pending.splice(0))item.socket.send(JSON.stringify(item.result));},
  };
  page.on('pageerror',error=>errors.push(error.message));
  if(origin) {
    const source=String(test.info().project.use.baseURL);
    await page.route(`${origin}/**`,async route=>{
      const requestURL=new URL(route.request().url());
      const response=await route.fetch({url:source+requestURL.pathname+requestURL.search});
      await route.fulfill({response});
    });
  }
  await page.route('**/api/**',route=>route.fulfill({status:200,json:{roomId:'FIXES2',code:'FIXES2',playerId:id,token}}));
  await page.routeWebSocket(`**/ws?token=${token}`,socket=>{
    sockets.add(socket);socket.onClose(()=>{sockets.delete(socket);});
    socket.onMessage(message=>{
      const packet=JSON.parse(String(message));packets.push(packet);
      if(packet.type==='chat') {socket.send(JSON.stringify({type:'chatComplete',requestId:packet.requestId}));return;}
      if(packet.type!=='command')return;
      const command=packet.command as Command;commands.push(command);
      if(command.type==='foodOrder'||command.type==='workEmailReply') {
        if(command.type==='foodOrder'&&control.depleteFoodOnOrder){sim.state.stock.cafe.pizza=0;control.depleteFoodOnOrder=false;}
        const result=sim.commandResult(id,command as AcknowledgedCommand,packet.requestId);
        control.emit();if(control.defer)pending.push({socket,result});else socket.send(JSON.stringify(result));
      }else {
        sim.command(id,command);
        if(command.type==='move'&&(command.dx||command.dy))sim.tick(.08);
        control.emit();
      }
    });
    socket.send(JSON.stringify({type:'snapshot',state:sim.state,playerId:id}));
  });
  // Vite HMR must not try to connect to the fixture's intentionally fake LAN host.
  await page.routeWebSocket(/\/\?token=/,()=>{});
  await page.goto(origin||'/');await openNewSave(page);
  await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>!!(window as any).__INDORE__?.game.scene.getScene('town')?.actors.has('gameplay-regression'));
  return control;
}
async function openApp(page:Page,app:string) {
  if(await page.locator('#phone-wrap').isVisible())await page.getByRole('button',{name:'Close phone',exact:true}).click();
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  const back=page.getByRole('button',{name:'Back to phone home',exact:true});
  if(await back.isVisible())await back.click();
  await page.locator('.app-tile[data-app="'+app+'"]').click();
}

test('focused controls, home ownership and nearby interactions follow authoritative permissions',async({page})=>{
  const t=await mount(page);
  await openApp(page,'food');
  const add=page.getByRole('button',{name:'Add Margherita pizza',exact:true});await add.focus();
  const workBefore=t.commands.filter(command=>command.type==='work').length;
  await page.keyboard.press('Space');
  await expect(page.locator('.food-cart')).toContainText('Margherita pizza');
  expect(t.commands.filter(command=>command.type==='work')).toHaveLength(workBefore);

  t.player.cash=0;t.player.bank=60000;t.emit();await openApp(page,'house');
  const buy=page.getByRole('button',{name:'Buy unit · ₹25,000',exact:true});
  await buy.click();await expect.poll(()=>t.player.bank).toBe(35000);
  await expect(page.locator('[data-owned-home="playerhome"]')).toBeVisible();await expect(buy).toHaveCount(0);
  t.sim.command(id,{type:'property',buildingId:'playerhome'});
  expect(t.player.bank).toBe(35000);
  Object.assign(t.player,{zone:t.player.home,x:12,y:15,cash:1000});t.emit();await openApp(page,'house');
  await page.locator('.furniture-grid [data-kind="chair"]').click();
  await expect(page.locator('#placing-banner')).toBeVisible();
  await page.locator('[data-action="cancel-furniture"]').click();
  await expect(page.locator('#placing-banner')).toBeHidden();
  expect(await page.evaluate(()=>!!(window as any).__INDORE__.game.scene.getScene('town').ghost?.active)).toBe(false);

  const taxi=t.sim.state.vehicles.find(vehicle=>vehicle.companyId==='taxi')!;
  Object.assign(taxi,{zone:'town',x:50,y:58});delete taxi.assignedTo;delete taxi.driver;
  Object.assign(t.player,{zone:'town',x:50,y:58});t.emit();await openApp(page,'car');
  await expect(page.locator(`[data-vehicle-id="${taxi.id}"] [data-action="enter-vehicle"]`)).toBeDisabled();
  const npc=t.sim.state.npcs.rahul;
  Object.assign(npc,{zone:'town',x:54.5,y:58,relationships:{[id]:{trust:90,affection:0,attraction:0,status:'friends',memories:[]}}});
  t.emit();await page.getByRole('button',{name:'Close phone',exact:true}).click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('select-npc',{detail:'rahul'})));
  const contact=page.getByRole('button',{name:'Ask for number',exact:true});
  await expect(contact).toBeDisabled();npc.x=53.5;t.emit();
  await expect(contact).toBeEnabled();await contact.click();
  await expect.poll(()=>t.player.contacts.includes(npc.id)).toBe(true);
  expect(t.errors).toEqual([]);
});

test('checkout waits for its result and a terminal disconnect preserves the manager reply draft',async({page})=>{
  const t=await mount(page);await openApp(page,'food');
  await page.getByRole('button',{name:'Add Margherita pizza',exact:true}).click();
  // A stock change after rendering must be rejected without losing the cart.
  t.depleteFoodOnOrder=true;t.defer=true;
  await page.getByRole('button',{name:/^Place order/}).click();
  await expect(page.locator('.food-cart')).toContainText('Margherita pizza');
  await expect(page.locator('[data-action="checkout-food"]')).toBeDisabled();
  await expect.poll(()=>t.commands.filter(command=>command.type==='foodOrder').length).toBe(1);
  t.acknowledge();await expect(page.locator('.food-cart')).toContainText('Margherita pizza');
  expect(t.sim.state.foodOrders).toHaveLength(0);expect(t.player.cash).toBe(2500);
  t.sim.state.stock.cafe.pizza=120;t.defer=false;t.emit();
  await expect(page.locator('[data-action="checkout-food"]')).toBeEnabled();
  await page.locator('[data-action="checkout-food"]').click();
  await expect(page.locator('.food-cart')).toHaveCount(0);expect(t.sim.state.foodOrders).toHaveLength(1);
  expect(t.player.cash).toBe(2500-t.sim.state.foodOrders![0].total);

  t.sim.command(id,{type:'job',role:'coder'});t.emit();await openApp(page,'mail');
  const mail=page.locator('.work-email').first();await mail.locator('summary').click();
  const draft=mail.locator('textarea'),text='I will report for the next shift.';
  await draft.fill(text);
  for(const socket of t.sockets)socket.close({code:4002,reason:'Session opened in another tab'});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.api.getConnection())).toBe('open in another tab');
  await expect(draft).toHaveValue(text);await expect(mail.getByRole('button',{name:'Send reply',exact:true})).toBeDisabled();
  expect(t.commands.filter(command=>command.type==='workEmailReply')).toHaveLength(0);
  expect(t.errors).toEqual([]);
});

test('LAN HTTP sends unique actions and chat IDs, touch movement stops, and reload cleans up',async({page})=>{
  const t=await mount(page,'http://gameplay-lan.test:5887');
  expect(await page.evaluate(()=>({secure:isSecureContext,uuid:typeof crypto.randomUUID}))).toEqual({secure:false,uuid:'undefined'});
  if(test.info().project.name==='mobile') {
    const box=(await page.locator('#touchpad').boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2;
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+box.width*.3,y,id:1}]});
    await expect.poll(()=>t.player.x).toBeGreaterThan(50);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    Object.assign(t.player,{zone:'police',x:20.5,y:6.5,jailUntil:t.sim.state.minutes+60});t.emit();
    await expect.poll(()=>page.evaluate(()=>((window as any).__INDORE__.api.getState().players['gameplay-regression'] as any).zone)).toBe('police');
    const beforeY=t.player.y,cell=t.sim.state.furniture.police.find(prop=>prop.kind==='cell')||undefined;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+box.width*.3,id:2}]});
    await expect.poll(()=>t.player.y).toBeGreaterThan(beforeY);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    expect(t.player.y).toBeLessThanOrEqual((cell?.y??3)+(cell?.h??5)-.25);
    t.player.inventory.poha=1;
    await cdp.detach();
  }else {
    await page.keyboard.down('ArrowRight');await expect.poll(()=>t.player.x).toBeGreaterThan(50);await page.keyboard.up('ArrowRight');
  }
  await expect.poll(()=>t.commands.filter(command=>command.type==='move').at(-1)?.dx).toBe(0);
  await openApp(page,'inventory');await page.getByRole('button',{name:'Eat Poha',exact:true}).click();
  await expect.poll(()=>t.player.inventory.poha).toBe(0);
  await page.evaluate(()=>{const api=(window as any).__INDORE__.api;return api.chat('rahul','A LAN test greeting','phone');});
  const ids=t.packets.filter(packet=>['command','chat'].includes(packet.type)).map(packet=>packet.requestId);
  expect(ids.length).toBeGreaterThan(2);expect(new Set(ids).size).toBe(ids.length);expect(ids.every(value=>typeof value==='string'&&value.length>=16)).toBe(true);
  expect(await page.evaluate(()=>(window as any).__INDORE__.audio.getDiagnostics().contextState)).not.toBe('locked');
  await page.evaluate(()=>{
    const app=(window as any).__INDORE__; (window as any).__auditScene=app.game.scene.getScene('town');
    window.dispatchEvent(new Event('beforeunload'));
  });
  await expect(page.locator('#game canvas')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.audio.getDiagnostics())).toMatchObject({contextState:'closed',musicPlaying:false,activeEngines:0,siren:false});
  await expect.poll(()=>t.sockets.size).toBe(0);
  expect(await page.evaluate(()=>(window as any).__auditScene.disposers.length)).toBe(0);
  await page.evaluate(()=>{window.dispatchEvent(new Event('toggle-phone'));window.dispatchEvent(new Event('toggle-town-view'));window.dispatchEvent(new Event('cancel-furniture'));});
  expect(t.errors).toEqual([]);
  await page.reload();await continueSave(page);
  await page.waitForFunction(()=>!!(window as any).__INDORE__?.api.getState());
  await expect(page.locator('#game canvas')).toHaveCount(1);
  expect(t.player.inventory.poha).toBe(0);expect(t.errors).toEqual([]);
});
