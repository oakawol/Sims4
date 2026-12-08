import { expect, test, type Page } from '@playwright/test';
import { openNewSave } from './startup';

async function mountGangs(page:Page) {
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/,()=>{});
  await page.goto('/');await openNewSave(page);
  await page.evaluate(async()=>{
    const load=new Function('path','return import(path)');
    const [{GameUI},{Simulation},{GANGS},{workstationApproach},{standAt}]=await Promise.all([
      load('/client/ui.ts'),load('/shared/sim.ts'),load('/shared/gang-world.ts'),load('/shared/workplace.ts'),load('/shared/pathfinding.ts'),
    ]);
    let sim=new Simulation();let player=sim.addPlayer('gang-ui','Night worker','female');
    // Exercise UI combat with both crews available, independent of weekly rest.
    for(const actor of Object.values(sim.state.npcs) as any[])if(actor.gangResident){
      actor.npcRoster=Array.from({length:7},()=>[1200,1800]);
    }
    sim.state.minutes=500;sim.state.eventsEnabled=false;sim.command(player.id,{type:'job',role:'coder'});
    sim.state.minutes=1200;player.needs.hunger=95;player.needs.energy=95;
    const listeners:Function[]=[],control:any={sim,player,result:'',lastCommand:undefined};let ui:any;
    window.addEventListener('waypoint',((event:CustomEvent)=>{control.waypoint=event.detail;}) as EventListener);
    control.emit=()=>{listeners.forEach(listener=>listener({state:sim.state,playerId:player.id}));ui?.renderPhone(true);};
    control.recruiter=(gang='malwa')=>{
      const group=GANGS[gang],leader=sim.state.npcs[group.leaderId];
      Object.assign(leader,{zone:'town',...group.entrance,activity:'Meeting gang recruits'});
      Object.assign(player,{zone:leader.zone,x:leader.x+.4,y:leader.y});control.emit();
    };
    control.target=()=>{
      const id=player.gangMission?.targetId||player.gangRecruitment?.malwa?.targetId;
      const target=sim.state.npcs[id];Object.assign(player,{zone:target.zone,...standAt(target.zone,{x:target.x+.7,y:target.y},sim.state.furniture[target.zone])});control.emit();
    };
    control.station=(kind:string)=>{
      const room=GANGS[player.gangCareer.gang].roomId,prop=sim.state.furniture[room].find((item:any)=>item.id===`${room}:${kind}`);
      Object.assign(player,{zone:room,...workstationApproach(sim.state,player,prop,room)});control.emit();
    };
    control.elapse=(minutes=21)=>{sim.tick(minutes);control.emit();};
    control.restore=()=>{sim=new Simulation(structuredClone(sim.state));player=sim.state.players['gang-ui'];control.sim=sim;control.player=player;control.emit();};
    control.saleBuyer=()=>{
      const buyer=sim.state.npcs.ananya;Object.assign(buyer,{zone:'town',x:70,y:44,cash:1500,hospitalUntil:0,jailUntil:0});buyer.needs.health=100;control.emit();
    };
    const api={getState:()=>sim.state,getPlayerId:()=>player.id,getConnection:()=>'connected',
      onSnapshot:(fn:Function)=>listeners.push(fn),onNotice:()=>{},chat:async()=>{},
      send:(command:any)=>{control.lastCommand=command;control.result=sim.command(player.id,command);control.emit();},
    };
    ui=new GameUI(api);(window as any).__GANG_UI__=control;control.recruiter();
  });
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.getByRole('button',{name:'Underworld',exact:true}).click();
}
async function joinGang(page:Page) {
  const choice=page.locator('[data-gang-choice="malwa"]');
  await choice.getByRole('button',{name:'Accept introductory delivery',exact:true}).click();
  await page.evaluate(()=>(window as any).__GANG_UI__.target());
  await choice.getByRole('button',{name:'Hand over package',exact:true}).click();
  await page.evaluate(()=>(window as any).__GANG_UI__.recruiter());
  await choice.getByRole('button',{name:'Ask for invitation',exact:true}).click();
  await expect(choice).toContainText('Joining ends your normal job');
  const join=choice.getByRole('button',{name:'Join Malwa Riders',exact:true});
  await expect(join).toBeDisabled();
  await choice.getByRole('checkbox',{name:'I understand the career change.',exact:true}).check();
  await expect(join).toBeEnabled();await join.click();
  await expect(page.getByRole('region',{name:'Gang career',exact:true})).toContainText('Malwa Riders');
}

