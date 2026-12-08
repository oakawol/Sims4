import { expect, test } from '@playwright/test';
import { RelationshipsService } from '../../shared/relationships';
import { Simulation } from '../../shared/sim';
import { openNewSave } from './startup';

test('explicit approaches, persistent date cancellation and equal-access joint banking work by touch',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const initial=new Simulation(),p=initial.addPlayer('social-ui','Resident','male'),n=initial.state.npcs.ananya;
  initial.state.minutes=5*1440+960;initial.state.speed=0;initial.state.eventsEnabled=false;
  Object.assign(n,{zone:p.zone,x:p.x+1,y:p.y,shift:undefined,npcRoster:[],workplace:'',job:'Unemployed'});
  const relationships=new RelationshipsService(initial.state,{goal(){},props:z=>initial.state.furniture[z]||[],say(){},stop(){}});
  relationships.propose(n,p,'dating');
  await page.route('**/api/rooms',route=>route.fulfill({status:201,json:{roomId:'SOCIAL',code:'SOCIAL',playerId:p.id,token:'social-ui'}}));
  await page.routeWebSocket('**/ws?token=social-ui',socket=>socket.send(JSON.stringify({type:'snapshot',state:initial.state,playerId:p.id})));
  await page.goto('/');await openNewSave(page);await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>(window as any).__INDORE__?.game.scene.getScene('town')?.actors.has('social-ui'));
  await page.evaluate(async()=>{
    const app=(window as any).__INDORE__,load=new Function('path','return import(path)'),{Simulation}=await load('/shared/sim.ts');
    const sim=new Simulation(structuredClone(app.api.getState()));sim.state.speed=1;
    const control={sim,commands:[] as any[],emit(){app.api.state=sim.state;app.api.listeners.forEach((listener:Function)=>listener({state:sim.state,playerId:'social-ui'}));}};
    app.api.request=async(command:any)=>{command.requestId||=`ui-${control.commands.length}`;control.commands.push(command);const text=sim.command('social-ui',command);control.emit();return {type:'commandResult',requestId:command.requestId,ok:true,text};};
    app.api.send=(command:any)=>{if(command.type==='move')return;sim.command('social-ui',command);control.emit();};
    (window as any).__SOCIAL_TEST__=control;control.emit();
  });
  const banner=page.locator('#social-approach-banner');await expect(banner).toBeVisible();
  await expect(banner).toContainText('exclusive');
  const accept=banner.getByRole('button',{name:'Accept',exact:true});
  if(test.info().project.name==='mobile'){const bounds=await accept.boundingBox();expect(bounds!.height).toBeGreaterThanOrEqual(40);await accept.tap();}else await accept.click();
  await expect(banner).toBeHidden();
  expect(await page.evaluate(()=>(window as any).__SOCIAL_TEST__.sim.state.players['social-ui'].relationships.ananya.status)).toBe('dating');
  await page.evaluate(()=>{
    const t=(window as any).__SOCIAL_TEST__,s=t.sim.state,p=s.players['social-ui'];
    s.dates=[{id:'ui-date',participantIds:[p.id,'ananya'],buildingId:'cafe',phase:'travel',startedAt:s.minutes,updatedAt:s.minutes,endsAt:s.minutes+240}];
    p.jointAccountId='ui-joint';s.npcs.ananya.jointAccountId='ui-joint';s.jointAccounts={'ui-joint':{id:'ui-joint',memberIds:[p.id,'ananya'],balance:200,active:true,createdAt:s.minutes,transactions:[]}};t.emit();
  });
  await page.getByRole('button',{name:'Open phone',exact:true}).click();await page.locator('.app-tile[data-app="contacts"]').click();
  const date=page.locator('[data-date-id="ui-date"]');await expect(date).toContainText('travel');
  await date.getByRole('button',{name:'Cancel date',exact:true}).click();await expect(date).toContainText('cancelled');
  await page.locator('.phone-home-indicator').click();await page.locator('.app-tile[data-app="bank"]').click();
  const form=page.locator('form[data-form="joint-transfer"]');await expect(form).toBeVisible();
  await form.getByLabel('Joint transfer amount').fill('30');await form.getByRole('button',{name:'Withdraw',exact:true}).click();
  await expect(page.locator('[aria-label="Joint banking"]')).toContainText('₹170');
  expect(await page.evaluate(()=>(window as any).__SOCIAL_TEST__.sim.state.players['social-ui'].cash)).toBe(2530);
  await form.getByLabel('Joint transfer amount').fill('9999');await form.getByRole('button',{name:'Withdraw',exact:true}).click();
  await expect(page.locator('[aria-label="Joint banking"]')).toContainText('₹170');
  if(test.info().project.name==='mobile')expect(await page.locator('#phone-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(errors).toEqual([]);
});
