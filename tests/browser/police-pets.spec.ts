import { expect, test, type Page } from '@playwright/test';
import { Simulation } from '../../shared/sim';
import { openNewSave } from './startup';

async function mountTown(page:Page){
  const sim=new Simulation(),player=sim.addPlayer('saved-ui','Saved resident','female');
  sim.state.minutes=600;sim.state.eventsEnabled=false;sim.state.vehicles=[];
  Object.assign(player,{zone:'town',x:50,y:30,inventory:{petfood:2},rentDue:1e9});
  sim.state.animals=sim.state.animals.slice(0,1);
  Object.assign(sim.state.animals[0],{zone:'town',x:51,y:30,hunger:25});
  await page.route('**/api/rooms',route=>route.fulfill({status:201,json:{roomId:'STABLEQA',code:'STABLEQA',playerId:player.id,token:'police-pets-private'}}));
  await page.routeWebSocket('**/ws?token=police-pets-private',route=>route.send(JSON.stringify({type:'snapshot',state:sim.state,playerId:player.id})));
  await page.goto('/');await openNewSave(page);
  await page.getByRole('button',{name:'Start a new life',exact:true}).click();
  await page.waitForFunction(()=>{
    const app=(window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.animals.has('moti');
  });
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)'),{Simulation}=await load('/shared/sim.ts');
    const app=(window as any).__INDORE__;
    let sim=new Simulation(structuredClone(app.api.getState())),player=sim.state.players[app.api.getPlayerId()];
    const control:any={sim,player,commands:[],result:''};
    control.emit=()=>{
      sim.state.revision++;app.api.state=sim.state;
      app.api.listeners.forEach((listener:Function)=>listener({state:sim.state,playerId:player.id}));
    };
    control.restore=()=>{
      sim=new Simulation(structuredClone(sim.state));player=sim.state.players[player.id];
      control.sim=sim;control.player=player;control.emit();
    };
    app.api.send=(command:any)=>{
      control.commands.push(command);control.result=sim.command(player.id,command);control.emit();
    };
    control.timer=setInterval(control.emit,150);(window as any).__STABLE_UI__=control;
    control.emit();document.querySelector('#world-notices')?.replaceChildren();
  });
}

test('police history distinguishes unresolved warrants from settled personal records across reload',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await mountTown(page);
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__,at=t.sim.state.minutes;
    t.player.wanted=2;t.player.crimeMemory=[
      {id:'current-case',kind:'gun assault',at,identified:true,witnessIds:['rajesh'],wantedPoints:2},
      {id:'settled-case',kind:'robbery',at:at-200,identified:true,witnessIds:['sunita'],wantedPoints:1,resolvedAt:at-100},
      {id:'anonymous-case',kind:'burglary',at:at-50,identified:false,witnessIds:[],wantedPoints:1},
    ];
    t.sim.state.news=Array.from({length:7},(_,index)=>({id:`report-${index}`,title:`Personal report ${index}`,body:'A saved report.',at:at-index,suspect:t.player.id}));
    t.emit();
  });
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Police',exact:true}).click();
  await expect(page.locator('.police-stars')).toHaveAttribute('aria-label','Wanted level 2 of 5');
  await expect(page.locator('[data-police-case="current-case"]')).toHaveAttribute('data-case-status','active');
  await expect(page.locator('[data-police-case="settled-case"]')).toHaveAttribute('data-case-status','settled');
  await expect(page.locator('[data-police-case="anonymous-case"]')).toHaveAttribute('data-case-status','record');
  await expect(page.locator('.news-story:not([data-police-case])')).toHaveCount(5);
  const witnessName=await page.evaluate(()=>(window as any).__STABLE_UI__.sim.state.npcs.rajesh.name);
  await expect(page.locator('[data-police-case="current-case"]')).toContainText(witnessName);
  await page.evaluate(()=>(window as any).__STABLE_UI__.restore());
  await expect(page.locator('.police-stars')).toHaveAttribute('aria-label','Wanted level 2 of 5');
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__;Object.assign(t.player,{zone:'police',x:12,y:16});t.emit();
  });
  await page.getByRole('button',{name:'Surrender at station',exact:true}).click();
  await expect(page.locator('[data-police-case="current-case"]')).toHaveAttribute('data-case-status','settled');
  await expect(page.locator('.police-stars')).toHaveAttribute('aria-label','Wanted level 0 of 5');
  await expect(page.locator('#phone-content')).toContainText('In custody');
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__;t.sim.state.minutes=t.player.jailUntil+.1;t.sim.tick(.25);t.restore();
  });
  await expect(page.locator('#phone-content')).toContainText('Record on file');
  await expect(page.locator('[data-police-case]')).toHaveCount(3);
  await expect(page.locator('[data-case-status="active"]')).toHaveCount(0);
  await page.evaluate(()=>{const t=(window as any).__STABLE_UI__;t.player.wanted=Infinity;t.emit();});
  await expect(page.locator('.police-stars')).toHaveAttribute('aria-label','Wanted level 0 of 5');
  await page.evaluate(()=>{const t=(window as any).__STABLE_UI__;t.player.wanted=99;t.emit();});
  await expect(page.locator('.police-stars')).toHaveAttribute('aria-label','Wanted level 5 of 5');
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
  await page.locator('#phone-wrap').screenshot({path:`artifacts/police-memory-${test.info().project.name}.png`,animations:'disabled'});
  expect(errors).toEqual([]);
});