test('gang recruitment becomes a full-time career, pays real lab and sale jobs and preserves nightly caps',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await mountGangs(page);
  await expect(page.getByRole('region',{name:'Gang recruitment',exact:true})).toContainText('Sarafa Crew');
  await joinGang(page);
  const career=page.getByRole('region',{name:'Gang career',exact:true});
  expect(await page.evaluate(()=>{
    const {player}= (window as any).__GANG_UI__;return {role:player.role,home:player.home,rentDue:player.rentDue};
  })).toEqual({role:undefined,home:'playerhome',rentDue:expect.any(Number)});
  await career.getByRole('button',{name:'Enter hideout',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.player.zone)).toBe('gang_malwa');
  const cash=await page.evaluate(()=>(window as any).__GANG_UI__.player.cash);
  for(let i=0;i<2;i++){
    await page.evaluate(()=>(window as any).__GANG_UI__.station('lab'));
    await career.getByRole('button',{name:'Accept Lab work',exact:true}).click();
    await expect(career.getByRole('region',{name:'Current gang assignment',exact:true})).toContainText('Stay beside your lab workstation');
    await page.evaluate(()=>(window as any).__GANG_UI__.elapse());
    await expect(career.locator('[data-gang-quota="lab"]')).toContainText(`${i+1}/2`);
  }
  await expect(career.getByRole('button',{name:'Accept Lab work',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.player.cash)).toBe(cash+600);
  await page.evaluate(()=>{const t=(window as any).__GANG_UI__;t.restore();t.station('stash');t.saleBuyer();});
  await career.getByRole('button',{name:'Accept Street sale',exact:true}).click();
  await expect(career.getByRole('region',{name:'Current gang assignment',exact:true})).toContainText('reserved package');
  await expect(career.getByRole('button',{name:'Complete handoff',exact:true})).toBeDisabled();
  await page.evaluate(()=>(window as any).__GANG_UI__.target());
  await career.getByRole('button',{name:'Complete handoff',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.player.cash)).toBe(cash+1050);
  await expect(career.locator('[data-gang-quota="sale"]')).toContainText('1/2');
  await page.evaluate(()=>{const t=(window as any).__GANG_UI__;t.sim.state.minutes=1445;t.restore();});
  await expect(career.locator('[data-gang-quota="lab"]')).toContainText('2/2');
  await expect(career.locator('[data-gang-quota="sale"]')).toContainText('1/2');
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button',{name:'WorkPlace',exact:true}).click();
  await expect(career).toContainText('Leave the gang before applying for a normal career');
  await expect(page.getByRole('button',{name:'Apply as Software developer',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Apply as Barista',exact:true})).toBeDisabled();
  expect(errors).toEqual([]);
});

test('gang heat and raid warnings fit the handset and leaving restores legal career applications',async({page})=>{
  await mountGangs(page);await joinGang(page);
  await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__,faction=t.sim.state.gangs.factions.malwa;
    faction.heat=72;faction.discovered=true;
    faction.raid={id:'ui-raid',night:0,officerIds:['arjun','imtiyaz'],startedAt:t.sim.state.minutes,status:'approaching'};t.emit();
  });
  const career=page.getByRole('region',{name:'Gang career',exact:true});
  await expect(career.getByRole('progressbar',{name:'Gang police heat',exact:true})).toHaveAttribute('value','72');
  await expect(career).toContainText('Raid approaching');
  await expect(career.getByRole('button',{name:'Accept Street sale',exact:true})).toBeDisabled();
  await expect(career.getByRole('button',{name:'Accept Gang clash',exact:true})).toBeDisabled();
  await expect(career).toContainText('₹2,100');
  await expect(career.getByRole('button',{name:'Find secret hatch',exact:true})).toBeVisible();
  await career.getByText('Crew, risks and leaving',{exact:true}).click();
  await expect(career).toContainText('Street violence can injure civilians');
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
  await career.scrollIntoViewIfNeeded();
  await page.locator('#phone-wrap').screenshot({path:`artifacts/gangs-${test.info().project.name}.png`,animations:'disabled'});
  await career.getByRole('button',{name:'Leave gang career',exact:true}).click();
  await expect(page.locator('[data-gang-career]')).toHaveCount(0);
  await page.locator('.phone-app-header [data-action="phone-home"]').click();
  await page.getByRole('button',{name:'WorkPlace',exact:true}).click();
  await expect(page.getByRole('button',{name:'Apply as Software developer',exact:true})).toBeEnabled();
});

test('clash jobs guide physical participation, target a living rival and route back for earned payment',async({page})=>{
  await mountGangs(page);await joinGang(page);
  const career=page.getByRole('region',{name:'Gang career',exact:true});
  await career.getByRole('button',{name:'Accept Gang clash',exact:true}).click();
  const mission=career.getByRole('region',{name:'Current gang assignment',exact:true});
  await expect(mission).toContainText('5 minutes');await expect(mission).toContainText('at least 10 damage');
  await expect(mission.getByRole('button',{name:'Attack nearby rival',exact:true})).toBeDisabled();
  await mission.getByRole('button',{name:'Find confrontation',exact:true}).click();
  expect(await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__,clash=t.sim.state.gangs.clashes.find((item:any)=>item.id===t.player.gangMission.clashId);
    return t.waypoint.zone==='town'&&t.waypoint.x===clash.point.x&&t.waypoint.y===clash.point.y&&!t.waypoint.targetId;
  })).toBe(true);
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__,clash=t.sim.state.gangs.clashes.find((item:any)=>item.id===t.player.gangMission.clashId);
    clash.status='fighting';clash.participants[t.player.id]={minutes:2.5,damage:0};
    const enemies=clash.actorIds.map((id:string)=>t.sim.state.npcs[id]).filter((actor:any)=>actor.gangResident.gang!==t.player.gangCareer.gang);
    const original=t.sim.state.npcs[t.player.gangMission.targetId];
    Object.assign(original,{zone:'hospital',hospitalUntil:t.sim.state.minutes+60});original.needs.health=20;
    const living=enemies.find((actor:any)=>actor.id!==original.id);
    Object.assign(t.player,{zone:'town',x:clash.point.x,y:clash.point.y});
    Object.assign(living,{zone:'town',x:clash.point.x+.6,y:clash.point.y,hospitalUntil:0,jailUntil:0});living.needs.health=100;
    t.expectedRival=living.id;t.emit();
  });
  await expect(mission.locator('[data-gang-clash-progress]')).toContainText('2.5/5 minutes');
  await mission.getByRole('button',{name:'Attack nearby rival',exact:true}).click();
  expect(await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__;return t.lastCommand.targetId===t.expectedRival&&t.lastCommand.type==='crime';
  })).toBe(true);
  await expect(mission.locator('[data-gang-clash-progress]')).toContainText('10/10 rival damage');
  await expect(mission.getByRole('button',{name:'Claim clash payment',exact:true})).toBeDisabled();
  await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__,clash=t.sim.state.gangs.clashes.find((item:any)=>item.id===t.player.gangMission.clashId);
    clash.status='resolved';clash.participants[t.player.id].minutes=5;t.emit();
  });
  await expect(mission).toContainText('Fight ended · return to collect payment');
  await expect(mission.getByRole('button',{name:'Attack nearby rival',exact:true})).toHaveCount(0);
  await mission.getByRole('button',{name:'Return to gang contact',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.waypoint)).toMatchObject({zone:'gang_malwa',kind:'pin',label:'Gang supply and job counter'});
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  const cash=await page.evaluate(()=>{const t=(window as any).__GANG_UI__;t.recruiter();return t.player.cash;});
  await mission.getByRole('button',{name:'Claim clash payment',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.player.cash)).toBe(cash+600);
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
});

