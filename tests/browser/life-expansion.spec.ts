import { openNewSave } from './startup';
import { expect, test } from '@playwright/test';

test('sprint, real work contract, persistent manager replies and resident finder',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/'); await openNewSave(page);await page.getByLabel('Your name').fill('Life tester');await page.getByRole('button',{name:'Start a new life'}).click();
 await page.waitForFunction(()=>{
  const app=(window as any).__INDORE__;
  return app?.api.getState()&&app.game.scene.getScene('town')?.actors.has(app.api.getPlayerId());
 });
 const initial=await page.evaluate(()=>{const api=(window as any).__INDORE__.api,s=api.getState(),p=s.players[api.getPlayerId()];return {x:p.x,npcs:Object.keys(s.npcs).length,beds:s.furniture.playerhome.filter((v:any)=>v.kind==='bed').length};});
 expect(initial.npcs).toBe(101);expect(initial.beds).toBe(7);
 await page.keyboard.down('Shift');await page.keyboard.down('ArrowRight');
 await page.waitForFunction(x=>{const api=(window as any).__INDORE__.api,p=api.getState().players[api.getPlayerId()];return p.activity==='Running'&&p.x>x+1.5;},initial.x);
 await page.keyboard.up('Shift');
 await page.waitForFunction(()=>{const api=(window as any).__INDORE__.api;return api.getState().players[api.getPlayerId()].activity==='Walking';});
 await page.keyboard.up('ArrowRight');
 await page.getByRole('button',{name:'Open phone',exact:true}).click();
 await expect(page.locator('.app-tile')).toHaveCount(20);
 for(const name of ['WorkPlace','Work email','Contacts','Food','Travel','After hours'])await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
 await page.getByRole('button',{name:'WorkPlace',exact:true}).click();await page.getByRole('button',{name:'Apply as Software developer',exact:true}).click();
 await expect(page.locator('.current-job')).toContainText('585');await expect(page.locator('button[data-action="work"]')).toBeDisabled();
 await page.getByRole('button',{name:'Back to phone home',exact:true}).click();await page.getByRole('button',{name:'Work email',exact:true}).click();
 await expect(page.locator('.work-email')).toHaveCount(1);const email=page.locator('.work-email');if(await email.getAttribute('open')===null)await email.locator('summary').click();
 await expect(email).toHaveAttribute('open','');
 await page.getByRole('textbox',{name:/Reply to .*contract/}).fill('I will report for the next shift. Please confirm my hours.');
 await page.getByRole('button',{name:'Send reply',exact:true}).click();await page.getByRole('heading',{name:'Your boss is watching.'}).click();
 await expect(page.locator('.email-reply')).toHaveCount(2);
 await expect(page.locator('.email-reply').last()).toContainText('Manager');
 await page.getByRole('button',{name:'Back to phone home',exact:true}).click();await page.getByRole('button',{name:'Contacts',exact:true}).click();
 // Rahul is now an introduced coworker; unknown neighbours retain the direct Find action.
 await page.getByRole('button',{name:'Find Ananya Rao',exact:true}).click();
 await expect(page.locator('#phone-wrap')).toBeHidden();await expect(page.locator('#world-notices')).toContainText(/Ananya Rao|Waypoint set/);
 await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').waypoint)).toMatchObject({kind:'resident',targetId:'ananya'});
 expect(errors).toEqual([]);
});

test('categorized food ordering charges once and a restaurant rider physically delivers',async({page})=>{
 test.setTimeout(60000);
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/'); await openNewSave(page);await page.getByLabel('Your name').fill('Food tester');await page.getByRole('button',{name:'Start a new life'}).click();
 await page.waitForFunction(()=>!!(window as any).__INDORE__?.api.getState());
 await page.getByRole('button',{name:'Open phone',exact:true}).click();await page.getByRole('button',{name:'Food',exact:true}).click();
 for(const name of ['Indian','South Indian','Chinese','Italian','Drinks'])await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
 const before=await page.evaluate(()=>{const api=(window as any).__INDORE__.api,p=api.getState().players[api.getPlayerId()];return {cash:p.cash,pizza:p.inventory.pizza||0};});
 await page.getByRole('button',{name:'Add Margherita pizza',exact:true}).click();
 await page.getByRole('button',{name:/^Place order/}).click();
 await page.waitForFunction(()=>{const api=(window as any).__INDORE__.api;return api.getState().foodOrders?.some((o:any)=>o.customerId===api.getPlayerId());});
 const placed=await page.evaluate(()=>{const api=(window as any).__INDORE__.api,s=api.getState(),p=s.players[api.getPlayerId()],order=s.foodOrders.find((o:any)=>o.customerId===p.id);api.send({type:'time',speed:20});return {cash:p.cash,pizza:p.inventory.pizza||0,total:order.total,deliveryFee:order.deliveryFee};});
 expect(placed.deliveryFee).toBeGreaterThan(0);expect(placed.total).toBe(140+placed.deliveryFee);
 expect(placed.cash).toBe(before.cash-placed.total);expect(placed.pizza).toBe(before.pizza);
 await page.waitForFunction(()=>{const api=(window as any).__INDORE__.api;return api.getState().foodOrders?.some((o:any)=>o.customerId===api.getPlayerId()&&o.status==='delivered');},null,{timeout:40000});
 await page.evaluate(()=>(window as any).__INDORE__.api.send({type:'time',speed:0}));
 const delivered=await page.evaluate(()=>{const api=(window as any).__INDORE__.api,s=api.getState(),p=s.players[api.getPlayerId()],o=s.foodOrders.find((o:any)=>o.customerId===p.id),r=s.npcs[o.courierId];return {pizza:p.inventory.pizza,courierId:r.id,status:o.status};});
 expect(delivered.pizza).toBe(before.pizza+1);expect(delivered.courierId).toBeTruthy();expect(delivered.status).toBe('delivered');
 expect(errors).toEqual([]);
});
