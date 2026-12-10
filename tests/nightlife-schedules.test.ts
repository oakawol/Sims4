import { expect, it } from 'vitest';
import { assignedBed, bedFoot, canUseBed } from '../shared/beds';
import { ensureGangWorld } from '../shared/gang-world';
import { findPath, isOpen } from '../shared/pathfinding';
import { applyNpcRosters } from '../shared/rosters';
import { Simulation } from '../shared/sim';
import { canServeDrinks } from '../shared/nightlife';
import { npcSleepPeriod } from '../shared/sleep-schedule';
import { nextShift, onShift, shiftAt } from '../shared/work';
import { building, createState, freshNeeds, migrateLayouts, migrateResidents, NPC_POPULATION_COUNT } from '../shared/world';

it('gives every resident five short workdays, keeps staffed venues and services, and migrates occupied homes once', () => {
  const state=createState();ensureGangWorld(state);applyNpcRosters(state);
  const residents=Object.values(state.npcs);
  // This fixture covers the base roster; Simulation also installs the life expansion.
  expect(residents).toHaveLength(NPC_POPULATION_COUNT-52);expect(Object.keys(new Simulation().state.npcs)).toHaveLength(NPC_POPULATION_COUNT); // life expansion + unemployed share adds 52 in Simulation
  const counts:Record<string,number>={};
  const assignments=new Map<string,string>();
  for(const actor of residents) {
    counts[actor.workplace]=(counts[actor.workplace]||0)+1;
    const roster=actor.npcRoster!;
    expect(roster,actor.id).toHaveLength(7);
    expect(roster.filter(Boolean),actor.id).toHaveLength(5);
    const starts:number[]=[];
    for(let day=-7;day<14;day++) {
      const slot=roster[((day%7)+7)%7];
      if(slot){expect(slot[1]-slot[0],actor.id).toBeLessThanOrEqual(480);starts.push(day*1440+slot[0]);}
    }
    for(let i=1;i<starts.length;i++)expect(starts[i]-starts[i-1]-480,actor.id).toBeGreaterThanOrEqual(660);
    const room=building(actor.home)!,props=state.furniture[actor.home],bed=assignedBed(actor,props,residents)!;
    expect(bed,actor.id).toBeDefined();expect(canUseBed(actor,bed)).toBe(true);
    const prior=assignments.get(bed.id);expect(!prior||actor.relationships?.[prior]?.status==='married',actor.id).toBe(true);assignments.set(bed.id,actor.id); // couples share
    const foot=bedFoot(bed);expect(isOpen(actor.home,foot.x,foot.y,props),bed.id).toBe(true);
    expect(findPath(actor.home,room.interior.spawn,foot,props).length,bed.id).toBeGreaterThan(0);
    for(let day=0;day<7;day++) {
      const rest=npcSleepPeriod(actor,day);
      expect(rest.wakeAt-rest.bedtime,actor.id).toBe(480);
      expect(onShift(actor,rest.bedtime+.1),actor.id).toBe(false);
      expect(onShift(actor,rest.wakeAt-.1),actor.id).toBe(false);
    }
  }
  expect(counts).toMatchObject({office:6,cafe:16,police:9,hospital:10,firestation:5,grocer:4,bar:4,pub:5,nightclub:5});
  for(let at=0;at<7*1440;at+=60) {
    const active=residents.filter(actor=>onShift(actor,at));
    expect(active.filter(actor=>actor.job==='Police officer').length).toBeGreaterThanOrEqual(2);
    for(const job of ['Paramedic','Firefighter','Taxi driver'])expect(active.some(actor=>actor.job===job),`${job} at ${at}`).toBe(true);
    expect(active.some(actor=>actor.workplace==='hospital'&&['Doctor','Nurse'].includes(actor.job))).toBe(true);
    const minute=at%1440;
    for(const [id,start,end]of [['bar',960,1440],['pub',1080,1560],['nightclub',1200,1680]] as const) {
      if(minute>=start||end>1440&&minute<end-1440)expect(active.some(actor=>actor.workplace===id&&actor.job==='Bartender'),`${id} at ${at}`).toBe(true);
    }
    if(minute>=360&&minute<1440)for(const job of ['Restaurant chef','Food delivery rider'])expect(active.some(actor=>actor.job===job),`${job} at ${at}`).toBe(true);
    if(minute>=600&&minute<1080)for(const id of ['grocer','gunshop','showroom','pharmacy','tailor'])expect(active.some(actor=>actor.workplace===id),`${id} at ${at}`).toBe(true);
  }
  const overnight=state.npcs.taxi_night1;
  expect(shiftAt(overnight,60)).toMatchObject({day:-1,start:-120,end:360});
  expect(nextShift(overnight,61)?.start).toBe(1320);

  const legacy=structuredClone(state);
  const newIds=residents.filter(actor=>actor.sleepBedId?.includes('nightlife-bed')||actor.id.startsWith('aangan_')).map(actor=>actor.id);
  for(const id of newIds)delete legacy.npcs[id];
  for(const props of Object.values(legacy.furniture))for(const prop of props)delete prop.bedReservedFor;
  for(const id of ['home_market','home_garden','home_station','home_lake'])legacy.furniture[id]=legacy.furniture[id].filter(prop=>!prop.id.includes('nightlife-bed'));
  legacy.furniture.playerhome=legacy.furniture.playerhome.filter(prop=>!prop.id.includes('guest-bed'));
  const player=structuredClone(legacy.npcs.rahul);Object.assign(player,{id:'legacy-player',home:'playerhome',zone:'playerhome',sleepBedId:'playerhome:bed2',online:true,cash:1234});
  legacy.players[player.id]=player;
  const partner=legacy.npcs.ananya;Object.assign(partner,{home:'playerhome',sleepBedId:'playerhome:bed3'});
  // A genuine pre-flats (V14) save: one shared room whose bed2/bed3 the
  // player and partner already occupy. Layout migration must remap those
  // legacy sleepBedIds to beds in their own flats, not keep pointing at
  // shared-room beds that no longer exist.
  legacy.furniture.playerhome=[
    {id:'playerhome:bed1',kind:'bed',name:'Your bed',x:3,y:3,w:2,h:3},
    {id:'playerhome:bed2',kind:'bed',name:'Household bed',x:6,y:3,w:2,h:3},
    {id:'playerhome:bed3',kind:'bed',name:'Household bed',x:9,y:3,w:2,h:3},
    {id:'playerhome:bed4',kind:'bed',name:'Household bed',x:12,y:3,w:2,h:3},
    {id:'saved-decoration',kind:'plant',name:'My old plant',x:20,y:8},
  ];
  legacy.populationVersion=0;
  (legacy as typeof legacy&{interiorLayoutVersion?:number}).interiorLayoutVersion=14;
  migrateResidents(legacy);migrateLayouts(legacy);applyNpcRosters(legacy);
  expect(Object.keys(legacy.npcs)).toHaveLength(NPC_POPULATION_COUNT-52);
  expect(player).toMatchObject({sleepBedId:'playerhome:flat101-bed1',cash:1234});
  expect(partner.sleepBedId).toBe('playerhome:flat108-bed1'); // spare flat, not the player's
  expect(legacy.npcs.aangan_grocer.sleepBedId).toBe('playerhome:flat105-bed1');
  expect(legacy.npcs.aangan_server.sleepBedId).toBe('playerhome:flat106-bed1');
  expect(legacy.npcs.aangan_taxi.sleepBedId).toBe('playerhome:flat107-bed1');
  expect(legacy.furniture.playerhome.some(prop=>prop.id==='playerhome:bed2')).toBe(false);
  expect(canUseBed(player,legacy.furniture.playerhome.find(prop=>prop.id==='playerhome:flat105-bed1')!)).toBe(false);
  expect(legacy.furniture.playerhome.some(prop=>prop.id==='saved-decoration')).toBe(true);
  const before=JSON.stringify(legacy);
  migrateResidents(legacy);migrateLayouts(legacy);applyNpcRosters(legacy);
  expect(JSON.stringify(legacy)).toBe(before);

  // Furniture editing must preserve every household member's only eligible
  // bed: the player's own flat bed cannot be sold (spare/player flats do
  // not count), and a neighbour's flat bed is private.
  let household=new Simulation();
  const owner=household.addPlayer('co-op1','First resident','female');
  const ownBed=household.state.furniture.playerhome.find(prop=>prop.id==='playerhome:flat101-bed1')!;
  expect(owner.sleepBedId).toBe(ownBed.id);
  expect(household.command(owner.id,{type:'furniture',action:'move',propId:ownBed.id,x:1,y:3})).toBe('bed moved.');
  expect(household.state.furniture.playerhome.find(prop=>prop.id===ownBed.id)).toMatchObject({x:1,y:3,bedReservedFor:'players',flatId:'flat101'});
  const furniture=structuredClone(household.state.furniture.playerhome),cash=owner.cash;
  expect(household.command(owner.id,{type:'furniture',action:'remove',propId:ownBed.id})).toContain('available bed for every household member');
  expect(household.command(owner.id,{type:'furniture',action:'remove',propId:'playerhome:flat105-bed1'})).toContain("another household's private flat");
  expect(household.state.furniture.playerhome).toEqual(furniture);expect(owner.cash).toBe(cash);
  expect(household.command(owner.id,{type:'furniture',action:'move',propId:ownBed.id,x:1,y:3})).toBe('bed moved.');
  expect(household.command(owner.id,{type:'furniture',action:'buy',kind:'plant',x:4,y:6})).toContain('purchased');
  expect(household.state.furniture.playerhome.some(prop=>prop.kind==='plant'&&prop.x===4&&prop.y===6&&prop.flatId==='flat101')).toBe(true);
  const afterPurchase=owner.cash;
  expect(household.command(owner.id,{type:'furniture',action:'move',propId:ownBed.id,x:37,y:3})).toContain('inside your own Flat 101');
  expect(household.state.furniture.playerhome.find(prop=>prop.id===ownBed.id)).toMatchObject({x:1,y:3,bedReservedFor:'players'});
  expect(owner.cash).toBe(afterPurchase);
  household=new Simulation(JSON.parse(JSON.stringify(household.state)));
  expect(household.state.furniture.playerhome.find(prop=>prop.id===ownBed.id)).toMatchObject({x:1,y:3,bedReservedFor:'players',flatId:'flat101'});
  for(let i=2;i<=4;i++)household.addPlayer(`co-op${i}`,`Resident ${i}`,'male');
  const householdResidents=[...Object.values(household.state.players),...Object.values(household.state.npcs)];
  const playerBeds=Object.values(household.state.players).map(actor=>{
    const bed=assignedBed(actor,household.state.furniture.playerhome,householdResidents)!;
    expect(bed,actor.id).toBeDefined();expect(canUseBed(actor,bed),actor.id).toBe(true);
    expect(bed.bedReservedFor,actor.id).toBe('players');expect(actor.sleepBedId,actor.id).toBe(bed.id);
    return bed.id;
  });
  expect(new Set(playerBeds).size).toBe(4);
  for(const id of ['aangan_grocer','aangan_server','aangan_taxi']){
    const actor=household.state.npcs[id],bed=assignedBed(actor,household.state.furniture.playerhome,householdResidents)!;
    expect(bed.bedReservedFor,id).toBe(id);expect(playerBeds).not.toContain(bed.id);
  }

  // Equal hygiene needs must lead to staggered breaks before the whole office leaves.
  const office=new Simulation();office.addPlayer('office-observer','Observer','male');
  office.state.eventsEnabled=false;office.state.minutes=2250;
  const colleagues=Object.values(office.state.npcs).filter(actor=>actor.workplace==='office'&&onShift(actor,office.state.minutes));
  for(const actor of colleagues)Object.assign(actor,{zone:'office',x:12,y:13,activity:'Coding at laptop',needs:{...freshNeeds(),hygiene:39}});
  office.tick(2);
  const hygieneBreaks=colleagues.filter(actor=>actor.urgentNeed?.kind==='hygiene');
  expect(hygieneBreaks.length).toBeGreaterThan(0);expect(hygieneBreaks.length).toBeLessThan(colleagues.length);
  expect(colleagues.some(actor=>actor.zone==='office'&&!actor.urgentNeed)).toBe(true);

  // Floor staff keep the bar serving while its bartender takes a packed meal break.
  const bar=new Simulation(),customer=bar.addPlayer('bar-observer','Customer','female');
  // Bartender's packed lunch starts at shift start 960 + 180 + rank 1*20
  // (ajay ranks first among bar colleagues) = 1160, inside this tick.
  bar.state.eventsEnabled=false;bar.state.minutes=1159;
  const counter=bar.state.furniture.bar.find(prop=>prop.kind==='counter')!;
  Object.assign(customer,{zone:'bar',x:counter.x+3,y:counter.y+(counter.h||1)+.8});
  const barStaff=Object.values(bar.state.npcs).filter(actor=>actor.workplace==='bar'&&onShift(actor,bar.state.minutes));
  for(const actor of barStaff)Object.assign(actor,{zone:'bar',x:counter.x+2,y:counter.y-.8,activity:'Serving customers',needs:freshNeeds()});
  bar.tick(2);
  expect(barStaff.some(actor=>actor.activity==='Eating a packed lunch')).toBe(true);
  expect(barStaff.some(actor=>actor.job!=='Bartender'&&canServeDrinks(actor,'bar',bar.state.minutes))).toBe(true);
  expect(bar.command(customer.id,{type:'buyDrink',item:'beer'})).toContain('Bought');

  const club=new Simulation(),clubCustomer=club.addPlayer('club-observer','Late customer','male');
  club.state.eventsEnabled=false;club.state.minutes=4440;
  const clubCounter=club.state.furniture.nightclub.find(prop=>prop.kind==='counter')!;
  Object.assign(clubCustomer,{zone:'nightclub',x:clubCounter.x+3,y:clubCounter.y+(clubCounter.h||1)+.8});
  const clubStaff=Object.values(club.state.npcs).filter(actor=>actor.workplace==='nightclub'&&onShift(actor,club.state.minutes));
  for(const actor of clubStaff)Object.assign(actor,{zone:'nightclub',x:clubCounter.x+2,y:clubCounter.y-.8,activity:'Serving customers',needs:{...freshNeeds(),hygiene:39}});
  club.tick(2);
  expect(clubStaff.some(actor=>actor.urgentNeed?.kind==='hygiene')).toBe(true);
  expect(clubStaff.some(actor=>canServeDrinks(actor,'nightclub',club.state.minutes))).toBe(true);
  expect(club.command(clubCustomer.id,{type:'buyDrink',item:'water'})).toContain('Bought');
});