test('gang routes identify the actual hatch and stations while low needs allow cancellation and a physical exit',async({page})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await mountGangs(page);await joinGang(page);
  const career=page.getByRole('region',{name:'Gang career',exact:true});
  await career.getByRole('button',{name:'Find secret hatch',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.waypoint)).toMatchObject({zone:'town',buildingId:'gang_malwa',kind:'underworld'});
  const hatchInstruction=await page.evaluate(async()=>{
    const load=new Function('path','return import(path)'),{navigationView}=await load('/client/navigation.ts');
    const t=(window as any).__GANG_UI__;return navigationView(t.sim.state,t.player,t.waypoint).instruction;
  });
  expect(hatchInstruction).toContain('concealed hatch');
  await page.getByRole('button',{name:'Open phone',exact:true}).click();
  await career.getByRole('button',{name:'Enter hideout',exact:true}).click();
  for(const [name,kind]of [['Find lab workstation','lab'],['Find supply counter','stash'],['Find exit stairs','stairs']]){
    await career.getByRole('button',{name,exact:true}).click();
    const route=await page.evaluate(async(kind)=>{
      const load=new Function('path','return import(path)'),{propDistance}=await load('/shared/work.ts'),{isOpen}=await load('/shared/pathfinding.ts');
      const t=(window as any).__GANG_UI__,point=t.waypoint,props=t.sim.state.furniture.gang_malwa;
      const prop=props.find((item:any)=>item.id===`gang_malwa:${kind}`);
      return {zone:point.zone,distance:propDistance(point,prop),open:isOpen(point.zone,point.x,point.y,props)};
    },kind);
    expect(route.zone).toBe('gang_malwa');expect(route.distance).toBeLessThan(2.5);expect(route.open).toBe(true);
    await page.getByRole('button',{name:'Open phone',exact:true}).click();
  }
  await page.evaluate(()=>(window as any).__GANG_UI__.station('lab'));
  await expect(career.getByRole('button',{name:'Leave through hatch',exact:true})).toBeDisabled();
  await career.getByRole('button',{name:'Accept Lab work',exact:true}).click();
  await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__;t.player.needs.hunger=5;t.player.needs.energy=1;t.emit();
  });
  await expect(career.getByRole('button',{name:'Cancel assignment',exact:true})).toBeEnabled();
  await expect(career).toContainText('You can still cancel this assignment.');
  await career.getByRole('button',{name:'Cancel assignment',exact:true}).click();
  await expect(career.getByRole('region',{name:'Current gang assignment',exact:true})).toHaveCount(0);
  await expect(career.getByRole('button',{name:'Accept Lab work',exact:true})).toBeDisabled();
  await page.evaluate(()=>{
    const t=(window as any).__GANG_UI__;Object.assign(t.player,{x:16,y:22});t.emit();
  });
  await expect(career.getByRole('button',{name:'Leave through hatch',exact:true})).toBeEnabled();
  expect(await page.locator('#phone-content').evaluate(element=>element.scrollWidth>element.clientWidth+1)).toBe(false);
  await page.locator('#phone-wrap').screenshot({path:`artifacts/gangs-polish-${test.info().project.name}.png`,animations:'disabled'});
  await career.getByRole('button',{name:'Leave through hatch',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__GANG_UI__.player.zone)).toBe('town');
  await career.getByText('Crew, risks and leaving',{exact:true}).click();
  await expect(career.getByRole('button',{name:'Leave gang career',exact:true})).toBeEnabled();
  await career.getByRole('button',{name:'Leave gang career',exact:true}).click();
  await expect(career).toHaveCount(0);expect(errors).toEqual([]);
});