test('pet care obeys physical reach and updates owned companions, inventory and zone changes',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await mountTown(page);
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Pets',exact:true}).click();
  const pet=page.locator('[data-pet-id="moti"]');
  await pet.getByRole('button',{name:'Adopt Moti',exact:true}).click();
  await expect(pet).toContainText('Your companion');
  await expect(pet.getByRole('button',{name:'Feed Moti',exact:true})).toBeEnabled();
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__,pet=t.sim.state.animals[0];
    Object.assign(t.player,{zone:'gang_malwa',x:13,y:6});Object.assign(pet,{zone:'gang_malwa',x:11.3,y:6});t.emit();
  });
  await expect(pet.getByRole('button',{name:'Feed Moti',exact:true})).toBeDisabled();
  await expect(pet).toContainText('Move around the obstacle');
  await page.evaluate(()=>{const t=(window as any).__STABLE_UI__;Object.assign(t.player,{x:11.3,y:7.5});t.emit();});
  await pet.getByRole('button',{name:'Feed Moti',exact:true}).click();
  await expect(pet.getByRole('meter',{name:'Moti hunger',exact:true})).toHaveAttribute('aria-valuenow','100');
  expect(await page.evaluate(()=>(window as any).__STABLE_UI__.player.inventory.petfood)).toBe(1);
  await page.getByRole('button',{name:'Back to phone home',exact:true}).click();
  await page.getByRole('button',{name:'Inventory',exact:true}).click();
  await page.getByRole('button',{name:'Feed Moti from inventory',exact:true}).click();
  await expect(page.locator('[data-inventory-item="petfood"]')).toHaveCount(0);
  await page.getByRole('button',{name:'Back to phone home',exact:true}).click();
  await page.getByRole('button',{name:'Pets',exact:true}).click();
  await pet.getByRole('button',{name:'Play Moti',exact:true}).click();
  await expect(pet).toContainText('Playing');
  await page.evaluate(()=>(window as any).__STABLE_UI__.restore());
  await expect(pet).toContainText('Your companion');
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__,pet=t.sim.state.animals[0];
    Object.assign(t.player,{zone:'cafe',x:16,y:24});Object.assign(pet,{zone:'cafe',x:16,y:23});t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>{
    const scene=(window as any).__INDORE__.game.scene.getScene('town'),sprite=scene.animals.get('moti');
    return {zone:scene.zone,petZone:sprite?.getData('zone'),x:sprite?.x,y:sprite?.y};
  })).toEqual({zone:'cafe',petZone:'cafe',x:256,y:368});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').animals.get('moti')?.frame.name)).toBe(0);
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__;t.sim.state.animals[0].zone='town';t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').animals.get('moti')?.visible)).toBe(false);
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__;Object.assign(t.sim.state.animals[0],{zone:'cafe',x:4,y:20});t.emit();
  });
  await expect.poll(()=>page.evaluate(()=>{
    const sprite=(window as any).__INDORE__.game.scene.getScene('town').animals.get('moti');return {x:sprite?.x,y:sprite?.y,visible:sprite?.visible};
  })).toEqual({x:64,y:320,visible:true});
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
  await page.locator('#phone-wrap').screenshot({path:`artifacts/pet-care-${test.info().project.name}.png`,animations:'disabled'});
  // Leaving home never brings the dog into the cafe, including after loading a save.
  await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__,pet=t.sim.state.animals[0];
    Object.assign(pet,{zone:t.player.home,...pet.home});delete pet.interactionUntil;
    for(let i=0;i<20;i++)t.sim.tick(.25);
    t.restore();
    for(let i=0;i<20;i++)t.sim.tick(.25);
    t.emit();
  });
  await expect(pet).toContainText('Waiting at home');
  await expect(pet.getByRole('button',{name:'Play Moti',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>{
    const t=(window as any).__STABLE_UI__;return t.sim.state.animals[0].zone===t.player.home;
  })).toBe(true);
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').animals.get('moti')?.visible)).toBe(false);
  await page.evaluate(()=>{const t=(window as any).__STABLE_UI__;t.sim.state.animals=[];t.emit();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__INDORE__.game.scene.getScene('town').animals.has('moti'))).toBe(false);
  expect(errors).toEqual([]);
});
