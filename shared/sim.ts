import {hasActiveRecharge,PLAY_STORE_APP_IDS,storageCheck} from './play-store';
const DEFAULT_PHONE_APP_IDS=['chats','contacts','map','playstore','settings'];
import {activePrayerWindow,ensureFaithPlace,shouldPlayAarti,worshipDue} from './prayer';import {ensureMuslimResidents} from './faith-residents';import {createCommunityAid,payUnemployedSupport,payBusinessTax,payPujariSalary,payImamSalary,applyForAid,isEligibleForSupport,AID_DAILY_SUPPORT,recordAidIncome,recordAidSpend,repayLoan,isPublicWorkplace,departmentLabel,ensureAidFunds,retainSalaryTax,salaryTaxRateOf} from './community-aid';import {weatherForDay,weatherEffects,townEventForDay,createAnimals,tickAnimals,townNews,tickFestivals,festivalThink,tickRainExposure} from './town-life';
import { tickTownDecisions, venueEventThink } from './town-decisions';
import { pruneIncidentsAndCalls, pruneStateArrays } from './state-pruning';
import { backfillFurniture } from './furniture-delta';
import { PathBudget, PerfWatchdog, SpatialGrid, staggerSlot } from './perf-budget';
import { settleBusinessRevenue } from './business-revenue';
import {buyMovieTicket,watchMovie} from './multiplex';import {enrollCollege,studyClass,takeExam,applyDegreePerk} from './degree';
import { deductPF, tickPensionEconomy } from './pension';
import { npcPurchaseFunds } from './joint-funds';
import { fixSelfGender, genderedTemplate, gf } from './gender-grammar';
import { RelationshipsService, socialEligibility, socialNight } from './relationships';
import type { AcknowledgedCommand, Actor, AIProposal, Appointment, Command, CommandResult, CrimeMemory, Gender, Incident, Message, Notice, Point, Prop, Relationship, Role, Vehicle, VehicleTheftCase, WorldState } from './types';
import { building, CAREERS, createState, ensureUnderworldFixtures, freshNeeds, FURNITURE_CATALOG, FURNITURE_PRICES, migrateLayouts, migrateResidents, migrateTownLayout, SHOP_ITEMS, STREET_PROPS, TOWN } from './world';
import { closestOnRoad, driveRoute, findPath, insideBuildingFootprint, isOpen, isOpenHoldingCell, isRoadPoint, lineOfSight, nearestOpenTownPoint, roadPointNear, standAt } from './pathfinding';
import { commuteChoice, ensureCommuterVehicles, isMealJourney } from './transport';
import { abstractTravelMinutes, criticalActor, departureStaggerMinutes, ensureTown450, fullSimActor, lightBrainBucket, lightBrainDue, pathBudgetForStep, spreadSpawnPoint, tickTown450, watchdogStaleMinutes } from './town450';
import { IBusService } from './ibus';
import { assignedCompanyVehicle, canDriveVehicle, ensureCompanyVehicle, beginDeliveryTrip, deliveryVehicleProblem, journeyVehicle, requiresDeliveryVehicle, recordDeliveryDrive, purchaseVehicle, purchaseRestaurant, restaurantOwnerPayout, vehicleEconomyTick } from './vehicle-economy';
import { callMechanicForFuel, needsRefuel, needsRepair, PETROL_FORECOURT_BAYS, refuelAtPump, vehicleAtPetrolPump } from './vehicle-service';
import { PatelRepairService, activePatelRepair } from './patel-repair';
import { AccidentSceneService } from './accident-scene';
import { assignedBed, bedFoot, canUseBed } from './beds';
import { npcRestWindow } from './sleep-schedule';
import { movementSpeed, vehicleSpeed, impairmentFactor, impairedDirection, isDeliveryScooterTrip, DELIVERY_SCOOTER_MULTIPLIER } from './movement';
import { scheduleOffsetFor, doorSlotOffset, separationSteering as pedestrianSeparation } from './crowd';
import { chooseEmergencyStop, chooseParkingSpot, chooseRoadsideStop, chooseServiceHomeBay, forgetParkedVehicle, migrateParking, parkingConnector, rememberParkedVehicle, serviceHomeBuilding, vehicleInMarkedBay, vehicleInServiceHomeBay, type ParkingSpot } from './parking';
import { onShift, propDistance, shiftAt, nextShift } from './work';
import { isWorkstation, workplaceStatus } from './workplace';
import { applyJobOpening, tickJobVacancies } from './job-vacancies';
import { employmentDailyPay, employmentResumed, employmentTaskCanComplete, employmentTaskCompleted, employmentTaskFailed, employmentTick, hireEmployment, overtimeActiveToday, PLAYER_WEEKLY_RENT, replyWorkEmail, remoteWorkEmail, respondSaturdayOvertime, SATURDAY_OVERTIME_PAY_MULTIPLIER } from './employment';
import { ALL_FOOD_MENU, dineInOrderLines, FOOD_MENU, RestaurantService, SHOP_LOCATIONS } from './restaurant';
import { capacityPlan, ensurePhase2Stock, isPhase2Taxable, settlePhase2BusinessTax, techOffice, techShiftOpenSlots } from './town-phase2';
import { JEWELLERY_ITEMS } from './jewellery';
import { giftItemInfo, decideGift } from './gift';
import { counterHint } from './counter-hint';
import { ensureAidHousing, AID_HOME } from './community-aid-housing';
import { ensureUnemployedShare } from './unemployed-residents';
import { homeActivitySpots } from './home-life';
import { bathroomWaitPoint, flatAssignment, flatForActor, flatPropStandPoint, flatZones, isApartmentBuilding } from './flats';
import { freeSeatSlot, isSeatProp, seatSlots, standPoint } from './seating';
import { reserveGardenRestSpot, releaseGardenRestSeat, settleGardenRest } from './garden-rest';
import { onboardWorkplaceMessages, workplaceMessagesTick, workplaceMessageContext } from './workplace-messages';
import { ensureRentals, rentalTick, settleRent, endRental, ownsHome } from './housing';
import { CONTACT_CONVERSATIONS, CONTACT_DISTANCE, CONTACT_TRUST, CONVERSATION_INTERVAL, contactReadiness, conversationCount, isNumberRequest } from './social';
import { isNight, UnderworldService } from './underworld';
import { PolicePatrols } from './police';
import { npcNeedKind, npcNeedsRecovery, npcNeedSatisfied } from './npc-needs';
import { completeMorningStep, EVENING_WASH, MORNING_STEPS, morningRoutineDue, morningWakeAt } from './morning-routine';
import { normalizeGameSpeed } from './game-speed';
import { buyClothing, ownedOutfits, OUTFITS, clothingKey, uniformForRole, syncWorkOutfit, wearClothing } from './clothing';
import { payExistingDebt, settleElectricityBill, enforceElectricity, payPlayerBill, recordPlayerBill, restoreWorkplaceFineHistory, type BillPaymentSource } from './bills';
import { beginRemoteWorkDay, isRemoteWorkDay, remoteWorkStatus, verifyRemoteWorkDay } from './remote-work';
import { ensureGangWorld, GANGS } from './gang-world';
import { GangService } from './gangs';
import { gangInvitationCode, heistNightLootMultiplier } from './gang-apps';
import { planHeist } from './gang-heist';
import { recordBurst } from './gunfire';
import { GangCombat } from './gang-combat';
import { backfillPoliceWeapons, hasActiveEmergencyLock, reliefHandover } from './police-dispatch';
import { refreshAllNpcSprites } from './sprite-refresh';
import { RangdariService } from './rangdari';
import { GangCrimeService, GANG_FATALITY_CHANCE } from './gang-crimes';
import { EducationService, ensureEducation, isMinor } from './education';
import { ensureLifecycle, tickLifecycle } from './lifecycle';
import { ensureFamily, tickFamily, haveOrAdoptChild, continueLegacy } from './family-legacy';
import { isProtectedFromGangDeath, processNpcDeath, publishGangDeathNews } from './npc-death';
import { NightEventsService } from './night-events';
import { applyNpcRosters } from './rosters';
import { NightlifeService, alcoholLevel, canServeDrinks, nightlifeVenue, riskyNightlifeDriver } from './nightlife';
import { TaxiService, settleTaxiFare, taxiOnDuty, taxiStandFor } from './taxis';
import { GigEconomyService } from './gig-economy';
import { crimeSeverity as wantedSeverity, decayMinutes, desiredOfficers, removeBusFromState, wantedFine, wantedSentence } from './wanted';
import { candidacyBlock, courtJobBlock, expungeRecord, openCourtCase, resolveCourtChoice, type CourtChoice } from './court';
import { activeTheftCase, discoverTheft, hasVehiclePermission, isVehicleTheft, shouldNpcStealVehicle, startVehicleTheft, theftCaseForThief, vehicleUnavailableToOwner, VEHICLE_THEFT_KIND, THEFT_DISCOVERY_MINUTES } from './vehicle-theft';
import { PetService } from './pets';
import { ensureLifeExpansion, ensureFreelanceDesks, npcCareerTick, homeActivityThink, homeActivityTick, homeActivityActive, clearHomeActivity, homeDesk, residentAssigned, weekendGardenResidentThink, isWeekendGardenTime, buyGardenChaat, GARDEN_CHAAT_PRICE } from './resident-life';
import { workUnitPay } from './work-rewards';
import { safePosition } from './spawning';
import { takeLoan, prepayLoan, loanTick } from './loans';
import { roadworksTick, potholeSlowdown } from './roadworks';
import { cureFever } from './seasons';
import { applyVehicleDamage, collisionDamage, ensureVehicleDamage, type DentSide } from './vehicle-damage';
import { laneOffsetForVehicle, laneOffsetPoint, passedWaypoint, separationSteering, pedestrianAvoidance, searchSectorPoint, trafficPriority, updateDeadlock, type DeadlockSample } from './vehicle-traffic';
import { ElectionService, ensureElection, ensureMayorSecurity, electionFoodPrice, electionPhaseAt, electionScheduleText, payMayorDailySalary, type Party } from './elections';
import { addGramComment, createGramPost, createGramStory, ensureIndoreGram, gramDmNpcReply, gramDmReplyText, gramNpcReplyText, logGramActivity, markGramDmSeen, markGramDmsSeen, normalizeGramFilter, pruneIndoreGram, sendGramDm, tickNpcIndoreGram, toggleGramFollow, toggleGramLike, viewGramStory } from './indoregram';
import { datingAvailability, datingBlock, datingCallMeetup, datingChat, datingChatProposal, datingMeetupInteract, datingProposeDate, datingRead, datingRespondDate, datingRespondLike, datingRewind, datingShareNumber, datingSwipe, datingTick, datingUnmatch, ensureDating, updateProfile } from './dating';
import { AUTONOMY_PLAN_BUILDING, boostSocial, ensureLeaveBalance, influenceReadiness, INFLUENCE_TRUST, leaveOnDay, onWorkBreak, parseAutonomyRequest as parseSmartAutonomy, parseInfluenceRequest, requestWorkLeave, socialPlanKind, type InfluenceKind } from './social-influence';
import { AUTONOMY_TRUST, parseAutonomyRequest, resolvePlace, sanitiseIntent, type AutonomyIntent } from './npc-autonomy';
import { buildSmartAiContext, instaHandleFor, resolvePlace as resolveSmartPlace } from './ai-context';
import { decideShare, instagramHandleFor, isExplicitPhotoRequest, npcPersonaContext, phoneNumberFor } from './npc-persona';

type RichActor = Actor & { workDay?: number; workCount?: number; debtDay?: number; paidWork?: number; taskUntil?: number; workStarted?: number; lastCrime?: number; lastMeal?: number; lastSocial?: number; delivery?: string; inspection?: number; engagedUntil?: number; followUntil?: number; emoteUntil?: number; gangTaskDay?: number; contract?: { at: number; target: string; reward: number } };
type Goal = { zone: string; point: Point; activity: string; path: Point[]; key: string; priority?: 'need'; since?: number; stuckSince?: number; stuckPos?: Point; reroutes?: number; commute?: { vehicleId: string; stage: 'collect' | 'merge' | 'drive' | 'park'; parking: ParkingSpot }; chase?: boolean; repathAt?: number; heading?: number; progressAt?: number; progressX?: number; progressY?: number; recoverUntil?: number; deadlock?: DeadlockSample; yieldUntil?: number; abstract?: { departAt: number; arriveAt: number } };
type WorldEvent = { kind: 'fire' | 'injury' | 'gathering' | 'gang'; targetId?: string; buildingId?: string; summary?: string };
const clamp=(v:number,min=0,max=100)=>Math.max(min,Math.min(max,v));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const BURGLARY_NOTICE_RADIUS=8;
const mod=(v:number,n:number)=>((v%n)+n)%n;
let seq=0;
const uid=(prefix:string)=>`${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
const foodKeys=ALL_FOOD_MENU.map(item=>item.id) as string[];
const isEmergency=(a:Actor)=>['Police officer','Paramedic','Firefighter','Doctor','Nurse'].includes(a.job);

// Per-shop paid restock: each shop tops up only items it sells
// (SHOP_LOCATIONS), paying wholesale (half retail) from its own till
// (stock.cash). If the till cannot cover the full top-up, only what it
// covers is restocked, emptiest lines first; other shops are unaffected.
export function restockShop(shopId:string,stock:Record<string,number>,npcCount=0):number{
  if(!stock)return 0;
  let cash=Number.isFinite(stock.cash)?Math.max(0,stock.cash):0,spent=0;
  const slow=new Set(["wedding_ring","gold_ring","mangalsutra","necklace","earrings","bangles","bracelet","pistol","revolver","shotgun","rifle","smg","riot_shield","kevlar_vest","night_goggles"]);
  const items=Object.keys(SHOP_LOCATIONS).filter(item=>(SHOP_LOCATIONS[item]||[]).includes(shopId));
  if(["cafe","bar","pub","nightclub","dominos","wendys"].includes(shopId))items.push("ingredients");
  const capacity=capacityPlan(shopId);
  const plan=items.map(item=>{
    const current=Number.isFinite(stock[item])?Math.max(0,stock[item]):0;
    const cap=item==="smoke_grenade"?24:slow.has(item)?6:item==="ingredients"?300:capacity?capacity.restockCap:['dominos','wendys'].includes(shopId)?240:120;
    const add=item==="smoke_grenade"?4:slow.has(item)?1:shopId==="cafe"&&item==="water"?20+npcCount:capacity?capacity.restockAdd:['dominos','wendys'].includes(shopId)?60:20;
    const price=item==="ingredients"?10:(SHOP_ITEMS[item]?.price??ALL_FOOD_MENU.find(m=>m.id===item)?.price??0);
    return{item,current,cap,desired:Math.max(0,Math.min(cap,current+add)-current),unit:Math.max(1,Math.ceil(price/2))};
  }).filter(x=>x.desired>0).sort((a,b)=>(a.current/a.cap)-(b.current/b.cap)||a.item.localeCompare(b.item));
  for(const x of plan){const qty=Math.min(x.desired,Math.floor(cash/x.unit));if(qty<=0)continue;stock[x.item]=x.current+qty;cash-=qty*x.unit;spent+=qty*x.unit;}
  stock.cash=cash;return spent;
}
export class Simulation {
  state: WorldState;
  notices: Notice[]=[];
  private goals=new Map<string,Goal>();
  private inputs=new Map<string,{dx:number;dy:number;ttl:number;run:boolean}>();
  private restaurant: RestaurantService;
  private underworld: UnderworldService;
  private policePatrols: PolicePatrols;
  private gangs: GangService;
  private gangCombat: GangCombat;
  private rangdari: RangdariService;
  private gangCrimes: GangCrimeService;
  private education: EducationService;
  private nightEvents: NightEventsService;
  private nightlife: NightlifeService;
  private taxis: TaxiService;
  private ibus: IBusService;
  private gigs: GigEconomyService;
  private pets: PetService;
  private relationships: RelationshipsService;
  private elections: ElectionService;
  private patelRepairs: PatelRepairService;
  private accidents: AccidentSceneService;
  private vehiclePositions=new Map<string,Point>();
  private collisionCooldowns=new Map<string,number>();
  private lastRoofAuditAt=-Infinity;
  private brainTime=0;private brainCursor=0;private gramTime=0;private datingTime=0;
  private lightBrainBuckets=new Map<string,number>();
  private pathBudgetLeft=Number.POSITIVE_INFINITY;
  private pendingGoals=new Map<string,{zone:string;point:Point;activity:string;priority?:'need';queuedAt:number}>();
  private staleActivitySince=new Map<string,{activity:string;since:number}>();
  private watchdogAt=-Infinity;
  /** Activation diagnostics (also asserted by the town450 stress test). */
  activationStats={abstractCommutes:0,deferredPaths:0,watchdogThinks:0,watchdogArrivals:0};
  private lastBrainAt=new Map<string,number>();
  private economyTime=0;private lastEconomyDay=-1;private townLifeDay=-1;private lastEnsureAt=-Infinity;
  private pendingAffection=new Map<string,{from:string;to:string;action:string;until:number}>();
  private failedRoutes=new Map<string,{key:string;until:number;attempts:number;firstAt:number}>();
  private conversationHolds=new Map<string,Map<symbol,{playerId:string;until:number;activity:string}>>();
  private busyConversations=new Map<string,{replies:number;lastTurnAt:number;cooldownUntil:number;panelCooldownUntil?:number}>();
  private conversationPanels=new Map<string,{npcId:string;key:symbol;activity:string}>();
  private tickActors?:RichActor[];
  private weatherDay=-Infinity;private weatherValue?:ReturnType<typeof weatherForDay>;
  private weather(){const day=Math.floor(this.state.minutes/1440);if(day!==this.weatherDay){this.weatherDay=day;this.weatherValue=weatherForDay(day);}return this.weatherValue!;}
  private tickNpcs?:RichActor[];
  private rosterCache?:{ids:string[];npcs:RichActor[];jobLengths:number[];indexes:Map<string,number>;sortedIndexes:Map<string,number>};
  private anchorCache=new Map<string,{props:unknown;length:number;point:Point;sleepBedId?:string}>();
  private thinkMemo=new Map<string,{at:number;activity:string;zone:string;shift:boolean;rest:boolean;goalKey?:string}>();
  private stepCapOverride?:number;
  private thinkMemoMinutes=6;
  private tickNpcIndexes?:Map<string,number>;
  private tickSortedNpcIndexes?:Map<string,number>;
  // Perf budget: strict route-computation cap per step with a staggered
  // queue, per-step spatial grids for separation, abstract (phase-
  // through) commute beyond the 35-tile full-sim tier, and a watchdog.
  private pathBudget=new PathBudget<{actorId:string;zone:string;point:Point;activity:string;priority?:'need'}>(18);
  private watchdog=new PerfWatchdog(50);
  private tickGrid=new SpatialGrid<RichActor>(4);
  private tickVehicleGrid=new SpatialGrid<Vehicle>(6);
  private tickVehicleById=new Map<string,Vehicle>();
  private tickOnlinePlayers:Actor[]=[];
  private inStep=false;
  private stepPathLimit=18;
  private drainingPaths=false;
  private pendingDepartures=new Map<string,{key:string;readyAt:number}>();
  private stuckWatch=new Map<string,{x:number;y:number;zone:string;since:number}>();
  private lastStuckSweepAt=-Infinity;
  private slowTime=0;
  private gridScratch:RichActor[]=[];
  private vehicleScratch:Vehicle[]=[];
  perfWatchdog(){return this.watchdog.snapshot(this.pathBudget);}
  constructor(state?:WorldState){
    this.state=state||createState();
    // Old saves could be at 10x/20x (or slow-motion); clamp to 1x/3x/5x.
    this.state.speed=normalizeGameSpeed(this.state.speed);
    migrateResidents(this.state);
    migrateTownLayout(this.state);
    for(const npc of Object.values(this.state.npcs)) npc.scheduleOffset ??= scheduleOffsetFor(npc.id);
    for(const pl of Object.values(this.state.players||{})) if(Array.isArray((pl as any).phoneApps)) (pl as any).phoneApps=(pl as any).phoneApps.filter((a:string)=>a!=='nightlife'&&a!=='shops');
    this.state.players ||= {}; backfillFurniture(this.state); // saves store only non-default furniture zones
    removeBusFromState(this.state);ensureCommuterVehicles(this.state);migrateParking(this.state);ensureVehicleDamage(this.state);
    if(migrateLayouts(this.state)){
      const relocate=(zone:string,point:Point)=>{
        const props=this.props(zone);if(isOpen(zone,point.x,point.y,props))return;
        if(zone!=='town'){Object.assign(point,standAt(zone,point,props));return;}
        // A moved plot can cover an old saved street position. Find the nearest
        // open street position once during migration, preserving the resident.
        for(let radius=1;radius<=32;radius++)for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
          if(Math.abs(dx)!==radius&&Math.abs(dy)!==radius)continue;
          const x=Math.round(point.x)+dx,y=Math.round(point.y)+dy;
          if(isOpen(zone,x,y)){Object.assign(point,{x,y});return;}
        }
      };
      for(const actor of this.actors())relocate(actor.zone,actor);
      for(const vehicle of this.state.vehicles)relocate('town',vehicle);
      for(const animal of this.state.animals)relocate(animal.zone,animal);
    }
    this.state.socialPlans||=[];
    ensureUnderworldFixtures(this.state);
    ensureGangWorld(this.state);
    for(const a of this.actors()){a.relationships||={};for(const r of Object.values(a.relationships)){r.memories=Array.isArray(r.memories)?r.memories.filter(m=>typeof m==='string').slice(-32):[];r.history=Array.isArray(r.history)?r.history.filter(t=>t&&(t.from==='player'||t.from==='npc')&&typeof t.text==='string'&&Number.isFinite(t.at)).map(t=>({at:t.at,from:t.from,text:t.text.slice(0,240)})).slice(-20):[];}a.contacts||=[];a.inventory||={};a.needs||=freshNeeds();a.needs.water=Number.isFinite(a.needs.water)?clamp(a.needs.water):85;a.wanted||=0;a.debt||=0;a.crimeMemory||=[];const spouse=Object.entries(a.relationships).find(([,r])=>r.status==='married');if(spouse)a.marriedTo=spouse[0];if(this.state.players[a.id]&&a.online===false&&a.suspendedAt===undefined)a.suspendedAt=this.state.minutes;if(a.zone!=='tailor')delete a.underworldAccess;}
    for(const actor of this.actors())this.restorePosition(actor);
    this.roofAudit();
    this.pets=new PetService(this.state);
    this.relationships=new RelationshipsService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),props:z=>this.props(z),say:(id,text)=>this.say(id,text),stop:id=>this.goals.delete(id),dine:a=>this.restaurant.serve(a),transaction:(a,amount,reason)=>this.transaction(a,amount,reason)});
    this.restoreCrimeRecords();
    for(const player of Object.values(this.state.players)){
      restoreWorkplaceFineHistory(this.state,player);
      if(ownsHome(player,player.home)&&!player.ownedHomes?.includes(player.home))(player.ownedHomes||=[]).push(player.home);
    }
    // Earlier nightlife saves charged medical treatment before the ambulance
    // arrived. Preserve that payment when resuming an outstanding medical call.
    for(const incident of this.state.incidents){
      if(incident.kind!=='injury'||['treated','resolved'].includes(incident.status))continue;
      const intox=incident.actorId?this.actor(incident.actorId)?.intoxication:undefined;
      const savedBlackout=(intox?.peak||0)>=100&&(intox?.blackoutUntil||0)>incident.at;
      if(savedBlackout||this.state.ledger.some(entry=>entry.actor===incident.actorId&&entry.at>=incident.at&&entry.reason==='Alcohol blackout medical treatment'))incident.treatmentPrepaid=true;
    }
    ensureLifeExpansion(this.state);
    this.aidRestartCatchUp();
    ensureElection(this.state);ensureMayorSecurity(this.state);
    // About 5% of the town is unemployed. Top up with brand-new residents
    // only after elections/guards settle the final population, then house
    // them at Community Aid Bhavan with reserved beds and freelance desks.
    if(ensureUnemployedShare(this.state)){ensureAidHousing(this.state);}
    ensureFreelanceDesks(this.state);ensureIndoreGram(this.state);ensureDating(this.state);
    // Expansion spawns emergency/company vehicles after the first parking
    // pass; park them now so a save/reload does not move them again.
    migrateParking(this.state);
    applyNpcRosters(this.state);
    ensureEducation(this.state); ensureLifecycle(this.state); ensureFamily(this.state); ensureMuslimResidents(this.state);
    // Phase 3: top the settled town up to ~450 named residents once
    // (family households, students, taxi/iBus drivers, vehicle owners).
    // Venue-agnostic seeding, so Phase 1/2 buildings are picked up too.
    if(ensureTown450(this.state)){ensureFreelanceDesks(this.state);applyNpcRosters(this.state);migrateParking(this.state);ensureIndoreGram(this.state);ensureDating(this.state);}
    ensureRentals(this.state);rentalTick(this.state);
    this.restaurant=new RestaurantService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop:id=>{if(!this.state.npcs[id]?.urgentNeed)this.goals.delete(id);},activeShift:a=>this.activeShift(a),transaction:(a,amount,reason,incomeKind,businessId)=>this.transaction(a,amount,reason,incomeKind,businessId),eat:(a,item)=>this.eat(a,item),say:(id,text)=>this.say(id,text),props:zone=>this.props(zone)});
    this.underworld=new UnderworldService(this.state,{transaction:(a,amount,reason)=>this.transaction(a,amount,reason),alert:(a,bid)=>{this.recordCrime(a,'burglary at '+(building(bid)?.name||bid));},say:(id,text)=>{this.say(id,text);},stop:id=>{this.goals.delete(id);this.inputs.delete(id);}});
    this.policePatrols=new PolicePatrols(this.state,{onDuty:a=>this.activeShift(a),goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop:id=>{this.goals.delete(id);delete this.state.npcs[id]?.target;delete this.state.npcs[id]?.targetZone;}});
    const stop=(id:string)=>{this.goals.delete(id);this.inputs.delete(id);const actor=this.actor(id);if(actor){delete actor.target;delete actor.targetZone;}};
    this.gigs=new GigEconomyService(this.state,{transaction:(a,amount,reason,kind)=>this.transaction(a,amount,reason,kind as any),say:(id,text)=>this.say(id,text),stop:id=>{this.goals.delete(id);this.inputs.delete(id);}});
    this.taxis=new TaxiService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text),props:z=>this.props(z),settleFare:(fare,ride)=>{settleTaxiFare(this.state,fare,ride);}});
    this.ibus=new IBusService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text)});
    this.nightlife=new NightlifeService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason,businessId)=>this.transaction(a,amount,reason,undefined,businessId),say:(id,text)=>this.say(id,text),props:z=>this.props(z),activeShift:(a,at,lead)=>this.activeShift(a,at,lead),restWindow:(a,at=this.state.minutes)=>npcRestWindow(a,at,this.npcIndex(a.id)),requestRide:(a,destination)=>{this.taxis.command(a,{type:'bookTaxi',destinationId:destination});return !!a.taxiRideId;},blackout:a=>{
      this.injure(a,Math.max(0,a.needs.health-20),'alcohol blackout');
      const call=this.state.incidents.find(i=>i.kind==='injury'&&i.actorId===a.id&&!['treated','resolved'].includes(i.status));
      if(call&&!call.treatmentPrepaid){const paid=Math.min(250,Math.max(0,a.cash));if(paid)this.transaction(a,-paid,'Alcohol blackout medical treatment');a.debt=(a.debt||0)+250-paid;call.treatmentPrepaid=true;}
    }});
    backfillPoliceWeapons(this.state); refreshAllNpcSprites(this.state);
    this.gangCombat=new GangCombat(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,injure:(a,d,reason)=>this.injure(a,d,reason),crime:(a,k,target)=>this.recordCrime(a,k,target),arrest:a=>this.arrest(a),visible:(a,b)=>this.visible(a,b),news:(title,body)=>this.news(title,body),notify:text=>this.broadcast(text),fatalBlow:(a,target)=>this.gangFatalBlow(a,target)});
    this.elections=new ElectionService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,injure:(a,d,reason)=>this.injure(a,d,reason),crime:(a,k,target)=>this.recordCrime(a,k,target),news:(title,body)=>this.news(title,body),broadcast:text=>this.broadcast(text),activeShift:a=>this.activeShift(a)});
    this.nightEvents=new NightEventsService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,say:(id,text)=>this.say(id,text),crime:(a,k,target)=>this.recordCrime(a,k,target),heat:(id,amount)=>this.gangCombat.heat(id,amount),transaction:(a,amount,reason)=>this.transaction(a,amount,reason)});
    this.gangs=new GangService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason,kind)=>this.transaction(a,amount,reason,kind),say:(id,text)=>this.say(id,text),crime:(a,k,target)=>this.recordCrime(a,k,target),heat:(id,amount)=>this.gangCombat.heat(id,amount),startClash:a=>this.gangCombat.startClash(a),clashComplete:(a,mission)=>this.gangCombat.clashComplete(a,mission),gateUsed:(a,id)=>this.gangCombat.observeGate(a,id)});
    this.patelRepairs=new PatelRepairService(this.state,{goal:(a,z,point,activity)=>this.setGoal(a,z,point,activity),stop,say:(id,text)=>this.say(id,text)});
    this.accidents=new AccidentSceneService(this.state,{goal:(a,z,point,activity)=>this.setGoal(a,z,point,activity),stop,say:(id,text)=>this.say(id,text),charge:(a,amount,reason)=>{const cash=Math.min(Math.max(0,a.cash),amount);a.cash-=cash;const bank=Math.min(Math.max(0,a.bank),amount-cash);a.bank-=bank;a.debt=(a.debt||0)+(amount-cash-bank);this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:-amount,reason});this.state.ledger=this.state.ledger.slice(-500);},police:(scene)=>{const officer=Object.values(this.state.npcs).find(o=>o.job==='Police officer'&&this.activeShift(o)&&!scene.driverIds.includes(o.id)&&o.needs.health>30&&o.jailUntil<=this.state.minutes&&o.hospitalUntil<=this.state.minutes);if(!officer)return undefined;this.setGoal(officer,'town',{x:scene.x+2.2,y:scene.y-1},'Accident spot par police jaanch');officer.speech={text:'Police! Accident ki jaanch hogi, sab yahi ruko!',until:this.state.minutes+3};return officer.id;}});
    this.gangCrimes=new GangCrimeService(this.state,{goal:(a,z,point,activity)=>this.setGoal(a,z,point,activity),stop,crime:(a,k,target)=>this.recordCrime(a,k,target),news:(t,b,suspect)=>this.news(t,b,suspect),heat:(id,amount)=>this.gangCombat.heat(id,amount),say:(id,text)=>this.say(id,text)});
    this.education=new EducationService(this.state,{goal:(a,z,point,activity)=>this.setGoal(a,z,point,activity),stop,say:(id,text)=>this.say(id,text)});
    this.rangdari=new RangdariService(this.state,{transaction:(a,amount,reason,kind)=>this.transaction(a,amount,reason,kind),crime:(a,k,target)=>this.recordCrime(a,k,target),heat:(id,amount)=>this.gangCombat.heat(id,amount),say:(id,text)=>this.say(id,text),broadcast:text=>this.broadcast(text),news:(title,body)=>this.news(title,body),injure:(a,d,reason)=>this.injure(a,d,reason),goal:(a,z,point,activity)=>this.setGoal(a,z,point,activity)});
    for(const actor of this.actors()){
      const incident=this.state.incidents.find(i=>i.kind==='injury'&&i.actorId===actor.id&&['returning','transporting','escorting'].includes(i.status));
      if(incident){
        actor.medicalIncidentId=incident.id;
        const vehicle=this.state.vehicles.find(v=>v.id===incident.vehicleId),medic=this.actor(incident.responderId||'');
        if(incident.status==='transporting'&&vehicle&&medic&&distance(actor,vehicle)<3){actor.ridingVehicleId=vehicle.id;Object.assign(actor,{zone:vehicle.zone,x:vehicle.x,y:vehicle.y,activity:'Ambulance transport'});}
        else {delete actor.ridingVehicleId;if(incident.status==='transporting'&&(!vehicle||distance(actor,vehicle)>=3)){incident.status='reported';delete incident.vehicleId;delete actor.medicalIncidentId;}}
      }else {if(actor.medicalIncidentId||this.state.vehicles.some(v=>v.id===actor.ridingVehicleId&&v.kind==='ambulance'))delete actor.ridingVehicleId;delete actor.medicalIncidentId;}
    }
    // A long-running save arrives with unbounded finished history
    // (incidents, emergency calls, aid ledger, relationships...).
    // Cap it on load; active work is never dropped.
    pruneStateArrays(this.state);
  }
  private actors():RichActor[]{return this.tickActors||[...Object.values(this.state.players),...Object.values(this.state.npcs)] as RichActor[];}
  private roster(){
    const cached=this.rosterCache,npcs=this.state.npcs;
    if(cached&&cached.ids.length===Object.keys(npcs).length){
      let valid=true;
      for(let i=0;i<cached.ids.length;i++){
        const npc=npcs[cached.ids[i]];
        if(npc!==cached.npcs[i]||String((npc as any).job||'').length!==cached.jobLengths[i]){valid=false;break;}
      }
      if(valid)return cached;
    }
    const ids=Object.keys(npcs);
    const byJobLength=[...ids].sort((a,b)=>String((npcs[a] as any).job||'').length-String((npcs[b] as any).job||'').length);
    const roster={
      ids,npcs:ids.map(id=>npcs[id]) as RichActor[],
      jobLengths:ids.map(id=>String((npcs[id] as any).job||'').length),
      indexes:new Map(byJobLength.map((id,index)=>[id,index])),
      sortedIndexes:new Map([...ids].sort().map((id,index)=>[id,index])),
    };
    this.rosterCache=roster;
    return roster;
  }
  private npcIndex(id:string,sorted=false):number{return (sorted?this.tickSortedNpcIndexes:this.tickNpcIndexes)?.get(id)??(sorted?Object.keys(this.state.npcs).sort():Object.keys(this.state.npcs)).indexOf(id);}
  private actor(id:string):RichActor|undefined{return (this.state.players[id]||this.state.npcs[id]) as RichActor|undefined;}
  private props(zone:string){return zone==='town'?STREET_PROPS:this.state.furniture[zone]||building(zone)?.interior.props||[];}
  /** Roof audit: koi NPC/vehicle building footprint (chhat) par nahi
   *  reh sakta. Migration/steering se wahan pahuncha actor nearest
   *  door/street par rescue hota hai, vehicle road par. */
  private roofAudit(){
    this.lastRoofAuditAt=this.state.minutes;
    for(const a of this.actors()){
      if(a.zone!=='town'||a.vehicle||a.ridingVehicleId)continue;
      if(!insideBuildingFootprint(a))continue;
      const door=TOWN.buildings.map(b=>b.door).sort((x,y)=>distance(a,x)-distance(a,y))[0];
      const spot=door&&distance(a,door)<=14?door:nearestOpenTownPoint(a,this.props('town'));
      Object.assign(a,spot);this.goals.delete(a.id);delete a.target;delete a.targetZone;
      if(this.state.npcs[a.id])a.activity='Standing';
    }
    for(const v of this.state.vehicles){
      if(v.zone!=='town'||!insideBuildingFootprint(v))continue;
      const road=roadPointNear(v);v.x=road.x;v.y=road.y;delete v.parking;delete v.parkingTarget;
      const driver=this.actor(v.driver||'');
      if(driver&&driver.vehicle===v.id){driver.zone='town';driver.x=road.x;driver.y=road.y;this.goals.delete(driver.id);}
    }
  }
  private restorePosition(actor:Actor){
    const ambulance=actor.medicalIncidentId&&this.state.vehicles.find(v=>v.id===actor.ridingVehicleId&&v.kind==='ambulance');
    if(ambulance){Object.assign(actor,{zone:ambulance.zone,x:ambulance.x,y:ambulance.y,activity:'Ambulance transport'});return;}
    if(actor.jailUntil>this.state.minutes&&(actor.zone!=='police'||!isOpenHoldingCell(actor.x,actor.y,this.props('police')))){
      actor.zone='police';Object.assign(actor,safePosition('police',{x:20.5,y:6.5},this.props('police')));
      this.inputs.delete(actor.id);
    }
    if(actor.zone!=='town'&&!building(actor.zone)){
      actor.zone=actor.jailUntil>this.state.minutes?'police':actor.hospitalUntil>this.state.minutes?'hospital':building(actor.home)?actor.home:'playerhome';
      Object.assign(actor,building(actor.zone)!.interior.spawn);
    }
    if(!isOpen(actor.zone,actor.x,actor.y,this.props(actor.zone))){
      Object.assign(actor,safePosition(actor.zone,actor,this.props(actor.zone)));
      delete actor.target;delete actor.targetZone;this.goals.delete(actor.id);this.inputs.delete(actor.id);
      if(actor.vehicle){const vehicle=this.state.vehicles.find(item=>item.id===actor.vehicle);if(vehicle&&vehicle.driver===actor.id){vehicle.zone=actor.zone;vehicle.x=actor.x;vehicle.y=actor.y;}}
    }
  }
  private restoreCrimeRecords(){
    for(const actor of this.actors()){
      actor.wanted=Number.isFinite(actor.wanted)?clamp(Math.floor(actor.wanted),0,5):0;
      let restoredWanted=actor.wanted;
      for(const memory of actor.crimeMemory||[]){
        memory.witnessIds=[...new Set((memory.witnessIds||[]).filter(id=>typeof id==='string'))];
        const recordedSeverity=Number.isFinite(memory.wantedPoints)&&(memory.wantedPoints||0)>0;
        memory.wantedPoints=recordedSeverity?clamp(Math.floor(memory.wantedPoints!),1,5):this.crimeSeverity(memory.kind);
        if(!Number.isFinite(memory.resolvedAt))delete memory.resolvedAt;
        // Older saves have no settled marker. A cleared actor's established
        // identified history remains visible without becoming a fresh warrant.
        if(memory.resolvedAt===undefined&&memory.identified&&actor.wanted===0){
          if(recordedSeverity)restoredWanted+=memory.wantedPoints;
          else memory.resolvedAt=this.state.minutes;
        }
      }
      actor.wanted=clamp(restoredWanted,0,5);
      for(const incident of this.state.incidents)if(incident.kind==='crime'&&incident.suspectId===actor.id){
        const memory=actor.crimeMemory?.find(item=>item.id===incident.crimeMemoryId);
        if(memory?.resolvedAt!==undefined||incident.identified&&actor.wanted===0){incident.status='resolved';delete incident.responderId;}
      }
    }
  }
  private crimeSeverity(kind:string){return wantedSeverity(kind);}
  private bankNearby(actor:Actor):boolean{
    if(actor.zone==='bank')return true;
    if(actor.zone!=='town')return false;
    const bankDoor=building('bank')!.door,atm=STREET_PROPS.find(prop=>prop.kind==='atm');
    return distance(actor,bankDoor)<=4||!!atm&&propDistance(actor,atm)<=4;
  }
  private say(id:string,text:string){this.notices.push({playerId:id,text});if(this.notices.length>120)this.notices.shift();return text;}
  private employmentHooks(){return {transaction:(a:Actor,amount:number,reason:string)=>this.transaction(a,amount,reason,amount>0?'work':undefined),say:(id:string,text:string)=>this.say(id,text)};}
  private remember(a:Actor,other:string,text:string){const r=this.relation(a,other);const clean=text.trim().slice(0,280);if(!clean||r.memories.at(-1)===clean)return;r.memories.push(clean);r.memories=r.memories.slice(-32);}
  private relation(a:Actor,id:string):Relationship{const r=a.relationships[id]||=( {trust:35,affection:5,attraction:0,status:'acquaintance',memories:[],conversations:0,history:[]} );r.memories??=[];r.history??=[];if(r.status==='acquaintance')r.conversations??=0;return r;}
  private conversationAvailable(p:Actor,n:Actor){
    return p.online!==false&&p.zone===n.zone&&distance(p,n)<=5&&!p.vehicle&&!n.vehicle&&p.needs.health>=15&&n.needs.health>=15&&!p.jailUntil&&!p.hospitalUntil&&!n.jailUntil&&!n.hospitalUntil&&!this.state.incidents.some(i=>!['resolved','treated','extinguished'].includes(i.status)&&(i.responderId===n.id||i.actorId===n.id||i.suspectId===n.id||i.kind==='fire'&&i.zone===n.zone));
  }
  conversationAvailability(playerId:string,npcId:string):{available:boolean;busy:boolean;briefReply:boolean;activity:string;remainingReplies:number;reason:string}{
    const p=this.state.players[playerId],n=this.state.npcs[npcId];
    if(!p||!n)return {available:false,busy:false,briefReply:false,activity:'unavailable',remainingReplies:0,reason:'This resident is unavailable.'};
    const heldActivity=this.conversationHolds.get(n.id)?.values().next().value?.activity;
    const activity=this.goals.get(n.id)?.activity||heldActivity||n.activity;
    const busy=this.activeShift(n as RichActor)||this.restaurant.manages(n.id)||/cooking|buying|eating|sleeping|showering|delivering|delivery|collecting|carrying|sorting|repairing|sewing|cleaning|treating|consulting|checking|preparing|serving|coding|reviewing|patrolling|meeting (?!neighbours)/i.test(activity);
    let budget=this.busyConversations.get(n.id);
    const held=[...(this.conversationHolds.get(n.id)?.values()||[])].some(hold=>hold.until>Date.now());
    if(budget&&!held&&Date.now()>=Math.max(budget.cooldownUntil,budget.lastTurnAt+30000)){budget.replies=0;budget.cooldownUntil=0;if(Date.now()>=(budget.panelCooldownUntil||0)){this.busyConversations.delete(n.id);budget=undefined;}}
    const remainingReplies=busy?Math.max(0,2-(budget?.replies||0)):Number.MAX_SAFE_INTEGER;
    let reason='';
    if(!this.conversationAvailable(p,n))reason=n.vehicle?'Let me park first. We can talk when I’m on foot.':n.jailUntil||n.hospitalUntil||n.needs.health<15?'I can’t talk right now. Please come back later.':'I can’t stop right now. Catch me nearby when I’m free.';
    else if(busy&&budget&&(budget.cooldownUntil>Date.now()||budget.replies>=2))reason=`I need to get back to ${activity.toLowerCase()}. Let’s catch up later.`;
    return {available:!reason,busy,briefReply:busy,activity,remainingReplies,reason};
  }
  private endConversationPanel(playerId:string){
    const panel=this.conversationPanels.get(playerId);if(!panel)return;
    this.conversationPanels.delete(playerId);this.conversationHolds.get(panel.npcId)?.delete(panel.key);
    const n=this.state.npcs[panel.npcId];if(n&&!this.conversationHeld(n)&&n.activity.startsWith('Talking with '))n.activity=panel.activity;
  }
  private openConversationPanel(playerId:string,npcId:string):string|undefined{
    const previous=this.conversationPanels.get(playerId);
    if(previous?.npcId===npcId&&(this.conversationHolds.get(npcId)?.get(previous.key)?.until||0)>Date.now())return;
    this.endConversationPanel(playerId);
    const p=this.state.players[playerId],n=this.state.npcs[npcId],availability=this.conversationAvailability(playerId,npcId);
    if(!p||!n||!availability.available)return availability.reason;
    if(availability.busy){const budget=this.busyConversations.get(n.id)||{replies:0,lastTurnAt:Date.now(),cooldownUntil:0,panelCooldownUntil:0};if((budget.panelCooldownUntil||0)>Date.now())return 'I need to keep moving. We can have a quick word, but I can’t stop again yet.';budget.panelCooldownUntil=Date.now()+50000;this.busyConversations.set(n.id,budget);}
    let holds=this.conversationHolds.get(n.id);if(!holds){holds=new Map();this.conversationHolds.set(n.id,holds);}
    const key=Symbol();holds.set(key,{playerId,until:Date.now()+(availability.busy?20000:60000),activity:availability.activity});
    this.conversationPanels.set(playerId,{npcId,key,activity:availability.activity});n.activity='Talking with '+p.name;
  }
  /** Keep an available nearby resident present while their network reply is pending. */
  beginConversation(playerId:string,npcId:string):()=>void{
    const p=this.state.players[playerId],n=this.state.npcs[npcId];
    if(!p||!n)return ()=>{};
    const availability=this.conversationAvailability(playerId,npcId);if(!availability.available)return ()=>{};
    if(availability.busy){const budget=this.busyConversations.get(n.id)||{replies:0,lastTurnAt:Date.now(),cooldownUntil:0};budget.replies++;budget.lastTurnAt=Date.now();this.busyConversations.set(n.id,budget);}
    let holds=this.conversationHolds.get(n.id);if(!holds){holds=new Map();this.conversationHolds.set(n.id,holds);}
    const key=Symbol(),hold={playerId,until:Date.now()+75000,activity:availability.activity};holds.set(key,hold);n.activity='Talking with '+p.name;
    let released=false;
    return ()=>{if(!released){released=true;const budget=this.busyConversations.get(n.id),finished=availability.busy&&budget&&budget.replies>=2;if(finished){budget.cooldownUntil=Date.now()+30000;for(const panelPlayerId of [...this.conversationPanels.keys()])if(this.conversationPanels.get(panelPlayerId)?.npcId===n.id)this.endConversationPanel(panelPlayerId);}hold.until=Math.min(hold.until,Date.now()+(finished?0:availability.busy?3000:8000));if(finished){n.activity=availability.activity;this.conversationHeld(n);}}};
  }
  private conversationHeld(n:Actor):boolean{
    const holds=this.conversationHolds.get(n.id);if(!holds)return false;
    let held=false,resumeActivity='';
    for(const [key,hold]of holds){const p=this.state.players[hold.playerId];if(hold.until<=Date.now()||!p||!this.conversationAvailable(p,n)){holds.delete(key);resumeActivity=hold.activity;}else{held=true;n.activity='Talking with '+p.name;}}
    if(!holds.size){this.conversationHolds.delete(n.id);if(n.activity.startsWith('Talking with ')&&resumeActivity)n.activity=resumeActivity;}
    return held;
  }
  private conversationProgress(p:Actor,n:Actor,text:string,trustDelta:number,affectionDelta=0):boolean{
    const r=this.relation(n,p.id),own=this.relation(p,n.id),trust=clamp(Number.isFinite(trustDelta)?trustDelta:0,-10,4),affection=clamp(Number.isFinite(affectionDelta)?affectionDelta:0,-8,4);
    // Disrespect has consequences immediately. Positive progress is paced per pair,
    // across greetings and generated dialogue, and survives saving/reconnecting.
    if(trust<0)r.trust=clamp(r.trust+trust);
    if(affection<0)r.affection=clamp(r.affection+affection);
    const normalized=text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,'').replace(/\s+/g,' ').slice(0,700);
    if(trust<0||text.trim()&&!normalized||isNumberRequest(text)||r.lastConversationAt!==undefined&&this.state.minutes-r.lastConversationAt<CONVERSATION_INTERVAL||normalized&&r.lastConversationText===normalized)return false;
    r.firstConversationAt??=this.state.minutes;r.lastConversationAt=this.state.minutes;r.lastConversationText=normalized;
    r.conversations=conversationCount(r)+1;r.trust=clamp(r.trust+Math.max(0,trust));r.affection=clamp(r.affection+Math.max(0,affection));
    own.firstConversationAt??=this.state.minutes;own.lastConversationAt=this.state.minutes;own.lastConversationText=normalized;own.conversations=conversationCount(own)+1;own.trust=clamp(own.trust+Math.max(0,trust));
    return true;
  }
  private transaction(a:Actor,amount:number,reason:string,incomeKind?:'work'|'freelance'|'tip'|'commission'|'mission'|'gig',businessId?:string){
    this.relationships?.coverNpcPurchase(a,amount,reason);
    if(incomeKind&&amount>0)a.earnedIncome=(a.earnedIncome||0)+amount;
    // Taxi fare reservation is escrow, not business revenue: it is split
    // 70% driver / 30% Patel Motors till only on completion
    // (settleTaxiFare), and refunded whole before boarding. Crediting a
    // till here as well minted the fare a second time.
    if(amount<0&&(businessId==='telecom'||/mobile recharge/i.test(reason))){const _aid=this.state.communityAid??=createCommunityAid();const _day=Math.floor(this.state.minutes/1440);_aid.balance=(_aid.balance??0)-amount;recordAidIncome(_aid,_day,-amount);(_aid.ledger??=[]).push({day:_day,source:a.id,destination:'community-aid',amount:-amount,reason:'Department revenue (Community Aid) — Mobile Recharge (Sarkari Telecom)'});}
    else if(amount<0&&/fine|challan|medical bill|education fees/i.test(reason)){const _aid=this.state.communityAid??=createCommunityAid();const _day=Math.floor(this.state.minutes/1440);_aid.balance=(_aid.balance??0)-amount;recordAidIncome(_aid,_day,-amount);(_aid.ledger??=[]).push({day:_day,source:a.id,destination:'community-aid',amount:-amount,reason:'Fine / sarkari fees (Community Aid)'});}
    else if(amount<0&&!/^Taxi fare (reservation|refund)/.test(reason)&&(businessId||/restaurant|cafe|food|meal|delivery|packed|nightlife|bar|pub|club|alcohol|drink|cocktail|entry|cover|shop|grocer|pharmacy|clothing|gun|dealership|vehicle|garage|repair|petrol|fuel|taxi|bus|hotel|tailor|cinema|laundry|ticket|recharge|ring|jewell|hospital|medicine|tuition|multiplex|movie|groceries|home purchase|bigger ghar|furniture/i.test(reason))){const _day=Math.floor(this.state.minutes/1440);
      // Attribute the sale to the business that earned it, not wherever the
      // buyer happens to stand (packed lunch eaten at the office is still
      // cafe revenue; a recharge is telecom revenue).
      const _biz=businessId||(/packed|restaurant|cafe|food|meal|delivery/i.test(reason)?'cafe':/grocer|groceries/i.test(reason)?'grocer':/recharge/i.test(reason)?'telecom':/ring|jewell/i.test(reason)?'sarafa':/hospital|medicine/i.test(reason)?'hospital':/multiplex|movie|cinema|ticket/i.test(reason)?'multiplex':/home purchase|bigger ghar/i.test(reason)?'housing':a.zone||'town');
      this.state.businessRevenue??={};const _k=_day+':'+_biz;this.state.businessRevenue[_k]=(this.state.businessRevenue[_k]||0)-amount;const _stock=this.state.stock?.[_biz];if(_stock)_stock.cash=(_stock.cash||0)-amount;}
    // Salaried work: the employer/department funds the GROSS amount (no
    // money from thin air). The single salary tax (5% design rate) is
    // deducted to Community Aid and 2% PF to the pension fund; only the
    // net is credited, and the ledger reason carries the full payslip
    // breakup so WorkPlace, ledger and cash always agree.
    let net=amount;if(incomeKind==='work'&&amount>0&&!a.gangResident){const aid=this.state.communityAid??=createCommunityAid();const taxRate=salaryTaxRateOf(aid);const tax=retainSalaryTax(aid,Math.floor(this.state.minutes/1440),a,amount);const pf=deductPF(this.state,a,amount);net=amount-tax-pf;reason=`${reason} (gross ₹${amount} · salary tax ${Math.round(taxRate*100)}% ₹${tax} to Community Aid · PF 2% ₹${pf} · net ₹${net})`;if(isPublicWorkplace(a.workplace)){// Sarkari department salary: Community Aid fund pays the gross.
    // Department till is never charged and money never comes from thin
    // air: if the fund is short it borrows from the community bank and
    // the debt is visible in the ledger.
    const _day=Math.floor(this.state.minutes/1440);ensureAidFunds(aid,_day,amount);
    aid.balance=(aid.balance??0)-amount;recordAidSpend(aid,_day,amount);(aid.ledger??=[]).push({day:_day,source:'community-aid',destination:a.id,amount,reason:`Department salary (Community Aid) — ${departmentLabel(a.workplace)}`});}else{const emp=a.workplace?this.state.stock?.[a.workplace]:undefined;if(emp)emp.cash=(emp.cash??0)-amount;}}if(incomeKind==='gig'&&amount>0&&!a.gangResident){const aid=this.state.communityAid??=createCommunityAid();const taxRate=salaryTaxRateOf(aid);const tax=retainSalaryTax(aid,Math.floor(this.state.minutes/1440),a,amount);net=amount-tax;reason=`${reason} (gross ₹${amount} · salary tax ${Math.round(taxRate*100)}% ₹${tax} to Community Aid · net ₹${net})`;}
    const shared=this.relationships?.payroll(a,net,reason,incomeKind==='work');
    if(!shared)a.cash=Math.round((a.cash+net)*100)/100;
    this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:net,reason:shared?reason+' (joint account)':reason,...(incomeKind?{incomeKind}:{})});this.state.ledger=this.state.ledger.slice(-500);return net;
  }
  private news(title:string,body:string,suspect?:string){this.state.news.unshift({id:uid('news'),title,body,at:this.state.minutes,suspect});this.state.news=this.state.news.slice(0,80);}
  private broadcast(text:string){for(const p of Object.values(this.state.players))if(p.online)this.say(p.id,text);}
  addPlayer(id:string,name:string,gender:Gender,color=0xe6b75f){
    if(this.state.players[id]){this.setOnline(id,true);return this.state.players[id];}
    if(Object.keys(this.state.players).length>=4)throw new Error('This private town already has four residents.');
    const spawn=safePosition('playerhome',building('playerhome')!.interior.spawn,this.props('playerhome'),this.actors().filter(actor=>actor.zone==='playerhome'));
    const p:Actor={id,age:25,name:name.trim().slice(0,24)||'New resident',gender:gender==='female'?'female':'male',zone:'playerhome',home:'playerhome',workplace:'',job:'Unemployed',...spawn,color,skin:0xc9946e,hair:0x272329,facing:'down',activity:'Arriving in Indore',cash:2500,bank:1500,needs:freshNeeds(),inventory:{groceries:2,poha:1},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,online:true,debt:0,rentDue:this.state.minutes+7*1440, electricityDue: this.state.minutes + 30 * 1440,taskProgress:0};
    this.state.players[id]=p;p.sleepBedId=assignedBed(p,this.props(p.home),this.actors())?.id;ensureRentals(this.state);rentalTick(this.state);if(!this.state.hostId)this.state.hostId=id;this.say(id,'Welcome home! E opens doors and interacts. Your phone has jobs, contacts and the map.');return p;
  }
  setOnline(id:string,online:boolean){
    const p=this.state.players[id];if(!p)return;p.online=online;
    if(online){if(p.suspendedAt!==undefined){const elapsed=this.state.minutes-p.suspendedAt;if(p.rentDue)p.rentDue+=elapsed;if(p.jailUntil>p.suspendedAt)p.jailUntil+=elapsed;if(p.hospitalUntil>p.suspendedAt)p.hospitalUntil+=elapsed;if(p.taskUntil)p.taskUntil+=elapsed;if(p.workStarted)p.workStarted+=elapsed;employmentResumed(this.state,p,this.employmentHooks());delete p.suspendedAt;}syncWorkOutfit(p,this.state.minutes);p.activity=p.jailUntil>this.state.minutes?'In police custody':p.hospitalUntil>this.state.minutes?'Hospital recovery':'Back in the mohalla';}
    else {if(p.taxiRideId&&!p.ridingVehicleId)this.taxis.command(p,{type:'taxiCancel'});p.suspendedAt??=this.state.minutes;this.inputs.delete(id);this.goals.delete(id);this.underworld.cancelAttempt(id);this.endConversationPanel(id);}
    if(online)this.restorePosition(p);
  }
  tick(realSeconds:number){
    if(!Number.isFinite(realSeconds)||realSeconds<=0||!Object.values(this.state.players).some(p=>p.online))return;
    const speed=this.state.speed;
    let remain=Math.min(realSeconds,60)*speed;
    if(speed<=0){for(const a of this.actors())if(a.jailUntil&&this.state.minutes>=a.jailUntil)this.releaseFromJail(a);return;}
    // Commands cannot add or replace actors during this synchronous tick.
    // Reuse the roster while simulating, then discard it before the next command.
    // The roster/index maps only change when a resident is added, removed,
    // replaced or changes job, so cache them across ticks (tests and the
    // server call tick() thousands of times) and validate by identity.
    const roster=this.roster();
    this.tickNpcs=roster.npcs;
    this.tickActors=[...Object.values(this.state.players),...roster.npcs] as RichActor[];
    this.tickNpcIndexes=roster.indexes;
    this.tickSortedNpcIndexes=roster.sortedIndexes;
    // Advance the whole simulation in small game-time steps at every
    // player speed (1x/3x/5x): larger steps there skipped decisions,
    // parking and handoffs. Speeds above 5x are not player-selectable
    // (normalizeGameSpeed clamps saves/commands to 5x); they are a
    // headless fast-forward used by long-horizon tests, where 1-minute
    // steps keep every subsystem ticking and every NPC thinking on the
    // same 2-minute brain cycle at a quarter of the per-step overhead.
    const stepCap=this.stepCapOverride??(speed>5?1:.25);
    const tickStart=performance.now();
    try{while(remain>1e-9){const gameStep=Math.min(remain,stepCap);this.step(gameStep/speed);remain-=gameStep;}}
    finally{this.tickActors=undefined;this.tickNpcs=undefined;this.tickNpcIndexes=undefined;this.tickSortedNpcIndexes=undefined;this.watchdog.recordTick(performance.now()-tickStart);}
    this.state.revision++;
  }
  /**
   * Headless long-horizon fast-forward: advance whole days at coarse
   * step resolution (default 10 game minutes) for stability checks.
   * Every subsystem still ticks and every resident still thinks, eats,
   * works and sleeps, but movement/handoffs/decisions resolve at step
   * granularity instead of the 0.25-minute gameplay resolution, so
   * this is for multi-day invariant tests and offline catch-up, never
   * for live play. Player speeds (1x/3x/5x) are unaffected.
   */
  fastForward(minutes:number,stepMinutes=10){
    if(!Number.isFinite(minutes)||minutes<=0)return;
    const oldSpeed=this.state.speed,oldCap=this.stepCapOverride,oldMemo=this.thinkMemoMinutes;
    this.state.speed=20;this.stepCapOverride=Math.max(1,stepMinutes);
    // Coarse steps already quantise decisions; a longer brain memo
    // keeps stable routines from re-deciding every step.
    this.thinkMemoMinutes=Math.max(oldMemo,stepMinutes*2);
    try{
      let left=minutes;
      while(left>0){const m=Math.min(1000,left);this.tick(m/20);left-=m;}
    }finally{this.state.speed=oldSpeed;this.stepCapOverride=oldCap;this.thinkMemoMinutes=oldMemo;}
  }
  /** Roz raat 12 baje: har enrolled berozgar ke bank account me ₹400. */
  private aidMidnightCredit(fromDay:number,toDay:number){
    if(toDay<=fromDay)return;
    ensureAidHousing(this.state);
    const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());
    for(let day=fromDay+1;day<=toDay;day++){
      repayLoan(aid,day);
      tickPensionEconomy(this.state,day);
      for(const a of this.actors()){
        if(!a.aidEnrolled||!isEligibleForSupport(a))continue;
        if((a.aidEnrolledDay??day)>day)continue;
        const debtBefore=aid.debt;
        const paid=payUnemployedSupport(aid,day,a);
        if(paid>0){
          this.state.ledger.push({at:day*1440,actor:a.id,amount:paid,reason:'Daily unemployment support (midnight bank credit)'});
          if(this.state.players[a.id])this.say(a.id,`Community Aid: ₹${paid} bank account me credit ho gaya (raat 12 baje). Applied · ₹${AID_DAILY_SUPPORT}/day active jab tak job na mil jaye.${aid.debt>debtBefore?' Fund short tha, community bank se loan liya gaya — ledger me dikhega.':''}`);
        }
      }
    }
  }
  private lastAidCatchUpAt=-Infinity;
  /** Restart/migration ke baad missed midnights ka credit, har din sirf ek baar.
   * Legacy saves may carry aidEnrolled with no aidEnrolledDay (applied before
   * that field existed, or enrolment restored by housing migration after
   * midnight). Deriving the enrolment day as "today" skipped the first
   * midnight entirely and the disabled Applied button gave no manual retry,
   * so derive the first unpaid day from lastSupportDay instead. */
  private aidRestartCatchUp(){
    this.lastAidCatchUpAt=this.state.minutes;
    // NPC residents enrol automatically (players apply once). Without this
    // reconcile here, a resident who became unemployed mid-day was only
    // enrolled by the 15-minute economy tick and then waited for the next
    // 30-minute sweep, so today's ₹400 could land ~45 minutes late — or
    // only after a reload, which is when the constructor sweep ran.
    ensureAidHousing(this.state);
    const today=Math.floor(this.state.minutes/1440);
    const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());
    for(const a of this.actors()){
      if(!a.aidEnrolled||!isEligibleForSupport(a))continue;
      const firstUnpaid=a.lastSupportDay!==undefined?a.lastSupportDay+1:(a.aidEnrolledDay??today);
      for(let day=firstUnpaid;day<=today;day++){
        const paid=payUnemployedSupport(aid,day,a);
        if(paid>0){
          this.state.ledger.push({at:day*1440,actor:a.id,amount:paid,reason:'Daily unemployment support (midnight bank credit)'});
          if(this.state.players[a.id])this.say(a.id,`Community Aid: ₹${paid} bank account me credit ho gaya (raat 12 baje). Applied · ₹${AID_DAILY_SUPPORT}/day active.`);
        }
      }
    }
  }
  private step(dt:number){
    const speed=this.state.speed;if(speed<=0)return;const gm=dt*speed;const prevDay=Math.floor(this.state.minutes/1440);this.state.minutes+=gm;
    this.inStep=true;
    try{this.stepBody(gm,dt,speed,prevDay);}finally{this.inStep=false;}
  }
  private stepBody(gm:number,dt:number,speed:number,prevDay:number){
    // Per-step indexes: separation/pedestrian/vehicle lookups touch only
    // neighbours instead of filtering the whole 450-resident roster for
    // every moving actor (the old O(n^2) hot spot).
    this.tickOnlinePlayers=Object.values(this.state.players).filter(pl=>pl.online!==false);
    this.tickGrid.rebuild(this.actors().filter(a=>a.zone==='town'));
    this.tickVehicleGrid.rebuild(this.state.vehicles.filter(v=>v.zone==='town'));
    this.tickVehicleById=new Map(this.state.vehicles.map(v=>[v.id,v]));
    this.pathBudget.beginStep();this.watchdog.abstractActors=0;this.watchdog.separationChecks=0;
    // 18 fresh routes per live step; coarse fast-forward steps cover
    // many game minutes, so their budget scales with step size.
    this.stepPathLimit=Math.ceil(18*Math.max(1,gm/.25));
    // Drain deferred route requests within this step's budget; routine
    // departures are stagger-ready so a shift change spreads out.
    const drained=this.pathBudget.drain(this.stepPathLimit,this.state.minutes);
    if(drained.length){
      this.drainingPaths=true;
      try{for(const request of drained){this.pendingDepartures.delete(request.payload.actorId);const actor=this.actor(request.payload.actorId);if(actor&&!actor.urgentNeed)this.setGoal(actor,request.payload.zone,request.payload.point,request.payload.activity,request.payload.priority);}}
      finally{this.drainingPaths=false;}
    }
    if(this.state.minutes-this.watchdogAt>=5){this.watchdogAt=this.state.minutes;this.activationWatchdog();}    this.aidMidnightCredit(prevDay,Math.floor(this.state.minutes/1440));
    // Enrolment can also appear after midnight (housing migration / legacy
    // save restored mid-day); sweep for an unpaid today periodically so the
    // ₹400 lands without waiting for the next midnight. Idempotent per day.
    if(this.state.minutes-this.lastAidCatchUpAt>=30)this.aidRestartCatchUp();
    if(this.state.minutes-this.lastRoofAuditAt>=2)this.roofAudit();
    // Handcuffing only concerns wanted / partly-handcuffed actors. Scanning
    // every actor against every officer on every step was O(n^2) town-wide.
    const suspects=this.actors().filter(a=>a.wanted>0||(a.handcuffProgress||0)>0);
    if(suspects.length){
      const officers=this.actors().filter(o=>o.job==='Police officer');
      for(const a of suspects){
        const near=officers.some(o=>o.id!==a.id&&this.capableOfficer(o)&&!o.vehicle&&o.zone===a.zone&&distance(o,a)<1.6)&&(!a.vehicle&&(a.wantedState?.speed||0)<4.5||(a.wantedState?.speed||0)<1.2||officers.some(o=>o.vehicle&&o.zone===a.zone&&distance(o,a)<2.8));
        if(near&&a.wanted>0&&a.jailUntil<=this.state.minutes&&!this.gangCombat.baseDefenseAt(a.zone))this.handcuff(a,gm);
        else if(this.gangCombat.baseDefenseAt(a.zone))a.handcuffProgress=0; // no handcuffing through base gunfire
        else if((a.handcuffProgress||0)>0&&!officers.some(o=>o.zone===a.zone&&distance(o,a)<2.5))a.handcuffProgress=0;
      }
    }
    this.vehiclePositions=new Map(this.state.vehicles.filter(v=>v.driver).map(v=>[v.id,{x:v.x,y:v.y}]));
    this.nightlife.tick(gm);this.patelRepairs.tick(gm);this.accidents.tick(gm);
    for(const a of this.actors()){
      if(a.jailUntil&&this.state.minutes>=a.jailUntil)this.releaseFromJail(a);if(this.state.players[a.id]&&!a.online)continue;
      this.needs(a,gm);
      if(a.emoteUntil&&this.state.minutes>=a.emoteUntil){delete a.emoteUntil;if(a.activity.startsWith('emote:'))a.activity='Standing';}
      if(a.hospitalUntil>0&&this.state.minutes>=a.hospitalUntil){a.hospitalUntil=0;a.needs.health=Math.max(a.needs.health,75);a.activity='Discharged from hospital';this.goals.delete(a.id);}
      if(a.jailUntil>0&&this.state.minutes>=a.jailUntil){a.jailUntil=0;a.wanted=0;a.zone='town';Object.assign(a,building('police')!.door);a.activity='Released from custody';this.goals.delete(a.id);this.inputs.delete(a.id);}
      const input=this.inputs.get(a.id);
      if(input){input.ttl-=dt;if(input.ttl<=0)this.inputs.delete(a.id);else if((!a.jailUntil||a.zone==='police')&&!a.hospitalUntil&&a.needs.health>5&&(a.intoxication?.blackoutUntil||0)<=this.state.minutes)this.move(a,input.dx,input.dy,dt*speed,input.run);}
      if(a.taskUntil){const recovery=this.workRecoveryProblem(a),duty=shiftAt(a,a.workStarted??a.taskUntil-12);
        if(recovery)this.cancelWork(a,recovery);
        else if(!duty||this.state.minutes>duty.end+1e-6||this.state.minutes>=duty.end-1e-6&&a.taskUntil>duty.end+1e-6)this.cancelWork(a,'Your scheduled shift ended before this task could finish.');}
      if(a.taskUntil){const station=this.props(a.zone).find(prop=>prop.id===a.taskStationId),target=a.taskTargetId?(a.role==='paramedic'?this.actor(a.taskTargetId):this.state.incidents.find(i=>i.id===a.taskTargetId)):undefined;
        if(a.taskZone&&a.zone!==a.taskZone||a.taskStationId&&(!station||propDistance(a,station)>3)||a.taskTargetId&&(!target||target.zone!==a.zone||distance(a,target)>(a.role==='paramedic'?4:5))){employmentTaskFailed(this.state,a);delete a.taskUntil;delete a.workStarted;delete a.taskZone;delete a.taskStationId;delete a.taskTargetId;a.taskProgress=0;a.activity='Work task cancelled';this.say(a.id,'Task cancelled: stay beside your workstation or field target until it is complete.');}}
      if(a.taskUntil){a.taskProgress=clamp((1-(a.taskUntil-this.state.minutes)/12)*100);if(this.state.minutes>=a.taskUntil)this.finishWork(a);}
      const goal=this.goals.get(a.id);if(goal&&(a.urgentNeed||!this.conversationHeld(a)))this.followGoal(a,goal,gm);
      if(this.state.npcs[a.id])this.npcIncome(a,gm);
    }
    // Staggered brain: each NPC still thinks once per 2 game-minutes, but
    // the roster is spread across steps instead of all 150+ pathfinding in
    // one tick, which used to stall the 20 Hz movement broadcast.
    // Stuck-actor watchdog: anyone holding a route who has not moved in
    // 10 game-minutes (and is not seated/working/sleeping) has their
    // goal dropped so think() re-goals them from a clear tile instead
    // of clogging a doorway for hours.
    if(this.state.minutes-this.lastStuckSweepAt>=5){
      this.lastStuckSweepAt=this.state.minutes;
      for(const [id,goal] of this.goals){
        const a=this.actor(id);
        if(!a||!goal.path.length||a.taskUntil||a.seatedAt||a.homeActivity?.seat||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||/sleeping/i.test(a.activity)){this.stuckWatch.delete(id);continue;}
        const seen=this.stuckWatch.get(id);
        if(!seen||seen.zone!==a.zone||Math.hypot(a.x-seen.x,a.y-seen.y)>.6){this.stuckWatch.set(id,{x:a.x,y:a.y,zone:a.zone,since:this.state.minutes});continue;}
        if(this.state.minutes-seen.since>=10){
          this.stuckWatch.delete(id);this.goals.delete(id);this.failedRoutes.delete(id);
          delete a.target;delete a.targetZone;a.activity='Finding a clear route';
          this.watchdog.stuckRecovered++;
        }
      }
      for(const id of this.stuckWatch.keys())if(!this.goals.has(id))this.stuckWatch.delete(id);
    }
    this.brainTime+=gm;{const npcs=this.tickNpcs||Object.values(this.state.npcs);const stepsPerCycle=Math.max(1,Math.round(2/Math.max(gm,.01)));const slice=Math.max(1,Math.ceil(npcs.length/stepsPerCycle));const onlinePlayers=Object.values(this.state.players).filter(pl=>pl.online!==false);for(let i=0;i<slice;i++){const n=npcs[this.brainCursor%Math.max(1,npcs.length)];this.brainCursor++;if(!n)continue;// Perf tiering: full brain within 35 tiles / same building (or critical duty); distant residents think on a light 10-minute cycle. With nobody online the whole town stays full-rate so routines never stall unseen. The light cycle is a per-actor bucket (lightBrainDue), not a clock residue: a residue gate aliases at coarse steps (fastForward's 10-minute step froze 4/5 of distant residents forever).
      if(onlinePlayers.length&&!fullSimActor(n,onlinePlayers)&&!criticalActor(this.state,n)&&!lightBrainDue(n.id,this.state.minutes,this.lightBrainBuckets.get(n.id)))continue;this.lightBrainBuckets.set(n.id,lightBrainBucket(n.id,this.state.minutes));this.lastBrainAt.set(n.id,this.state.minutes);this.think(n as RichActor);}if(this.brainTime>=2){this.brainTime=0;this.appointments();}}    this.economyTime+=gm;const _ed=Math.floor(this.state.minutes/1440);if(_ed!==this.lastEconomyDay){this.lastEconomyDay=_ed;this.economyTime=15;}if(this.economyTime>=15){this.economyTime=0;this.economy();}
    this.gramTime+=gm;if(this.gramTime>=5){this.gramTime=0;tickNpcIndoreGram(this.state);pruneIndoreGram(this.state);{const gram=ensureIndoreGram(this.state,false);const threads=new Map<string,any>();for(const m of gram.dms||[])threads.set([m.fromId,m.toId].sort().join('|'),m);for(const last of threads.values()){const npc=this.state.npcs[last.toId],player=this.state.players[last.fromId];if(npc&&player&&datingAvailability(this.state,npc)==='free'){last.seen=true;sendGramDm(this.state,npc.id,player.id,gramDmReplyText(this.state,npc,player,last.text));}}}}
    this.datingTime+=gm;if(this.datingTime>=2){this.datingTime=0;for(const event of datingTick(this.state))this.say(event.playerId,event.text);}
    this.relationships.tick();
    this.restaurant.tick(gm);
    this.taxis.tick(gm); this.ibus.tick(gm); this.gigs.tick(); if(!this.state.townLife)this.state.townLife={animals:createAnimals()}; const _d=Math.floor(this.state.minutes/1440); if(this.townLifeDay!==_d){this.townLifeDay=_d;this.state.townLife.weather=weatherForDay(_d);this.state.townLife.event=townEventForDay(_d);this.state.townLife.news=townNews(_d,[]);} tickAnimals(this.state.townLife.animals,1); tickFestivals(this.state,{news:(t,b)=>this.news(t,b)}); if(!this.state.communityAid)this.state.communityAid=createCommunityAid(); if(this.state.townLife.civic==null){const ids=Object.keys(this.state.npcs);this.state.townLife.civic={buildings:[{id:'community_aid',beds:(this.state.furniture.community_aid||[]).filter(prop=>prop.kind==='bed').length,toilets:(this.state.furniture.community_aid||[]).filter(prop=>prop.kind==='toilet').length},{id:'bijli_vibhag'},{id:'venue'},{id:'mandir'},{id:'masjid'}],staff:ids,fund:this.state.communityAid.balance,housing:'community_aid',services:{electricity:'bijli_vibhag',recharge:[149,299,499],venue:'every 4 days',illness:'doctor and hospital',potholes:'road crew repair',cleaning:'daily safai round',prayer:'aarti and namaz',night:'police whistle and dogs'}};}
    // Slow subsystems (daily/weekly bookkeeping that scans the roster)
    // run once per game minute with accumulated time instead of every
    // 0.1-minute step; movement, duty, food, taxis stay per-step.
    this.slowTime+=gm;const slowGm=this.slowTime>=1?this.slowTime:0;if(slowGm)this.slowTime=0;
    if(slowGm)for(const notice of tickTownDecisions(this.state))this.broadcast(notice); this.vehicleTheftTick();
    this.drivingConsequences(gm);
    this.underworld.tick(gm);
    this.education.tick(gm); if(slowGm){tickLifecycle(this.state, slowGm, { news:(t,b)=>this.news(t,b), stop:id=>{this.goals.delete(id);this.inputs.delete(id);} }); tickFamily(this.state); const arrived=tickTown450(this.state); if(arrived)this.news('Naye Indorewale',arrived);}
    this.gangs.tick(gm);this.gangCrimes.tick(gm);this.rangdari.tick(gm);this.gangCombat.tick(gm);this.nightEvents.tick(gm);this.elections.tick(gm);
    employmentTick(this.state,gm,this.employmentHooks());
    if(slowGm)tickJobVacancies(this.state,{say:(id,text)=>this.say(id,text),hirePlayer:(player,opening)=>{const role=opening.jobId as Role,job=CAREERS[role];if(job){delete player.delivery;delete player.taskUntil;player.role=role;player.job=opening.title;player.workplace=opening.workplaceId;player.shift=[...job.shift];player.workdays=job.workdays;player.salary=opening.salary||employmentDailyPay(role,Math.min(3,opening.rank));player.taskProgress=0;hireEmployment(this.state,player,this.employmentHooks());ensureCompanyVehicle(this.state,player);onboardWorkplaceMessages(this.state,player);}else{player.job=opening.title;player.workplace=opening.workplaceId;player.salary=opening.salary||1000;}player.aidEnrolled=false;}});
    if(slowGm){rentalTick(this.state);workplaceMessagesTick(this.state);loanTick(this.state,{transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text)});roadworksTick(this.state,{news:(t,b)=>this.news(t,b)});}
    for(const a of this.actors())if(a.needs.health<=25&&!a.hospitalUntil&&!a.jailUntil)this.injure(a,0,'critical illness');
    this.incidents(gm);this.animals(gm);this.traffic(gm);
    for(const[id,r]of this.pendingAffection)if(r.until<this.state.minutes)this.pendingAffection.delete(id);
  }
  private needs(a:RichActor,gm:number){
    if(a.jailUntil||a.hospitalUntil){a.needs.hunger=clamp(a.needs.hunger+gm*.3);a.needs.water=clamp(a.needs.water+gm*.4);a.needs.energy=clamp(a.needs.energy+gm*.5);if(a.hospitalUntil)a.needs.health=clamp(a.needs.health+gm*.5);return;}
    // Injured awaiting ambulance: bystanders stabilise the patient
    // (water, shade, pressure on the wound). Needs do not keep draining
    // and health does not spiral to a zombie 0 while the queue clears;
    // recovery-or-death is decided by treatment, not by queue length.
    if(a.needs.health<=25){a.needs.hunger=Math.max(a.needs.hunger,20);a.needs.water=Math.max(a.needs.water??85,20);a.needs.energy=Math.max(a.needs.energy,10);a.needs.health=Math.max(a.needs.health,8);return;}
    const sleeping=a.activity==='Sleeping';
    const _wx=this.weather();a.needs.hunger=clamp(a.needs.hunger-gm*(sleeping?.015:.04));a.needs.water=clamp((a.needs.water??85)-gm*(sleeping?.02:.05*_wx.thirstRate));if(tickRainExposure(a,gm,_wx.kind,this.state.minutes)){const msg='Baarish me bheeg-bheeg kar sardi-bukhar ho gaya hai! Aaram karo, garam chai piyo.';if(this.state.players[a.id])this.say(a.id,msg);else a.speech={text:'Achoo! Baarish me bheeg kar tabiyat kharab ho gayi.',until:this.state.minutes+4};}a.needs.energy=clamp(a.needs.energy+gm*(sleeping?.22:a.seatedAt?.zone===a.zone?.08:hasActiveEmergencyLock(a,this.state)?.005:-.03));a.needs.hygiene=clamp(a.needs.hygiene-gm*.037);a.needs.social=clamp(a.needs.social-gm*.021);
    if(a.activity==='Showering'||a.activity==='Taking a bath')a.needs.hygiene=clamp(a.needs.hygiene+gm*3);
    if(a.needs.hunger<8||a.needs.energy<3){a.needs.health=clamp(a.needs.health-gm*.18);if(a.needs.health<6)this.injure(a,5,'exhaustion');}
    else if(a.needs.hunger>55&&a.needs.energy>45&&a.needs.water>40)a.needs.health=clamp(a.needs.health+gm*.025);
    if(a.needs.water<8){a.needs.health=clamp(a.needs.health-gm*.10);if(a.needs.health<6)this.injure(a,5,'dehydration');}
    if(a.needs.hygiene<8){a.needs.health=clamp(a.needs.health-gm*.04);if(a.needs.health<6)this.injure(a,5,'illness');}
    if(a.following&&!a.deliveryReturn&&!npcNeedsRecovery(a)){const target=this.actor(a.following);if(target&&target.online!==false&&(!a.followUntil||a.followUntil>this.state.minutes)&&!this.activeShift(a)){this.setGoal(a,target.zone,target,'Following '+target.name);}else{delete a.following;delete a.followUntil;this.goals.delete(a.id);}}
  }
  private move(a:Actor,dx:number,dy:number,gm:number,run=false){
    if(a.medicalIncidentId||a.ridingVehicleId||(a.intoxication?.blackoutUntil||0)>this.state.minutes)return;
    const len=Math.hypot(dx,dy);if(!len)return;dx/=Math.max(1,len);dy/=Math.max(1,len);const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);const speed=movementSpeed(a,vehicle,run,this.weather().kind);
    ({dx,dy}=impairedDirection(a,dx,dy,this.state.minutes));
    if(vehicle&&activePatelRepair(this.state,vehicle.id)){this.say(a.id,'Gaadi Patel Motors repair bay me locked hai.');return;}
    if(vehicle&&(vehicle.fuel<=0||vehicle.health<5)){this.say(a.id,'Vehicle needs fuel or repairs.');return;}
    const origin={x:a.x,y:a.y};
    const slow=vehicle&&a.zone==='town'?potholeSlowdown(this.state,a.x,a.y):1;const mx=dx*speed*gm*slow,my=dy*speed*gm*slow;
    const steps=Math.max(1,Math.ceil(Math.hypot(mx,my)/.3));
    const jailed=a.jailUntil>this.state.minutes;
    const open=(x:number,y:number)=>isOpen(a.zone,x,y,this.props(a.zone))&&(!jailed||a.zone==='police'&&isOpenHoldingCell(x,y,this.props('police')));
    // Trapped inside a footprint outdoors: allow steps that head toward
    // the nearest street tile so the player can always walk back out.
    const egress=a.zone==='town'&&!isOpen('town',a.x,a.y,this.props('town'))?nearestOpenTownPoint(a,this.props('town')):undefined;
    const towardEgress=(x:number,y:number)=>!!egress&&Math.hypot(x-egress.x,y-egress.y)<Math.hypot(a.x-egress.x,a.y-egress.y);
    for(let i=0;i<steps;i++){
      if(open(a.x+mx/steps,a.y)||towardEgress(a.x+mx/steps,a.y))a.x+=mx/steps;
      if(open(a.x,a.y+my/steps)||towardEgress(a.x,a.y+my/steps))a.y+=my/steps;
    }
    a.facing=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';a.activity=vehicle?'Driving '+vehicle.name:run&&a.needs.energy>=12?'Running':'Walking';
    if(vehicle){recordDeliveryDrive(a,vehicle,distance(origin,a));vehicle.x=a.x;vehicle.y=a.y;vehicle.facing=a.facing;vehicle.fuel=clamp(vehicle.fuel-gm*.025);
      const intended=Math.hypot(mx,my),moved=distance(origin,a);
      // Takrane par: deewar/building/tree se takkar — intended step blocked
      // hua aur speed low-speed threshold se upar thi to speed ke hisaab se damage.
      if(a.zone==='town'&&intended>.05&&moved<intended*.35)this.vehicleImpact(a,vehicle,'obstacle',undefined,speed);
      else if(a.zone==='town'&&slow<.8&&speed>4)this.vehicleImpact(a,vehicle,'pothole',undefined,speed*.45,'side');
    }
  }
  private vehicleImpact(driver:Actor,vehicle:Vehicle,key:string,victim?:Actor,impactSpeed=7.5,side:DentSide='front',otherVehicle?:Vehicle){
    const cooldown=`${vehicle.id}:${key}`;
    if((this.collisionCooldowns.get(cooldown)||0)>this.state.minutes)return false;
    const amount=victim?Math.max(8,collisionDamage(impactSpeed,.7)):collisionDamage(impactSpeed,key==='pothole'?.35:1);
    if(amount<=0)return false;
    this.collisionCooldowns.set(cooldown,this.state.minutes+10);
    const hit=applyVehicleDamage(vehicle,amount,side,this.state.minutes);
    if(victim)this.injure(victim,45,'road collision');
    if(alcoholLevel(driver)>=45)this.injure(driver,18,'impaired driving collision');
    if(victim)this.recordCrime(driver,'dangerous driving',victim.id);
    if(this.state.players[driver.id])this.say(driver.id,`Takkar! ${vehicle.name} ${hit.after==='wrecked'?'buri tarah toot gayi (wrecked)':hit.after==='dented'?'dent pad gaya':'damage hua'} — condition ${Math.round(vehicle.health)}%. Patel Motors se repair karwao.`);
    // Dented/wrecked takkar: footpath behes + Patel auto-call scene.
    // Normal taxi-taxi scrape par scene nahi; sirf tez takkar par.
    const taxiScrape=vehicle.companyId==='taxi'&&otherVehicle?.companyId==='taxi'&&impactSpeed<6;
    if(!taxiScrape&&(hit.after!=='pristine'||otherVehicle&&otherVehicle.health<=65)&&key!=='pothole')this.accidents.start(driver,vehicle,otherVehicle);
    return true;
  }
  private drivingConsequences(gm=1){
    for(const actor of this.actors())if(alcoholLevel(actor)<1&&actor.dui){delete actor.dui.episode;delete actor.dui.chargedEpisode;}
    for(const vehicle of this.state.vehicles){
      const driver=this.actor(vehicle.driver||''),origin=this.vehiclePositions.get(vehicle.id);
      if(!driver||!origin||driver.zone!=='town'||driver.online===false||distance(origin,vehicle)<.01)continue;
      const drunk=alcoholLevel(driver)>=45;
      if(drunk){
        const dui=driver.dui||={offences:0};dui.episode??=this.state.minutes;dui.lastMovedAt=this.state.minutes;
        const existing=this.state.incidents.some(i=>i.suspectId===driver.id&&i.crimeKind==='drink-driving'&&!['resolved','treated','extinguished'].includes(i.status));
        if(dui.chargedEpisode!==dui.episode&&!existing&&this.actors().some(officer=>officer.job==='Police officer'&&this.activeShift(officer)&&officer.needs.health>30&&!officer.jailUntil&&!officer.hospitalUntil&&this.visible(officer,driver)))this.recordCrime(driver,'drink-driving');
      }
      // Existing pedestrian collisions now share a cooldown with NPC incidents.
      const impactSpeed=Math.min(movementSpeed(driver,vehicle),distance(origin,vehicle)/Math.max(.001,gm));
      if(this.state.players[driver.id]||drunk){
        for(const victim of this.actors())if(victim.id!==driver.id&&victim.zone==='town'&&!victim.vehicle&&!victim.ridingVehicleId&&victim.needs.health>10&&(!this.state.players[victim.id]||this.state.pvp)&&distance(victim,vehicle)<.7)this.vehicleImpact(driver,vehicle,victim.id,victim,impactSpeed);
      }
      // Gaadi-gaadi takkar player aur NPC dono ke liye: dono ko dent.
      // Slow maneuver scrape (<3.5 tiles/min) damage/accident nahi hai —
      // side-by-side taxi steering se alag hongi, behes scene nahi banega.
      if(impactSpeed>=3.5)for(const other of this.state.vehicles)if(other.id!==vehicle.id&&other.zone==='town'&&distance(other,vehicle)<.9){const before=other.health;applyVehicleDamage(other,Math.max(4,collisionDamage(impactSpeed,.6)),'side',this.state.minutes);if(!this.vehicleImpact(driver,vehicle,other.id,undefined,impactSpeed,'front',other))other.health=before;}
    }
    for(const [key,until]of this.collisionCooldowns)if(until<this.state.minutes-60)this.collisionCooldowns.delete(key);
  }
  private localGoalPoint(a:Actor,g:Goal):Point {
    return a.zone===g.zone?standAt(a.zone,g.point,this.props(a.zone)):a.zone!=='town'?building(a.zone)!.interior.spawn:building(g.zone)?.door||g.point;
  }
  /** Stop an old commute before an immediate need action replaces its activity. */
  /** Stand a player up from any seat/home spot and step onto open floor.
   *  The seat tile itself is inside solid furniture, so merely deleting
   *  seatedAt left the player trapped: every WASD step collided. */
  private standUpPlayer(p:Actor,dx=0,dy=0):boolean{
    const seat=p.homeActivity?.seat||(p.seatedAt?{x:p.seatedAt.x,y:p.seatedAt.y}:undefined);
    if(!p.seatedAt&&!p.homeActivity?.seat)return false;
    const props=this.props(p.zone);
    const facing=p.homeActivity?.facing||p.seatedAt?.facing||'down';
    const back=facing==='up'?{x:0,y:1.7}:facing==='down'?{x:0,y:-1.7}:facing==='left'?{x:1.7,y:0}:{x:-1.7,y:0};
    const origin=seat||p;
    const candidates=[{x:origin.x+dx*1.7,y:origin.y+dy*1.7},{x:origin.x+back.x,y:origin.y+back.y},
      {x:origin.x,y:origin.y+1.7},{x:origin.x,y:origin.y-1.7},{x:origin.x+1.7,y:origin.y},{x:origin.x-1.7,y:origin.y},
      {x:origin.x+1.4,y:origin.y+1.4},{x:origin.x-1.4,y:origin.y+1.4},{x:origin.x+1.4,y:origin.y-1.4},{x:origin.x-1.4,y:origin.y-1.4}];
    const open=candidates.find(c=>(dx||dy?true:true)&&isOpen(p.zone,c.x,c.y,props))
      ||standAt(p.zone,{x:origin.x+back.x,y:origin.y+back.y},props);
    clearHomeActivity(p);delete p.seatedAt;
    p.x=open.x;p.y=open.y;p.activity='Standing';this.goals.delete(p.id);delete p.target;delete p.targetZone;
    return true;
  }
  private interruptGoal(a:Actor,keepVehicle=false){
    const goal=this.goals.get(a.id);
    if(goal?.commute){
      const vehicle=this.state.vehicles.find(v=>v.id===goal.commute!.vehicleId);
      if(vehicle?.driver===a.id){if(keepVehicle)delete vehicle.parkingTarget;else this.leaveCommuterCar(a);}
      else if(vehicle&&!vehicle.driver)delete vehicle.parkingTarget;
    }
    this.goals.delete(a.id);this.failedRoutes.delete(a.id);delete a.target;delete a.targetZone;
  }
  private leaveCommuterCar(a:Actor){
    if(!a.vehicle)return;
    const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);
    if(vehicle?.driver===a.id){
      delete vehicle.driver;delete vehicle.parkingTarget;
      // Remember the exact spot and heading, even when an interrupted
      // journey stops outside a bay: the owner walks back to this same
      // vehicle later (and retrieves it into a bay), it never teleports.
      if(vehicle.zone==='town')rememberParkedVehicle(this.state,vehicle,undefined,a.id);
    }
    delete a.vehicle;
  }
  /** An owner who is out in town retrieves their own vehicle if an
   *  interrupted journey left it outside a marked bay, driving it to a
   *  proper bay near home/work instead of abandoning it on the road. */
  private retrieveParkedVehicle(a:Actor):boolean{
    if(a.zone!=='town'||a.vehicle||a.urgentNeed||this.goals.has(a.id))return false;
    if(a.needs.health<=25||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes)return false;
    if(a.delivery||a.deliveryReturn||a.taxiRideId||a.following)return false;
    // Service crew never abandon their vehicle where a call ended: an idle
    // ambulance/fire engine/police car outside its home bay is collected
    // and driven back to base by its own crew.
    const serviceKind=a.job==='Paramedic'?'ambulance':a.job==='Firefighter'?'fireengine':a.job==='Police officer'?'police':undefined;
    if(serviceKind&&!this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status))){
      const vehicle=this.state.vehicles.find(v=>v.kind===serviceKind&&!v.driver&&v.zone==='town'
        &&v.fuel>0&&v.health>=5&&!vehicleInServiceHomeBay(v)
        &&(!v.assignedTo||v.assignedTo===a.id)
        &&!this.state.incidents.some(i=>i.vehicleId===v.id&&!['resolved','treated','extinguished'].includes(i.status)));
      if(vehicle){
        const home=serviceHomeBuilding(vehicle)!;
        vehicle.assignedTo=a.id;
        const label=vehicle.kind==='ambulance'?'Returning ambulance to hospital':vehicle.kind==='fireengine'?'Returning fire engine to station':'Returning police car to station';
        this.setGoal(a,home,building(home)!.door,label);
        return this.goals.has(a.id);
      }
    }
    const vehicle=this.state.vehicles.find(v=>((v.ownerId===a.id&&!v.companyId)||v.assignedTo===a.id)
      &&!vehicleUnavailableToOwner(this.state,v)
      &&!v.driver&&v.zone==='town'&&v.fuel>0&&v.health>65&&!vehicleInMarkedBay(v)); // dented/wrecked (<=65%) gaadi Patel Motors repair ke liye jayegi, parking retrieval nahi kheenchega
    if(!vehicle)return false;
    const destination=vehicle.companyId&&building(vehicle.companyId)?vehicle.companyId
      :this.activeShift(a)&&building(a.workplace)?a.workplace:a.home;
    const place=building(destination);if(!place)return false;
    this.setGoal(a,destination,place.door,'Parking vehicle properly');
    return this.goals.has(a.id);
  }
  private commuterDriveLeg(vehicle:Vehicle,parking:ParkingSpot):{stage:'merge'|'drive'|'park';path:Point[]}|undefined {
    if(!isRoadPoint(vehicle)){
      // A saved manoeuvre close to its reserved bay can finish parking directly.
      if(vehicle.driver&&vehicle.parkingTarget&&distance(vehicle,parking)<3){
        const path=parkingConnector(vehicle,parking);if(path.length)return{stage:'park',path};
      }
      const road=vehicle.parking&&distance(vehicle,vehicle.parking)<2?vehicle.parking.road:closestOnRoad(vehicle);
      const path=parkingConnector(vehicle,road);
      if(path.length&&findPath('town',road,parking.road,undefined,true).length)return{stage:'merge',path};
      // Connector blocked (kerb crowd / stale bay): egress to the carriageway
      // and drive the road route instead of giving up on the whole journey.
      const egress=driveRoute(vehicle,parking.road);
      if(egress.length)return{stage:'merge',path:egress};
      return;
    }
    const path=findPath('town',vehicle,parking.road,undefined,true);
    if(path.length)return{stage:'drive',path};
    const egress=driveRoute(vehicle,parking.road);
    return egress.length?{stage:'drive',path:egress}:undefined;
  }
  private goalPath(a:Actor,g:Goal):Point[] {
    const local=this.localGoalPoint(a,g);
    delete g.commute;
    if(a.vehicle&&(a.zone!=='town'||!this.state.vehicles.some(v=>v.id===a.vehicle&&v.driver===a.id)))this.leaveCommuterCar(a);
    if(a.zone==='town'&&this.state.npcs[a.id]){
      if(alcoholLevel(a)>=20&&!riskyNightlifeDriver(a)){
        if(a.vehicle)this.leaveCommuterCar(a);
        return findPath(a.zone,a,local,this.props(a.zone));
      }
      const vehicle=journeyVehicle(this.state,a,g.activity);
      const required=g.priority!=='need'&&requiresDeliveryVehicle(a,g.activity);
      if(required&&a.vehicle&&a.vehicle!==vehicle?.id)this.leaveCommuterCar(a);
      const driving=vehicle&&a.vehicle===vehicle.id&&vehicle.driver===a.id;
      const available=vehicle&&!a.vehicle&&!vehicle.driver&&vehicle.zone==='town'&&vehicle.fuel>0&&vehicle.health>=5;
      // Collect stage walks to the remembered parked vehicle itself; if it
      // is unreachable the resident walks/taxis instead — the vehicle is
      // never teleported next to them.
      const taxiDuty=a.job==='Taxi driver'&&vehicle?.companyId==='taxi'&&distance(a,vehicle)<=28;
      if(vehicle&&(driving||available&&(required||taxiDuty||g.activity.startsWith('Refuelling')||g.activity.startsWith('Taking vehicle to Patel Motors')||g.activity.startsWith('Returning ')||g.activity==='Parking vehicle properly'||distance(a,local)>(this.vehicleFirstJourney(a,g.zone)?8:20)&&(distance(a,vehicle)<distance(a,local)*.7||distance(a,vehicle)<=28)))){
        // Both ambulance legs use the nearest accessible stop: collecting
        // the patient and dropping them at the hospital apron. The hospital
        // leg used ordinary grass-bay parking, which left the van in a
        // distant bay while the medic walked the patient in.
        const incident=this.state.incidents.find(i=>i.responderId===a.id&&i.vehicleId===a.vehicle&&i.kind==='injury'
          &&((i.status==='responding'&&g.activity==='Responding to medical call')
            ||(i.status==='transporting'&&g.activity==='Transporting patient to hospital')));
        const target=g.zone==='town'?g.point:g.zone;
        const returningHome=g.activity.startsWith('Returning ')&&serviceHomeBuilding(vehicle)===target;
        const reserved=vehicle.parkingTarget&&distance(vehicle.parkingTarget,g.zone==='town'?g.point:building(g.zone)?.door||g.point)<48?vehicle.parkingTarget:undefined;
        const parking=reserved??(returningHome
          ?chooseServiceHomeBay(this.state,vehicle)??chooseParkingSpot(this.state,target,vehicle.id,45)
          :incident
          ?chooseEmergencyStop(this.state,target,vehicle.id)??chooseParkingSpot(this.state,target,vehicle.id)
          // Escalate instead of failing: nearby bay, brief roadside stop
          // (a delivery scooter squeezes in with less clearance), then
          // wider bays. A full car park must never strand the rider.
          :chooseParkingSpot(this.state,target,vehicle.id)
            ??(required||driving?chooseRoadsideStop(this.state,target,vehicle.id,required?1.6:3.1):undefined)
            ??chooseParkingSpot(this.state,target,vehicle.id,45)
            ??chooseParkingSpot(this.state,target,vehicle.id,70));
        const leg=parking&&vehicle.fuel>0&&vehicle.health>=5?this.commuterDriveLeg(vehicle,parking):undefined;
        const path=driving?leg?.path:leg?findPath('town',a,vehicle):undefined;
        if(parking&&leg&&path?.length){vehicle.parkingTarget=parking;g.commute={vehicleId:vehicle.id,stage:driving?leg.stage:'collect',parking};return path;}
        if(driving)this.leaveCommuterCar(a);
      }
      if(vehicle&&!vehicle.driver)delete vehicle.parkingTarget;
      // Delivery priority: if the scooter cannot be driven/parked to the
      // door (full bays, dead fuel, blocked connector) the rider parks it
      // where it stands and walks the last leg — the order/batch and the
      // return to dispatch continue instead of an indefinite wait.
      if(required){if(a.vehicle)this.leaveCommuterCar(a);const walk=findPath(a.zone,a,local,this.props(a.zone));if(walk.length)return walk;}
    }
    return findPath(a.zone,a,local,this.props(a.zone));
  }
  private journeyActivity(a:Actor,g:Goal){
    a.activity=(a.vehicle?g.commute?.stage==='park'?'Parking':g.commute?.stage==='merge'?'Pulling out':'Driving':this.state.npcs[a.id]&&isMealJourney(g.activity)?'Running':'Walking')+' · '+g.activity;
  }
  /** East (either end x>=170) or centre journey: vehicle-first rules. */
  private vehicleFirstJourney(a:Actor,zone:string):boolean{
    const dest=building(zone)?.door.x, origin=a.zone==='town'?a.x:building(a.zone)?.door.x;
    return (dest!==undefined&&dest>=68)||(origin!==undefined&&origin>=68);
  }
  private eastJourney(a:Actor,zone:string):boolean{
    const dest=building(zone)?.door.x, origin=a.zone==='town'?a.x:building(a.zone)?.door.x;
    return (dest!==undefined&&dest>=170)||(origin!==undefined&&origin>=170);
  }
  /**
   * Phase 3 vehicle-first travel. East inter-building journeys never
   * walk: own vehicle, then taxi, then iBus (₹15, every 15 minutes).
   * Centre journeys: own vehicle, then taxi, walking only last.
   * Emergencies, duty travel, deliveries, students and urgent needs
   * keep their existing routes. Returns true when transport owns it.
   */
  private vehicleFirstTravel(a:Actor,zone:string,point:Point,activity:string,priority?:'need'):boolean{
    if(priority==='need'||!this.state.npcs[a.id]||zone==='town'||zone===a.zone)return false;
    if(a.vehicle||a.taxiRideId||a.ibusTrip||a.ridingVehicleId||a.following||a.urgentNeed
      ||a.medicalIncidentId||a.wanted>0||a.gangResident||a.delivery||a.deliveryTrip||a.deliveryReturn)return false;
    if(['Police officer','Paramedic','Firefighter','Taxi driver','iBus driver','Food delivery rider','School student','College student','School bus driver','Mayor','Z+ Security Guard'].includes(a.job))return false;
    if(/responding|pursuit|fleeing|escort|transporting patient|returning taxi|parking vehicle|refuelling|patel motors|accident|handcuff|arrest/i.test(activity))return false;
    const dest=building(zone); if(!dest)return false;
    const origin=a.zone==='town'?a:building(a.zone)?.door; if(!origin)return false;
    const dist=distance(origin,dest.door);
    const east=this.eastJourney(a,zone);
    if(east?dist<12:dist<=18)return false;
    if(!east&&!this.vehicleFirstJourney(a,zone))return false;
    const mode=commuteChoice(this.state,a,zone,dist);
    if(mode==='own-vehicle'||mode==='walk')return false;
    if(mode==='taxi'){
      // Queue saturation: with 450 residents a shift change would book
      // dozens of cabs at once and dispatch pathfinding would stall the
      // tick. Overflow East riders take the iBus, centre riders walk.
      const activeRides=(this.state.taxiRides||[]).filter(r=>!['completed','cancelled','failed'].includes(r.stage)).length;
      if(activeRides<10)this.taxis.command(a,{type:'bookTaxi',destinationId:zone});
      if(a.taxiRideId)return true;
      if(!east)return false; // centre: walk is the last resort
    }
    // iBus (East fallback, or taxi queue full): never walk the East leg.
    if(this.ibus.book(a,zone,activity,point))return true;
    if(east){
      this.goals.delete(a.id);
      a.activity='iBus/taxi ka intezaar · East me paidal nahi';
      return true;
    }
    return false;
  }
  /** Drain routine goals deferred by the pathfinding budget, work/school first. */
  private drainPendingGoals(force=false){
    if(!this.pendingGoals.size)return;
    const rank=(activity:string)=>/coding|serving|cooking|studying|class|lecture|work|duty|patrol|respond|deliver/i.test(activity)?0:/sleep|shower|bathroom|eat|meal|home/i.test(activity)?1:2;
    for(const [id,pending] of [...this.pendingGoals.entries()].sort((a,b)=>rank(a[1].activity)-rank(b[1].activity)||a[1].queuedAt-b[1].queuedAt)){
      if(!force&&this.pathBudgetLeft<=0)break;
      this.pendingGoals.delete(id);
      const actor=this.state.npcs[id];if(!actor)continue;
      // A need/emergency goal claimed the resident while this routine
      // goal queued: drop the stale entry instead of overriding it.
      if(pending.priority!=='need'&&(actor.urgentNeed||this.goals.get(id)?.priority==='need'))continue;
      if(force)this.pathBudgetLeft=Math.max(this.pathBudgetLeft,1);
      this.setGoal(actor,pending.zone,pending.point,pending.activity,pending.priority);
    }
  }
  /**
   * Abstract commute eligibility: a distant resident's routine walk
   * between home and workplace. Nobody online near either end, no own
   * vehicle to drive (fuel/parking stay real for drivers), no taxi/iBus
   * leg (vehicleFirstTravel already claimed those), no duty/need/delivery.
   * The resident still spends the real walking time travelling and
   * departs on a per-id stagger; only tile-by-tile pathfinding is saved.
   */
  private abstractCommute(a:Actor,zone:string,activity:string,priority?:'need'):Goal['abstract']|undefined{
    if(priority==='need'||!this.state.npcs[a.id]||zone==='town'||zone===a.zone)return undefined;
    if(zone!==a.home&&zone!==a.workplace)return undefined;
    if(a.vehicle||a.ridingVehicleId||a.taxiRideId||a.ibusTrip||a.following||a.urgentNeed
      ||a.medicalIncidentId||a.wanted>0||a.gangResident||a.delivery||a.deliveryTrip||a.deliveryReturn)return undefined;
    if(criticalActor(this.state,a))return undefined;
    if(/deliver|respond|pursu|escort|meal|eat|restaurant|taxi|bus|refuel|patel|parking|returning|sleep|shower|bathroom/i.test(activity))return undefined;
    if(this.state.vehicles.some(v=>v.ownerId===a.id&&!v.companyId))return undefined;
    const dest=building(zone),origin=a.zone==='town'?a:building(a.zone)?.door;
    if(!dest||!origin)return undefined;
    const dist=distance(origin,dest.door);
    if(dist<18)return undefined;
    const players=Object.values(this.state.players).filter(pl=>pl.online!==false);
    if(!players.length||fullSimActor(a,players))return undefined;
    if(players.some(pl=>distance(pl.zone==='town'?pl:building(pl.zone)?.door||pl,dest.door)<=35))return undefined;
    const travel=abstractTravelMinutes(dist);
    // Stagger departures, but never make a worker late for their shift.
    let stagger=departureStaggerMinutes(a.id);
    const duty=shiftAt(a,this.state.minutes,60,this.npcIndex(a.id));
    if(duty&&zone===a.workplace)stagger=Math.min(stagger,Math.max(0,duty.start-travel-this.state.minutes));
    const departAt=this.state.minutes+stagger;
    return {departAt,arriveAt:departAt+travel};
  }
  private arriveAbstract(a:Actor,g:Goal){
    const point=spreadSpawnPoint(this.state,g.zone,g.point,a.id);
    a.zone=g.zone;a.x=point.x;a.y=point.y;a.activity=g.activity;
    delete a.target;delete a.targetZone;this.goals.delete(a.id);
  }
  /**
   * Activation watchdog: nobody may sit in a spawn/waiting label with no
   * goal past the stale threshold, an abstract commute may not overrun,
   * and budget-deferred goals may not queue forever. Force-thinking
   * bypasses the light brain and think memo; the next routine think
   * then runs on its normal cadence again.
   */
  private activationWatchdog(){
    const now=this.state.minutes;
    if([...this.pendingGoals.values()].some(p=>now-p.queuedAt>20))this.drainPendingGoals(true);
    for(const a of Object.values(this.state.npcs)){
      const goal=this.goals.get(a.id);
      if(goal?.abstract&&now>goal.abstract.arriveAt+15&&!a.medicalIncidentId){
        this.arriveAbstract(a,goal);this.activationStats.watchdogArrivals++;continue;
      }
      const threshold=watchdogStaleMinutes(a.activity);
      if(threshold===undefined||goal){this.staleActivitySince.delete(a.id);continue;}
      const seen=this.staleActivitySince.get(a.id);
      if(!seen||seen.activity!==a.activity){this.staleActivitySince.set(a.id,{activity:a.activity,since:now});continue;}
      if(now-seen.since<threshold)continue;
      if(a.jailUntil>now||a.hospitalUntil>now||a.medicalIncidentId||a.seatedAt||a.taskUntil)continue;
      this.staleActivitySince.set(a.id,{activity:a.activity,since:now});
      this.failedRoutes.delete(a.id);this.thinkMemo.delete(a.id);
      this.activationStats.watchdogThinks++;
      this.thinkUncached(a as RichActor);
    }
  }
  private setGoal(a:Actor,zone:string,point:Point,activity:string,priority?:'need'){
    if(a.urgentNeed&&priority!=='need')return;
    // Already travelling to exactly this goal: the common think outcome.
    // Check before the transport/bed/settled probes below, which cost a
    // vehicle scan + assignedBed + standAt on every brain tick.
    const key=`${priority||'routine'}:${zone}:${Math.round(point.x)}:${Math.round(point.y)}:${activity}`;
    const old=this.goals.get(a.id);if(old?.key===key)return;
    if(this.vehicleFirstTravel(a,zone,point,activity,priority))return;
    if(activity==='Sleeping'&&!assignedBed(a,this.props(zone),this.actors())){this.goals.delete(a.id);delete a.target;delete a.targetZone;a.activity='Needs another bed at home';return;}
    if(a.zone===zone&&a.activity===activity){
      // Settled on a reserved home seat: the seat point is inside the
      // sofa, standAt() is beside it — re-goaling walked the resident
      // off the cushion and the home tick snapped them back, forever.
      if(a.homeActivity?.seat&&distance(a,a.homeActivity.seat)<.8&&distance(point,a.homeActivity.seat)<.8)return;
      const at=standAt(zone,point,this.props(zone));
      if(distance(a,at)<.8&&lineOfSight(zone,a,at,this.props(zone)))return;
    }
    // Repath hysteresis: a moving target (customer, suspect, escort) must
    // not reset the route/parking every think tick — that made riders and
    // police wobble on one tile, flipping facing between two bays. Keep
    // the current route while the target has only drifted a little or the
    // route is fresh; the final leg re-aims on arrival.
    if(old&&old.zone===zone&&old.activity===activity&&old.path.length&&old.priority===priority
      &&(distance(old.point,point)<3||old.commute&&this.state.minutes-(old.since??0)<2&&distance(old.point,point)<8)){
      old.point={...point};a.target={...point};a.targetZone=zone;return;
    }
    const failed=this.failedRoutes.get(a.id);if(failed?.key===`${a.zone}>${key}`&&failed.until>this.state.minutes)return;
    // Abstract commute: distant routine home/work walks travel in real
    // time on a staggered departure without tile pathfinding.
    const abstract=this.abstractCommute(a,zone,activity,priority);
    if(abstract){
      this.pendingGoals.delete(a.id);
      this.goals.set(a.id,{zone,point:{...point},activity,path:[],key,priority,since:this.state.minutes,abstract});
      a.target={...point};a.targetZone=zone;
      a.activity=this.state.minutes<abstract.departAt?`Leaving soon · ${activity}`:`Commuting · ${activity}`;
      this.activationStats.abstractCommutes++;
      return;
    }
    // Strict path budget: at most 18 fresh route computations per step.
    // Emergency/delivery/chase/player goals bypass; routine bursts queue
    // with a deterministic 0-25 game-minute departure stagger so a whole
    // apartment block never departs (or pathfinds) on the same minute.
    const pendingDeparture=this.pendingDepartures.get(a.id);
    if(pendingDeparture&&pendingDeparture.key===key&&this.state.minutes<pendingDeparture.readyAt&&!this.drainingPaths)return;
    if(this.inStep&&!this.drainingPaths){
      const urgent=priority==='need'||!!this.state.players[a.id]
        ||/responding|pursu|delivering|returning restaurant|fetching restaurant|transporting patient|emergency|accident|escort|raid|gang clash/i.test(activity)
        ||['Police officer','Paramedic','Firefighter','Food delivery rider','Taxi driver'].includes(a.job)&&/duty|patrol|respond|deliver|returning|taxi|pickup/i.test(activity);
      if(!this.pathBudget.tryAcquire(urgent,this.stepPathLimit)){
        const day=Math.floor(this.state.minutes/1440);
        const readyAt=this.state.minutes+staggerSlot(`${a.id}:${day}:${activity}`,!/meal|food|delivery|taxi|restaurant/i.test(activity)&&(/work|shift|school|college/i.test(activity)||zone===a.workplace||zone===a.home&&/home|sleep|rest/i.test(activity))?26:4);
        if(this.pathBudget.enqueue({key:`${a.id}:${key}`,urgent:false,queuedAt:this.state.minutes,
          readyAt,payload:{actorId:a.id,zone,point:{...point},activity,priority}}))
          this.pendingDepartures.set(a.id,{key,readyAt});
        a.target={...point};a.targetZone=zone;
        return;
      }
    }    const goal:Goal={zone,point:{...point},activity,path:[],key,priority,since:this.state.minutes};
    goal.path=this.goalPath(a,goal);
    // Anti-clumping: NPCs heading to a building door stage through a unique
    // radial slot 2-4 tiles out instead of all routing to the one door tile;
    // waiting/hangout goals end at their slot. Entry still finishes at door.
    if(zone==='town'&&this.state.npcs[a.id]&&goal.path.length){
      const doorRoom=TOWN.buildings.find(b=>distance(b.door,point)<1.6);
      if(doorRoom){
        const off=doorSlotOffset(a.id),slot={x:doorRoom.door.x+Math.max(-4,Math.min(4,off.x)),y:doorRoom.door.y+Math.max(.6,Math.abs(off.y))};
        if(isOpen('town',slot.x,slot.y,this.props('town'))){
          if(/wait|hang|queue|taxi|bus|garden|meet/i.test(activity)){goal.point=slot;a.target={...slot};}
          else if(goal.path.length>1)goal.path.splice(goal.path.length-1,0,slot);
        }
      }
    }
    a.target={...point};a.targetZone=zone;
    if(!goal.path.length){this.failRoute(a,goal);return;}
    this.failedRoutes.delete(a.id);this.goals.set(a.id,goal);this.journeyActivity(a,goal);
  }
  private failRoute(a:Actor,g:Goal){
    if(g.commute){const v=this.state.vehicles.find(v=>v.id===g.commute!.vehicleId);if(v&&!v.driver)delete v.parkingTarget;if(g.commute.stage!=='collect')this.leaveCommuterCar(a);}
    this.goals.delete(a.id);
    const key=`${a.zone}>${g.key}`,prior=this.failedRoutes.get(a.id);
    const attempts=(prior?.key===key?prior.attempts:0)+1;
    const urgent=/Delivering|Returning restaurant|Fetching restaurant|Responding|Transporting|Pursuing|Patrolling/i.test(g.activity);
    // Bounded waiting: delivery/emergency retries in 2 game-minutes, others
    // in 5 — never the old flat 10-minute loop on the same dead route.
    this.failedRoutes.set(a.id,{key,until:this.state.minutes+(urgent?2:5),attempts,firstAt:prior?.key===key?prior.firstAt:this.state.minutes});
    // After repeated failures outdoors, physically egress to the nearest
    // open street/door tile so the next attempt starts from a clear spot
    // instead of waiting on the same blocked tile forever. A genuinely
    // trapped indoor actor keeps waiting (no teleporting out).
    if(a.zone!=='town'&&attempts>=2&&!g.key.startsWith('recovery:')){
      // Indoor deadlock (officer wedged/out-of-bounds inside the station
      // waited 11+ game-hours): recover to the room doorway/spawn, clear
      // the failed-route cache, and let duty rotation re-goal him (patrol
      // or station spot) from a clear tile next think.
      const room=building(a.zone);
      if(room){const spot=standAt(a.zone,room.interior.spawn,this.props(a.zone));
        a.x=spot.x;a.y=spot.y;this.failedRoutes.delete(a.id);delete a.target;delete a.targetZone;
        a.activity='Finding a clear route';return;}
    }
    if(a.zone==='town'&&attempts>=2&&!g.key.startsWith('recovery:')){
      const egress=nearestOpenTownPoint(a,this.props('town'));
      const door=TOWN.buildings.map(b=>b.door).sort((x,y)=>distance(a,x)-distance(a,y))[0];
      const spot=distance(a,egress)>.8?egress:door;
      if(spot&&distance(a,spot)>.8){
        const path=findPath('town',a,spot,this.props('town'));
        if(path.length){const recovery:Goal={zone:'town',point:{...spot},activity:'Finding a clear route',path,key:`recovery:${Math.round(spot.x)}:${Math.round(spot.y)}`};this.goals.set(a.id,recovery);a.target={...spot};a.targetZone='town';a.activity='Walking · Finding a clear route';return;}
      }
      delete a.target;delete a.targetZone;a.activity='Finding another way';return;
    }
    a.activity='Waiting for a clear route';
  }
  /** Diagonal steps must not flip the sprite every tick: keep the current
   * facing unless one axis clearly dominates (hysteresis band ~1.3x). */
  private stableFacing(a:Actor,dx:number,dy:number){
    const ax=Math.abs(dx),ay=Math.abs(dy);
    if(ax>ay*1.3)a.facing=dx>0?'right':'left';
    else if(ay>ax*1.3)a.facing=dy>0?'down':'up';
    else if((a.facing==='right'&&dx<0)||(a.facing==='left'&&dx>0)||(a.facing==='down'&&dy<0)||(a.facing==='up'&&dy>0))
      a.facing=ax>=ay?(dx>0?'right':'left'):(dy>0?'down':'up');
  }
  private followGoal(a:Actor,g:Goal,gm:number){
    if(a.medicalIncidentId)return;
    // Emergency duty lock: pursuit/shootout/escort/rescue/fire call owns
    // the responder — bedtime/shift-end/urgent routines never pull them
    // home mid-incident. Tired officers hand over to fresh relief first.
    // The lock must only block ROUTINE goals: blocking every goal froze
    // the assigned medic/officer in place (dispatching forever, van
    // never moved) because their own emergency goal was refused too.
    if(hasActiveEmergencyLock(a,this.state)
      &&!/emergency|responding|patient|ambulance|pursu|investigating|accident spot|returning (ambulance|fire engine|police car)|treating|raid|gang clash|gang base|gang hideout|election (duty|violence)|escort|security duty|taking cover|extinguish/i.test(g.activity)){
      const relief=reliefHandover(this.state,a,{onDuty:o=>this.activeShift(o)});
      if(relief)for(const i of this.state.incidents)if(i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status))i.responderId=relief.id;
    }
    if(a.needs.health<6&&!a.hospitalUntil)return;
    if(g.abstract){
      if(this.state.minutes>=g.abstract.arriveAt)this.arriveAbstract(a,g);
      else a.activity=this.state.minutes<g.abstract.departAt?`Leaving soon · ${g.activity}`:`Commuting · ${g.activity}`;
      return;
    }
    if(g.commute){
      const v=this.state.vehicles.find(v=>v.id===g.commute!.vehicleId);
      const available=v&&v.zone==='town'&&v.fuel>0&&v.health>=5&&(g.commute.stage==='collect'?!v.driver:v.driver===a.id&&a.vehicle===v.id);
      if(!available){this.leaveCommuterCar(a);delete g.commute;g.path=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));if(!g.path.length){this.failRoute(a,g);return;}}
    }
    this.journeyActivity(a,g);
    const vehicle=a.vehicle?this.tickVehicleById.get(a.vehicle)||this.state.vehicles.find(v=>v.id===a.vehicle):undefined;
    // Abstract commute: beyond the 35-tile full-sim tier (and not on
    // critical duty) residents phase through each other along their
    // route - no separation, pedestrian braking, deadlock or stuck
    // reroutes. Emergency/delivery also phase through NPC crowds so a
    // doorway clump can never stall an ambulance or a food order; they
    // still brake for people when a player is near enough to see it.
    const criticalDuty=g.chase||a.wanted>0||a.urgentNeed||a.medicalIncidentId||a.assignedIncident||a.gangResident||a.following;
    const abstractCommute=!!this.state.npcs[a.id]&&!criticalDuty&&this.tickOnlinePlayers.length>0&&!fullSimActor(a,this.tickOnlinePlayers);
    if(abstractCommute)this.watchdog.abstractActors++;
    const phaseThrough=abstractCommute||!!a.delivery||!!a.deliveryTrip||!!a.taxiRideId||/responding|transporting patient|delivering|taxi|pickup|dropping/i.test(g.activity);
    // Stuck detection for chases: barely moved while a path remains.
    // Reverse out briefly, then drop the goal so pursuit repaths fresh;
    // a driving officer near the suspect gets out and chases on foot.
    if(g.chase&&g.path.length&&distance(a,g.point)>2){
      if(g.progressAt===undefined||distance(a,{x:g.progressX??a.x,y:g.progressY??a.y})>.6){g.progressAt=this.state.minutes;g.progressX=a.x;g.progressY=a.y;}
      else if(this.state.minutes-g.progressAt>1.5&&!(g.recoverUntil&&g.recoverUntil>this.state.minutes)){
        if(vehicle&&distance(a,g.point)<7){this.exitServiceVehicle(a);(a as any).pursuitFootUntil=this.state.minutes+2;a.activity='Pursuing identified suspect on foot';return;}
        if(!vehicle&&a.zone==='town'){
          // Foot officer wedged against a hedge/wall: walk out to the
          // carriageway first, then follow a fresh route that avoids
          // buildings, hedges and street props. Blindly reversing used
          // to push them further into the obstacle.
          const road=roadPointNear(a),target=standAt('town',g.point,this.props('town'));
          const rest=findPath('town',road,target,this.props('town'));
          g.path=rest.length?[road,...rest]:[road];
          g.progressAt=this.state.minutes;g.progressX=a.x;g.progressY=a.y;
        }else{
          g.recoverUntil=this.state.minutes+.6;g.progressAt=this.state.minutes;g.progressX=a.x;g.progressY=a.y;
        }
      }
    }
    if(g.recoverUntil&&g.recoverUntil>this.state.minutes){
      const back=gm*2.2,ang=g.heading??Math.atan2(g.point.y-a.y,g.point.x-a.x);
      const rx=a.x-Math.cos(ang)*back,ry=a.y-Math.sin(ang)*back;
      if(!(a.zone==='town'&&insideBuildingFootprint({x:rx,y:ry})&&!insideBuildingFootprint(a))){a.x=rx;a.y=ry;}
      if(vehicle){vehicle.x=a.x;vehicle.y=a.y;vehicle.zone=a.zone;}
      if(g.recoverUntil-this.state.minutes<=gm){delete g.recoverUntil;this.goals.delete(a.id);}
      return;
    }
    // Foot goals use the shared movement speed (walk 3.1, meal journeys
    // run, big apartment interiors 1.5x for their long corridors/lift
    // core) instead of a slower hardcoded pace that left night-shift
    // staff still walking flat corridors an hour after closing.
    // movementSpeed already includes impairment/energy factors.
    const _wfx=a.zone==='town'?weatherEffects(this.weather().kind):weatherEffects('sunny');let move=gm*(vehicle?_wfx.vehicleSpeed:((a.inventory?.umbrella||0)>0&&_wfx.umbrellaUseful?.96:_wfx.walkSpeed))*(vehicle?(g.commute&&['merge','park'].includes(g.commute.stage)?(isDeliveryScooterTrip(a,vehicle)?4.5:2.2):vehicleSpeed(vehicle.kind)*(isDeliveryScooterTrip(a,vehicle)?DELIVERY_SCOOTER_MULTIPLIER:1))*impairmentFactor(a,true):g.chase?4.6*impairmentFactor(a,false):movementSpeed(a,undefined,!!this.state.npcs[a.id]&&isMealJourney(g.activity)));let guard=0;
    const origin={x:a.x,y:a.y};
    while(g.path.length>1&&distance(a,g.path[0])<(vehicle?.7:.35))g.path.shift();
    // A diagonal first hop can cut a hedge/building corner even when both
    // endpoints are open. Repath from here (findPath egresses first if the
    // officer is inside the obstacle) instead of walking through it.
    if(g.chase&&!vehicle&&g.path.length&&isOpen(a.zone,a.x,a.y,this.props(a.zone))
      &&!lineOfSight(a.zone,a,g.path[0],this.props(a.zone))){
      const repath=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));
      if(repath.length)g.path=repath;else g.path.shift();
    }
    const driving=!!vehicle&&a.zone==='town'&&!(g.commute&&['merge','park'].includes(g.commute.stage));
    if(driving&&g.heading===undefined)g.heading={up:-Math.PI/2,down:Math.PI/2,left:Math.PI,right:0}[a.facing]??0;
    // Deadlock yield: the losing driver holds position briefly while the
    // winner clears the intersection, instead of both wobbling in place.
    if(driving&&vehicle&&g.yieldUntil&&g.yieldUntil>this.state.minutes){
      a.activity='Waiting · giving way';
      vehicle.x=a.x;vehicle.y=a.y;vehicle.zone=a.zone;vehicle.facing=a.facing;
      return;
    }
    const previousHeading=g.heading;
    while(g.path.length&&move>0&&guard++<120){const next=g.path[0],d=distance(a,next);const capture=driving?.55:.05;if(d<capture){g.path.shift();continue;}
      if(driving&&vehicle){
        // Missed capture radius at speed used to make cars orbit one
        // waypoint forever; once past its plane, take the next one.
        if(g.heading!==undefined&&passedWaypoint(a,g.heading,next)){g.path.shift();continue;}
        // Keep-left lane line + separation from nearby vehicles, so two
        // drivers never target the same tile through an intersection.
        // Lane discipline: slow traffic outer lane, cars inner lane,
        // two lines each way. Collision detail is full within 35 tiles
        // of a player / same building / critical duty; distant drivers
        // follow their lane line on the lightweight tick.
        const aim=laneOffsetPoint(a,next,laneOffsetForVehicle(vehicle));
        const fullCollision=!phaseThrough;
        if(fullCollision)this.watchdog.separationChecks++;
        const sep=fullCollision?separationSteering({...vehicle,x:a.x,y:a.y},aim.x-a.x,aim.y-a.y,
          this.tickVehicleGrid.near(a,4.4,this.vehicleScratch).filter(other=>other.id!==vehicle.id&&distance(other,a)<3.4),!!g.chase)
          :{dirX:(aim.x-a.x)/(distance(a,aim)||1),dirY:(aim.y-a.y)/(distance(a,aim)||1),speedFactor:1,headOn:false};
        // Brake/steer for pedestrians (player included) ahead: separation
        // only knew vehicles, so scooters rode straight into people.
        const ped=fullCollision?pedestrianAvoidance(a,sep.dirX,sep.dirY,this.tickGrid.near(a,4.8,this.gridScratch).filter(o=>o.id!==a.id&&!o.vehicle&&distance(o,a)<3.8)):{dirX:sep.dirX,dirY:sep.dirY,speedFactor:1,blockerId:undefined,headOn:false};
        if(ped.blockerId){sep.dirX=ped.dirX;sep.dirY=ped.dirY;sep.speedFactor=Math.min(sep.speedFactor,ped.speedFactor);}
        if(sep.speedFactor<=0){move=0;break;} // yielding head-on / pedestrian
        // Turn-radius steering: heading rotates toward the waypoint at a
        // bounded rate and speed eases in sharp turns, instead of the car
        // snapping diagonally between grid waypoints.
        const desired=Math.atan2(sep.dirY,sep.dirX);
        let diff=((desired-(g.heading??desired)+Math.PI*3)%(Math.PI*2))-Math.PI;
        const maxTurn=1.9*gm;g.heading=(g.heading??desired)+Math.max(-maxTurn,Math.min(maxTurn,diff));
        const step=Math.min(d,move*sep.speedFactor*Math.max(.35,Math.cos(diff)));
        // Separation steering kabhi gaadi ko chhat/deewar me nahi dhakelta.
        const nx=a.x+Math.cos(g.heading)*step,ny=a.y+Math.sin(g.heading)*step;
        if(a.zone==='town'&&insideBuildingFootprint({x:nx,y:ny})&&!insideBuildingFootprint(a)){
          if(!insideBuildingFootprint({x:nx,y:a.y}))a.x=nx;
          else if(!insideBuildingFootprint({x:a.x,y:ny}))a.y=ny;
          else{move=0;break;}
        }else{a.x=nx;a.y=ny;}
        this.stableFacing(a,Math.cos(g.heading),Math.sin(g.heading));move-=step/sep.speedFactor;
        if(distance(a,next)<capture)g.path.shift();
      }else{
        const step=Math.min(d,move);let dx=(next.x-a.x)/d,dy=(next.y-a.y)/d;
        // Phase-through with separation (grid neighbours in town, same-zone
        // indoors): residents never collide, doorway queues cannot deadlock.
        if(this.state.npcs[a.id]&&!phaseThrough&&!a.delivery&&!a.medicalIncidentId&&!['Police officer','Paramedic','Firefighter','Food delivery rider'].includes(a.job)){this.watchdog.separationChecks++;const neighbours=a.zone==='town'?this.tickGrid.near(a,2.5,this.gridScratch):this.actors();const sep=pedestrianSeparation(a,neighbours.filter(o=>o.id!==a.id&&o.zone===a.zone&&!o.vehicle&&Math.abs(o.x-a.x)<1.5&&Math.abs(o.y-a.y)<1.5),{radius:1.5,strength:.7});let sx=dx+sep.x,sy=dy+sep.y;const l=Math.hypot(sx,sy)||1;sx/=l;sy/=l;if(a.zone==='town'||isOpen(a.zone,a.x+sx*step,a.y+sy*step,this.props(a.zone))){dx=sx;dy=sy;}}        // Diagonal hop building corner cut karke chhat par nahi jayega.
        const nx=a.x+dx*step,ny=a.y+dy*step;
        if(a.zone==='town'&&insideBuildingFootprint({x:nx,y:ny})&&!insideBuildingFootprint(a)){
          if(!insideBuildingFootprint({x:nx,y:a.y}))a.x=nx;
          else if(!insideBuildingFootprint({x:a.x,y:ny}))a.y=ny;
          else g.path.shift();
        }else{a.x=nx;a.y=ny;}
        this.stableFacing(a,dx,dy);move-=step;if(step>=d-.001)g.path.shift();
      }}
    // Deadlock detection: wobbling vehicles move plenty but go nowhere,
    // so the old no-progress check never fired. Oscillation (travelled a
    // lot, net displacement ~0, or heading flips) makes the lower-priority
    // driver reverse + sidestep, wait, then reroute avoiding the others;
    // the winner just reroutes around them. No two vehicles keep the
    // same target tile.
    if(driving&&vehicle&&g.path.length&&!abstractCommute){
      const check=updateDeadlock(g.deadlock,a,distance(origin,a),g.heading??0,previousHeading,this.state.minutes);
      g.deadlock=check.sample;
      if(check.deadlocked){
        delete g.deadlock;
        const others=this.state.vehicles.filter(other=>other.id!==vehicle.id&&other.zone==='town'&&other.driver&&distance(other,a)<4);
        const iYield=others.some(other=>trafficPriority(other)>trafficPriority(vehicle));
        const dest=g.commute?.parking.road||(g.zone==='town'?g.point:building(g.zone)?.door||g.point);
        const route=driveRoute(a,dest,others.map(other=>({x:other.x,y:other.y})));
        const heading=g.heading??0;
        const back={x:a.x-Math.cos(heading)*2.2,y:a.y-Math.sin(heading)*2.2};
        const side={x:back.x+Math.sin(heading)*1.6,y:back.y-Math.cos(heading)*1.6};
        g.path=iYield?[side,...route]:route;
        if(iYield)g.yieldUntil=this.state.minutes+.8;
        if(g.commute&&g.commute.stage==='park')g.commute.stage='drive';
        g.stuckSince=this.state.minutes;g.stuckPos={x:a.x,y:a.y};
      }
    }
    // Stuck detection for foot NPCs: a path exists but the actor has not
    // moved (wedged on furniture/a queue/a corner) for 2.5 game-minutes.
    // First repath from here; if still stuck, egress to the doorway/street
    // and drop the goal so think() re-goals from a clear tile. Chase goals
    // have their own recovery above.
    if(!vehicle&&!g.chase&&g.path.length&&distance(a,g.point)>1.2&&!abstractCommute){
      if(!g.stuckPos||distance(a,g.stuckPos)>.5){g.stuckPos={x:a.x,y:a.y};g.stuckSince=this.state.minutes;}
      else if(this.state.minutes-(g.stuckSince??this.state.minutes)>=2.5){
        g.reroutes=(g.reroutes||0)+1;g.stuckSince=this.state.minutes;g.stuckPos={x:a.x,y:a.y};
        if(g.reroutes===1){const repath=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));if(repath.length)g.path=repath;}
        else{
          const spot=a.zone==='town'?nearestOpenTownPoint(a,this.props('town')):standAt(a.zone,building(a.zone)?.interior.spawn||a,this.props(a.zone));
          a.x=spot.x;a.y=spot.y;this.goals.delete(a.id);this.failedRoutes.delete(a.id);
          delete a.target;delete a.targetZone;a.activity='Finding a clear route';return;
        }
      }
    }
    // Stuck detection for vehicle NPCs: no real progress for 2 game-minutes
    // with route remaining -> reverse out once, then reroute on roads.
    if(vehicle&&g.path.length&&!abstractCommute){
      if(!g.stuckPos||distance(a,g.stuckPos)>.6){g.stuckPos={x:a.x,y:a.y};g.stuckSince=this.state.minutes;}
      else if(this.state.minutes-(g.stuckSince??this.state.minutes)>=2){
        g.reroutes=(g.reroutes||0)+1;g.stuckSince=this.state.minutes;g.stuckPos={x:a.x,y:a.y};
        const dest=g.commute?.parking.road||(g.zone==='town'?g.point:building(g.zone)?.door||g.point);
        const route=driveRoute(a,dest,this.state.vehicles.filter(other=>other.id!==vehicle.id&&other.zone==='town'&&distance(other,a)<4).map(other=>({x:other.x,y:other.y})));
        if(g.reroutes===1){
          const back=a.facing==='right'?{x:a.x-2,y:a.y}:a.facing==='left'?{x:a.x+2,y:a.y}:a.facing==='down'?{x:a.x,y:a.y-2}:{x:a.x,y:a.y+2};
          g.path=[back,...route];
        }else if(route.length)g.path=route;
        if(g.commute&&g.commute.stage==='park')g.commute.stage='drive';
      }
    }
    if(vehicle){recordDeliveryDrive(a,vehicle,distance(origin,a));vehicle.x=a.x;vehicle.y=a.y;vehicle.zone=a.zone;vehicle.facing=a.facing;if(distance(origin,a)>.001)vehicle.fuel=clamp(vehicle.fuel-gm*.025);}
    if(g.path.length)return;
    if(g.chase&&a.zone===g.zone){ // arrived at intercept: hold, face suspect, no orbiting
      const dx=g.point.x-a.x,dy=g.point.y-a.y;
      if(Math.hypot(dx,dy)>.4)this.stableFacing(a,dx,dy);
      return;
    }
    // Chase goal in another zone with the exit leg done: fall through to
    // the portal transition below instead of holding at the spawn/door
    // forever (indoor officers never got out of their home).
    if(g.commute){
      const trip=g.commute,v=this.state.vehicles.find(v=>v.id===trip.vehicleId);
      if(trip.stage==='collect'&&v&&!v.driver&&v.fuel>0&&v.health>=5&&distance(a,v)<.8){
        const leg=this.commuterDriveLeg(v,trip.parking);
        if(leg){a.vehicle=v.id;v.driver=a.id;a.x=v.x;a.y=v.y;this.beginVehicleUse(a,v);trip.stage=leg.stage;g.path=leg.path;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='merge'&&v){
        const path=findPath('town',a,trip.parking.road,undefined,true);
        const route=path.length?path:driveRoute(a,trip.parking.road);
        if(route.length){trip.stage='drive';g.path=route;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='drive'&&v){
        if(this.state.vehicles.some(other=>other.id!==v.id&&other.zone==='town'&&!other.driver&&distance(other,trip.parking)<2.8)){
          const dest=g.zone==='town'?g.point:g.zone;
          const alternate=chooseParkingSpot(this.state,dest,v.id)??chooseRoadsideStop(this.state,dest,v.id,requiresDeliveryVehicle(a,g.activity)?1.6:3.1)??chooseParkingSpot(this.state,dest,v.id,45)??chooseParkingSpot(this.state,dest,v.id,70);
          const path=alternate&&findPath('town',a,alternate.road,undefined,true);
          if(alternate&&path?.length){trip.parking=alternate;v.parkingTarget=alternate;g.path=path;return;}
          // Bay taken and nothing free: stop briefly where we are (near the
          // destination) and walk in, rather than abandoning the journey.
          const door=g.zone==='town'?g.point:building(g.zone)?.door;
          if(door&&distance(a,door)<=18){trip.parking={x:a.x,y:a.y,road:{x:a.x,y:a.y},facing:a.facing,temporary:true,...(g.zone!=='town'?{buildingId:g.zone}:{})};v.parkingTarget=trip.parking;trip.stage='park';g.path=[{x:a.x,y:a.y}];return;}
          this.failRoute(a,g);return;
        }
        const path=parkingConnector(a,trip.parking);
        if(path.length){trip.stage='park';g.path=path;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='park'&&v){v.x=trip.parking.x;v.y=trip.parking.y;a.x=v.x;a.y=v.y;rememberParkedVehicle(this.state,v,trip.parking,a.id);}
      if(trip.stage!=='collect')this.leaveCommuterCar(a);
      else if(v&&!v.driver)delete v.parkingTarget;
      delete g.commute;
      g.path=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));
      this.journeyActivity(a,g);if(!g.path.length)this.failRoute(a,g);return;
    }
    if(a.zone!==g.zone){
      const portal=a.zone==='town'?building(g.zone)?.door:building(a.zone)?.interior.spawn;
      if(!portal||distance(a,portal)>.8||!lineOfSight(a.zone,a,portal,this.props(a.zone))){this.failRoute(a,g);return;}
      const gangGate=Object.values(GANGS).find(gang=>gang.roomId===(a.zone==='town'?g.zone:a.zone));
      if(gangGate&&this.gangCombat)this.gangCombat.observeGate(a,gangGate.id);
      if(a.zone!=='town'){const old=building(a.zone)!;a.zone='town';a.x=old.door.x;a.y=old.door.y;}
      else {const dest=building(g.zone);if(!dest){this.goals.delete(a.id);return;}if(a.vehicle)this.leaveCommuterCar(a);a.zone=dest.id;a.x=dest.interior.spawn.x;a.y=dest.interior.spawn.y;}
      g.path=this.goalPath(a,g);this.journeyActivity(a,g);if(!g.path.length)this.failRoute(a,g);return;
    }
    const finalPoint=standAt(a.zone,g.point,this.props(a.zone));if(distance(a,finalPoint)>.8||distance(finalPoint,g.point)>4){this.failRoute(a,g);return;}
    a.activity=g.activity;
    if(/Coding at (?:home )?laptop|Reviewing project tasks/.test(g.activity))a.facing='up';
    delete a.target;delete a.targetZone;this.goals.delete(a.id);
    if(g.activity.includes('Buying food'))this.npcMeal(a);
    if(g.activity.startsWith('Refuelling'))this.npcRefuelAtPump(a); if(g.activity.includes('Buying groceries'))this.npcGroceries(a);if(g.activity.includes('Buying medicine'))this.npcMedicine(a);if(g.activity.includes('Buying clothes'))this.npcClothing(a);
    if(g.activity==='Cooking a meal')this.eat(a,'groceries');
    if(g.activity.includes('Shower'))a.needs.hygiene=100;
    if(g.activity==='Drinking water')a.needs.water=100;
  }
  private activeShift(a:Actor,at=this.state.minutes,lead=0):boolean{
    return onShift(a,at,this.npcIndex(a.id),lead);
  }
  /** Shared households stagger home days so one laptop has one worker per day. */
  private npcHomeWorkDay(a:Actor):boolean{
    if(a.job!=='Software developer'||!this.props(a.home).some(prop=>prop.kind==='desk'))return false;
    if(!homeDesk(this.state,a,false))return false;
    const status=remoteWorkStatus(a,this.state.minutes);
    if(!status.today&&status.remaining<=0)return false;
    if(status.today)return true;
    // Cap remote attendance at two developers and one per household laptop.
    const weekday=mod(Math.floor(this.state.minutes/1440),7);
    if(weekday>=5)return false;
    const garden=['tanya','aditi','yash'];
    const gardenIndex=garden.indexOf(a.id);
    // Three developers share one laptop; rotate who uses a single home day.
    const days=gardenIndex>=0?[[0,2],[1,3],[4]][mod(gardenIndex-status.week,3)]:a.id==='rahul'?[0,3]:a.id==='ananya'?[1,4]:[];
    return days.includes(weekday);
  }
  private npcAtHomeLaptop(a:Actor):boolean{
    // Cheap identity checks first: this runs for every NPC every step, and
    // homeDesk scans every actor, so calling it unconditionally made the
    // whole town's payroll O(n^2) per step.
    if(a.job!=='Software developer'||a.zone!==a.home||a.vehicle
      ||a.activity!=='Coding at home laptop'||this.goals.has(a.id))return false;
    const desk=homeDesk(this.state,a,false);
    return !!desk&&propDistance(a,desk)<=2.5;
  }
  private npcOnDuty(a:Actor):boolean{
    // Duty lock: a driver on an active ride is on paid duty even if the
    // shift ended mid-ride or a personal need came due — sleep/meals
    // wait until drop-off. Jail/hospital/critical health still break it.
    if(taxiOnDuty(this.state,a))return !(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<15||alcoholLevel(a)>=45);
    if(a.urgentNeed||!this.activeShift(a)||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<15||alcoholLevel(a)>=45)return false;
    const activity=a.activity;
    if(this.state.incidents.some(incident=>incident.responderId===a.id&&!['resolved','treated','extinguished'].includes(incident.status)))return true;
    if(a.job==='Food delivery rider'&&(/deliver/i.test(activity)||a.deliveryReturn||this.state.foodOrders?.some(order=>order.courierId===a.id&&['queued','preparing','delivering'].includes(order.status))))return true;
    if(a.job==='Mandir Pujari'&&a.zone==='mandir')return true;
    if(a.job==='Masjid Imam'&&a.zone==='masjid')return true;
    // Forecourt duty counts as on shift even though the zone is town.
    if(a.job==='Petrol pump attendant'&&a.zone==='town'&&PETROL_FORECOURT_BAYS.some(bay=>Math.hypot(a.x-bay.x,a.y-bay.y)<6))return true;
    if(a.job==='Police officer'&&/Patrolling|Pursuing|Investigating|Searching last known|Arresting|Roadblock|Collecting patrol car|Returning to duty|Station duty|Constable duty/i.test(activity))return true;
    // Returning the service vehicle to its station/hospital bay is duty,
    // not a break: attendance must not stall while an officer/medic/
    // firefighter drives or walks it back.
    if(['Police officer','Paramedic','Firefighter'].includes(a.job)&&/Returning (police car|ambulance|fire engine) to (station|hospital)/i.test(activity))return true;
    if(a.job==='Courier'&&/Delivering fresh shop supplies|Sorting delivery parcels/i.test(activity))return true;
    if(this.npcAtHomeLaptop(a)&&isRemoteWorkDay(a,this.state.minutes)&&this.npcHomeWorkDay(a))return true;
    if(a.zone==='cafe'&&!a.vehicle&&this.state.dineInOrders?.some(order=>order.waiterId===a.id&&['seated','ready','serving'].includes(order.status))
      &&/Taking a table food order|Collecting a plated restaurant meal|Serving .* at the table/.test(activity))return true;
    if(a.target||this.goals.has(a.id)||a.vehicle||/Walking|Driving|Waiting|Sleeping|Eating|Cooking a meal|Going to a table|Sitting at table|Buying|Drinking|Showering|Relaxing|Meeting|Talking with/i.test(activity))return false;
    if(a.zone!==a.workplace)return false;
    const kind=a.job==='Restaurant chef'?'stove':['Software developer','Office manager','Banker','Doctor'].includes(a.job)?'desk':a.job==='Nurse'||a.job==='Paramedic'?'medical':['Firefighter','Mechanic','Electrician','Cleaner','Courier'].includes(a.job)?'workbench':a.job==='DJ'?'dj':'counter';
    const props=this.props(a.zone);
    return props.some(p=>{
      if(p.kind!==kind||propDistance(a,p)>2.5)return false;
      // Workers stand on either side of solid counters. Verify an adjacent
      // point on their own side instead of tracing through the workstation.
      const x=clamp(a.x,p.x+.15,p.x+(p.w||1)-.15),y=clamp(a.y,p.y+.15,p.y+(p.h||1)-.15);
      const edges=[{x,y:p.y-.65},{x,y:p.y+(p.h||1)+.65},{x:p.x-.65,y},{x:p.x+(p.w||1)+.65,y}];
      return edges.some(point=>distance(a,point)<=3&&isOpen(a.zone,point.x,point.y,props)&&lineOfSight(a.zone,a,point,props));
    });
  }
  private npcIncome(a:Actor,minutes:number){
    if(a.gangResident)return;
    homeActivityTick(this.state,a,minutes,(actor,amount,reason,kind)=>this.transaction(actor,amount,reason,kind));
    if(a.job==='Mandir Pujari'||a.job==='Masjid Imam'){
      // Paid exactly Rs1000/day from the Community Aid fund (not the mandir
      // till, no double salary through the generic career payroll).
      const day=Math.floor(this.state.minutes/1440);
      if(a.lastPaidDay!==day&&this.activeShift(a)&&!(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes)){
        a.lastPaidDay=day;const _aid=this.state.communityAid??=createCommunityAid();const paid=a.job==='Masjid Imam'?payImamSalary(_aid,day,a):payPujariSalary(_aid,day,a);const _tax=Math.round(paid*salaryTaxRateOf(_aid));const _pf=deductPF(this.state,a,paid);a.cash-=_pf;
        this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:paid-_tax-_pf,reason:`${a.job==='Masjid Imam'?'Imam Daily Stipend — Masjid (Community Aid)':'Poojari Daily Stipend — Mandir (Community Aid)'} (gross ₹${paid} · salary tax ₹${_tax} to Community Aid · PF 2% ₹${_pf} · net ₹${paid-_tax-_pf})`,incomeKind:'work'});
        a.earnedIncome=(a.earnedIncome||0)+paid;
      }
    }else if(a.job==='Mayor'){
      // Exactly Rs2000/day from Community Aid Fund; no generic double salary.
      const paid=payMayorDailySalary(this.state);if(paid>0)a.earnedIncome=(a.earnedIncome||0)+paid;
    }else if(a.job==='Z+ Security Guard'){
      const day=Math.floor(this.state.minutes/1440);
      if(a.lastPaidDay!==day&&this.activeShift(a)){a.lastPaidDay=day;const paid=1600;
        // Z+ salary bhi Community Aid fund se: department ke paas apni
        // kamai nahi hoti, hawa se paisa nahi aayega. Fund short ho to
        // community bank se loan, debt ledger me dikhega.
        const aid=this.state.communityAid??=createCommunityAid();ensureAidFunds(aid,day,paid);aid.balance=(aid.balance??0)-paid;recordAidSpend(aid,day,paid);(aid.ledger??=[]).push({day,source:'community-aid',destination:a.id,amount:paid,reason:'Department salary (Community Aid) — Mayor House (Z+ Security)'});const tax=retainSalaryTax(aid,day,a,paid);
        const pf=deductPF(this.state,a,paid);a.cash+=paid-tax-pf;a.earnedIncome=(a.earnedIncome||0)+paid;this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:paid-tax-pf,reason:`Z+ security guard daily salary (Community Aid) (gross ₹${paid} · salary tax ₹${tax} to Community Aid · PF 2% ₹${pf} · net ₹${paid-tax-pf})`,incomeKind:'work'});}
    }else npcCareerTick(this.state,a,minutes,this.npcOnDuty(a),(actor,amount,reason,kind)=>this.transaction(actor,amount,reason,kind));
    if(a.job==='Unemployed')return; // ₹400/day lands at midnight, see aidMidnightCredit.
    // Home days are recorded only after arriving at a real laptop on duty.
    // The morning route, meals and urgent needs never reserve or earn a day.
    if(!a.urgentNeed&&a.needs.health>=15&&!(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes)
      &&this.npcAtHomeLaptop(a)&&this.activeShift(a)&&this.npcHomeWorkDay(a)){
      beginRemoteWorkDay(a,this.state.minutes);verifyRemoteWorkDay(a,this.state.minutes);
    }
  }
  /**
   * Anchor points for static props (own bed/bathroom/kitchen, workplace
   * station) are recomputed on every brain tick through flatAssignment/
   * assignedBed/peer scans, yet only change when furniture, home, bed or
   * job changes. Cache those; sofa slots and the shared home desk depend
   * on who is sitting there right now, so they stay uncached.
   */
  private anchor(a:Actor,kind:string,zone=a.zone,flatIdOverride?:string):Point{
    const cacheable=kind!=='sofa'&&!(kind==='desk'&&zone===a.home);
    if(!cacheable)return this.anchorUncached(a,kind,zone,flatIdOverride);
    const props=this.props(zone);
    const key=a.id+'|'+kind+'|'+zone+'|'+(flatIdOverride||'')+'|'+a.home+'|'+(a.sleepBedId||'')+'|'+a.job;
    const hit=this.anchorCache.get(key);
    if(hit&&hit.props===props&&hit.length===props.length){
      if(kind==='bed'&&hit.sleepBedId)a.sleepBedId=hit.sleepBedId;
      return {...hit.point};
    }
    const point=this.anchorUncached(a,kind,zone,flatIdOverride);
    if(this.anchorCache.size>4000)this.anchorCache.clear();
    this.anchorCache.set(key,{props,length:props.length,point:{...point},sleepBedId:a.sleepBedId});
    return point;
  }
  private anchorUncached(a:Actor,kind:string,zone=a.zone,flatIdOverride?:string):Point{
    if(kind==='desk'&&zone===a.home){const desk=homeDesk(this.state,a);if(desk){
      const flat=isApartmentBuilding(zone)?flatForActor(a,this.props(zone),this.actors()):undefined;
      return flat?flatPropStandPoint(desk,this.props(zone),flat):standAt(zone,{x:desk.x+.5,y:desk.y+(desk.h||1)+.7},this.props(zone));}}
    if(kind==='bed'){
      const bed=assignedBed(a,this.props(zone),this.actors());
      if(bed){a.sleepBedId=bed.id;return bedFoot(bed);}
    }
    // Apartment residents only ever use their own flat's bathroom,
    // kitchen, wardrobe and sofa; a guest uses the host's flat; anyone
    // else only gets the common lobby/corridor props.
    if(isApartmentBuilding(zone)){
      const roomProps=this.props(zone);
      const flat=flatIdOverride?flatZones(zone).find(f=>f.id===flatIdOverride)
        :a.home===zone?flatForActor(a,roomProps,this.actors()):undefined;
      const scoped=flat?roomProps.filter(prop=>prop.flatId===flat.id&&prop.kind===kind)
        :roomProps.filter(prop=>!prop.flatId&&prop.kind===kind);
      const prop=scoped[0];
      if(!prop||!flat)return building(zone)?.interior.spawn||{x:12,y:14};
      if(kind==='sofa'){
        const taken=this.actors().filter(o=>o.id!==a.id&&o.zone===zone).flatMap(o=>[
          ...(o.homeActivity?.seat?[o.homeActivity.seat]:[]),
          ...(o.target&&o.targetZone===zone?[o.target]:[]),
          ...(o.seatedAt?.zone===zone?[{x:o.seatedAt.x,y:o.seatedAt.y}]:[]),
          ...(/Watching TV|Relaxing on sofa/.test(o.activity)?[{x:o.x,y:o.y}]:[]),
        ]);
        const slot=seatSlots(prop,roomProps).find(v=>!taken.some(point=>distance(point,v.point)<.9))
          ||seatSlots(prop,roomProps)[0];
        return slot?{...slot.point}:flatPropStandPoint(prop,roomProps,flat);
      }
      const point=flatPropStandPoint(prop,roomProps,flat);
      // Household members sharing a flat take distinct offsets at the
      // stove/wardrobe instead of stacking on one tile. The assignment is
      // computed once (it was re-derived for every actor in the filter).
      const assignment=['stove','wardrobe','counter'].includes(kind)
        ?flatAssignment(zone,roomProps,this.actors()):undefined;
      const index=assignment
        ?Math.max(0,this.actors().filter(o=>o.home===zone&&assignment.get(o.id)===flat.id)
          .sort((x,y)=>x.id.localeCompare(y.id)).findIndex(o=>o.id===a.id))
        :0;
      if(index>0){
        const shifted={x:point.x+(index%2?1.1:-1.1)*Math.ceil(index/2),y:point.y};
        if(isOpen(zone,shifted.x,shifted.y,roomProps)
          &&shifted.x>flat.x+.3&&shifted.x<flat.x+flat.w-.3)return shifted;
      }
      return point;
    }
    const roomProps=this.props(zone), props=roomProps.filter(p=>p.kind===kind);
    // Slot peers are only the staff who actually use this prop kind, so a
    // doctor is not pushed rows from the consultation desk by paramedics.
    const peerKind=(job:string)=>job==='Restaurant chef'?'stove':['Software developer','Office manager','Banker','Doctor','Police officer'].includes(job)?'desk':job==='Nurse'||job==='Paramedic'?'medical':['Firefighter','Mechanic','Electrician','Cleaner','Courier'].includes(job)?'workbench':job==='Mandir Pujari'?'prayer':'counter';
    const peers=kind==='bed'?this.actors().filter(n=>n.home===zone):Object.values(this.state.npcs).filter(n=>n.workplace===zone&&(!['desk','medical','workbench','counter','prayer','stove'].includes(kind)||peerKind(n.job)===kind));
    const i=Math.max(0,peers.findIndex(n=>n.id===a.id));
    // Assign each Narmada Tech worker a dedicated chair facing their laptop.
    // The previous room had five desks for six office employees.
    if(zone==='office'&&kind==='desk'&&props.length){
      const desk=props.slice().sort((left,right)=>left.id.localeCompare(right.id,undefined,{numeric:true}))[i%props.length];
      const number=/desk(\d+)$/.exec(desk.id)?.[1];
      const chair=number===undefined?undefined:roomProps.find(prop=>prop.id===`office:chair${number}`);
      if(chair)return{x:chair.x+(chair.w||1)/2,y:chair.y+(chair.h||1)/2};
    }
    const p=props[i%Math.max(1,props.length)];
    if(!p)return building(zone)?.interior.spawn||{x:12,y:14};
    // Staff sharing one counter/desk/bench/bed (two electricians at the
    // Bijli bench, safai crew at sign-in, officers at the duty desks) take
    // distinct slots along it, then a second row, instead of stacking on
    // the prop's left edge.
    const slot=Math.floor(i/props.length);
    if(kind==='counter'){
      const cols=Math.max(1,Math.floor(((p.w||1)-.4)/1.7));
      const behind={x:p.x+.7+(slot%cols)*1.7,y:p.y-.8-Math.floor(slot/cols)*.9};
      if(isOpen(zone,behind.x,behind.y,this.props(zone)))return behind;
    }
    if(kind==='prayer')return{x:p.x+(p.w||1)/2,y:p.y+(p.h||1)+.7};
    const cols=Math.max(1,Math.floor((p.w||1)/.9));
    const point={x:Math.min(p.x+(p.w||1)-.45,p.x+.45+(slot%cols)*.9),y:p.y+(p.h||1)+.7+Math.floor(slot/cols)*.9};
    return isOpen(zone,point.x,point.y,this.props(zone))?point:standAt(zone,point,this.props(zone));
  }
  private recoverNpcNeed(a:Actor):boolean {
    if(a.urgentNeed&&npcNeedSatisfied(a)){
      if(this.goals.get(a.id)?.priority==='need')this.interruptGoal(a,true);
      delete a.urgentNeed;
    }
    const kind=npcNeedKind(a);
    if(!kind)return false;
    // Hygiene never empties a dining room: a seated diner finishes the meal
    // first, then goes home for a shower. (Morning baths keep hygiene high
    // enough that this is now rare anyway.)
    if(kind==='hygiene'&&a.needs.hygiene>=8&&(this.restaurant.manages(a.id)||(a.diningUntil||0)>this.state.minutes))return false;
    // An existing meal delivery or table order already owns the food action.
    // Keep that real portion, seat and payment rather than starting another meal.
    if(kind==='food'&&(this.restaurant.hasPending(a.id)||this.state.dineInOrders?.some(order=>order.customerId===a.id&&!['completed','rejected','cancelled','leaving'].includes(order.status)))){
      delete a.urgentNeed;return false;
    }
    if(a.urgentNeed?.kind!==kind){
      this.interruptGoal(a,true);
      a.urgentNeed={kind,startedAt:this.state.minutes};
    }
    if(kind==='water'){
      const drink=foodKeys.find(key=>(SHOP_ITEMS[key]?.water||0)>0&&a.inventory[key]>0);
      // A bottle is not teleported down in zero time: the resident visibly
      // stops to drink before their routine reclaims them (the brain only
      // revisits each NPC every ~2 game-minutes, so without this break a
      // patrol resumed in the same tick it drank; 4 minutes overshot and
      // a barista missed replanning his commute after hydrating).
      if(drink){this.interruptGoal(a,true);this.eat(a,drink);a.engagedUntil=Math.max(a.engagedUntil||0,this.state.minutes+1.5);return true;}
      const zone=this.props(a.zone).some(prop=>prop.kind==='sink')?a.zone:a.home;
      this.setGoal(a,zone,standAt(zone,this.anchor(a,'sink',zone),this.props(zone)),'Drinking water','need');
    }else if(kind==='food'){
      const snack=foodKeys.find(key=>(SHOP_ITEMS[key]?.hunger||0)>0&&a.inventory[key]>0);
      if(snack){this.interruptGoal(a,true);this.eat(a,snack);a.engagedUntil=Math.max(a.engagedUntil||0,this.state.minutes+1.5);return true;}
      this.paidPackedMeal(a);a.engagedUntil=Math.max(a.engagedUntil||0,this.state.minutes+10);
    }else if(kind==='rest'){
      this.setGoal(a,a.home,this.anchor(a,'bed',a.home),'Sleeping','need');
    }else this.setGoal(a,a.home,this.anchor(a,'shower',a.home),'Showering','need');
    return true;
  }
  /**
   * Subah ka routine at home: toilet -> brush -> bath -> dress -> chai.
   * Runs on wake (staggered 6-9 by sleep schedule), only in the resident's
   * own home (house/apartment/Community Aid/gang base), with a household
   * bathroom queue so family members take turns instead of stacking.
   */
  private morningRoutineThink(a:RichActor):boolean{
    const now=this.state.minutes,day=Math.floor(now/1440),minute=mod(now,1440);
    // Shaam ko khane se pehle haath dhona, jab ghar par ho.
    if(a.zone===a.home&&minute>=1050&&minute<1200&&a.morningRoutine?.eveningWashDay!==day&&!this.activeShift(a,now,40)){
      a.morningRoutine={day:a.morningRoutine?.day??day,step:a.morningRoutine?.step??MORNING_STEPS.length,done:a.morningRoutine?.done,eveningWashDay:day};
      this.setGoal(a,a.home,this.anchor(a,'sink',a.home),EVENING_WASH.activity);
      a.needs.hygiene=clamp(a.needs.hygiene+8);
      return true;
    }
    if(!morningRoutineDue(a,now))return false;
    if(a.urgentNeed?.kind==='hygiene'){delete a.urgentNeed;this.interruptGoal(a,true);} // routine ka bath hi ilaaj hai
    else if(a.urgentNeed)return false;
    if(a.zone!==a.home)return false; // nahana sirf apne ghar; restaurant/work se kheench kar nahi
    if(this.activeShift(a)){if(/toilet|Brushing|bath|dressed|chai/i.test(a.activity)){this.interruptGoal(a,true);a.activity='Heading to work';}return false;}
    if(!a.morningRoutine||a.morningRoutine.day!==day)a.morningRoutine={day,step:0,eveningWashDay:a.morningRoutine?.eveningWashDay};
    const routine=a.morningRoutine;
    // Shift jaldi hai to chai skip, nahana nahi.
    const shift=nextShift(a,now);
    const steps=shift&&shift.start-now<45?MORNING_STEPS.filter(step=>step.id!=='chai'):MORNING_STEPS;
    const step=steps[routine.step];
    if(!step){routine.done=true;delete routine.until;if(/toilet|Brushing|bath|dressed|chai/i.test(a.activity))a.activity='Ready for the day';return false;}
    if(routine.until!==undefined){
      if(now<routine.until)return true; // step chal raha hai
      if(step.id==='chai'){if(a.cash<20){a.debt=(a.debt||0)+(20-Math.max(0,a.cash));a.cash=Math.max(a.cash,20);}this.transaction(a,-20,'Morning chai and breakfast (paid)',undefined,'grocer');}
      completeMorningStep(a,step);routine.step++;delete routine.until;
      return this.morningRoutineThink(a);
    }
    if(a.activity===step.activity){routine.until=now+step.minutes;return true;} // pahunch gaya, timer shuru
    if(step.bathroom){
      const wake=morningWakeAt(a,day);
      // The queue is only inside the household that shares this bathroom:
      // in an apartment block that is the resident's own flat, never the
      // whole building. Each flat has its own bathroom, so neighbours in
      // other flats never wait for each other.
      const props=this.props(a.home);
      const flat=isApartmentBuilding(a.home)?flatForActor(a,props,this.actors()):undefined;
      const assignment=flat?flatAssignment(a.home,props,this.actors()):undefined;
      const housemates=(this.tickNpcs||Object.values(this.state.npcs)).filter(other=>other.home===a.home
        &&(!flat||assignment!.get(other.id)===flat.id));
      let ahead=0,waiting=0;
      for(const other of housemates){
        if(other.id===a.id)continue;
        if(/Waiting for the bathroom/.test(other.activity))waiting++;
        if(other.zone!==a.home)continue;
        const inBathroom=/Using the toilet|Brushing teeth|Taking a bath|Showering/.test(other.activity);
        const routineBathroom=other.morningRoutine?.day===day&&!other.morningRoutine.done
          &&other.activity!=='Sleeping'&&!!MORNING_STEPS[other.morningRoutine.step]?.bathroom;
        if(!routineBathroom&&!inBathroom)continue;
        const otherWake=morningWakeAt(other,day);
        if(otherWake<wake||otherWake===wake&&other.id<a.id||inBathroom)ahead++;
      }
      if(ahead>=1){
        // Wait just outside their own bathroom door, at a distinct spot
        // per waiter — never on the sofa/living relax spot.
        let point:Point;
        if(flat)point=bathroomWaitPoint(flat,waiting,props);
        else{
          const door=props.find(prop=>prop.id===`${a.home}:bath-door`);
          const base=door?{x:door.x-1.2,y:door.y+1}:this.anchor(a,'toilet',a.home);
          point=standAt(a.home,{x:base.x,y:base.y+waiting*1.1},props);
        }
        this.setGoal(a,a.home,point,'Waiting for the bathroom');return true;
      }
    }
    const point=this.anchor(a,step.prop,a.home);
    this.setGoal(a,a.home,point,step.activity);
    return true;
  }
  private worshipThink(a:RichActor):boolean{
    if(a.job==='Mandir Pujari'||a.job==='Masjid Imam'||a.gang||a.urgentNeed||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes)return false;
    const place=ensureFaithPlace(a),day=Math.floor(this.state.minutes/1440),win=activePrayerWindow(this.state.minutes);
    if((a.worshipUntil||0)>this.state.minutes&&a.zone===place){a.activity=place==='mandir'?'Praying at Shri Ganesh Mandir':'Namaz at Jama Masjid';return true;}
    if(a.worshipUntil&&a.worshipUntil<=this.state.minutes)delete a.worshipUntil;
    if(this.activeShift(a,this.state.minutes,30)||npcRestWindow(a,this.state.minutes,this.npcIndex(a.id)))return false;
    if(!worshipDue(a,this.state.minutes))return false;
    const m=((this.state.minutes%1440)+1440)%1440;
    if(!win)return false; // worship only inside prayer windows
    if(m<win.start+20+(a.scheduleOffset??0))return false; // staggered arrivals
    const base=this.anchor(a,'prayer',place),slot=this.npcIndex(a.id)%12;
    const point={x:base.x-2.5+(slot%6),y:base.y+Math.floor(slot/6)*1.1};
    if(a.zone===place&&Math.hypot(a.x-point.x,a.y-point.y)<1.6){
      a.lastWorshipDay=day;a.worshipUntil=this.state.minutes+20;
      a.needs.social=clamp(a.needs.social+16);a.needs.energy=clamp(a.needs.energy+8);
      a.activity=place==='mandir'?'Praying at Shri Ganesh Mandir':'Namaz at Jama Masjid';return true;
    }
    const label=place==='mandir'?win.mandir:win.masjid;
    this.setGoal(a,place,point,`Going for ${label} · ${place==='mandir'?'Shri Ganesh Mandir':'Jama Masjid'}`);return true;
  }
  /**
   * Brain memo: an ordinary resident who is travelling to a goal or
   * settled in an activity, with no urgent need, incident, appointment
   * or duty transition, would only re-issue the same goal on the next
   * 2-minute brain tick. Skip re-thinking for up to 6 game minutes;
   * any change in activity/zone/goal, shift or rest window, needs
   * crossing a threshold, or an external interruption (crime,
   * conversation, incident, appointment) re-runs the full think
   * immediately. Responders, gang members, riders and anyone in a
   * time-critical routine are never memoised.
   */
  private thinkMemoEligible(a:RichActor):boolean{
    const now=this.state.minutes;
    if((this.state.vehicleTheftCases||[]).some(c=>c.ownerId===a.id&&c.status==='owner-reporting'))return false;
    if(a.urgentNeed||a.wanted||a.jailUntil>now||a.hospitalUntil>now||a.medicalIncidentId||a.gangResident)return false;
    if(a.needs.health<=40||a.needs.hunger<40||a.needs.energy<25||a.needs.hygiene<30||(a.needs.water??85)<35)return false;
    // Any urgent-need threshold crossed since the memo was stored (e.g.
    // water dropping under 30) must break the memo at once, not after it
    // expires: the memo cutoff above is deliberately above the need one.
    if(npcNeedKind(a))return false;
    if(a.delivery||a.deliveryReturn||a.taxiRideId||a.following||a.leisure||a.autonomy||this.patelRepairs.busy(a)||this.accidents.busy(a)||(a.engagedUntil||0)>now)return false;
    if(['Police officer','Paramedic','Firefighter','Food delivery rider','Taxi driver','Restaurant chef','Restaurant server','Barista','Doctor','Nurse'].includes(a.job))return false;
    if(a.education)return false;
    if(a.morningRoutine&&a.morningRoutine.day===Math.floor(now/1440)&&!a.morningRoutine.done)return false;
    if(a.homeActivity?.seat&&(a.homeActivity.until||0)>now)return false;
    if(this.conversationHolds.has(a.id))return false;
    // Appointments/incidents/police teams need no scan here: being
    // assigned one changes the actor's goal/activity, which breaks the
    // memo match below and forces a full think on the next brain tick.
    return true;
  }
  private think(a:RichActor){
    const now=this.state.minutes,memo=this.thinkMemo.get(a.id);
    if(memo&&now-memo.at<this.thinkMemoMinutes&&this.thinkMemoEligible(a)){
      const goal=this.goals.get(a.id);
      const sameActivity=goal?goal.activity===memo.activity&&goal.key===memo.goalKey:a.activity===memo.activity&&a.zone===memo.zone;
      if(sameActivity&&this.activeShift(a,now,40)===memo.shift&&!!npcRestWindow(a,now,this.npcIndex(a.id))===memo.rest)return;
    }
    this.thinkUncached(a);
    if(this.thinkMemoEligible(a)){
      const goal=this.goals.get(a.id);
      this.thinkMemo.set(a.id,{at:now,activity:goal?.activity||a.activity,zone:a.zone,shift:this.activeShift(a,now,40),rest:!!npcRestWindow(a,now,this.npcIndex(a.id)),goalKey:goal?.key});
    }else this.thinkMemo.delete(a.id);
  }
  private thinkUncached(a:RichActor){
    if(['water','food'].includes(npcNeedKind(a)||'')&&a.jailUntil<=this.state.minutes&&a.hospitalUntil<=this.state.minutes&&this.recoverNpcNeed(a))return;
    if(this.vehicleTheftThink(a))return;
    // True emergencies/service own the resident first: a repair in hand, a
    // night visitor/thief route, a medical call, a taxi ride, custody,
    // hospital, blackout, a police pursuit or an incident response.
    if(this.patelRepairs.busy(a))return;
    if(this.accidents.busy(a))return;
    if(this.nightEvents.think(a))return;
    if(a.medicalIncidentId)return;
    if(this.taxis.think(a))return;
    if(this.ibus.think(a))return;
    if(a.job==='iBus driver'&&this.activeShift(a)&&!a.urgentNeed)return; // the iBus service drives them
    if((a.intoxication?.blackoutUntil||0)>this.state.minutes)return;
    if(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<=25)return;
    // Base gunfight owns both sides: no bathroom queue, sleep or patrol
    // routine may steal a defender or the officer they are shooting at.
    if(this.gangCombat.inBaseDefense(a))return;
    // Table service owns diners and their waiter/chef: worship, medicine,
    // clothing and autonomy routines must not pull a seated diner off
    // their chair (the order then cancelled and they walked out). An
    // urgent need still interrupts through recoverNpcNeed below.
    if(!a.urgentNeed&&this.restaurant.manages(a.id))return;
    if(this.autonomyThink(a))return;
    if(this.state.policeTeams?.some(t=>t.officerIds.includes(a.id)))return;
    if(this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status)))return;
    if(this.state.incidents.some(i=>i.status==='gang'&&(i.actorId===a.id||i.suspectId===a.id)))return;
    // An urgent personal need overrides every ordinary routine below it:
    // the morning toilet queue (late-shift staff were stuck there thirsty),
    // Mayor-guard/election duty (guards never drank at all), medicine and
    // clothing shopping, parking retrieval and conversations. Hygiene is
    // the one exception when the morning bath at home is itself the cure;
    // morningRoutineThink deletes the urgent flag and bathes them.
    const needKind=npcNeedKind(a);
    const morningBathCures=needKind==='hygiene'&&a.zone===a.home&&morningRoutineDue(a,this.state.minutes)&&!this.activeShift(a);
    if(needKind&&!morningBathCures&&this.recoverNpcNeed(a))return;
    // On-shift cafe staff are stationed/serving via RestaurantService;
    // the generic workplace routine walked them around the dining room.
    if(a.workplace==='cafe'&&a.zone==='cafe'&&this.activeShift(a)&&!a.urgentNeed)return;
    // A non-staff visitor inside the restaurant either takes a table or
    // leaves — nobody wanders between the tables. Dates, social plans,
    // appointments and conversations keep their own claim.
    if(a.zone==='cafe'&&a.workplace!=='cafe'&&!a.urgentNeed&&!this.conversationHeld(a)
      &&!this.relationships.dateFor(a)
      &&!this.state.socialPlans?.some(v=>!['finished','cancelled'].includes(v.phase)&&(v.guestId===a.id||v.hostId===a.id))
      &&!this.state.appointments.some(v=>v.npcId===a.id&&v.buildingId==='cafe'&&['scheduled','arrived'].includes(v.status))){
      this.restaurant.serve(a);
      if(this.restaurant.manages(a.id))return;
      this.setGoal(a,building(a.home)?a.home:'town',building(a.home)?.interior.spawn??{x:a.x,y:a.y},'Leaving the restaurant');return;
    }
    const _goal=this.goals.get(a.id);if(_goal&&(_goal.activity.startsWith('Returning ')||_goal.activity==='Parking vehicle properly'))return;
    if(this.retrieveParkedVehicle(a))return;
    if(this.elections.assigned(a)&&a.needs.health>25&&!a.urgentNeed)return;
    if(!this.activeShift(a)&&this.state.minutes>=480&&this.state.minutes<1260&&a.needs.health<60&&!(a.inventory.medicine>0)&&this.state.stock.pharmacy.medicine>0&&this.shopStaff('pharmacy')){if(a.zone==='pharmacy'){this.npcMedicine(a);return;}this.setGoal(a,'pharmacy',{x:7,y:12},'Buying medicine');return;} if(!this.activeShift(a)&&this.state.minutes>=600&&this.state.minutes<1140&&this.clothingDemand(a)&&this.shopStaff('tailor')){if(a.zone==='tailor'){this.npcClothing(a);return;}this.setGoal(a,'tailor',{x:7,y:12},'Buying clothes');return;}
    // Off shift in a fleet vehicle: return it to its own town stand (not
    // Patel Motors) so the staged fleet stays spread for the next shift.
    // A worn/dry fleet vehicle falls through to the Patel Motors repair /
    // refuel routines below instead of being returned to its stand.
    if(a.job==='Taxi driver'&&a.zone==='town'&&a.vehicle&&this.state.vehicles.some(v=>v.id===a.vehicle&&v.companyId==='taxi'&&v.driver===a.id&&v.health>35&&v.fuel>10)&&!this.activeShift(a,this.state.minutes,40)){const stand=taxiStandFor(a.vehicle);this.setGoal(a,'town',building(stand)!.door,'Returning taxi to Patel Motors');return;}
    if(!npcNeedsRecovery(a)&&this.conversationHeld(a))return;
    if(this.education.think(a))return;
    if(this.morningRoutineThink(a))return;
    if(this.state.policeTeams?.some(t=>t.officerIds.includes(a.id)))return;
    if(this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status)))return;
    if(this.state.incidents.some(i=>i.status==='gang'&&(i.actorId===a.id||i.suspectId===a.id)))return;
    if(a.deliveryReturn&&a.needs.health<20){this.injure(a,0,'unfit to continue riding');return;}
    // Colleagues start with similar needs. Rotate an early hygiene break before
    // office or nightlife staff all reach the emergency threshold together.
    if((a.workplace==='office'||nightlifeVenue(a.workplace))&&!a.urgentNeed&&this.activeShift(a)&&a.needs.hygiene>=20){
      const peers=Object.values(this.state.npcs).filter(n=>n.workplace===a.workplace).sort((left,right)=>left.id.localeCompare(right.id));
      const rank=Math.max(0,peers.indexOf(a));
      const counterCovered=!nightlifeVenue(a.workplace)||!canServeDrinks(a,a.workplace,this.state.minutes)||peers.some(n=>n.id!==a.id&&canServeDrinks(n,a.workplace,this.state.minutes));
      if(a.needs.hygiene<40+rank*5&&counterCovered&&!peers.some(n=>n.urgentNeed?.kind==='hygiene')){this.interruptGoal(a,true);a.urgentNeed={kind:'hygiene',startedAt:this.state.minutes};}
    }
    if(this.recoverNpcNeed(a))return;
    // Kharab gaadi (<50%) ki repair soft darshan/namaz routine se pehle:
    // warna NPC mandir ghumke ghar laut jata tha aur repair kabhi queue nahi hoti thi.
    if(this.patelRepairs.initiate(a,{activeShift:this.activeShift(a),restWindow:!!npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))}))return;
    if(this.worshipThink(a))return;
    if(this.gangCombat.busy(a)||this.gangCombat.flee(a))return;
    if(this.state.policeTeams?.some(t=>t.officerIds.includes(a.id)))return; // pursuit goal owns this officer
    if(a.wanted>=1&&a.job!=='Police officer'){
      const cop=Object.values(this.state.npcs).find(o=>this.capableOfficer(o)&&o.zone===a.zone&&distance(o,a)<11);
      if(cop&&a.zone==='town'){const away={x:a.x+(a.x-cop.x)*2,y:a.y+(a.y-cop.y)*2};this.setGoal(a,building(a.home)?a.home:'town',building(a.home)?.interior.spawn??{x:a.x,y:a.y},'Fleeing police · hiding at home');return;}
      if(a.zone===a.home){a.activity='Hiding from police';return;}
    }
    // A reserved home session (TV/PC/book/chai) runs to its end: social,
    // nightlife and garden routines must not steal the resident off the
    // sofa every brain tick. Urgent needs (above), duty/rest
    // (homeActivityThink clears) and emergencies still interrupt. A due
    // meal also interrupts: sessions renew back-to-back, so without this
    // at-home residents (including the breakfast delivery cohort) never
    // reached meal scheduling inside the whole meal window.
    if(homeActivityActive(this.state,a)&&!a.urgentNeed&&!this.activeShift(a,this.state.minutes,40)&&!npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))){
      const minute=mod(this.state.minutes,1440);
      if((minute>=540&&minute<900||minute>=1020&&minute<1260)&&this.restaurant.schedule(a,false)){clearHomeActivity(a);return;}
      if(homeActivityThink(this.state,a,(actor,zone,point,activity)=>this.setGoal(actor,zone,point,activity),false))return;
    }
    if((a.engagedUntil||0)>this.state.minutes)return;
    if(this.restaurant.manages(a.id))return;
    if(this.socialPlanThink(a))return;
    if(venueEventThink(this.state,a,(actor,zone,point,activity)=>this.setGoal(actor,zone,point,activity),!!this.activeShift(a,this.state.minutes,40)||!!npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))))return;
    if(leaveOnDay(a,Math.floor(this.state.minutes/1440))?.kind==='sick'){this.setGoal(a,a.home,this.anchor(a,'bed',a.home),'Resting on sick leave');return;}
    if(this.patelRepairs.initiate(a,{activeShift:this.activeShift(a),restWindow:!!npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))}))return;
    if(this.npcRefuel(a))return;
    const meeting=this.state.appointments.find(v=>v.npcId===a.id&&['scheduled','arrived'].includes(v.status)&&this.state.minutes>=v.at-60&&this.state.minutes<=v.at+90);
    if(meeting&&!this.activeShift(a)){const b=building(meeting.buildingId);if(b)this.setGoal(a,b.id,{x:12,y:13},`Meeting ${this.actor(meeting.playerId)?.name||'a friend'}`);return;}
    if(a.following)return;
    if(this.relationships.dateFor(a))return;
    if(a.leisure&&this.nightlife.think(a))return;
    if(a.leisureReturnUntil&&a.leisureReturnUntil>this.state.minutes&&!this.activeShift(a,this.state.minutes,40)){
      if(a.zone!==a.home){this.setGoal(a,building(a.home)?a.home:'town',building(a.home)?.interior.spawn??{x:a.x,y:a.y},'Walking home after drinks');return;}
      delete a.leisureReturnUntil;
    }
    if(festivalThink(this.state,a,(actor,zone,point,activity)=>this.setGoal(actor,zone,point,activity),this.activeShift(a,this.state.minutes,40)))return;
    // Weekend Rajwada Garden hangouts claim off-shift residents before
    // home/nightlife routines; weekdays this returns false untouched.
    if((isWeekendGardenTime(this.state.minutes-(a.scheduleOffset??0))||a.weekendGarden&&!a.weekendGarden.done)&&weekendGardenResidentThink(this.state,a,(actor,zone,point,activity)=>this.setGoal(actor,zone,point,activity),(actor,amount,reason,incomeKind,businessId)=>this.transaction(actor,amount,reason,incomeKind,businessId),this.activeShift(a,this.state.minutes,40),npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))||npcRestWindow(a,this.state.minutes+45,this.npcIndex(a.id)),nextShift(a,this.state.minutes,this.npcIndex(a.id))?.start))return;
    // Meal-delivery cohort members order before claiming a new home
    // session: TV/chai sessions claimed first every morning, so most of
    // the breakfast cohort never ordered at all. Cohort-only mode never
    // starts table service, so dine-in priority is unchanged. (The
    // home-session claim itself stays after the full meal schedule
    // below, per the food fix.)
    const restWindow=npcRestWindow(a,this.state.minutes,this.npcIndex(a.id));
    if(this.restaurant.schedule(a,restWindow,true))return;
    const m=mod(this.state.minutes,1440);
    if(this.relationships.dateFor(a))return;
    if(!a.leisureReturnUntil&&this.nightlife.think(a))return;
    const officeDuty=a.workplace==='office'&&this.activeShift(a);
    const packedMealDuty=officeDuty||!!nightlifeVenue(a.workplace)&&this.activeShift(a);
    // Meals before home sessions: a fresh TV/chai session starting here
    // would otherwise renew through the entire meal window.
    if(this.restaurant.schedule(a,restWindow))return;
    if(homeActivityThink(this.state,a,(actor,zone,point,activity)=>this.setGoal(actor,zone,point,activity),this.activeShift(a,this.state.minutes,40)))return;
    if(packedMealDuty){
      const colleagues=Object.values(this.state.npcs).filter(n=>n.workplace===a.workplace).sort((left,right)=>left.id.localeCompare(right.id));
      const duty=shiftAt(a,this.state.minutes)!;
      const lunchStart=duty.start+180+Math.max(0,colleagues.indexOf(a))*20;
      const slot=duty.day*3+(officeDuty?1:2);
      if(a.mealSlot!==slot&&this.state.minutes>=lunchStart&&this.state.minutes<lunchStart+15){
        this.interruptGoal(a);const snack=foodKeys.find(k=>(SHOP_ITEMS[k]?.hunger||0)>20&&a.inventory[k]>0);
        if(snack||a.inventory.groceries>0)this.eat(a,snack||'groceries');
        else if(npcPurchaseFunds(this.state,a)>=25){this.transaction(a,-25,'Packed workplace lunch');a.needs.hunger=clamp(a.needs.hunger+45);}
        a.mealSlot=slot;a.diningUntil=lunchStart+15;
      }
      if(a.mealSlot===slot&&(a.diningUntil||0)>this.state.minutes){a.activity='Eating a packed lunch';return;}
    }
    if(a.needs.hunger<35){
      const snack=foodKeys.find(k=>a.inventory[k]>0);if(snack){this.interruptGoal(a);this.eat(a,snack);return;}
      if(this.activeShift(a)&&a.inventory.groceries>0){this.interruptGoal(a);this.eat(a,'groceries');return;}
      const destination=this.actors().some(n=>n.workplace==='cafe'&&n.zone==='cafe'&&this.activeShift(n))&&this.state.stock.cafe.thali>0?'cafe':undefined;
      if(destination&&this.restaurant.canAffordMeal(a)){this.setGoal(a,destination,{x:10,y:9},'Buying food and eating');return;}
      this.paidPackedMeal(a);return;
    }
    if(a.needs.energy<15||a.activity.toLowerCase().includes('sleep')&&a.needs.energy<85&&!this.activeShift(a,this.state.minutes,40)||restWindow&&!this.activeShift(a,this.state.minutes,40)){this.setGoal(a,a.home,this.anchor(a,'bed',a.home),'Sleeping');return;}
    if(a.needs.hygiene<20&&!(a.needs.hygiene>=8&&(this.restaurant.manages(a.id)||(a.diningUntil||0)>this.state.minutes))){this.setGoal(a,a.home,this.anchor(a,'shower',a.home),'Showering');return;}
    if(this.gangs.think(a))return;
    if((a.inventory.groceries||0)<2&&a.zone==='grocer'&&this.activeShift(this.state.npcs.amit)){this.npcGroceries(a);return;}
    if(this.activeShift(a,this.state.minutes,40)){
      if(this.policePatrols.patrol(a))return;
      if(this.npcHomeWorkDay(a)){
        this.setGoal(a,a.home,this.anchor(a,'desk',a.home),'Coding at home laptop');return;
      }
      const coversDj=a.id==='club_server'&&!this.actors().some(n=>n.workplace==='nightclub'&&n.job==='DJ'&&this.activeShift(n)&&!npcNeedsRecovery(n)&&n.needs.health>=30&&alcoholLevel(n)<20);
      if(a.job==='DJ'||coversDj){this.setGoal(a,a.workplace,this.anchor(a,'dj',a.workplace),coversDj?'Covering the nightclub DJ booth':'Mixing music at the nightclub DJ booth');return;}
      if(a.job==='Masjid Imam'){const win=activePrayerWindow(this.state.minutes);this.setGoal(a,'masjid',this.anchor(a,'prayer','masjid'),win?`Leading ${win.masjid} at Jama Masjid`:'Tending Jama Masjid');return;}
      if(a.job==='Mandir Pujari'){const m=((this.state.minutes%1440)+1440)%1440;const win=activePrayerWindow(this.state.minutes);this.setGoal(a,'mandir',this.anchor(a,'prayer','mandir'),win?`Conducting ${win.mandir} at Shri Ganesh Mandir`:'Tending Shri Ganesh Mandir');return;}
      const kind=a.job==='Restaurant chef'?'stove':['Software developer','Office manager','Banker','Doctor','Police officer'].includes(a.job)?'desk':a.job==='Nurse'||a.job==='Paramedic'?'medical':['Firefighter','Mechanic','Electrician','Cleaner','Courier'].includes(a.job)?'workbench':'counter';
      const activity=a.job==='Restaurant chef'?'Cooking restaurant meals':a.job==='Restaurant server'?'Serving restaurant meals':a.job==='Software developer'?'Coding at laptop':a.job==='Office manager'?'Reviewing project tasks':a.job==='Barista'?'Preparing coffee orders':a.job.includes('vendor')?'Preparing and serving food':a.job==='Doctor'?'Consulting patients':a.job==='Nurse'?'Checking treatment beds':a.job==='Paramedic'?'Inspecting ambulance equipment':a.job==='Firefighter'?'Checking fire equipment':a.job==='Mechanic'?'Repairing a vehicle':a.job==='Tailor'?'Sewing customer orders':a.job==='Cleaner'?'Cleaning and sorting waste':a.job==='Courier'?'Sorting delivery parcels':a.job==='Electrician'?'Repairing electrical equipment':a.job==='Taxi driver'?'Waiting for taxi fares at Patel Motors':a.job==='Petrol pump attendant'?'Filling petrol for customers':a.job==='Grocer'||a.job==='Shop assistant'?'Serving grocery customers':a.job==='Pharmacist'?'Dispensing medicine':a.job==='Arms dealer'||a.job==='Arms shop assistant'?'Serving arms shop customers':a.job==='Vehicle salesperson'?'Showing cars and bikes to customers':a.job==='Bartender'?'Serving drinks at the bar':a.job.includes('server')?'Serving customers':'Serving customers';
      // The pump is open-air and its kiosk interior cannot be entered, so
      // the attendant works the forecourt lanes in town, not hidden inside.
      if(a.job==='Petrol pump attendant'){this.setGoal(a,'town',{x:PETROL_FORECOURT_BAYS[1].x-1.5,y:PETROL_FORECOURT_BAYS[1].y-1.4},activity);return;}
      this.setGoal(a,a.workplace,this.anchor(a,kind,a.workplace),activity);return;
    }
    if(this.nightlife.think(a))return;
    const residentIndex=this.npcIndex(a.id,true),phase=mod(this.state.minutes+residentIndex*23,180);
    if(m>=420&&m<1260&&phase<110){
      const stopIndex=mod(residentIndex+Math.floor((this.state.minutes+residentIndex*23)/180),3);
      if(stopIndex===0){
        // Rajwada rest: reserve one unique bench/sofa cushion (overflow
        // strolls to a unique garden point, then relaxes at home) —
        // never the old three hardcoded town tiles everyone stacked on.
        const spot=reserveGardenRestSpot(this.state,a);
        if(spot){settleGardenRest(this.state,a,spot);this.setGoal(a,spot.zone,spot.point,spot.activity);return;}
      }else{
        releaseGardenRestSeat(a);
        const slot=residentIndex%16,offset={x:(slot%4)*1.2-1.8,y:Math.floor(slot/4)*1.2};
        const stop=stopIndex===1
          ?{...building('sarafa')!.door,activity:'Meeting neighbours at the market'}
          :{x:14.5+offset.x,y:49.6+offset.y,activity:'Reading the community notice board'};
        this.setGoal(a,'town',stop,stop.activity);return;
      }
    }else releaseGardenRestSeat(a);
    this.setGoal(a,a.home,restWindow?this.anchor(a,'bed',a.home):this.anchor(a,'sofa',a.home),restWindow?'Sleeping':'Relaxing on sofa');
  }
  private npcVehicle(a:Actor){
    // Assigned work vehicles count for refuelling too: the cafe delivery
    // scooter and the ambulances were excluded, so nobody ever refuelled
    // them. The scooter fleet ran dry after a few weeks, and once all
    // three ambulances hit 0% fuel every injured resident (riders
    // included) stayed 'awaiting ambulance' for good, killing delivery.
    const serviceKind=a.job==='Paramedic'?'ambulance':a.job==='Firefighter'?'fireengine':undefined;
    const own=this.state.vehicles.filter(v=>v.zone==='town'&&((v.ownerId===a.id&&!v.companyId)||v.assignedTo===a.id&&(['police','ambulance','fireengine'].includes(v.kind)||v.companyId==='cafe')||serviceKind&&v.kind===serviceKind&&!v.driver&&v.fuel<=32&&(!v.assignedTo||v.assignedTo===a.id)&&!this.state.incidents.some(i=>i.vehicleId===v.id&&!['treated','resolved','extinguished'].includes(i.status)))).sort((x,y)=>x.fuel-y.fuel)[0];const cab=a.job==='Taxi driver'&&(a.vehicle||this.activeShift(a,this.state.minutes,40))?this.state.vehicles.filter(v=>v.zone==='town'&&v.companyId==='taxi'&&(!v.driver||v.driver===a.id)).sort((x,y)=>(y.driver===a.id?1:0)-(x.driver===a.id?1:0)||distance(a,x)-distance(a,y))[0]:undefined;return cab||own;}
  /** A worn city cab is driven to Patel Motors for repair, never left behind. */
  private npcTaxiRepair(a:RichActor):boolean{
    if(a.job!=='Taxi driver')return false;
    const v=this.state.vehicles.filter(v=>v.zone==='town'&&v.companyId==='taxi'&&needsRepair(v)&&(!v.driver||v.driver===a.id)).sort((x,y)=>(y.driver===a.id?1:0)-(x.driver===a.id?1:0)||distance(a,x)-distance(a,y))[0];if(!v)return false;
    return this.patelRepairs.initiate(a,{activeShift:this.activeShift(a),restWindow:!!npcRestWindow(a,this.state.minutes,this.npcIndex(a.id))});
  }
  private npcRefuelAtPump(a:Actor){const v=this.npcVehicle(a);if(v&&needsRefuel(v))refuelAtPump(this.state,a,v);}
  /** Low-fuel NPCs (and police) drive to Indore Petrol Pump before fuel falls below 30%. */
  private npcRefuel(a:RichActor):boolean{
    const v=this.npcVehicle(a);if(!v||!needsRefuel(v)||v.driver&&v.driver!==a.id)return false;
    if(this.activeShift(a)&&v.fuel>10&&a.job!=='Police officer'&&a.job!=='Taxi driver'&&a.job!=='Food delivery rider'&&a.job!=='Paramedic'&&a.job!=='Firefighter')return false;
    // Never abandon a patient mid-call for a fuel stop; a dry tank
    // mid-call still gets the mechanic callout below.
    if(v.fuel>0&&this.state.incidents.some(i=>i.responderId===a.id&&!['treated','resolved','extinguished'].includes(i.status)))return false;
    if(a.cash+a.bank<20)return false;
    if(v.fuel<=0){if(a.zone!=='town')return false;callMechanicForFuel(this.state,a,v);return true;} // mechanic only for a driver stranded in town; at home/work they walk or take a taxi
    if(a.zone==='petrol'){this.npcRefuelAtPump(a);return true;}
    // Forecourt refuelling: drivers pull into a canopy lane on the pump's
    // own plot and refuel beside the vehicle.
    if(a.zone==='town'&&a.activity.includes('Refuelling')&&distance(a,v)<4){this.npcRefuelAtPump(a);if(!needsRefuel(v))return true;}
    const bay=PETROL_FORECOURT_BAYS[[...a.id].reduce((n,c)=>n+c.charCodeAt(0),0)%PETROL_FORECOURT_BAYS.length];
    this.setGoal(a,'town',{...bay},'Refuelling vehicle at petrol pump');return true;
  }
  private npcMeal(a:Actor){this.restaurant.serve(a);}
  private shopStaff(zone:string){return Object.values(this.state.npcs).find(n=>n.workplace===zone&&n.zone===zone&&this.activeShift(n));} private npcMedicine(a:Actor){if(a.zone!=='pharmacy')return false;const stock=this.state.stock.pharmacy,price=SHOP_ITEMS.medicine.price;if(!stock||stock.medicine<=0||!this.shopStaff('pharmacy'))return false;const count=Math.min(2,stock.medicine,Math.floor((a.cash+a.bank)/price));if(count<1)return false;stock.medicine-=count;this.transaction(a,-count*price,'Pharmacy medicine',undefined,'pharmacy');a.inventory.medicine=(a.inventory.medicine||0)+count;if(a.needs.health<70&&a.inventory.medicine>0){a.inventory.medicine--;a.needs.health=clamp(a.needs.health+25);}a.activity='Buying medicine';return true;} private clothingDemand(a:Actor){const owned=ownedOutfits(a),uniform=uniformForRole(a.role);if(uniform&&!owned.some(o=>o.id===uniform.id))return a.cash+a.bank>=uniform.price+200?uniform:undefined;const day=Math.floor(this.state.minutes/1440),hash=[...a.id].reduce((sum,c)=>sum+c.charCodeAt(0),0);if((hash+day)%7!==0)return undefined;const casual=OUTFITS.filter(o=>!o.role&&!o.gang&&!o.reserved),outfit=casual[(hash+day)%casual.length];return outfit&&!owned.some(o=>o.id===outfit.id)&&a.cash+a.bank>=outfit.price+200?outfit:undefined;} private npcClothing(a:Actor){if(a.zone!=='tailor'||!this.shopStaff('tailor'))return false;const outfit=this.clothingDemand(a);if(!outfit)return false;a.inventory[clothingKey(outfit.id)]=1;this.transaction(a,-outfit.price,'Clothing: '+outfit.name,undefined,'tailor');a.outfitId=outfit.id;a.activity='Buying clothes';return true;} private npcGroceries(a:Actor){
    const stock=this.state.stock.grocer;if(a.zone!=='grocer'||stock.groceries<=0)return;const count=Math.min(1,stock.groceries,Math.floor(npcPurchaseFunds(this.state,a)/110));if(count<1){a.inventory.groceries=(a.inventory.groceries||0)+4;a.debt=(a.debt||0)+110;}else{stock.groceries-=count;this.transaction(a,-count*110,'Household grocery shopping');a.inventory.groceries=(a.inventory.groceries||0)+count*4;}a.activity='Bought groceries for home';
  }
  /** Khana kabhi muft nahi: ₹25 paid packed meal, cash kam ho to debt. */
  private paidPackedMeal(a:Actor){if(a.cash<25){a.debt=(a.debt||0)+(25-Math.max(0,a.cash));a.cash=Math.max(a.cash,25);}this.transaction(a,-25,'Packed meal (paid)');a.needs.hunger=clamp(a.needs.hunger+45);a.activity='Eating a packed meal';}
  private eat(a:Actor,item?:string):string{
    const key=item||foodKeys.find(k=>a.inventory[k]>0)||(a.inventory.groceries>0?'groceries':'');
    if(!key||!Number.isFinite(a.inventory[key])||a.inventory[key]<1)return 'No food in your inventory. Visit a food shop, or use community aid.';
    if(key!=='groceries'&&!foodKeys.includes(key))return 'That item is not food. Choose a meal from Inventory.';
    const product=SHOP_ITEMS[key],water=product?.water||0;
    if(key==='groceries'&&this.state.npcs[a.id]){if(a.cash<25){a.debt=(a.debt||0)+(25-Math.max(0,a.cash));a.cash=Math.max(a.cash,25);}this.transaction(a,-25,'Groceries meal (paid)',undefined,'grocer');}
    a.inventory[key]--;a.needs.hunger=clamp(a.needs.hunger+(key==='groceries'?60:product?.hunger??25));a.needs.water=clamp((a.needs.water??85)+water);a.needs.energy=clamp(a.needs.energy+(key==='coffee'||key==='chai'?10:water&&product?.hunger===0?0:3));if(key==='groceries'&&a.householdId&&this.state.households?.[a.householdId]?.married){const h=this.state.households[a.householdId];h.mealBuffUntil=this.state.minutes+360;a.needs.social=clamp(a.needs.social+5);const spouse=this.actor(a.marriedTo||'');if(spouse&&spouse.zone===a.zone)spouse.needs.social=clamp(spouse.needs.social+5);}
    a.activity=key==='groceries'?'Eating a home-cooked meal':(water?'Drinking ':'Eating ')+(product?.name||key);return water?'Drink finished. Water restored.':'Meal eaten. Hunger restored.';
  }
  private economy(){
    const day=Math.floor(this.state.minutes/1440);
    // Job changes move residents in/out of Community Aid Bhavan and clear
    // aid enrolment when an official job starts. Their freelance laptop
    // moves with them so an aid resident freelances at their own desk,
    // not the aid office job-help desk.
    // Aid housing / freelance desks only change on job or home changes;
    // reconciling every 15-minute economy tick scanned every resident
    // and every home. Hourly is ample (aid application and midnight
    // credit reconcile immediately at their own call sites).
    if(this.state.minutes-this.lastEnsureAt>=60){this.lastEnsureAt=this.state.minutes;ensureAidHousing(this.state);ensureFreelanceDesks(this.state);pruneStateArrays(this.state);}
    payMayorDailySalary(this.state);
    tickPensionEconomy(this.state,day);
    settleBusinessRevenue(this.state,day);
    // Business profit tax: private till me ₹20,000 se upar jo munafa pada
    // hai uska aadha roz Community Aid me. Yehi paisa police/hospital/fire
    // ki salary deta hai — department ki kamai hawa se nahi aati, sheher
    // ke business ke asal munafe se aati hai. Till me ₹20,000 hamesha
    // bacha rehta hai taaki restock/wages atke nahi.
    if((this.state as any).lastProfitSweepDay!==day){(this.state as any).lastProfitSweepDay=day;
      const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());
      // Fund healthy hai (debt 0, balance 2 din ke department kharche se
      // upar) to business ka munafa unke paas hi rehta hai.
      if((aid.debt||0)===0&&(aid.balance||0)>150000){/* no sweep */}
      else for(const [_biz,_stock] of Object.entries(this.state.stock||{})){
        if(isPublicWorkplace(_biz)||_biz.startsWith('gang_')||_biz==='bank')continue;
        const excess=Math.floor(((_stock as any).cash||0)-20000);if(excess<=0)continue;
        const sweep=Math.floor(excess/2);if(sweep<=0)continue;
        (_stock as any).cash-=sweep;aid.balance=(aid.balance??0)+sweep;recordAidIncome(aid,day,sweep);
        (aid.ledger??=[]).push({day,source:_biz,destination:'community-aid',amount:sweep,reason:'Business profit tax (Community Aid)'});
      }}
    {const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());for(const _k of Object.keys(this.state.businessRevenue||{})){const [_d,_biz]=_k.split(':');if(Number(_d)<day){const _rev=this.state.businessRevenue[_k];
      // No till-cash cap: wages drain most tills to zero before settlement,
      // so capping tax at till cash meant businesses paid almost no tax.
      // The full revenue tax is payable; the till (or landlord) carries it.
      if(isPublicWorkplace(_biz)){// Department ki kamai poori fund me, tax nahi lagta apne hi paiso par.
        aid.balance=(aid.balance??0)+_rev;recordAidIncome(aid,Number(_d),_rev);(aid.ledger??=[]).push({day:Number(_d),source:_biz,destination:'community-aid',amount:Math.round(_rev),reason:`Department revenue (Community Aid) — ${departmentLabel(_biz)}`});
        const _stock=this.state.stock?.[_biz];if(_stock)_stock.cash=(_stock.cash||0)-_rev;
        delete this.state.businessRevenue[_k];continue;}
      // Phase 2 venues pay the sitting party's rate (BJP 25% / Congress
      // 38%) into Municipal Treasury / Community Aid; settle debits till.
      const _tax=isPhase2Taxable(_biz)
        ? settlePhase2BusinessTax(this.state,aid,ensureElection(this.state).mayorParty,_biz,_rev,Number(_d))
        : payBusinessTax(aid,Number(_d),_biz,_rev);
      if(_biz.startsWith('rental_')){const _landlord=this.state.npcs[_biz.slice(7)];if(_landlord)_landlord.bank-=_tax;}
      else if(!isPhase2Taxable(_biz)){const _stock=this.state.stock?.[_biz];if(_stock)_stock.cash=(_stock.cash||0)-_tax;}
      delete this.state.businessRevenue[_k];
      if(_biz==='cafe'){const _payout=restaurantOwnerPayout(this.state,Number(_d),_rev,_tax);const _ownerId=this.state.businesses?.cafe?.ownerId;if(_payout>0&&_ownerId&&this.state.players[_ownerId]?.online)this.say(_ownerId,`Aangan restaurant payout: ₹${_payout.toLocaleString('en-IN')} profit share bank me aa gaya.`);}}}}
    for(const a of this.actors()){
      if(this.state.players[a.id]&&!a.online)continue;
      // Z+ guard salary roz Community Aid se, coarse step par bhi miss
      // nahi hogi (activeShift gate par pehle salary milti hi nahi thi).
      if(this.state.npcs[a.id]&&a.job==='Z+ Security Guard'&&a.lastPaidDay!==day){
        a.lastPaidDay=day;const paid=1600;const aid=this.state.communityAid??=createCommunityAid();
        ensureAidFunds(aid,day,paid);aid.balance=(aid.balance??0)-paid;recordAidSpend(aid,day,paid);
        (aid.ledger??=[]).push({day,source:'community-aid',destination:a.id,amount:paid,reason:'Department salary (Community Aid) — Mayor House (Z+ Security)'});
        const tax=retainSalaryTax(aid,day,a,paid);
        const pf=deductPF(this.state,a,paid);a.cash+=paid-tax-pf;a.earnedIncome=(a.earnedIncome||0)+paid;
        this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:paid-tax-pf,reason:`Z+ security guard daily salary (Community Aid) (gross ₹${paid} · salary tax ₹${tax} to Community Aid · PF 2% ₹${pf} · net ₹${paid-tax-pf})`,incomeKind:'work'});
      }
      // Har NPC ka mobile recharge har 28 din: ₹149 sarkari telecom se
      // hote hue poora Community Aid fund me jaata hai. Pehla recharge
      // index se stagger hai taaki poora sheher ek din na kate.
      if(this.state.npcs[a.id]&&(a.age??25)>=15){
        const until=(a as any).rechargeUntilDay as number|undefined;
        if(until===undefined)(a as any).rechargeUntilDay=day+(this.npcIndex(a.id)%28);
        else if(day>=until){
          if(a.cash<149){a.debt=(a.debt||0)+(149-Math.max(0,a.cash));a.cash=Math.max(a.cash,149);}
          this.transaction(a,-149,'Mobile recharge (28 days)',undefined,'telecom');
          (a as any).rechargeUntilDay=day+28;
        }
      }
      if(this.state.npcs[a.id]&&!a.gangResident&&this.npcOnDuty(a)){
        a.taskProgress=(a.taskProgress||0)+15;if(a.taskProgress>=60){a.inventory.completedOrders=(a.inventory.completedOrders||0)+1;a.taskProgress=0;const stock=this.state.stock[a.workplace];if(stock&&['Barista','Night food vendor','Jeweller'].includes(a.job)&&stock.ingredients>0){stock.ingredients--;stock[a.job==='Barista'?'coffee':a.job==='Jeweller'?'poha':'thali']++;}}
      }
      settleRent(this.state,a,this.employmentHooks());
      const issuedElectricity =
        settleElectricityBill(this.state, a);
      if (issuedElectricity) this.news('Electricity bill',
        'Your monthly electricity bill (bijli) '
        + 'is ready in Bills. Pay within 7 days.');
      const bijli = enforceElectricity(this.state, a);
      if (bijli.lateFees > 0) this.say(a.id,
        `Bijli bill late ho gaya — ₹${bijli.lateFees} late fee lag gayi. Bills app me jald bharo, warna power cut ho jayega.`);
      if (bijli.powerCut) { this.say(a.id,
        'Bijli kat gayi! Overdue electricity bill ki wajah se ghar ki power cut hai. Bills app me bill bharo, power wapas aa jayegi.');
        this.news('Power cut', a.name + ' ke ghar ki bijli overdue bill par kat gayi.'); }
      if(a.debtDay!==day){const chargeInterest=a.debtDay!==undefined&&a.debtDay<day;a.debtDay=day;if(chargeInterest&&(a.debt||0)>0)a.debt=Math.round(a.debt!*1.012);}
      // Daily ₹400 is credited exactly at midnight in aidMidnightCredit,
      // never here, so speed/restart cannot double-pay a day.

    }
    // Nearby-resident social warmth, grouped by zone instead of an
    // all-pairs scan of the whole town on every economy tick.
    const byZone=new Map<string,Actor[]>();
    for(const n of Object.values(this.state.npcs)){const list=byZone.get(n.zone);if(list)list.push(n);else byZone.set(n.zone,[n]);}
    // Cap new acquaintance records: dense zones (college, apartments)
    // otherwise create a permanent relationship for every nearby pair
    // every economy tick - thousands of records and ~1 MB of save in a
    // day. Existing bonds always deepen; new ones form at most twice
    // per resident per tick and only below 12 known people.
    const newBonds=new Map<string,number>();
    for(const list of byZone.values())for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],other=list[j];if(distance(a,other)>4)continue;
      a.needs.social=clamp(a.needs.social+2);other.needs.social=clamp(other.needs.social+2);
      const known=!!a.relationships[other.id]||!!other.relationships[a.id];
      if(!known&&((newBonds.get(a.id)||0)>=2||(newBonds.get(other.id)||0)>=2
        ||Object.keys(a.relationships).length>=12||Object.keys(other.relationships).length>=12))continue;
      if(!known){newBonds.set(a.id,(newBonds.get(a.id)||0)+1);newBonds.set(other.id,(newBonds.get(other.id)||0)+1);}
      const r=this.relation(a,other.id),s=this.relation(other,a.id);r.trust=clamp(r.trust+.3);s.trust=clamp(s.trust+.3);if(['married','dating','family','siblings'].includes(r.status)){r.affection=clamp(r.affection+.15);s.affection=clamp(s.affection+.15);}
    }
    if(this.state.lastEventDay<day){
      this.state.lastEventDay=day;for(const [id,stock] of Object.entries(this.state.stock))restockShop(id,stock,Object.keys(this.state.npcs).length);
      this.news('Morning supply deliveries arrive','Food, medicine and shop supplies have been replenished through the town delivery network.');
      const courier=this.state.npcs.deepak;if(courier&&courier.needs.health>20)this.setGoal(courier,'grocer',{x:16,y:11},'Delivering fresh shop supplies');
      if(this.state.eventsEnabled&&day%3===0)this.proposeEvent({kind:day%2?'fire':'injury',buildingId:day%2?'utility':'garage',targetId:'rohan'});
    }
    vehicleEconomyTick(this.state);
    this.state.messages=this.state.messages.slice(-600);
  }
  private appointments(){
    for(const m of this.state.appointments){
      if(!['scheduled','arrived'].includes(m.status))continue;const npc=this.state.npcs[m.npcId],player=this.state.players[m.playerId];
      if(player&&!player.online&&this.state.minutes>=m.at-60){m.status='cancelled';m.reason='Player unavailable; please reschedule.';this.state.messages.push({id:uid('msg'),from:m.npcId,to:player.id,text:'You seem unavailable. Let’s reschedule our meeting.',at:this.state.minutes,channel:'phone'});continue;}
      if(!npc||!player||npc.hospitalUntil||npc.jailUntil){m.status='cancelled';m.reason='A genuine emergency prevented attendance.';if(player)this.say(player.id,'Your meeting was cancelled due to an emergency.');continue;}
      if(npc.zone===m.buildingId&&this.state.minutes>=m.at-10){if(m.status!=='arrived'){m.status='arrived';this.say(player.id,`${npc.name} has arrived at ${building(m.buildingId)?.name}.`);}if(player.zone===m.buildingId&&distance(player,npc)<5&&this.state.minutes>=m.at){m.status='completed';const r=this.relation(npc,player.id);r.trust=clamp(r.trust+5);r.affection=clamp(r.affection+5);this.remember(npc,player.id,`We met at ${building(m.buildingId)?.name} as promised.`);npc.needs.social=clamp(npc.needs.social+25);player.needs.social=clamp(player.needs.social+25);this.say(player.id,'Meeting kept! Talk, order food or spend time together.');}}
      if(this.state.minutes>m.at+90){m.status='cancelled';m.reason='Meeting window expired.';this.relation(npc,player.id).trust=clamp(this.relation(npc,player.id).trust-5);this.remember(npc,player.id,'They missed our arranged meeting.');this.say(player.id,`${npc.name} left after waiting for your meeting.`);}
    }
  }
  private schedule(p:Actor,npc:Actor,bid:string,at:number):string{
    const b=building(bid);if(!b)return 'Choose a real meeting place from the map.';
    if(!p.contacts.includes(npc.id)&&(p.zone!==npc.zone||distance(p,npc)>5))return 'Meet them in person or exchange phone numbers before arranging a meeting.';
    if(!Number.isFinite(at)||at<this.state.minutes+10||at>this.state.minutes+7*1440)return 'Choose a time at least 10 game minutes ahead, within the coming week.';
    if(npc.hospitalUntil||npc.jailUntil)return `${npc.name} cannot meet while receiving treatment or in custody.`;
    if(this.relation(npc,p.id).trust<25)return `${npc.name} does not trust you enough to agree to a meeting.`;
    if(this.activeShift(npc,at))return `${npc.name} is working then. Choose a time outside their shift.`;
    if(this.state.appointments.some(m=>m.npcId===npc.id&&['scheduled','arrived'].includes(m.status)&&Math.abs(m.at-at)<120))return `${npc.name} already has a commitment around that time.`;
    const leavingWork=this.activeShift(npc,at-1),origin=leavingWork?building(npc.workplace)?.door:npc.zone==='town'?npc:building(npc.zone)?.door;
    const travel=leavingWork&&npc.workplace===bid?0:distance(origin||b.door,b.door)/2.65+8;
    if(at-this.state.minutes<travel)return `${npc.name} needs more travel time. Choose a later meeting.`;
    if(travel>0&&this.activeShift(npc,at-travel))return `${npc.name} cannot leave work early enough to reach that meeting. Choose a later time.`;
    this.state.appointments.push({id:uid('meet'),npcId:npc.id,playerId:p.id,buildingId:bid,at,status:'scheduled'});this.remember(npc,p.id,`Agreed to meet at ${b.name}, game minute ${Math.round(at)}.`);return `Yes, let's meet at ${b.name} at ${String(Math.floor(mod(at,1440)/60)).padStart(2,'0')}:${String(Math.floor(mod(at,60))).padStart(2,'0')}. I've saved it.`;
  }
  /** Confirm only durable state changes, rather than interpreting human-readable notices. */
  commandResult(playerId:string,c:AcknowledgedCommand,requestId:string):CommandResult {
    const orders = c.type === 'foodOrder' ? new Set(this.state.foodOrders?.filter(order=>order.customerId===playerId).map(order=>order.id)) : undefined;
    const email = c.type === 'workEmailReply' ? this.state.workEmails?.find(entry=>entry.playerId===playerId&&entry.id===c.emailId) : undefined;
    const replies = email?.replies?.filter(reply=>reply.from==='player').length || 0;
    const socialBefore=JSON.stringify([this.state.invitations,this.state.dates,this.state.households,this.state.jointAccounts,this.state.players[playerId]?.relationships,this.state.npcs[String(c.npcId)]?.relationships]);
    const oldReceipt=this.state.socialCommandReceipts?.find(r=>r.actorId===playerId&&r.requestId===requestId);
    const text = oldReceipt?.text??this.command(playerId,{...c,requestId});
    const socialChanged=socialBefore!==JSON.stringify([this.state.invitations,this.state.dates,this.state.households,this.state.jointAccounts,this.state.players[playerId]?.relationships,this.state.npcs[String(c.npcId)]?.relationships]);
    const invitation=c.type==='invitationRespond'?this.state.invitations?.find(i=>i.id===c.invitationId&&i.toId===playerId):undefined;
    const proposed=this.state.invitations?.at(-1);
    const socialOk=c.type==='invitationRespond'?!!invitation&&invitation.status===(c.accept===true?'accepted':'declined'):c.type==='relationship'&&['flirt','breakup','talk','greet'].includes(String(c.action))?socialChanged:c.type==='relationship'||c.type==='financialSharing'&&c.action!=='end'?socialChanged&&!!proposed&&['accepted','pending'].includes(proposed.status):socialChanged;
    const ok = c.type==='emergencyCall'? !!this.state.emergencyCalls?.some(call=>call.callerId===playerId&&call.service===c.service&&call.status!=='resolved') : c.type === 'foodOrder'
      ? !!this.state.foodOrders?.some(order=>order.customerId===playerId&&!orders!.has(order.id))
      : c.type==='workEmailReply'?!!email && (email.replies?.filter(reply=>reply.from==='player').length || 0)>replies
      : oldReceipt?oldReceipt.ok??true:socialOk;
    if(c.type==='relationship'&&requestId&&!oldReceipt)(this.state.socialCommandReceipts||=[]).push({actorId:playerId,requestId,text:text||''});
    const receipt=this.state.socialCommandReceipts?.find(r=>r.actorId===playerId&&r.requestId===requestId);if(receipt)receipt.ok=ok;
    return {type:'commandResult',requestId,ok,...(text?{text}:{})};
  }
  command(playerId:string,c:Command):string|undefined{
    const p=this.state.players[playerId] as RichActor;if(!p||!p.online)return 'Join the town first.';
    const str=(key:string)=>typeof c[key]==='string'?String(c[key]).slice(0,500):'';
    const num=(key:string,fallback=0)=>typeof c[key]==='number'&&Number.isFinite(c[key])?Number(c[key]):fallback;
    const npcId=str('npcId')||str('targetId'),target=this.actor(npcId);
    if(c.type==='emergencyCall')return this.emergencyCall(p,c);
    if(p.medicalIncidentId&&!['time','contact','playerMessage','workEmailReply','payBill'].includes(c.type))return 'The medic is taking you to hospital. Stay with the ambulance crew.';
    if((p.intoxication?.blackoutUntil||0)>this.state.minutes&&!['time','playerMessage','contact'].includes(c.type))return 'You are recovering from an alcohol blackout. Medical help is on its way.';
    if(c.type==='move'){if(p.ridingVehicleId)return 'You are a passenger. Request a safe stop in Taxi.';this.inputs.set(p.id,{dx:clamp(num('dx'),-1,1),dy:clamp(num('dy'),-1,1),ttl:1.2,run:c.run===true});if(num('dx')||num('dy')){this.underworld.cancelAttempt(p.id);this.restaurant.leaveTable(p);if(p.leisure?.seated)this.nightlife.command(p,{type:'nightlifeStand'});if(p.seatedAt||p.homeActivity?.seat)this.standUpPlayer(p,clamp(num('dx'),-1,1),clamp(num('dy'),-1,1));this.goals.delete(p.id);if(p.activity.startsWith('emote:')){delete p.emoteUntil;p.activity='Standing';}if(p.activity==='Sleeping')p.activity='Awake';}return;}
    if(c.type==='time'){
      if(this.state.hostId!==p.id)return 'Only the host can change the shared clock.';const speed=normalizeGameSpeed(num('speed',1));this.state.speed=speed;this.broadcast(speed===0?'Host paused the shared world. Conversations are still available.':`Shared clock set to ×${speed}.`);return;
    }
    if(c.type==='conversation'){if(c.active===false){this.endConversationPanel(p.id);return;}return this.openConversationPanel(p.id,npcId);}
    if(!this.state.speed&&!['courtChoice','courtExpunge','fileCandidacy','contact','relationship','appointment','playerMessage','acceptAffection','workEmailReply','gramPost','gramStory','gramLike','gramComment','gramStoryView','gramFollow','gramDm','gramMarkDmSeen','gramMarkActivitySeen',...['datingUpdateBio','datingSwipe','datingRewind','datingRespondLike','datingChat','datingRead','datingProposeDate','datingRespondDate','datingBlock','datingReport','datingUnmatch','datingShareNumber','datingCallMeetup','datingMeetupInteract','datingChatProposal']].includes(c.type))return 'The shared town is paused. Ask the host to resume.';
    if((p.jailUntil>this.state.minutes||p.hospitalUntil>this.state.minutes||p.needs.health<6)&&!['courtChoice','courtExpunge','fileCandidacy','contact','relationship','appointment','playerMessage','aid','workEmailReply','payBill','gramPost','gramStory','gramLike','gramComment','gramStoryView','gramFollow','gramDm','gramMarkDmSeen','gramMarkActivitySeen',...['datingUpdateBio','datingSwipe','datingRewind','datingRespondLike','datingChat','datingRead','datingProposeDate','datingRespondDate','datingBlock','datingReport','datingUnmatch','datingShareNumber','datingCallMeetup','datingMeetupInteract','datingChatProposal']].includes(c.type))return p.jailUntil?'You are serving your sentence at the police station.': 'You are receiving emergency medical care.';
    const gangCleanup=c.type==='gangLeave'||c.type==='gangJob'&&c.action==='cancel';
    if(p.ridingVehicleId&&!gangCleanup&&!['busAlight','taxiStop','taxiCancel','taxiNudge','contact','playerMessage','workEmailReply','payBill'].includes(c.type))return 'You are a passenger. Request a safe stop in Taxi.';
    const gigResult=this.gigs.command(p,c);if(gigResult!==undefined)return gigResult;
    const taxiResult=this.taxis.command(p,c);if(taxiResult!==undefined)return taxiResult;
    const socialResult=this.relationships.command(p,c);if(socialResult!==undefined)return socialResult;
    const nightlifeResult=this.nightlife.command(p,c);if(nightlifeResult!==undefined)return nightlifeResult;
    const underworldResult=this.underworld.command(p,c);if(underworldResult!==undefined)return underworldResult;
    const gangResult=this.gangs.command(p,c);if(gangResult!==undefined)return gangResult;
    const rangdariResult=this.rangdari.command(p,c);if(rangdariResult!==undefined)return rangdariResult;
    switch(c.type){
      case 'gramPost':{const kind=['moment','food','incident','gang','nightlife','weather','selfie'].includes(str('kind'))?str('kind') as any:undefined;createGramPost(this.state,p,{caption:str('caption'),filter:normalizeGramFilter(str('filter')),kind,seed:str('seed').slice(0,64)||undefined});return 'Posted to IndoreGram.';}
      case 'gramStory':{const kind=['moment','food','incident','gang','nightlife','weather','selfie'].includes(str('kind'))?str('kind') as any:undefined;createGramStory(this.state,p,{caption:str('caption'),filter:normalizeGramFilter(str('filter')),kind,seed:str('seed').slice(0,64)||undefined});return 'Story added for 24 hours.';}
      case 'gramLike':return toggleGramLike(this.state,str('postId'),p.id)?'':'That post is no longer available.';
      case 'gramComment':{const post=ensureIndoreGram(this.state).posts.find(x=>x.id===str('postId'));if(!post)return 'That post is no longer available.';const comment=addGramComment(this.state,post.id,p,str('text'));if(!comment)return 'Write a comment first.';const author=this.state.npcs[post.authorId];if(post.isNpc&&author&&author.id!==p.id)addGramComment(this.state,post.id,author,gramNpcReplyText(post,comment.text));return '';}
      case 'gramStoryView':return viewGramStory(this.state,str('storyId'),p.id)?'':'That story is no longer available.';
      case 'gramFollow':{const targetId=str('targetId');const following=toggleGramFollow(this.state,p.id,targetId);if(following===undefined)return 'That profile is no longer available.';const target=this.actor(targetId);return '';}
      case 'gramDm':{const result=sendGramDm(this.state,p.id,str('toId'),str('text'),{sharedPostId:str('sharedPostId')||undefined,storyReplyText:str('storyReplyText')||undefined});if(result?.ok&&this.state.players[str('toId')])this.say(str('toId'),`${p.name} ne IndoreGram par DM bheja.`);return result?.ok?'':'Write a message first.';}
      case 'gramMarkDmSeen':markGramDmSeen(this.state,p.id,str('partnerId'));return '';
      case 'gramMarkActivitySeen':for(const e of ensureIndoreGram(this.state).activityLog||[])if(e.targetId===p.id)e.seen=true;return '';
      case 'datingUpdateBio':return updateProfile(this.state,p,{bio:str('bio'),interests:Array.isArray(c.interests)?c.interests.map(String):str('interests').split(',').map(v=>v.trim()).filter(Boolean),lookingFor:str('lookingFor'),preference:str('preference')});
      case 'datingSwipe':{const kind=['pass','like','super'].includes(str('kind'))?str('kind') as 'pass'|'like'|'super':'like';const result=datingSwipe(this.state,p,str('targetId'),kind);if(result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`DilSe match! Tum aur ${p.name} dono ne ek dusre ko like kiya. Chat shuru karo.`);}return result.text;}
      case 'datingRewind':return datingRewind(this.state,p).text;
      case 'datingRespondLike':{const result=datingRespondLike(this.state,p,str('swipeId'),c.accept===true);if(result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`DilSe match! ${p.name} ne tumhara like accept kiya. Chat shuru karo.`);}return result.text;}
      case 'datingChat':{const result=datingChat(this.state,p,str('matchId'),str('text'));if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`${p.name} ne DilSe par message bheja.`);}return result.text;}
      case 'datingRead':return datingRead(this.state,p,str('matchId'))?'OK':'That chat is no longer available.';
      case 'datingProposeDate':{const result=datingProposeDate(this.state,p,str('matchId'),str('venueId'));if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`${p.name} ne DilSe par meetup plan bheja hai.`);}return result.text;}
      case 'datingRespondDate':{const result=datingRespondDate(this.state,p,str('matchId'),c.accept===true);if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,result.text);}return result.text;}
      case 'datingBlock':return datingBlock(this.state,p,str('targetId'),false);
      case 'datingReport':return datingBlock(this.state,p,str('targetId'),true);
      case 'datingUnmatch':return datingUnmatch(this.state,p,str('matchId'));
      case 'datingShareNumber':{const result=datingShareNumber(this.state,p,str('matchId'));if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`${p.name} ne DilSe par apna number share kiya — Contacts mein add ho gaya.`);}return result.text;}
      case 'datingCallMeetup':{const result=datingCallMeetup(this.state,p,str('matchId'),str('optionId'));if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`${p.name} ne call par meetup plan bheja hai.`);else if(result.accepted)this.say(p.id,result.text);}return result.text;}
      case 'datingChatProposal':{const result=datingChatProposal(this.state,p,str('matchId'),str('optionId'));if(result.ok&&result.match){const otherId=result.match.participantIds.find(id=>id!==p.id)!;if(this.state.players[otherId])this.say(otherId,`${p.name} ne DilSe chat mein plan bheja hai.`);else if(result.accepted)this.say(p.id,result.text);}return result.text;}
      case 'datingMeetupInteract':return datingMeetupInteract(this.state,p,str('matchId')).text;
      case 'rechargeBuy':{const st=(p as any).gangApp??=((p as any).gangApp={installed:[],unlocked:[],codes:{}});const packs=[{price:149,days:28},{price:299,days:56},{price:499,days:84}];
        // Strict server-side validation: an unknown pack index/price is an
        // error with NO charge — never silently sell the ₹149 pack.
        let pack:{price:number,days:number}|undefined;
        if((c as any).pack!==undefined){const idx=(c as any).pack;pack=Number.isInteger(idx)?packs[idx]:undefined;}
        else if((c as any).price!==undefined){pack=packs.find(x=>x.price===(c as any).price);}
        else pack=packs[0];
        if(!pack)return 'Invalid recharge pack — choose ₹149, ₹299 or ₹499. No charge made.';
        const price=pack.price;if(p.cash<price)return 'Insufficient cash';this.transaction(p,-price,'Mobile recharge',undefined,'telecom');const _today=Math.floor(this.state.minutes/1440);st.rechargeUntil=Math.max(st.rechargeUntil??_today,_today)+pack.days;return 'OK';}
      case 'phoneAppDownload':{const app=str('app');if(!PLAY_STORE_APP_IDS.includes(app))return 'Unknown app.';
        if(!hasActiveRecharge((p as any).gangApp?.rechargeUntil,this.state.minutes))return 'Mobile recharge required — active recharge ke bina koi app download nahi hoga. Pehle recharge karo.';
        const installed=((p as any).phoneApps??=[]);
        // Server-side storage check against the server-installed set (core
        // apps + downloaded + gang apps): a full phone installs nothing,
        // whatever the client claims.
        const check=storageCheck([...DEFAULT_PHONE_APP_IDS,...installed,...(((p as any).gangApp?.installed??[]) as string[])],app);
        if(!check.ok)return `Not enough phone storage — ${app} needs ${check.needMB} MB, only ${Math.round(check.freeMB)} MB free. Delete an app first.`;
        if(!installed.includes(app))installed.push(app);return 'OK';}
      case 'phoneAppUninstall':{const app=str('app');const installed=((p as any).phoneApps??=[]);(p as any).phoneApps=installed.filter((x:string)=>x!==app);return 'OK';}
      case 'appDownload':{const st=(p as any).gangApp??=((p as any).gangApp={installed:[],unlocked:[],codes:{}});st.installed??=[];st.unlocked??=[];st.codes??={};const gang=str('gang');
        if(gang!=='malwa'&&gang!=='sarafa')return 'Unknown gang app.';
        if((p as any).gangCareer?.gang!==gang)return 'Pehle is gang ko join karo — gang app sirf members ke liye hai.';
        const day=Math.floor(this.state.minutes/1440);
        if(!hasActiveRecharge(st.rechargeUntil,this.state.minutes))return 'Recharge required — gang app download ke liye active mobile recharge chahiye.';
        if(!st.codes[gang])st.codes[gang]=gangInvitationCode(gang,p.id);
        if(!st.installed.includes(gang+'_app'))st.installed.push(gang+'_app');return 'OK';}
      case 'gangHeistRespond':{const gang=(p as any).gangCareer?.gang;
        if(gang!=='malwa'&&gang!=='sarafa')return 'Join a gang before answering a heist invitation.';
        if(!(p as any).gangApp?.unlocked?.includes(gang))return 'Gang app unlock karo pehle — heist invitation wahi aata hai.';
        const day=Math.floor(this.state.minutes/1440);
        if(!(c as any).accept){(p as any).lastHeistInviteDay=day;return 'You declined the heist invitation.';}
        if((p as any).lastHeistDay===day)return 'You already took part in today'+String.fromCharCode(39)+'s heist.';
        const aid=this.state.communityAid??=createCommunityAid();
        const runs=((this.state as any).heistRuns??={}) as Record<string,any>;
        let run=runs[gang+':'+day];
        if(!run){const heist=planHeist(gang,day,aid.balance??0);if(!heist)return 'No heist is planned for your gang tonight.';
          run=runs[gang+':'+day]={gang,day,gangWins:heist.gangWins,policeCount:heist.policeCount,loot:heist.loot,finePerMember:heist.finePerMember,stage:'gather',resolveAt:Math.max(day*1440+1260,this.state.minutes+45),participants:[],settled:false};}
        if(run.settled)return 'Aaj ka heist ho chuka hai.';
        (p as any).lastHeistDay=day;(p as any).lastHeistInviteDay=day;
        if(!run.participants.includes(p.id))run.participants.push(p.id);
        p.activity='Heist — Community Aid Bhavan jaana hai';
        const _mins=Math.max(1,Math.round(run.resolveAt-this.state.minutes));
        return `Heist plan pakka. Community Aid Bhavan ke paas pahuncho — raid ${_mins} game-minute me hoga. Wahan maujood rahoge tabhi hissa milega (ya pakde jaoge).`;}
      case 'gangAppUnlock':{const st=(p as any).gangApp;const gang=str('gang');
        if(gang!=='malwa'&&gang!=='sarafa')return 'Unknown gang app.';
        if((p as any).gangCareer?.gang!==gang)return 'Ye app tumhari gang ka nahi hai.';
        if(!st?.installed?.includes(gang+'_app'))return 'Pehle gang app download karo.';
        const rec=(p as any).gangRecruitment?.[gang];
        const parcelDone=!!(p as any).gangCareer||rec?.status==='delivered'||rec?.status==='invited';
        if(!parcelDone)return 'Pehla parcel deliver karo, phir invitation code milega.';
        st.codes??={};st.codes[gang]??=gangInvitationCode(gang,p.id);
        if(str('code').trim().toUpperCase()!==st.codes[gang])return 'Invalid code';
        st.unlocked??=[];if(!st.unlocked.includes(gang))st.unlocked.push(gang);return 'OK';}
      case 'gangAppUninstall':{const st=(p as any).gangApp;const gang=str('gang');if(!st||(gang!=='malwa'&&gang!=='sarafa'))return 'Gang app not installed.';st.installed=(st.installed??[]).filter((x:string)=>x!==gang+'_app');st.unlocked=(st.unlocked??[]).filter((x:string)=>x!==gang);return 'OK';}
      case 'gangRole':{const st=(p as any).gangApp;const gang=(p as any).gangCareer?.gang;
        if(!gang||!st?.unlocked?.includes(gang))return 'Gang app locked — apni gang ka app unlock karo.';
        const role=str('role');if(role!=='sell'&&role!=='produce')return 'Role choose karo: produce ya sell.';
        st.role=role;return role==='produce'?'Role: Produce — lab kaam par +25% pay, +1 nightly limit, zyada stock.':'Role: Sell — sale par +25% pay, +1 nightly limit.';}
      case 'vote':{const party=str('party');if(party!=='bjp'&&party!=='congress')return 'Choose BJP or Congress to vote.';return this.elections.vote(p,party as Party);}case 'foodOrder':return this.restaurant.order(p,c.items === undefined ? str('item') : c.items as any,num('quantity',1),undefined,num('tip',0),str('kitchenId')||undefined);
      case 'foodPing':return this.restaurant.pingRider(p);
      case 'foodTip':return this.restaurant.tipRider(p,num('amount',15));
      case 'foodRate':return this.restaurant.rateOrder(p,num('stars',5));
      case 'restaurantSeat':{this.inputs.delete(p.id);return this.restaurant.seatPlayer(p,str('seatId')||undefined);}
      case 'restaurantOrder':return this.restaurant.orderAtTable(p,c.items === undefined ? str('item') : c.items);
      case 'restaurantLeave':return this.restaurant.leaveTable(p);
      case 'restaurantEat':return this.restaurant.eatAtTable(p,c.items === undefined ? undefined : c.items);
      case 'buyMovieTicket':return buyMovieTicket(this.state,p,{companionId:str('companionId')||undefined,popcorn:c.popcorn===true,drink:c.drink===true});
      case 'watchMovie':return watchMovie(this.state,p);
      case 'enrollCollege':return enrollCollege(p);
      case 'studyClass':return studyClass(p,this.state.minutes);
      case 'takeExam':{const r=takeExam(p);applyDegreePerk(p);return r;}
      case 'clothingBuy':return buyClothing(this.state,p,str('outfitId'),this.employmentHooks());
      case 'clothingWear':return wearClothing(p,str('outfitId'),this.state.minutes);
      case 'appearance':{
        if(typeof c.color!=='number'||!Number.isInteger(c.color)||c.color<0||c.color>0xffffff)return 'Choose a valid outfit colour.';
        const owned=ownedOutfits(p).find(outfit=>!outfit.role&&outfit.color===c.color);
        if(owned)return wearClothing(p,owned.id,this.state.minutes);
        if(c.color===(p.baseOutfitColor??p.color))return wearClothing(p,'',this.state.minutes);
        return 'Buy an outfit at Rang Tailors before wearing its colour.';
      }
      case 'emote':{
        const emote=str('emote');if(!['wave','dance','cheer','sit'].includes(emote))return 'Choose a listed emote.';
        if(p.vehicle||p.taskUntil)return 'Finish your task or leave the vehicle first.';
        this.inputs.delete(p.id);this.goals.delete(p.id);p.activity=`emote:${emote}`;p.emoteUntil=this.state.minutes+12;return;
      }
      case 'enter':{
        if(String(c.buildingId).startsWith('gang_'))return 'Use your discovered gang hatch to enter the underground base.';
        const b=building(str('buildingId'));if(!b)return 'Unknown building.';if(b.id==='petrol')return 'Indore Petrol Pump is open-air — drive into a forecourt lane and press E to fill petrol.';if(p.zone!=='town')return 'Exit your current building first.';if(distance(p,b.door)>3.5)return 'Walk to the building entrance first.';if(p.vehicle)return 'Park and leave your vehicle first.';const locked=this.underworld.entryDenied(p,b.id);if(locked)return locked;this.underworld.cancelAttempt(p.id);delete p.underworldAccess;p.zone=b.id;Object.assign(p,b.interior.spawn);p.activity='Visiting '+b.name;return `Entered ${b.name}.`;
      }
      case 'exit':{
        if(p.zone.startsWith('gang_'))return this.gangs.command(p,{type:'gangGate',action:'leave'});
        if(p.zone==='tailor'&&p.underworldAccess)return this.underworld.command(p,{type:'underworldGate',action:'leave'});
        const b=building(p.zone);if(!b)return;
        const exitProp=this.props(p.zone).find(v=>v.id.endsWith(':exit'));
        if(p.y<=b.interior.height-3.5&&distance(p,b.interior.spawn)>4&&(!exitProp||propDistance(p,exitProp)>4))return 'Walk to the south exit first.';
        delete p.underworldAccess;p.zone='town';Object.assign(p,b.door);p.activity='Walking';this.goals.delete(p.id);return `Outside ${b.name}.`;
      }
      case 'pray':{
        if(p.zone!=='mandir'&&p.zone!=='masjid')return 'Prayer ke liye mandir ya masjid ke andar jao.';
        const win=activePrayerWindow(this.state.minutes);
        if(!win)return p.zone==='mandir'?'Abhi aarti ka samay nahi hai (6:30–9:30, 12:30–3:30, 7:00–10:00). Shanti se baith sakte ho.':'Abhi namaz ka samay nahi hai (6:30–9:30, 12:30–3:30, 7:00–10:00).';
        const last=p.lastPrayerAt??-9999;if(this.state.minutes-last<180)return 'Tumne abhi prarthana ki hai. Shanti ka anand lo.';
        p.lastPrayerAt=this.state.minutes;p.karma=(p.karma||0)+1;
        p.needs.social=clamp(p.needs.social+18);p.needs.energy=clamp(p.needs.energy+8);p.needs.hunger=clamp(p.needs.hunger+4);
        p.activity=p.zone==='mandir'?`At ${win.mandir}`:`At ${win.masjid}`;
        return p.zone==='mandir'?`${win.mandir} complete. Prasad mila, man shant hai. (+karma)`:`${win.masjid} complete. Man shant hai. (+karma)`;
      }
      case 'interact':{
        const prop=this.props(p.zone).find(v=>v.id===str('propId'));if(!prop)return 'Select a nearby prop.';if(propDistance(p,prop)>2.5)return 'Move closer to the prop.';
        // Another household's flat is private: only your own flat, the
        // common lobby/corridor/lift, or a host's flat you were invited
        // to (visit-home plan) can be used.
        if(isApartmentBuilding(p.zone)&&prop.flatId&&!['door','sign'].includes(prop.kind)){
          const ownFlat=p.home===p.zone?flatForActor(p,this.props(p.zone),this.actors())?.id:undefined;
          const hostPlan=this.state.socialPlans?.find(plan=>plan.kind==='visit_home'&&plan.buildingId===p.zone
            &&plan.guestId===p.id&&!['finished','cancelled'].includes(plan.phase));
          const host=hostPlan?this.actor(hostPlan.hostId):undefined;
          const hostFlat=host&&host.home===p.zone?flatForActor(host,this.props(p.zone),this.actors())?.id:undefined;
          if(prop.flatId!==ownFlat&&prop.flatId!==hostFlat)
            return `${prop.name} is inside another household's private flat. Your own flat, the lobby and the lift are open to you.`;
        }
        if(prop.kind==='loot')return this.underworld.command(p,{type:'searchLoot',propId:prop.id});
        if(prop.kind==='gangStairs')return this.gangs.command(p,{type:'gangGate',action:'leave'});
        if(p.zone.startsWith('gang_')&&prop.id.endsWith(':lab'))return this.gangs.command(p,{type:'gangJob',action:'accept',kind:'lab'});
        if(p.zone.startsWith('gang_')&&prop.id.endsWith(':stash'))return 'Open Underworld for your gang’s jobs and supplies.';
        if(prop.kind==='secretGate')return this.underworld.command(p,{type:'underworldGate',action:'leave'});
        if(prop.kind==='fence')return 'Open the skull Underworld app here to sell your carried loot.';
        if((prop.kind==='lift'||prop.kind==='stairs')&&isApartmentBuilding(p.zone)){
          const flat=p.home===p.zone?flatForActor(p,this.props(p.zone),this.actors()):undefined;
          if(!flat)return `${prop.name}. Residents use it to reach their flats.`;
          const north=flat.door.y>flat.y+flat.h/2;
          p.x=flat.door.x;p.y=flat.door.y+(north?1.2:-1.2);
          p.activity=prop.kind==='lift'?`Took the lift to Flat ${flat.number}`:`Took the stairs to Flat ${flat.number}`;
          this.inputs.delete(p.id);this.goals.delete(p.id);
          return `You ${prop.kind==='lift'?'take the lift':'climb the stairs'} to Flat ${flat.number}.`;
        }
        if(prop.kind==='door')return prop.id.endsWith(':exit')?this.command(p.id,{type:'exit'}):'Walk through the open doorway.';
        if(p.zone==='cafe'&&prop.kind==='chair'){this.inputs.delete(p.id);return this.restaurant.seatPlayer(p,prop.id);}
        if(nightlifeVenue(p.zone)&&prop.kind==='chair'){this.inputs.delete(p.id);return this.nightlife.command(p,{type:'nightlifeSeat',seatId:prop.id});}
        // Public seating everywhere else: hospital waiting sofa, office /
        // venue benches, loose chairs, garden bench. E sits on a free
        // reserved slot, E again (or moving) stands up. Homes keep their
        // richer sofa/TV/desk activities below.
        if(isSeatProp(prop)&&!['home','playerhome','mayor_house'].includes(building(p.zone)?.kind||'')){
          const props=this.props(p.zone);
          if(p.seatedAt?.zone===p.zone&&p.seatedAt.propId===prop.id){
            const slot=seatSlots(prop,props).find(v=>v.slot===p.seatedAt!.slot)||seatSlots(prop,props)[0];
            // Desk chairs face their desk, so the forward stand point is
            // inside it; step to the nearest open floor instead.
            const stand=standAt(p.zone,slot?standPoint(prop,slot):{x:p.x,y:p.y+1.15},props);
            delete p.seatedAt;p.x=stand.x;p.y=stand.y;p.activity='Standing';this.inputs.delete(p.id);this.goals.delete(p.id);
            return `You stand up from the ${prop.name}.`;
          }
          if(p.vehicle||p.taskUntil)return 'Finish your task or leave your vehicle before sitting.';
          const slot=freeSeatSlot(this.actors(),p.zone,prop,props,p,p.id);
          if(!slot)return `All seats on the ${prop.name} are taken right now.`;
          p.seatedAt={zone:p.zone,propId:prop.id,slot:slot.slot,x:slot.point.x,y:slot.point.y,facing:slot.facing,since:this.state.minutes};
          p.x=slot.point.x;p.y=slot.point.y;p.facing=slot.facing;p.activity=`Sitting on ${prop.name}`;
          p.needs.energy=clamp(p.needs.energy+2);p.needs.social=clamp(p.needs.social+2);
          this.inputs.delete(p.id);this.goals.delete(p.id);
          return `You sit on the ${prop.name}. Press E or move to stand up.`;
        }
        if(p.seatedAt&&p.seatedAt.propId!==prop.id)delete p.seatedAt;
        if(prop.kind==='atm')return 'Street ATM: use Banking to deposit or withdraw cash.';
        if(prop.kind==='prayer'){const last=(p as any).lastPrayerAt??-9999;if(this.state.minutes-last<360)return 'You prayed recently. Sit a while and enjoy the quiet.';(p as any).lastPrayerAt=this.state.minutes;p.needs.social=clamp(p.needs.social+18);p.needs.energy=clamp(p.needs.energy+6);p.activity=p.zone==='mandir'?'At aarti':'At namaz';return p.zone==='mandir'?'Aarti complete. You feel calm and connected.':'Namaz complete. You feel calm and connected.';}
        if(prop.kind==='bed'){
          if(!canUseBed(p,prop))return 'This bed is reserved for another resident. Choose your own bed.';
          if(this.actors().some(a=>a.id!==p.id&&a.zone===p.zone&&a.activity==='Sleeping'&&assignedBed(a,this.props(p.zone),this.actors())?.id===prop.id))return 'Someone is already sleeping in that bed.';
          const reserved=this.actors().find(a=>a.id!==p.id&&a.sleepBedId===prop.id);
          if(reserved)return `That bed is assigned to ${reserved.name}. Choose another household bed.`;
          p.sleepBedId=prop.id;this.inputs.delete(p.id);this.setGoal(p,p.zone,bedFoot(prop),'Sleeping');return 'Getting into bed. Move when you want to wake up.';
        }
        if(prop.kind==='shower'){p.needs.hygiene=clamp(p.needs.hygiene+65);p.activity='Taking a bath';return 'Nahaa liya. Feeling clean and fresh.';}
        if(prop.kind==='sink'){p.needs.hygiene=clamp(p.needs.hygiene+15);p.activity='Washing hands';return 'Haath-muh dho liya. Feeling fresh.';}
        if(prop.kind==='toilet'){p.needs.hygiene=clamp(p.needs.hygiene+10);p.activity='Using the toilet';return 'Bathroom break complete.';}
        if(p.zone==='election_bhavan'&&(['voting_booth','evm','ballot_box','officer_desk'].includes(prop.kind)||/voting booth/i.test(prop.name||''))){
          const e=ensureElection(this.state),phase=electionPhaseAt(this.state);
          if(e.votedBy.includes(p.id))return `${prop.name}. Aapka vote pad gaya hai (${(e.votedActorIds?.[p.id]||'').toUpperCase()}). Result kal subah Indore Post mein.`;
          if(phase==='polling')return `${prop.name}. Press [1] to vote for BJP | Press [2] to vote for Congress`;
          return `${prop.name}. Voting sirf polling day par hota hai — ${electionScheduleText(e.electionDay,Math.floor(this.state.minutes/1440))}, 8am-6pm. Candidates Election app mein dekho.`;
        }
        // Home living: sit on the sofa and watch TV, use the PC, read a
        // book, make chai at the kitchen counter, sit at the dining
        // table or water plants. The spot is reserved like an NPC's.
        const homeKind=building(p.zone)?.kind;
        if(['home','playerhome','mayor_house'].includes(homeKind||'')&&['sofa','television','desk','shelf','chair','counter','table','plant'].includes(prop.kind)&&!(prop.kind==='desk'&&isWorkstation(p,prop))){
          // E again while seated at home stands up (never re-seats on
          // the next cushion and never locks the player in).
          if((p.seatedAt?.zone===p.zone||p.homeActivity?.seat)&&p.homeActivity?.seat&&distance(p,p.homeActivity.seat)<1.2){
            this.standUpPlayer(p);this.inputs.delete(p.id);
            return 'You stand up. WASD to walk, E to sit again.';
          }
          if(p.powerCut&&['sofa','television','desk'].includes(prop.kind)&&p.zone===p.home)return 'Bijli kati hui hai — TV/PC nahi chalega. Bills app me overdue electricity bill bharo.';
          const kindByProp:Record<string,string>={sofa:'tv',television:'tv',desk:'pc',shelf:'book',counter:'kitchen',table:'dining',plant:'plant'};
          const spots=homeActivitySpots(p.zone,this.props(p.zone))
            .filter(spot=>!prop.flatId||spot.flatId===prop.flatId);
          const spotFree=(spot:typeof spots[number])=>!this.actors().some(a=>a.id!==p.id&&a.zone===p.zone
            &&((a.homeActivity?.spotId===spot.id&&(a.homeActivity.until||0)>this.state.minutes)
              ||(a.homeActivity?.seat&&distance(a.homeActivity.seat,spot.point)<.9)
              ||(a.target&&a.targetZone===p.zone&&distance(a.target,spot.point)<.9)
              ||(a.seatedAt?.zone===p.zone&&distance(a.seatedAt,spot.point)<.9)));
          const wanted=prop.kind==='chair'?spots.filter(spot=>spot.seated&&spotFree(spot)).sort((x,y)=>distance(p,x.point)-distance(p,y.point))[0]
            :spots.filter(spot=>spot.kind===kindByProp[prop.kind]).sort((x,y)=>distance(p,x.point)-distance(p,y.point))
              .find(spotFree);
          if(wanted){
            const day=Math.floor(this.state.minutes/1440);
            if(p.homeActivity?.day!==day)p.homeActivity={day,watched:0};
            Object.assign(p.homeActivity,{spotId:wanted.id,spotKind:wanted.kind,seat:{...wanted.point},facing:wanted.facing,until:this.state.minutes+60,seatPropId:wanted.seatPropId,seated:wanted.seated,activity:wanted.activity,televisionId:wanted.kind==='tv'?wanted.propId:undefined});
            if(wanted.seated&&wanted.seatPropId)p.seatedAt={zone:p.zone,propId:wanted.seatPropId,slot:Number(/-(\d+)$/.exec(wanted.id)?.[1]||0),x:wanted.point.x,y:wanted.point.y,facing:wanted.facing,since:this.state.minutes};else delete p.seatedAt;
            p.x=wanted.point.x;p.y=wanted.point.y;p.facing=wanted.facing;p.activity=wanted.activity;this.inputs.delete(p.id);this.goals.delete(p.id);
            if(wanted.kind==='tv'){p.needs.energy=clamp(p.needs.energy+8);p.needs.social=clamp(p.needs.social+5);return 'You sit on the sofa and switch the TV on. Press E or WASD to stand up.';}
            if(wanted.kind==='pc')return 'You sit at the desk and use the PC. Move when you are done.';
            if(wanted.kind==='book'){p.needs.energy=clamp(p.needs.energy+5);return 'You settle in with a book. Move when you are done.';}
            if(wanted.kind==='kitchen'){p.needs.water=clamp(p.needs.water+20);return 'You make chai at the kitchen counter.';}
            if(wanted.kind==='dining'){p.needs.water=clamp(p.needs.water+12);p.needs.social=clamp(p.needs.social+4);return 'You sit at the dining table with chai. Move when you want to get up.';}
            return 'You water the plants.';
          }
          if(['sofa','television'].includes(prop.kind))return 'The sofa is full right now.';
        }
        if(isWorkstation(p,prop))return this.startWork(p,prop);
        if(prop.kind==='stove'||prop.kind==='fridge')return this.eat(p,p.inventory.groceries?'groceries':undefined);
        if(prop.kind==='sofa'){p.needs.energy=clamp(p.needs.energy+8);p.needs.social=clamp(p.needs.social+5);p.activity='Relaxing on the sofa';return 'Taking a short break.';}
        if(prop.kind==='medical'||p.zone==='hospital'&&prop.kind==='counter')return this.treatment(p);
        if(p.zone==='rajwada'&&prop.id==='rajwada:chaat-cart'){if(p.cash+p.bank<GARDEN_CHAAT_PRICE)return `Indori chaat is ₹${GARDEN_CHAAT_PRICE} — you need a little more cash.`;const paid=buyGardenChaat(this.state,p,(actor,amount,reason,incomeKind,businessId)=>this.transaction(actor,amount,reason,incomeKind,businessId),0);return paid?`You buy Indori chaat for ₹${GARDEN_CHAAT_PRICE} — poha, jalebi, samosa and chai by the fountain.`:'The chaat cart cannot serve you right now.';}
        if(['counter','shelf'].includes(prop.kind))return counterHint(p.zone,prop.kind,prop.name,this.state);
        return `${prop.name}.${prop.kind==='desk'?(p.role?' Your job tasks are available at your assigned workstation in WorkPlace.':' Apply for a job through WorkPlace.'):''}`;
      }
      case 'eat':{
        const item=str('item')||undefined;
        const served=this.state.dineInOrders?.find(order=>order.customerId===p.id&&order.status==='served'&&(!item||dineInOrderLines(order).some(line=>line.item===item&&line.quantity>(order.eatenItems?.find(eaten=>eaten.item===item)?.quantity||0))));
        return served?this.restaurant.eatAtTable(p,item):this.eat(p,item);
      }
      case 'useItem':{
        if(str('item')!=='medicine')return 'Choose food, medicine or pet food from Inventory (I).';
        if(!Number.isFinite(p.inventory.medicine)||p.inventory.medicine<1)return 'No medicine in your inventory. Buy some at Sehat Pharmacy.';
        if(p.needs.health>=100&&!p.hasFever&&!p.rainSickness)return 'Your health is already full. Keep the medicine for later.';
        p.inventory.medicine--;p.needs.health=clamp(p.needs.health+25);const cured=cureFever(p);p.activity='Using medicine';return cured?'Used one medicine. Baarish wala bukhar theek ho gaya, health restored.':'Used one medicine. Health restored by up to 25.';
      }
      case 'buy':return this.buy(p,str('item'),num('quantity',1));
      case 'giveGift':return this.giveGift(p,str('targetId'),str('item'),num('quantity',1),str('via'));
      case 'job':{
        if(p.gangCareer)return 'Leave your gang career in Underworld before applying for legal work.';
        const role=str('role') as Role,job=CAREERS[role];if(!job)return 'Choose a listed WorkPlace career.';
        if(p.wanted)return 'Resolve your wanted status before applying for a job.';const courtBlock=courtJobBlock(p,role);if(courtBlock)return courtBlock;if(p.needs.health<30)return 'Recover your health before starting a job.';
        const venue=techOffice(str('venueId')), shiftIndex=num('shiftIndex',0)===1?1:0;
        if(str('venueId')&&!venue)return 'Choose a listed tech office in WorkPlace.';
        if(venue&&role!=='coder')return 'Tech office roles are listed under the software career in WorkPlace.';
        if(venue&&techShiftOpenSlots(this.state,venue.id,shiftIndex as 0|1,p.id)<=0)return `${venue.name} ${venue.shifts[shiftIndex].label} is full (15/15). Choose the other shift or another office.`;
        if(p.role===role&&!venue)return 'You already have this job. Your current task and progress are saved.';
        if(venue&&p.role===role&&p.workplace===venue.id&&p.shift?.[0]===venue.shifts[shiftIndex].start)return 'You already hold this office shift. Your current task and progress are saved.';
        delete p.delivery;delete p.deliveryTrip;delete p.deliveryVehicleId;delete p.taskUntil;delete p.workStarted;delete p.taskZone;delete p.taskStationId;delete p.taskTargetId;
        if(!p.employment&&p.previousEmployment){p.employment=p.previousEmployment;p.employment.lastReviewDay=p.employment.day;delete p.previousEmployment;}
        p.role=role;
        if(venue){const roleTitle=venue.roles.includes(str('jobTitle'))?str('jobTitle'):venue.roles[0];
          p.job=roleTitle;p.workplace=venue.id;p.shift=[venue.shifts[shiftIndex].start,venue.shifts[shiftIndex].end];}
        else{p.job=job.name;p.workplace=job.buildingId;p.shift=[...job.shift];}p.workdays=job.workdays;p.salary=employmentDailyPay(role);p.taskProgress=0;delete p.taskUntil;hireEmployment(this.state,p,this.employmentHooks());ensureCompanyVehicle(this.state,p);onboardWorkplaceMessages(this.state,p);
        return `Hired as ${p.job} at ${building(p.workplace)?.name||venue?.name||p.workplace}. ${job.task}. Your shift is ${String(Math.floor(p.shift![0]/60)).padStart(2,'0')}:${String(p.shift![0]%60).padStart(2,'0')}–${String(Math.floor(p.shift![1]/60)).padStart(2,'0')}:${String(p.shift![1]%60).padStart(2,'0')} for ₹${p.salary}/day. Read your manager’s email in WorkPlace.`;
      }
      case 'applyJobOpening':return applyJobOpening(this.state,p,str('openingId'));
      case 'courtChoice':{const choice=str('choice') as CourtChoice;if(!['bail','lawyer1','lawyer2','lawyer3','guilty'].includes(choice))return 'Adalat me bail, lawyer ya guilty — ek option chuno.';const outcome=resolveCourtChoice(p,choice,this.state.minutes,Math.random,(amount,reason)=>{this.state.ledger.push({at:this.state.minutes,actor:p.id,amount:-amount,reason});this.state.ledger=this.state.ledger.slice(-500);});if(outcome.ok&&outcome.released&&p.jailUntil<=this.state.minutes)this.releaseFromJail(p);else if(outcome.ok)p.activity='In police custody';return outcome.text;}
      case 'courtExpunge':return expungeRecord(p,this.state.minutes,(amount,reason)=>{this.state.ledger.push({at:this.state.minutes,actor:p.id,amount:-amount,reason});this.state.ledger=this.state.ledger.slice(-500);}).text;
      case 'fileCandidacy':return candidacyBlock(p)||'Mayor candidacy filing is handled by the Election Bhavan for the announced BJP/Congress candidates.';
      case 'workEmailReply':return replyWorkEmail(this.state,p,str('emailId'),typeof c.text==='string'?c.text:'');
      case 'overtimeRespond':return respondSaturdayOvertime(this.state,p,str('emailId'),c.accept===true);
      case 'work':return this.startWork(p);
      case 'schoolBusBoard':return this.education.boardPlayer(p);
      case 'schoolBusAlight':return this.education.alightPlayer(p);
      case 'bank':{
        if(!this.bankNearby(p))return 'Visit Nagar Bank or its street ATM.';
        const requested=num('amount');if(!Number.isSafeInteger(requested)||requested<1)return 'Enter a whole amount greater than zero.';const amount=Math.min(requested,100000);if(str('action')==='deposit'){if(p.cash<amount)return 'Not enough cash.';this.transaction(p,-amount,'Bank deposit');p.bank+=amount;return `Deposited ₹${amount}.`;}
        if(str('action')==='withdraw'){if(p.bank<amount)return 'Not enough money in your bank account.';p.bank-=amount;this.transaction(p,amount,'ATM withdrawal');return `Withdrew ₹${amount}.`;}return 'Choose deposit or withdraw.';
      }
      case 'loanTake':{return takeLoan(this.state,p,num('amount'),num('termDays',14),{transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text)});}
      case 'loanPrepay':return prepayLoan(this.state,p,num('amount'),{transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text)});
      case 'payDebt':return payExistingDebt(p,num('amount',p.debt||0),this.state.minutes,(actor,amount,reason)=>this.transaction(actor,amount,reason));
      case 'payBill':return payPlayerBill(this.state,p,str('billId'),str('source') as BillPaymentSource,(actor,amount,reason)=>this.transaction(actor,amount,reason));
      case 'aid':{
        const _day=Math.floor(this.state.minutes/1440);
        const result=applyForAid(p,_day);
        if(result==='ineligible')return 'Community Aid support is for residents without a legitimate job. It stops automatically when you get one.';
        // Applying also allots a dormitory bed at Community Aid Bhavan.
        p.aidResident=true;ensureAidHousing(this.state);
        const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());
        const paid=payUnemployedSupport(aid,_day,p);
        // Hardship recovery: a starving applicant gets an emergency meal
        // at the Bhavan kitchen, not just money they may be too weak to spend.
        if(p.needs.hunger<50)p.needs.hunger=65;
        if((p.needs.water??85)<40)p.needs.water=70;
        if(paid>0)this.state.ledger.push({at:this.state.minutes,actor:p.id,amount:paid,reason:'Daily unemployment support'});
        const bed=(this.state.furniture[AID_HOME]||[]).find(prop=>prop.id===p.sleepBedId);
        return result==='already'
          ? `Applied · ₹${AID_DAILY_SUPPORT}/day active. ${paid>0?`₹${paid} bank account me credit ho gaya.`:'Aaj ka ₹400 bank me credit ho chuka hai; agla kal raat 12 baje.'} Bed: ${bed?.name||'Community Aid dormitory'}.`
          : `Applied · ₹${AID_DAILY_SUPPORT}/day active. ₹${paid} bank account me credit ho gaya; ab roz raat 12 baje apne aap aayega jab tak job na mil jaye. Bed allotted: ${bed?.name||'Community Aid dormitory'}.`;
      }
      case 'aidBed':{
        if(!isEligibleForSupport(p))return 'Dormitory beds are for unemployed residents. Getting a job means moving to your own home.';
        p.aidResident=true;ensureAidHousing(this.state);
        const bed=(this.state.furniture[AID_HOME]||[]).find(prop=>prop.id===p.sleepBedId);
        return `Bed allotted at Community Aid Bhavan: ${bed?.name||'dormitory bed'}. You live here while unemployed.`;
      }
      case 'aidJobHelp':{
        const openings=Object.values(CAREERS).map(c=>`${c.name} at ${building(c.buildingId)?.name||c.buildingId} (₹${c.salary}/day)`).slice(0,4);
        return `Job help desk: apply in WorkPlace for ${openings.join('; ')}. Staff here can also help you prepare.`;
      }
      case 'contact':{
        if(!target||target.id===p.id)return 'Choose a resident.';if(target.zone!==p.zone||distance(p,target)>CONTACT_DISTANCE)return 'Meet them in person to exchange numbers.';
        if(p.contacts.includes(target.id))return `You already have ${target.name} in Contacts.`;
        if(this.state.npcs[target.id]&&!decideShare(this.state,target,p,'apna number do').share)return `${target.name}: Abhi number dene ka mann nahi hai. Thoda aur baat karte hain, bharosa bane to khud dunga/dungi.`;
        if(!p.contacts.includes(target.id))p.contacts.push(target.id);if(!target.contacts.includes(p.id))target.contacts.push(p.id);this.remember(target,p.id,'We exchanged phone numbers.');return `${target.name} added to Contacts. You can now message them.`;
      }
      case 'relationship':return target?this.social(p,target,str('action')):'Choose a nearby person.';
      case 'appointment':return target&&this.state.npcs[target.id]?this.schedule(p,target,str('buildingId'),num('at')):'Choose an NPC contact.';
      case 'playerMessage':{
        const to=this.state.players[str('targetId')],text=str('text').trim();if(!to||!text)return 'Choose a player and enter a message.';if(!p.contacts.includes(to.id))return 'Exchange contact numbers first.';
        this.state.messages.push({id:uid('msg'),from:p.id,to:to.id,text:text.slice(0,1000),at:this.state.minutes,channel:'phone'});this.say(to.id,`${p.name}: ${text}`);return 'Message delivered.';
      }
      case 'acceptAffection':{
        return this.relationships.command(p,{...c,type:'invitationRespond',invitationId:str('invitationId')||str('requestId')});
      }
      case 'vehiclePurchase':return purchaseVehicle(this.state,p,str('modelId'));
      case 'businessPurchase':return purchaseRestaurant(this.state,p);
      case 'bus':case 'busAlight':return 'Bus service has ended. Book a taxi in Taxi, use your own vehicle, or walk.';
      case 'refuel':{const v=this.state.vehicles.find(v=>v.id===(str('vehicleId')||p.vehicle))||this.state.vehicles.filter(v=>v.zone==='town'&&vehicleAtPetrolPump(v)&&distance(p,v)<4&&!v.companyId&&v.kind!=='police').sort((a,b)=>distance(p,a)-distance(p,b))[0];if(!v)return 'Bring your vehicle into a petrol pump lane to fill petrol.';if(v.fuel>=99.5)return 'Tank is already full.';const cost=refuelAtPump(this.state,p,v);return cost>0?'Refuelled — petrol filled for ₹'+cost+'. Fuel '+Math.round(v.fuel)+'%.':'Drive into a petrol pump lane, stay beside your vehicle, and keep money for fuel.';}
      case 'repairVehicle':
      case 'repair':{const v=this.state.vehicles.find(v=>v.id===(str('vehicleId')||p.vehicle))||this.state.vehicles.filter(v=>v.zone==='town'&&distance(v,building('garage')!.door)<=9&&distance(p,v)<=4.5&&!v.companyId).sort((a,b)=>distance(p,a)-distance(p,b))[0];if(!v)return 'Gaadi Patel Motors ke bahar wali repair bay me lao, phir Full Repair dabao.';return this.patelRepairs.request(p,v);}
      case 'repairCancel':return this.patelRepairs.cancel(p);
      case 'vehicle':return this.vehicle(p,str('vehicleId'));
      case 'lendVehicle':{const v=this.state.vehicles.find(v=>v.id===str('vehicleId'));const borrower=this.actor(str('targetId'));if(!v||v.ownerId!==p.id)return `Sirf apni gaadi udhaar de ${gf(p.gender,'sakte','sakti')} ho.`;if(!borrower||borrower.id===p.id)return 'Choose kisko gaadi deni hai.';v.permission={actorId:borrower.id,grantedBy:p.id,until:this.state.minutes+1440};this.say(borrower.id,`${p.name} ne tumhe ${v.name} ek din ke liye di hai.`);return `${borrower.name} ko ${v.name} ek din ke liye de di — ye chori nahi mani jayegi.`;}
      case 'crime':return this.crime(p,str('kind'),str('targetId'));
      case 'surrender':{if(!p.wanted)return 'You are not wanted.';const nearOfficer=Object.values(this.state.npcs).some(o=>this.capableOfficer(o)&&o.zone===p.zone&&distance(o,p)<=8);if(p.zone!=='police'&&!nearOfficer)return 'Surrender at the police station, or stop near a police officer and surrender.';if(p.needs.health<=25)return 'You need medical care before surrendering. Your case remains on file.';this.arrest(p,true);return p.activeCourtCase?'You surrendered peacefully. Adalat hearing khul gayi hai — Police app me bail/lawyer/guilty chuno (fine aur custody kam rakhe hain).':'You surrendered peacefully and your case has been processed. Fine and custody reduced.';}
      case 'furniture':return this.furniture(p,c);
      case 'pet':{
        return this.pets.interact(p,str('animalId'),str('mode')||undefined);
      }
      case 'gang':{
        return c.action==='leave'?this.gangs.command(p,{type:'gangLeave'}):'Meet a recruiter through Underworld, finish an introduction, and explicitly accept the gang career. Legacy robbery contracts are closed.';
      }
      case 'property':{
        const bid=str('buildingId'),b=building(bid);if(!b||!['home','playerhome'].includes(b.kind))return 'Choose a residential home.';if(ownsHome(p,bid))return 'You already own this home.';if(bid!=='playerhome'&&this.actors().some(a=>a.id!==p.id&&(a.home===bid||a.ownedHomes?.includes(bid))))return 'That home is occupied. Tulsi Courtyard Home is listed for sale.';if(p.cash+p.bank<25000)return 'A furnished home costs ₹25,000. Save through work or use your bank balance.';if(ownsHome(p,p.home)&&!p.ownedHomes?.includes(p.home))(p.ownedHomes||=[]).push(p.home);const bank=Math.min(p.bank,25000);p.bank-=bank;this.transaction(p,-(25000-bank),'Home purchase: '+b.name);(p.ownedHomes||=[]).push(bid);p.home=bid;endRental(this.state,p);return `You now own ${bid==='playerhome'?'your Aangan apartment':b.name}.`;
      }
      case 'haveChild': return haveOrAdoptChild(this.state,p,c.adopt===true);
      case 'continueLegacy': return continueLegacy(this.state,p,str('childId'));
      case 'workLeave':{
        const kind=str('kind');
        if(kind==='break')return 'Take a break option hata diya gaya hai. Chhutti chahiye to sick/holiday leave lo.';
        if(!['sick','holiday'].includes(kind))return 'Choose sick leave or holiday.';
        const result=requestWorkLeave(this.state,p,kind as 'sick'|'holiday',{daysAhead:num('daysAhead')});
        if(p.taskUntil&&p.workLeave&&p.workLeave.day===Math.floor(this.state.minutes/1440))this.cancelWork(p,'You called in leave.');
        return result;
      }
      case 'socialInfluence':{
        const kind=str('action') as InfluenceKind;
        if(!target||!this.state.npcs[target.id])return 'Choose a resident.';
        if(!['break','skip_work','visit_home','follow','restaurant','hangout','go_to_wait','meet_here','coffee','garden','walk','movie','bar','pub','nightclub','hug'].includes(kind))return 'Choose a social request.';
        return this.influenceNpc(p,target,kind,num('daysAhead'));
      }
      case 'socialPlanCancel':{
        const plan=this.state.socialPlans?.find(v=>v.id===str('planId')&&(v.hostId===p.id||v.guestId===p.id)&&!['finished','cancelled'].includes(v.phase));
        if(!plan)return 'No active social plan found.';
        plan.phase='cancelled';plan.reason='Cancelled by a participant';plan.updatedAt=this.state.minutes;
        for(const id of [plan.hostId,plan.guestId])if(this.state.npcs[id])this.goals.delete(id);
        return 'Social plan cancelled.';
      }
      default:return 'Unknown action.';
    }
  }

  /** DilSe/phone entry point: AI intent wins, authored parser is fallback.
   *  Returns a notice text when an action was executed/refused, else ''. */
  applyAutonomyFromChat(playerId:string,npcId:string,text:string,rawIntent:unknown,aiReply=''):string{
    const p=this.actor(playerId),n=this.state.npcs[npcId];if(!p||!n)return '';
    const aiIntent=sanitiseIntent(rawIntent,TOWN.buildings);
    if(aiIntent?.kind==='refuse')return '';
    const refused=/\b(no|nahi|nahin|cannot|can't|won't|mana|mushkil)\b/i.test(aiReply);
    const intent=aiIntent||(!refused?parseAutonomyRequest(text,TOWN.buildings):undefined);
    if(!intent)return '';
    if(['take_break','skip_work','eat_together','visit_player_home'].includes(intent.kind))
      return this.influenceNpc(p,n,intent.kind==='take_break'?'break':intent.kind==='skip_work'?'skip_work':intent.kind==='visit_player_home'?'visit_home':'restaurant',0);
    return this.executeAutonomy(p,n,intent,'');
  }
  /** Execute an autonomous action the NPC agreed to (AI intent or authored
   *  parser). Game validates trust/consent/safety/schedule, then the NPC
   *  physically walks/drives/taxis there and waits; routine resumes after. */
  executeAutonomy(p:Actor,n:Actor,intent:AutonomyIntent,aiReply=''):string{
    const trust=n.relationships[p.id]?.trust??35,required=AUTONOMY_TRUST[intent.kind];
    const refuse=(why:string)=>`${n.name}: ${why}`;
    if(!this.state.npcs[n.id])return refuse('Ye main nahi kar sakta/sakti.');
    if(n.jailUntil>this.state.minutes||n.hospitalUntil>this.state.minutes||n.needs.health<25)
      return refuse('Abhi meri tabiyat/haalat theek nahi hai, ye nahi ho payega.');
    if(this.state.incidents.some(i=>i.responderId===n.id&&!['resolved','treated','extinguished'].includes(i.status)))
      return refuse('Main abhi ek emergency sambhal raha/rahi hoon, rukna padega.');
    if(trust<required)
      return refuse(`Itna bharosa abhi bana nahi hai (${Math.round(trust)}/100, chahiye ${required}). Pehle thoda aur jaan-pehchan karte hain, phir sochunga/sochungi.`);
    // Resolve destination.
    let buildingId=intent.buildingId;
    if(intent.kind==='go_home')buildingId=n.home;
    if(intent.kind==='visit_player_home')buildingId=p.home;
    if(intent.kind==='return_to_work')buildingId=n.workplace;
    if(!buildingId&&intent.placeText)buildingId=resolvePlace(intent.placeText,TOWN.buildings)?.id;
    const needsPlace=['go_to_place_and_wait','go_to_place','meet_at','call_taxi','drive_to'].includes(intent.kind);
    if(needsPlace&&!buildingId)return refuse('Kaunsi jagah? Naam clear bolo, phir main khud pahunch jaunga/jaungi.');
    const dest=buildingId?building(buildingId):undefined;
    if(needsPlace&&!dest)return refuse('Woh jagah mujhe nahi mil rahi.');
    // Schedule: on duty, a trusted NPC takes an excused break for the favour;
    // otherwise they refuse until shift ends.
    if(this.activeShift(n)&&!['return_to_work','sit','wait_minutes'].includes(intent.kind)){
      if(trust>=75&&!onWorkBreak(n,this.state.minutes)){
        requestWorkLeave(this.state,n,'break',{source:'influence',influencedBy:p.id});
      }else if(!onWorkBreak(n,this.state.minutes)){
        return refuse('Main abhi duty par hoon. Shift khatm hone ke baad bolo, ya break ke liye manao.');
      }
    }
    // New agreement replaces the old one.
    delete n.following;delete n.followUntil;
    for(const plan of this.state.socialPlans||[])
      if(plan.guestId===n.id&&!['finished','cancelled'].includes(plan.phase)){plan.phase='cancelled';plan.reason='Superseded by a new plan';plan.updatedAt=this.state.minutes;}
    this.interruptGoal(n,true);
    const placeName=dest?.name||intent.placeText||'wahan';
    const agree=(extra:string)=>aiReply&&aiReply.length>8?`${aiReply} ${extra}`:`${n.name}: Theek hai ${p.name}, tum par bharosa hai. ${extra}`;
    if(intent.kind==='follow_player'){
      n.following=p.id;n.followUntil=this.state.minutes+(intent.waitMinutes||180);
      this.remember(n,p.id,`I agreed to follow ${p.name} around for a while.`);
      return agree('Main tumhare peeche-peeche chal raha/rahi hoon.');
    }
    if(intent.kind==='return_to_work'){
      delete n.autonomy;
      if(dest)this.setGoal(n,dest.id,dest.interior.spawn,`Returning to work at ${dest.name}`);
      return agree('Main kaam par wapas ja raha/rahi hoon.');
    }
    if(intent.kind==='sit'||intent.kind==='wait_minutes'){
      const zone=buildingId||n.zone;
      n.autonomy={kind:intent.kind,buildingId:zone,placeName:building(zone)?.name||placeName,requestedBy:p.id,
        startedAt:this.state.minutes,arrivedAt:zone===n.zone?this.state.minutes:undefined,phase:zone===n.zone?(intent.kind==='sit'?'sitting':'waiting'):'travel',
        waitUntil:this.state.minutes+(intent.waitMinutes||30)};
      this.remember(n,p.id,`I agreed to ${intent.kind==='sit'?'sit':'wait'} for ${p.name}.`);
      return agree(intent.kind==='sit'?'Baith gaya/gayi, bolo.':'Ruk gaya/gayi hoon, intezaar kar raha/rahi hoon.');
    }
    // Travel kinds.
    const transport=intent.kind==='call_taxi'?'taxi':intent.kind==='drive_to'?'drive':intent.transport;
    n.autonomy={kind:intent.kind,buildingId,placeName,requestedBy:p.id,startedAt:this.state.minutes,
      phase:'travel',transport,
      waitUntil:undefined};
    (n.autonomy as any).waitMinutes=intent.waitMinutes;
    this.remember(n,p.id,`I agreed to go to ${placeName} for ${p.name}${intent.kind==='go_to_place_and_wait'||intent.kind==='meet_at'?' and wait there':''}.`);
    boostSocial(p,n,3);
    if(transport==='taxi'&&buildingId){
      const result=this.taxis.command(n,{type:'bookTaxi',destinationId:buildingId});
      if(n.taxiRideId)return agree(`Taxi bula li hai, main ${placeName} aa raha/rahi hoon${intent.kind==='go_to_place_and_wait'?' aur wahan ruk kar intezaar karunga/karungi':''}. Map par mera status dikhega.`);
      // No taxi available: fall back to own vehicle / walking, never teleport.
      n.autonomy.transport='walk';
      this.autonomyTravel(n);
      return agree(`Taxi nahi mili (${String(result||'busy')}), main khud ${placeName} pahunch raha/rahi hoon.`);
    }
    this.autonomyTravel(n);
    return agree(`Main ${placeName} ki taraf nikal raha/rahi hoon${intent.kind==='go_to_place_and_wait'||intent.kind==='meet_at'?' aur wahan khade hokar tumhara intezaar karunga/karungi':''}.`);
  }
  private autonomyPoint(a:Actor,buildingId:string):Point{
    const b=building(buildingId);if(!b)return{x:12,y:13};
    if(buildingId==='cafe')return{x:10,y:9};
    return b.interior.spawn;
  }
  private autonomyTravel(a:Actor){
    const auto=a.autonomy;if(!auto?.buildingId)return;
    const dest=building(auto.buildingId);if(!dest)return;
    const verb=auto.kind==='visit_player_home'?'Visiting':auto.kind==='go_home'?'Going home to':'Going to';
    this.setGoal(a,dest.id,this.autonomyPoint(a,dest.id),`${verb} ${auto.placeName||dest.name}`);
    a.target=this.autonomyPoint(a,dest.id);a.targetZone=dest.id;
  }
  /** Drive an agreed autonomy action each brain tick: travel, arrive,
   *  wait/sit in place, notify, timeout, then resume normal routine. */
  private autonomyThink(a:Actor):boolean{
    const auto=a.autonomy;if(!auto)return false;
    const requester=this.actor(auto.requestedBy);
    const finish=(note?:string)=>{
      delete a.autonomy;this.goals.delete(a.id);delete a.target;delete a.targetZone;
      if(note&&requester&&this.state.players[requester.id])this.say(requester.id,note);
    };
    if(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<=25){finish();return false;}
    if(a.urgentNeed)return false; // urgent needs interrupt, plan resumes after
    if(auto.phase==='travel'){
      if(this.state.minutes-auto.startedAt>360){finish(`${a.name} ${auto.placeName||'wahan'} nahi pahunch paya/payi, plan cancel ho gaya.`);return false;}
      if(a.taxiRideId||a.ridingVehicleId){a.activity=`Taxi se ${auto.placeName||''} ja raha/rahi hai`;return true;}
      const destId=auto.buildingId!;
      const point=this.autonomyPoint(a,destId);
      const arrived=a.zone===destId&&distance(a,point)<=3.2;
      if(arrived){
        auto.phase=auto.kind==='sit'?'sitting':'waiting';auto.arrivedAt=this.state.minutes;
        const wait=(auto as any).waitMinutes||(auto.kind==='go_to_place'?30:120);
        auto.waitUntil=this.state.minutes+wait;
        this.goals.delete(a.id);
        if(!auto.notified){auto.notified=true;
          if(requester&&this.state.players[requester.id])
            this.say(requester.id,`${a.name} ${auto.placeName||destId} pahunch gaya/gayi hai aur wahan tumhara intezaar kar raha/rahi hai.`);
        }
        a.activity=auto.phase==='sitting'?`Sitting at ${auto.placeName}`:`Waiting at ${auto.placeName} for ${requester?.name||'a friend'}`;
        return true;
      }
      if(!this.goals.has(a.id))this.autonomyTravel(a);
      else a.activity=a.activity.includes(auto.placeName||'')?a.activity:`Going to ${auto.placeName}`;
      return true;
    }
    // waiting / sitting in place
    if(requester&&auto.buildingId&&requester.zone===auto.buildingId&&distance(a,requester)<=4){
      // They met: short together time, then resume routine.
      if(!auto.arrivedAt||this.state.minutes-auto.arrivedAt>=2){
        boostSocial(a,requester,6);
        this.remember(a,requester.id,`We met at ${auto.placeName} as planned.`);
        finish(`${a.name} se ${auto.placeName} par mulaqat ho gayi.`);
        return false;
      }
    }
    if(auto.waitUntil&&this.state.minutes>=auto.waitUntil){
      finish(`${a.name} ne ${auto.placeName||'wahan'} intezaar kiya, ab apne kaam par wapas ja raha/rahi hai.`);
      return false;
    }
    a.activity=auto.phase==='sitting'?`Sitting at ${auto.placeName}`:`Waiting at ${auto.placeName} for ${requester?.name||'a friend'}`;
    return true;
  }
  private influenceNpc(p:Actor,n:Actor,kind:InfluenceKind,daysAhead=0,opts:{buildingId?:string;label?:string;waitOnly?:boolean}={}):string{
    const readiness=influenceReadiness(this.state,p,n,kind);
    if(!readiness.ready)return readiness.reason;
    if(this.activeShift(n)&&!['break','skip_work'].includes(kind))return `${n.name}: Main abhi duty par hoon. Pehle break ya chhutti ke liye bolo, phir saath chalte hain.`;
    if(kind==='break'||kind==='skip_work'){
      const result=requestWorkLeave(this.state,n,kind==='break'?'break':'holiday',{daysAhead,source:'influence',influencedBy:p.id});
      this.interruptGoal(n,true);delete n.following;delete n.followUntil;
      n.activity=kind==='break'?'Taking a break from work':'On holiday';
      this.remember(n,p.id,kind==='break'?`${p.name} persuaded me to take a break and rest.`:`${p.name} persuaded me to skip work and take leave.`);
      boostSocial(p,n,4);
      return `${n.name}: Theek hai, tum par bharosa hai. ${result}`;
    }
    if(kind==='follow'){
      n.following=p.id;n.followUntil=this.state.minutes+180;this.interruptGoal(n,true);
      this.remember(n,p.id,`I agreed to walk with ${p.name} for a while.`);
      return `${n.name}: ${fixSelfGender('Chalo, main tumhare saath chalti/chalta hoon. Teen ghante tak saath rahunga/rahungi.', n.gender)}`;
    }
    const planKind=socialPlanKind(kind)!;
    const buildingId=opts.buildingId&&building(opts.buildingId)?opts.buildingId
      :kind==='visit_home'?p.home:kind==='meet_here'?p.zone
      :AUTONOMY_PLAN_BUILDING[kind]||(p.zone==='town'?'town':p.zone);
    const label=opts.label||({hangout:'Hangout',coffee:'Coffee / chai',garden:'Garden hangout',walk:'Walk together',movie:'Movie night',bar:'Bar',pub:'Pub',nightclub:'Nightclub',hug:'Hug',meet_here:'Milne aana',go_to_wait:'Wahan wait karna'} as Record<string,string>)[kind];
    const plan={id:`social-${Math.floor(this.state.minutes)}-${p.id}-${n.id}`,hostId:p.id,guestId:n.id,kind:planKind,buildingId,phase:'travel' as const,startedAt:this.state.minutes,updatedAt:this.state.minutes,endsAt:this.state.minutes+240,label,waitOnly:!!opts.waitOnly,interaction:kind==='hug'?'hug' as const:undefined,via:'autonomy'};
    (this.state.socialPlans||=[]).push(plan);
    delete n.following;delete n.followUntil;this.interruptGoal(n,true);
    this.remember(n,p.id,kind==='visit_home'?`${p.name} invited me to their home and I agreed.`:kind==='restaurant'?`${p.name} invited me to eat together at Aangan and I agreed.`:`${p.name} invited me to hang out and I agreed.`);
    const place=buildingId==='town'?'Rajwada gardens':building(buildingId)?.name||buildingId;
    return fixSelfGender(opts.waitOnly?`${n.name}: Theek hai, main ${place} jaakar wahan khada/khadi wait karunga/karungi. Tum aa jana.`:`${n.name}: Pakka, main ${place} aa raha/rahi hoon. Tum bhi wahan milo${kind==='restaurant'?' aur apna khana order karna, main apna order karunga/karungi':''}.`, n.gender);
  }
  private socialPlanThink(a:Actor):boolean{
    const plan=this.state.socialPlans?.find(v=>!['finished','cancelled'].includes(v.phase)&&(v.guestId===a.id||v.hostId===a.id));
    if(!plan)return false;
    const host=this.actor(plan.hostId),guest=this.actor(plan.guestId);
    if(!host||!guest||this.state.minutes>plan.endsAt||guest.jailUntil>this.state.minutes||guest.hospitalUntil>this.state.minutes){
      plan.phase='cancelled';plan.reason='Time, health or custody interrupted the plan';plan.updatedAt=this.state.minutes;return false;
    }
    const other=a.id===host.id?guest:host;
    const hostFlat=plan.kind==='visit_home'&&isApartmentBuilding(plan.buildingId)&&host.home===plan.buildingId?flatForActor(host,this.props(plan.buildingId),this.actors())?.id:undefined;
    const point=plan.buildingId==='town'?{x:87,y:74}:plan.kind==='visit_home'?this.anchor(a,'sofa',plan.buildingId,hostFlat):plan.kind==='restaurant'?{x:10,y:9}:building(plan.buildingId)?.interior.spawn||{x:12,y:13};
    const arrived=a.zone===plan.buildingId&&distance(a,point)<=3;
    const together=host.zone===plan.buildingId&&guest.zone===plan.buildingId&&distance(host,guest)<=7;
    if(together){
      if(plan.phase!=='socialize'){plan.phase='socialize';plan.updatedAt=this.state.minutes;plan.endsAt=Math.max(plan.endsAt,this.state.minutes+60);boostSocial(host,guest,10);}
      if(plan.kind==='restaurant'&&!plan.mealStarted){
        plan.mealStarted=true;
        if(this.state.npcs[guest.id])this.restaurant.serve(guest);
        if(this.state.npcs[host.id])this.restaurant.serve(host);
        if(this.state.players[host.id])this.say(host.id,`${guest.name} is here. Sit at a table and order your food; you will eat together.`);
      }
      a.activity=plan.interaction==='hug'?`Hugging ${other.name}`:plan.kind==='restaurant'?`Eating and hanging out with ${other.name}`:plan.kind==='visit_home'?`Hanging out at ${host.name}'s home`:plan.label?`${plan.label} with ${other.name}`:`Hanging out with ${other.name}`;
      if(this.state.minutes-plan.updatedAt>=60){
        plan.phase='finished';plan.updatedAt=this.state.minutes;boostSocial(host,guest,8);
        this.remember(guest,host.id,`We spent a good time together (${plan.kind.replace('_',' ')}).`);
        if(this.state.players[host.id])this.say(host.id,`Your time with ${guest.name} finished. You both feel closer.`);
        this.goals.delete(a.id);
      }
      return true;
    }
    if(!arrived)this.setGoal(a,plan.buildingId,point,plan.waitOnly?`Going to wait at ${building(plan.buildingId)?.name||plan.buildingId}`:plan.kind==='restaurant'?`Going to eat with ${other.name}`:plan.kind==='visit_home'?`Going to ${host.name}'s home`:`Going to ${plan.label||'hang out'} with ${other.name}`);
    else a.activity=plan.waitOnly?`Waiting at ${building(plan.buildingId)?.name||plan.buildingId} for ${other.name}`:`Waiting for ${other.name}`;
    return true;
  }
  private giveGift(p:Actor,targetId:string,item:string,quantity=1,via='person'){
    const target=this.actor(targetId);const info=giftItemInfo(item);
    if(!target||target.id===p.id)return 'Kise gift doge? Paas wale person ko chuno.';
    quantity=Math.floor(clamp(quantity,1,20));
    if(via==='phone'){if(!p.contacts.includes(target.id))return 'Phone par gift bhejne ke liye pehle number exchange karo.';}
    else if(target.zone!==p.zone||distance(p,target)>6)return `${target.name} paas nahi hai — saamne jaakar gift do.`;
    if(!((p.inventory[item]||0)>=quantity))return `Tumhare paas ${quantity} ${info.name} nahi hai.`;
    const hasPet=this.state.animals?.some(a=>a.owner===target.id);
    const d=decideGift(p,target,info,quantity,hasPet);
    const rel=target.relationships[p.id]||=({trust:35,affection:5,attraction:15,status:'acquaintance',memories:[]} as Relationship);
    rel.affection=clamp(rel.affection+d.affection);rel.trust=clamp(rel.trust+d.trust);
    if(!d.accept){this.say(target.id,d.reply);rel.memories=[...(rel.memories||[]),`${p.name} ne ${info.name} gift karna chaha, maine mana kar diya.`].slice(-32);return `${target.name} ne gift mana kar diya.`;}
    p.inventory[item]-=quantity;
    if(d.action==='eat'){target.needs.hunger=clamp(target.needs.hunger+Math.max(info.hunger,info.category==='groceries'?60:25)*quantity);target.needs.water=clamp((target.needs.water??85)+info.water*quantity);target.activity=`Khana kha ${gf(target.gender,'raha','rahi')} hai — ${info.name}`;}
    else if(d.action==='drink'){target.needs.water=clamp((target.needs.water??85)+Math.max(info.water,25)*quantity);target.needs.social=clamp(target.needs.social+4);target.activity=`${info.name} pee ${gf(target.gender,'raha','rahi')} hai`;}
    else if(d.action==='use'){target.needs.health=clamp(target.needs.health+25*quantity);target.activity='Dawai le li — tabiyat behtar';}
    else if(d.action==='wear'){target.inventory[item]=(target.inventory[item]||0)+quantity;if(item.startsWith('clothing:'))wearClothing(target,item.slice(9),this.state.minutes);target.activity=`Naya gift pehna — ${info.name}`;}
    else if(d.action==='sell'){const got=Math.round(info.price*quantity*.4);target.cash+=got;target.activity=`Gift bech diya — ₹${got} mile`;}
    else{target.inventory[item]=(target.inventory[item]||0)+quantity;target.activity=`Khush — ${info.name} gift mila`;}
    if(info.category==='petfood'&&hasPet){const pet=this.state.animals.find(a=>a.owner===target.id);if(pet)pet.hunger=clamp(pet.hunger+40*quantity);}
    target.needs.social=clamp(target.needs.social+5);
    rel.memories=[...(rel.memories||[]),`${p.name} ne mujhe ${quantity>1?quantity+' ':''}${info.name} gift kiya, maine ${d.action==='eat'?'kha liya':d.action==='drink'?'pee liya':d.action==='wear'?'pehen liya':d.action==='sell'?'bech diya':'rakh liya'}.`].slice(-32);
    this.say(target.id,d.reply);
    return `${target.name} ko ${quantity>1?quantity+' ':''}${info.name} gift kiya — ${d.action==='eat'?'kha liya, bhookh mit gayi':d.action==='drink'?'pee liya':d.action==='use'?'dawai le li':d.action==='wear'?'pehen liya':d.action==='sell'?'bech diya':'khush hokar rakh liya'} (affection +${d.affection}).`;
  }
  private buy(p:Actor,item:string,quantity:number){
    const product=SHOP_ITEMS[item as keyof typeof SHOP_ITEMS];if(!product)return 'That item is not sold here.';quantity=Math.floor(clamp(quantity,1,20));
    const places=SHOP_LOCATIONS;
    if(!places[item]?.includes(p.zone))return `Buy ${product.name} at ${places[item]?.map(id=>building(id)?.name).join(' or ')}.`;
    const counter=this.props(p.zone).find(v=>v.kind==='counter');if(counter&&distance(p,standAt(p.zone,{x:counter.x+2,y:counter.y+1},this.props(p.zone)))>8)return 'Walk closer to the service counter.';
    const staff=Object.values(this.state.npcs).find(n=>n.zone===p.zone&&n.workplace===p.zone&&this.activeShift(n));
    const playerStaff=Object.values(this.state.players).find(n=>n.online&&n.workplace===p.zone&&n.zone===p.zone&&this.activeShift(n));
    if(!staff&&!playerStaff&&p.zone!=='hospital')return 'The shop is currently closed or staff are still arriving. Check their working hours.';
    const stock=this.state.stock[p.zone];if(!stock||stock[item]<quantity)return 'Not enough stock. Fresh deliveries arrive each morning.';
    const price=(item==='groceries'||(product.hunger||0)>0||(product.water||0)>0?electionFoodPrice(this.state,product.price):product.price)*quantity;if(p.cash<price)return 'Not enough cash. Withdraw money at the bank or complete a work task.';
    stock[item]-=quantity;this.transaction(p,-price,`Purchased ${quantity} ${product.name}`,undefined,p.zone);p.inventory[item]=(p.inventory[item]||0)+quantity*(item==='groceries'?4:1);
    if(staff){this.transaction(staff,price*.1,'Customer sale','commission');staff.activity='Serving '+p.name;this.remember(staff,p.id,`Served them ${product.name}.`);}
    return `Bought ${quantity} ${product.name} for ₹${price}. ${product.hunger?'Use Eat to enjoy it.':''}`;
  }
  private startWork(p:RichActor,selectedStation?:Prop){
    if(leaveOnDay(p,Math.floor(this.state.minutes/1440)))return 'You are on approved leave today. Rest or enjoy your holiday.';
    if(onWorkBreak(p,this.state.minutes))return 'You are on a break. Work can wait until it ends.';
    const status=workplaceStatus(p,this.state);if(!status.ready)return status.reason;
    const job=CAREERS[p.role!],day=Math.floor(this.state.minutes/1440);
    const station=selectedStation&&isWorkstation(p,selectedStation)?selectedStation:status.station;
    if(p.role==='coder'&&p.zone===p.home&&(!station||!homeDesk(this.state,p,true,station.id)))return 'This home laptop is reserved. Use a free laptop desk.';
    if(p.role==='coder'&&p.zone===p.home&&p.powerCut)return 'Bijli kati hui hai — ghar se remote work nahi hoga. Bills app me bill bharo ya office jao.';
    if(p.role==='coder'&&p.zone===p.home&&beginRemoteWorkDay(p,this.state.minutes))remoteWorkEmail(this.state,p,'approved');
    if(p.workDay!==day){p.workDay=day;p.workCount=0;}
    if(status.action==='collect'){
      const error=beginDeliveryTrip(this.state,p);if(error)return error;
      p.delivery=['grocer','cafe','pharmacy'][(day+(p.workCount||0))%3];
      return `Parcel collected. Deliver it inside ${building(p.delivery)?.name}, then hand it over at the counter.`;
    }
    p.taskZone=p.zone;p.taskStationId=status.action==='field'?undefined:station?.id;p.taskTargetId=status.targetId;
    p.taskUntil=this.state.minutes+12;p.workStarted=this.state.minutes;p.taskProgress=0;
    p.activity=p.role==='coder'&&p.zone===p.home?'Coding at home laptop':status.action==='handoff'?'Handing over a delivery parcel':job.task;
    return `Task started: ${status.action==='handoff'?'Hand over the delivery parcel':job.task}. Stay beside your workstation or field target until the task is complete.`;
  }
  private workRecoveryProblem(p:Actor):string|undefined {
    if(p.needs.health<6||p.hospitalUntil>this.state.minutes||p.jailUntil>this.state.minutes)return 'Recover before continuing work.';
    if((p.intoxication?.blackoutUntil||0)>this.state.minutes||alcoholLevel(p)>=45)return 'Sober up before continuing work.';
    if(p.vehicle||p.ridingVehicleId)return 'Leave your vehicle before continuing work.';
    if(p.needs.energy<3||p.needs.hunger<8||p.needs.water<8)return 'Eat, drink and rest before continuing work.';
  }
  private cancelWork(p:Actor,reason:string){
    employmentTaskFailed(this.state,p);delete p.taskUntil;delete p.workStarted;delete p.taskZone;delete p.taskStationId;delete p.taskTargetId;
    delete p.homeDeskId;
    p.taskProgress=0;p.activity='Work task cancelled';this.say(p.id,'Task cancelled: '+reason);
  }
  private finishWork(p:RichActor){
    const duty=shiftAt(p,p.workStarted??this.state.minutes-12),completedAt=duty&&Math.abs(this.state.minutes-duty.end)<1e-6?duty.end-1e-6:this.state.minutes;
    const recovery=this.workRecoveryProblem(p);
    if(recovery||!duty||p.workDay!==duty.day||!employmentTaskCanComplete(this.state,p)){this.cancelWork(p,recovery||'Your scheduled shift ended before this task could finish.');return;}
    const targetId=p.taskTargetId;
    const homeTask=p.role==='coder'&&p.taskZone===p.home;
    if(homeTask&&(!p.taskStationId||!homeDesk(this.state,p,false,p.taskStationId))){this.cancelWork(p,'Your home laptop is no longer available.');return;}
    delete p.taskUntil;delete p.workStarted;delete p.taskZone;delete p.taskStationId;delete p.taskTargetId;p.taskProgress=0;
    delete p.homeDeskId;
    if(!p.role)return;const job=CAREERS[p.role];
    if(homeTask&&(!isRemoteWorkDay(p,completedAt)||!onShift(p,completedAt))){employmentTaskFailed(this.state,p);p.activity='Work task cancelled';this.say(p.id,'Home task cancelled: work from your approved home laptop during your scheduled shift.');return;}
    if(p.zone!==(p.workplace||job.buildingId)&&!(homeTask&&p.zone===p.home)&&!['courier','police','paramedic','firefighter'].includes(p.role)){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled because you left the workplace.');return;}
    if(p.role==='courier'){
      const vehicleProblem=deliveryVehicleProblem(this.state,p);if(vehicleProblem){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled: '+vehicleProblem);return;}
      if(!p.delivery||p.zone!==p.delivery){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled: bring your parcel to its destination counter.');return;}
      const stock=this.state.stock[p.delivery]||={};stock.ingredients=(stock.ingredients||0)+15;stock.groceries=(stock.groceries||0)+5;
      delete p.delivery;delete p.deliveryTrip;delete p.deliveryVehicleId;
    }
    if(p.role==='paramedic'&&targetId){const victim=this.actor(targetId);if(victim&&victim.needs.health<35){victim.needs.health=clamp(victim.needs.health+25);this.injure(victim,0,'assisted medical call');}}
    if(p.role==='firefighter'&&targetId){const fire=this.state.incidents.find(i=>i.id===targetId);if(fire&&fire.status!=='extinguished')fire.progress+=20;}
    p.workCount=(p.workCount||0)+1;const contracted=employmentDailyPay(p.role,p.employment?.rewards?.level);p.salary=contracted;const overtime=overtimeActiveToday(this.state,p);const wage=overtime?workUnitPay(Math.floor(contracted*SATURDAY_OVERTIME_PAY_MULTIPLIER),Math.min(6,(p.employment!.overtime!.tasksDone||0)+1)):workUnitPay(contracted,p.workCount);this.transaction(p,wage,overtime?'Saturday overtime task (1.5x pay)':'Completed '+job.name+' task','work');const uniformBonus=employmentTaskCompleted(this.state,p,this.employmentHooks());p.needs.energy=clamp(p.needs.energy-5);p.needs.hunger=clamp(p.needs.hunger-3);p.inventory.completedOrders=(p.inventory.completedOrders||0)+1;p.activity='Task completed';
    if(p.role==='barista'){this.state.stock.cafe.ingredients=Math.max(0,this.state.stock.cafe.ingredients-1);this.state.stock.cafe.coffee++;}
    if(p.role==='mechanic'){for(const v of this.state.vehicles)if(distance(v,building('garage')!.door)<8){v.health=clamp(v.health+20);v.fuel=clamp(v.fuel+15);}}
    if(homeTask&&verifyRemoteWorkDay(p,this.state.minutes))remoteWorkEmail(this.state,p,'verified');
    this.say(p.id,`Task complete. Earned ₹${wage}${overtime?' (Saturday overtime 1.5x)':''}${uniformBonus?` + ₹${uniformBonus} uniform bonus`:''}. (${p.workCount}/6 tasks today)`);
  }
  private social(p:Actor,target:Actor,action:string):string{
    if(target.zone!==p.zone||distance(p,target)>4)return 'Meet in person for this interaction. Use phone chat for remote conversation.';
    if(target.jailUntil||target.hospitalUntil||target.needs.health<15)return `${target.name} is not available right now.`;
    if(['talk','greet'].includes(action)){if(!this.conversationProgress(p,target,'A friendly greeting',3))return 'Give the conversation a little time to develop. Talk about something new to get to know each other.';p.needs.social=clamp(p.needs.social+8);target.needs.social=clamp(target.needs.social+8);this.remember(target,p.id,'We stopped and had a friendly conversation.');return `You and ${target.name} share a friendly greeting.`;}
    if(action==='flirt'){const r=this.relation(target,p.id);const eligible=socialEligibility(this.state,p,target,'dating');if(!eligible.ready)return eligible.reason;if(r.trust<35)return `${target.name} wants to know you better first.`;r.affection=clamp(r.affection+5);r.attraction=clamp(r.attraction+6);return 'A respectful flirt; further intimacy needs explicit consent.';}
    if(action==='breakup')return this.relationships.breakup(p,target);
    if(action==='marry'||action==='marriage')return this.relationships.proposeMarriage(p,target);
    const kind=action==='outing'?'date':action;
    if(!['dating','casual','kiss','makeout','private','date','cohabit','shareFinances'].includes(kind))return 'Choose a relationship invitation.';
    return this.relationships.propose(p,target,kind as import('./types').InvitationKind);
  }

  private treatment(p:Actor){
    if(p.zone!=='hospital')return 'Visit the hospital reception.';if(p.needs.health>=95&&!p.hasFever&&!p.rainSickness)return 'You are healthy. No treatment is needed.';cureFever(p);
    const fee=250;if(p.cash>=fee)this.transaction(p,-fee,'Hospital treatment');else p.debt=(p.debt||0)+fee;p.hospitalUntil=this.state.minutes+90;p.activity='Hospital recovery';Object.assign(p,standAt('hospital',{x:9,y:8},this.props('hospital')));return 'Treatment started. Hospital fee ₹250; unpaid care is added to debt.';
  }

  /** Entering a vehicle: own/family/borrowed is normal; someone else's
   * personal vehicle without permission opens a theft case. The owner
   * discovers it, walks to the police station and reports — wanted stars
   * and pursuit start at registration (or instantly if police saw it). */
  private beginVehicleUse(a:Actor,v:Vehicle):VehicleTheftCase|undefined{
    forgetParkedVehicle(this.state,v,a.id);
    // Owner collecting a recovered vehicle completes the return.
    for(const c of this.state.vehicleTheftCases||[])
      if(c.vehicleId===v.id&&c.ownerId===a.id&&c.status==='recovered'){c.status='returned';c.returnedAt=this.state.minutes;delete v.theftCaseId;}
    if(!isVehicleTheft(this.state,a,v))return undefined;
    const owner=this.actor(v.ownerId||'');
    const seenByOwner=!!owner&&owner.zone===a.zone&&(distance(owner,a)<7||this.visible(owner,a));
    const theftCase=startVehicleTheft(this.state,a,v,seenByOwner);
    if(theftCase&&seenByOwner&&owner){
      owner.speech={text:'Chor! Meri gaadi! Police ko bulao!',until:this.state.minutes+3};
      owner.activity='Reporting stolen vehicle at police station';
      this.remember(owner,a.id,`I saw them steal my vehicle ${v.name}.`);
      this.relation(owner,a.id).trust=0;
      this.say(a.id,genderedTemplate(`🚨 ${owner.name} ne tumhe apni gaadi churate dekh liya! Woh police station report karne ja raha/rahi hai.`, owner.gender));
    }
    return theftCase;
  }
  /** Owner's visible trip: check the parking spot, then police station. */
  private vehicleTheftThink(a:RichActor):boolean{
    const theftCase=(this.state.vehicleTheftCases||[]).find(c=>c.ownerId===a.id&&c.status==='owner-reporting');
    if(!theftCase||a.vehicle||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<=25)return false;
    if(a.zone==='police'){a.activity='Filing vehicle theft report';return true;}
    const station=building('police')!;
    this.setGoal(a,'police',station.interior.spawn,'Reporting stolen vehicle at police station');
    return this.goals.has(a.id)||a.activity.includes('Reporting stolen vehicle');
  }
  private registerTheftReport(theftCase:VehicleTheftCase){
    if(theftCase.status!=='owner-reporting')return;
    theftCase.status='reported';theftCase.reportedAt=this.state.minutes;
    const thief=this.actor(theftCase.thiefId),owner=this.actor(theftCase.ownerId);
    const vehicle=this.state.vehicles.find(v=>v.id===theftCase.vehicleId);
    if(owner)owner.activity='Vehicle theft report filed at police station';
    if(!thief)return;
    const severity=this.crimeSeverity(VEHICLE_THEFT_KIND);
    const memory:CrimeMemory={id:uid('case'),kind:VEHICLE_THEFT_KIND,at:this.state.minutes,identified:true,witnessIds:owner?[owner.id]:[],wantedPoints:severity};
    theftCase.crimeMemoryId=memory.id;
    thief.crimeMemory=[...(thief.crimeMemory||[]),memory];
    thief.wanted=clamp(thief.wanted+severity,1,5);
    thief.wantedState={...(thief.wantedState||{}),radioAt:this.state.minutes,lastKnown:{zone:thief.zone,x:thief.x,y:thief.y,at:this.state.minutes},unseenMinutes:0};
    this.state.incidents.push({id:uid('crime'),kind:'crime',x:thief.x,y:thief.y,zone:thief.zone,status:'pursuit',suspectId:thief.id,actorId:theftCase.ownerId,identified:true,crimeKind:VEHICLE_THEFT_KIND,crimeMemoryId:memory.id,vehicleId:theftCase.vehicleId,progress:0,at:this.state.minutes});
    this.news(`${owner?.name||'Owner'} ne vehicle theft ki report likhwayi`,`${vehicle?.name||'Vehicle'} chori ka case darj. ${thief.name} wanted hai — police gaadi recover karne nikli hai.`,thief.id);
    this.say(thief.id,`🚨 ${owner?.name||'Owner'} ne police station me ${vehicle?.name||'gaadi'} chori ki report likhwa di. Wanted ${thief.wanted} star — police peeche hai!`);
    if(owner&&this.state.players[owner.id])this.say(owner.id,`Police ne tumhari ${vehicle?.name||'gaadi'} chori ka case darj kar liya hai.`);
  }
  /** Arrest/recovery: vehicle stays exactly where it is, owner memory now
   * points there so they collect it themselves; case closes on return. */
  private recoverStolenVehicles(thief:Actor){
    for(const theftCase of theftCaseForThief(this.state,thief.id)){
      const vehicle=this.state.vehicles.find(v=>v.id===theftCase.vehicleId);
      theftCase.status='recovered';theftCase.recoveredAt=this.state.minutes;
      if(vehicle){
        if(vehicle.driver===thief.id)delete vehicle.driver;
        delete vehicle.parkingTarget;
        if(vehicle.zone==='town')rememberParkedVehicle(this.state,vehicle,undefined,'police-recovery');
        const owner=this.actor(theftCase.ownerId);
        if(owner)owner.parkedVehicle={vehicleId:vehicle.id,x:vehicle.x,y:vehicle.y,facing:vehicle.facing,at:this.state.minutes};
        if(owner)this.say(owner.id,`✅ Police ne tumhari ${vehicle.name} recover kar li hai. Woh wahi khadi hai jahan mili — jaakar le aao.`);
      }
    }
  }
  private vehicleTheftTick(){
    for(const theftCase of this.state.vehicleTheftCases||[]){
      const owner=this.actor(theftCase.ownerId),thief=this.actor(theftCase.thiefId);
      const vehicle=this.state.vehicles.find(v=>v.id===theftCase.vehicleId);
      if(!vehicle||!owner||!thief)continue;
      if(theftCase.status==='undiscovered'){
        const ownerSeesThief=owner.zone===thief.zone&&thief.vehicle===vehicle.id&&(distance(owner,thief)<7||this.visible(owner,thief));
        const ownerAtSpot=owner.zone==='town'&&distance(owner,theftCase.lastParked)<2.5
          &&!(vehicle.zone==='town'&&distance(vehicle,theftCase.lastParked)<2.5&&!vehicle.driver);
        if(ownerSeesThief){
          discoverTheft(this.state,theftCase,true);
          owner.speech={text:'Chor! Meri gaadi! Police ko bulao!',until:this.state.minutes+3};
          this.say(thief.id,genderedTemplate(`🚨 ${owner.name} ne tumhe uski gaadi me dekh liya! Woh police station report karne ja raha/rahi hai.`, owner.gender));
        }else if(ownerAtSpot||this.state.minutes-theftCase.stolenAt>=THEFT_DISCOVERY_MINUTES){
          discoverTheft(this.state,theftCase,false);
          if(this.state.players[owner.id])this.say(owner.id,`Tumhari ${vehicle.name} jahan park ki thi wahan nahi hai! Police station jaakar report likhwao.`);
          else owner.speech={text:fixSelfGender('Meri gaadi gayab hai! Police station ja raha hoon.', owner.gender),until:this.state.minutes+3};
        }
      }
      if(theftCase.status==='owner-reporting'){
        // NPC owner registers on reaching the station; a player owner who
        // was robbed gets the case registered after the same short delay.
        if(owner.zone==='police'&&this.state.minutes>=(theftCase.reportAt||0))this.registerTheftReport(theftCase);
        else if(this.state.players[owner.id]&&this.state.minutes>=(theftCase.reportAt||0)+10)this.registerTheftReport(theftCase);
      }
      if(theftCase.status==='reported'&&!vehicle.driver&&vehicle.zone==='town'){
        // Police find the abandoned stolen vehicle: recover it in place.
        const officer=Object.values(this.state.npcs).find(o=>this.capableOfficer(o)&&o.zone==='town'&&distance(o,vehicle)<3);
        if(officer)this.recoverStolenVehicles(thief);
      }
    }
    // Rare autonomous NPC (gang) theft at night — same report/wanted flow.
    // shouldNpcStealVehicle only ever fires 23:00-04:00 for gang residents;
    // gate on that before scanning every vehicle for every resident.
    const theftMinute=mod(this.state.minutes,1440);
    for(const npc of (theftMinute>=1380||theftMinute<240)?(this.tickNpcs||Object.values(this.state.npcs)):[]){
      if(npc.zone!=='town'||npc.vehicle||!npc.gangResident)continue;
      const vehicle=this.state.vehicles.find(v=>!v.driver&&v.zone==='town'&&distance(v,npc)<2.5&&shouldNpcStealVehicle(this.state,npc,v));
      if(!vehicle)continue;
      const theftCase=this.beginVehicleUse(npc,vehicle);
      if(!theftCase)continue;
      vehicle.driver=npc.id;npc.vehicle=vehicle.id;npc.x=vehicle.x;npc.y=vehicle.y;
      const base=building(npc.home);
      if(base)this.setGoal(npc,'town',base.door,'Driving stolen '+vehicle.name);
      else npc.activity='Driving stolen '+vehicle.name;
    }
    // NPC thief parks the stolen vehicle after the joyride; it stays there.
    for(const theftCase of this.state.vehicleTheftCases||[]){
      const thief=this.state.npcs[theftCase.thiefId],vehicle=this.state.vehicles.find(v=>v.id===theftCase.vehicleId);
      if(thief&&vehicle&&vehicle.driver===thief.id&&this.state.minutes-theftCase.stolenAt>=25){
        this.leaveCommuterCar(thief);this.goals.delete(thief.id);thief.activity='Walking away';
      }
    }
  }
  private vehicle(p:Actor,id:string){
    if(p.vehicle){const v=this.state.vehicles.find(v=>v.id===p.vehicle);if(v){delete v.driver;delete v.parkingTarget;if(v.zone==='town')rememberParkedVehicle(this.state,v,undefined,p.id);}delete p.vehicle;if(p.zone==='town'){let exit=standAt('town',{x:p.x+1.8,y:p.y});p.x=exit.x;p.y=exit.y;}p.activity='Parked vehicle';return 'Vehicle parked.';}
    if(p.zone!=='town')return 'Vehicles can be used outdoors.';
    const v=this.state.vehicles.find(v=>v.id===id)||this.state.vehicles.filter(v=>!v.driver).sort((a,b)=>distance(a,p)-distance(b,p))[0];if(!v||distance(v,p)>3)return 'Move next to an unoccupied vehicle.';if(v.driver)return 'That vehicle is occupied.';
    if(activePatelRepair(this.state,v.id))return 'Gaadi Patel Motors repair bay me locked hai — repair khatam hone do.';
    if(!canDriveVehicle(this.state,p,v))return v.companyId&&assignedCompanyVehicle(this.state,p)?.id!==v.id?'This workplace vehicle is assigned to another employee.':p.delivery&&v.id!==p.deliveryVehicleId?'Delivery jobs strictly require your assigned workplace vehicle.':'Emergency vehicles require the relevant service job.';
    const theft=this.beginVehicleUse(p,v);delete v.parkingTarget;v.driver=p.id;p.vehicle=v.id;p.x=v.x;p.y=v.y;p.activity='Driving '+v.name;
    if(theft){const owner=this.actor(v.ownerId||'');return genderedTemplate(`Driving ${v.name}. Ye ${owner?.name||'kisi aur'} ki gaadi hai bina permission — owner police station jaakar report karega/karegi, phir wanted star lagega.`, owner?.gender);}
    return `Driving ${v.name}. Use movement controls; interact again to park.`;
  }
  private visible(observer:Actor,target:Actor){
    if(observer.zone!==target.zone||observer.needs.health<15||observer.hospitalUntil||observer.jailUntil)return false;
    const m=mod(this.state.minutes,1440),night=m<360||m>=1140;
    // A wanted face is known to every officer: wider sight, and no facing
    // blind spot at close range (patrolling beside a 3-star suspect counts).
    const policeSight=observer.job==='Police officer'&&target.wanted>=1;
    const radius=(observer.zone!=='town'?9:policeSight?(night?10:17):night?5:13)*(observer.zone==='town'?this.weather().visibility:1);
    if(distance(observer,target)>radius)return false;
    if(distance(observer,target)>3&&!(policeSight&&distance(observer,target)<=9)){const f:Record<string,Point>={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}};const d=f[observer.facing]||f.down;if((target.x-observer.x)*d.x+(target.y-observer.y)*d.y<0)return false;}
    return lineOfSight(observer.zone,observer,target,this.props(observer.zone));
  }
  private canRespondToBurglary(observer:Actor){
    return observer.zone==='town'&&this.capableOfficer(observer);
  }
  private capableOfficer(officer:Actor){return officer.job==='Police officer'&&officer.needs.health>30&&officer.jailUntil<=this.state.minutes&&officer.hospitalUntil<=this.state.minutes&&!npcNeedsRecovery(officer)&&alcoholLevel(officer)<20;}
  private activeCrimeEvidence(incident:Incident,suspect:Actor){
    if(incident.crimeKind?.startsWith('burglary'))return !!this.state.underworld?.attempts[suspect.id]&&this.state.underworld.attempts[suspect.id].crimeMemoryId===incident.crimeMemoryId;
    if(/drug|gang contraband/.test(incident.crimeKind||''))return (suspect.inventory.gang_drugs||0)>0||suspect.gangMission?.kind==='lab'&&suspect.gangMission.progress>0;
    return false;
  }
  private recordCrime(p:Actor,kind:string,targetId?:string){
    if(isMinor(p)){p.wanted=0;return false;} // kids/teens: no wanted, no jail
    // The police and civilian witness pool is the saved resident roster only;
    // connected players and temporary visitors cannot create a police report.
    const witnesses=Object.values(this.state.npcs).filter(n=>n.id!==p.id&&this.visible(n,p));
    const police=witnesses.filter(n=>this.capableOfficer(n));const identified=police.length>0||kind==='atm robbery',localBurglary=kind.startsWith('burglary');
    for(const n of witnesses){this.remember(n,p.id,`I personally saw them commit ${kind}.`);this.relation(n,p.id).trust=clamp(this.relation(n,p.id).trust-25);}
    const severity=this.crimeSeverity(kind);
    if(identified){p.wanted=clamp(p.wanted+severity,1,5);p.wantedState={...(p.wantedState||{}),lastSeenAt:this.state.minutes,lastKnown:{zone:p.zone,x:p.x,y:p.y,at:this.state.minutes},radioAt:this.state.minutes,unseenMinutes:0};this.news(`${p.name} wanted after ${kind}`,`Police personally witnessed ${p.name} near ${p.zone==='town'?'the street':building(p.zone)?.name}. Patrols are pursuing the suspect.`,p.id);}
    else if(!localBurglary&&(witnesses.length||['atm robbery','arson'].includes(kind))){this.news('Police investigate a local incident',`${kind} was reported near ${p.zone==='town'?'a town street':building(p.zone)?.name}. The suspect has not been identified.`);}
    const availableOfficer=(n:Actor)=>n.needs.health>30&&!n.hospitalUntil&&!n.jailUntil&&!npcNeedsRecovery(n)&&!this.gangCombat.busy(n)&&!this.state.incidents.some(i=>i.responderId===n.id&&!['resolved','treated','extinguished'].includes(i.status));
    const nearbyPolice=localBurglary&&p.zone==='town'?Object.values(this.state.npcs).filter(n=>this.canRespondToBurglary(n)&&distance(n,p)<=BURGLARY_NOTICE_RADIUS):[];
    const localOfficers=nearbyPolice.filter(availableOfficer);
    const responder=(police.filter(availableOfficer).length?police.filter(availableOfficer):localBurglary?localOfficers:identified?Object.values(this.state.npcs).filter(n=>this.capableOfficer(n)&&availableOfficer(n)):[]).sort((a,b)=>distance(a,p)-distance(b,p))[0];
    const memoryId=uid('case');
    const memory:CrimeMemory={id:memoryId,kind,at:this.state.minutes,identified,witnessIds:witnesses.map(n=>n.id),wantedPoints:severity,...(!identified&&witnesses.length&&!localBurglary?{reportAt:this.state.minutes+3}:{})};
    const history=[...(p.crimeMemory||[]),memory];
    // Active evidence cannot disappear just because old personal history rolls over.
    const active=history.filter(item=>item.identified&&item.resolvedAt===undefined),archive=history.filter(item=>!active.includes(item));
    const archiveCount=Math.max(0,80-active.length);
    p.crimeMemory=[...(archiveCount?archive.slice(-archiveCount):[]),...active].sort((a,b)=>a.at-b.at);
    // A burglary is a personal record until a real officer sees it or is
    // close enough to investigate. Do not create a town-wide dispatch for an
    // attempt no officer has encountered.
    if(localBurglary&&!identified&&!nearbyPolice.length)return false;
    const prior=this.state.incidents.find(i=>i.kind==='crime'&&i.suspectId===p.id&&i.identified&&!['resolved','treated'].includes(i.status));
    if(prior&&identified){prior.crimeKind=kind;prior.x=p.x;prior.y=p.y;prior.zone=p.zone;return true;}
    this.state.incidents.push({id:uid('crime'),kind:'crime',x:p.x,y:p.y,zone:p.zone,status:identified?'pursuit':'investigating',suspectId:p.id,actorId:targetId,identified,responderId:responder?.id,crimeKind:kind,crimeMemoryId:memoryId,progress:0,at:this.state.minutes});
    return identified;
  }
  private reportObservedBurglaryAttempts(){
    for(const [suspectId,attempt] of Object.entries(this.state.underworld?.attempts||{})){
      const suspect=this.state.players[suspectId],memory=suspect?.crimeMemory?.find(row=>row.id===attempt.crimeMemoryId);
      if(!suspect||suspect.online===false||!memory||memory.resolvedAt!==undefined||suspect.zone!=='town')continue;
      if(this.state.incidents.some(row=>row.kind==='crime'&&row.crimeMemoryId===memory.id&&!['resolved','treated','extinguished'].includes(row.status)))continue;
      const officers=Object.values(this.state.npcs).filter(actor=>this.canRespondToBurglary(actor)&&distance(actor,suspect)<=BURGLARY_NOTICE_RADIUS).sort((a,b)=>distance(a,suspect)-distance(b,suspect));
      if(!officers.length)continue;
      const available=officers.find(actor=>!this.gangCombat.busy(actor)&&!this.state.incidents.some(row=>row.responderId===actor.id&&!['resolved','treated','extinguished'].includes(row.status)));
      const incident:Incident={id:uid('crime'),kind:'crime',x:suspect.x,y:suspect.y,zone:suspect.zone,status:'investigating',suspectId:suspect.id,identified:false,responderId:available?.id,crimeKind:memory.kind,crimeMemoryId:memory.id,progress:0,at:this.state.minutes};
      this.state.incidents.push(incident);
      const witness=officers.find(actor=>this.visible(actor,suspect));
      if(witness){
        this.identifyCrime(incident,suspect,witness);
        // Keep an eligible nearby responder when possible. The witness may
        // already be handling another call; a confirmed identity can be
        // assigned to the next available officer on the following incident tick.
        if(available)incident.responderId=available.id;else delete incident.responderId;
      }
    }
  }
  /** Wanted >= 1 always gets a police response. An officer who can see the
   * suspect triggers it instantly; otherwise radio dispatch sends officers
   * to the last-known location after a short delay (never perfect tracking). */
  private dispatchWantedSuspects(gm:number){
    for(const suspect of this.actors()){
      if(suspect.online===false||suspect.jailUntil>this.state.minutes||suspect.hospitalUntil>this.state.minutes)continue;
      // Civilian witnesses report what they saw a few minutes later.
      for(const memory of suspect.crimeMemory||[]){
        if(memory.identified||memory.resolvedAt!==undefined||!memory.reportAt||memory.reportAt>this.state.minutes||!memory.witnessIds.length)continue;
        memory.identified=true;delete memory.reportAt;
        suspect.wanted=clamp(suspect.wanted+(memory.wantedPoints||1),1,5);
        suspect.wantedState={...(suspect.wantedState||{}),radioAt:this.state.minutes+1,lastKnown:{zone:suspect.zone,x:suspect.x,y:suspect.y,at:this.state.minutes}};
        this.news(`${suspect.name} wanted after witness report`,`A witness reported ${memory.kind} and identified ${suspect.name}. Police are responding to the last known location.`,suspect.id);
      }
      if(suspect.wanted<1)continue;
      const ws=suspect.wantedState||={};
      // Track suspect speed for stopped/cornered arrest checks.
      if(ws.prevZone===suspect.zone&&ws.prevX!==undefined&&gm>0)ws.speed=Math.hypot(suspect.x-ws.prevX,suspect.y-(ws.prevY||0))/gm;
      ws.prevX=suspect.x;ws.prevY=suspect.y;ws.prevZone=suspect.zone;
      const seer=Object.values(this.state.npcs).find(o=>this.capableOfficer(o)&&this.visible(o,suspect));
      if(seer){
        ws.lastSeenAt=this.state.minutes;ws.unseenMinutes=0;ws.radioAt=this.state.minutes;
        ws.lastKnown={zone:suspect.zone,x:suspect.x,y:suspect.y,at:this.state.minutes};
      }else if((this.state.vehicleTheftCases||[]).some(c=>c.thiefId===suspect.id&&c.status==='reported')){
        // A registered vehicle-theft case does not decay while the vehicle
        // is unrecovered: police keep looking until arrest/recovery.
        ws.unseenMinutes=0;
      }else{
        // Hiding indoors / outrunning police sheds stars over time.
        ws.unseenMinutes=(ws.unseenMinutes||0)+gm*(suspect.zone!=='town'?2:1);
        if(ws.unseenMinutes>=decayMinutes(suspect.wanted)){
          suspect.wanted=Math.max(0,suspect.wanted-1);ws.unseenMinutes=0;
          const oldest=(suspect.crimeMemory||[]).find(m=>m.identified&&m.resolvedAt===undefined);
          if(oldest)oldest.resolvedAt=this.state.minutes;
          if(suspect.wanted===0){
            for(const m of suspect.crimeMemory||[])m.resolvedAt??=this.state.minutes;
            for(const i of this.state.incidents)if(i.kind==='crime'&&i.suspectId===suspect.id&&i.identified){i.status='resolved';delete i.responderId;}
            this.say(suspect.id,'You shook the police. Wanted level cleared — stay out of trouble.');
            delete suspect.wantedState;continue;
          }
          this.say(suspect.id,`Police lost your trail for a while. Wanted level down to ${suspect.wanted} star${suspect.wanted>1?'s':''}.`);
        }
      }
      if(this.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===suspect.id&&row.identified&&!['resolved','treated','extinguished'].includes(row.status)))continue;
      if(ws.radioAt===undefined)ws.radioAt=this.state.minutes+1; // legacy/unknown source: radio delay, then dispatch
      if(ws.radioAt>this.state.minutes&&!seer)continue;
      const memory=[...(suspect.crimeMemory||[])].reverse().find(row=>row.identified&&row.resolvedAt===undefined);
      const known=ws.lastKnown||{zone:suspect.zone,x:suspect.x,y:suspect.y,at:this.state.minutes};
      const existing=this.state.incidents.find(row=>row.kind==='crime'&&row.suspectId===suspect.id&&row.identified);
      // A witnessing officer already on a gang raid/clash keeps that duty:
      // they still identify the suspect, but are never assigned as the
      // ordinary pursuit responder.
      const responder=seer&&!this.gangCombat.busy(seer)?seer:undefined;
      if(existing){existing.x=known.x;existing.y=known.y;existing.zone=known.zone;existing.status='pursuit';existing.progress=0;existing.at=this.state.minutes;if(responder)existing.responderId=responder.id;}
      else this.state.incidents.push({id:uid('crime'),kind:'crime',x:known.x,y:known.y,zone:known.zone,status:'pursuit',suspectId:suspect.id,identified:true,responderId:responder?.id,crimeKind:memory?.kind||'wanted suspect',crimeMemoryId:memory?.id,progress:0,at:this.state.minutes});
    }
  }
  /** Direct pursuit movement: road path to an intercept point, no parking
   * manoeuvre. The vehicle follows the officer in followGoal. */
  private pursuitGoal(a:Actor,zone:string,point:Point,activity:string){
    const key=`pursuit:${zone}:${Math.round(point.x)}:${Math.round(point.y)}:${activity}`;
    const old=this.goals.get(a.id);if(old?.key===key)return;
    // Repath hysteresis: suspect shuffling a tile or two (or a fresh
    // intercept point every tick) must not restart the path — keep the
    // current route, smooth the target point, repath at most ~twice a
    // game-minute unless the target genuinely moved away.
    if(old?.chase&&old.zone===zone&&old.activity===activity){
      const moved=distance(old.point,point);
      const arrived=!old.path.length&&distance(a,point)<(a.vehicle?3.2:2);
      if(arrived||(old.path.length&&(moved<(a.vehicle?3:2)||this.state.minutes<(old.repathAt||0)))){
        old.point={x:old.point.x+(point.x-old.point.x)*.35,y:old.point.y+(point.y-old.point.y)*.35};
        // Reported target is the exact last-seen/intercept point, never
        // the smoothed route point (which lagged ~3 tiles behind).
        a.target={x:point.x,y:point.y};a.targetZone=zone;return;
      }
    }
    // Cross-zone first leg: an officer indoors heads for their own exit
    // spawn, an officer outdoors for the destination door. (Building
    // ('town') has no door, so the old code routed indoor officers to
    // the suspect/car's town coordinates inside their home interior and
    // they never got out.)
    const local=a.zone===zone?point:a.zone!=='town'?building(a.zone)!.interior.spawn:building(zone)?.door||point;
    let path:Point[];
    if(zone==='town'&&a.zone==='town'&&!a.vehicle){
      // Foot pursuit avoids buildings, hedges and street props, and aims
      // at a reachable stand point beside the target (patrol-car bay),
      // falling back to the carriageway point nearest the target.
      const target=standAt('town',point,this.props('town'));
      path=findPath('town',a,target,this.props('town'));
      if(!path.length)path=findPath('town',a,roadPointNear(point),this.props('town'));
      if(!path.length){
        const egress=nearestOpenTownPoint(a,this.props('town'));
        const rest=findPath('town',egress,target,this.props('town'));
        path=rest.length?[egress,...rest]:[egress];
      }
    }else if(zone==='town'&&a.zone==='town'){
      path=findPath('town',a,closestOnRoad(point),undefined,true);
      if(!path.length)path=driveRoute(a,point);
    }else{
      path=findPath(a.zone,a,local,this.props(a.zone));
    }
    if(!path.length){this.setGoal(a,zone,point,activity);return;}
    this.goals.set(a.id,{zone,point:{...point},activity,path,key,chase:true,repathAt:this.state.minutes+.6,heading:old?.heading});
    a.target={x:point.x,y:point.y};a.targetZone=zone;a.activity=(a.vehicle?'Driving':'Running')+' · '+activity;
  }
  private identifyCrime(incident:Incident,suspect:Actor,officer:Actor){
    if(incident.identified||suspect.jailUntil>this.state.minutes||suspect.hospitalUntil>this.state.minutes)return;
    const memory=suspect.crimeMemory?.find(record=>record.id===incident.crimeMemoryId);
    if(memory?.resolvedAt!==undefined){incident.status='resolved';return;}
    incident.identified=true;incident.status='pursuit';incident.responderId=officer.id;
    suspect.wanted=clamp(suspect.wanted+(memory?.wantedPoints||this.crimeSeverity(incident.crimeKind||'')),1,5);
    if(memory){memory.identified=true;memory.witnessIds=[...new Set([...memory.witnessIds,officer.id])];}
    this.remember(officer,suspect.id,`I identified them while checking ${incident.crimeKind||'a reported crime'}.`);
    this.relation(officer,suspect.id).trust=clamp(this.relation(officer,suspect.id).trust-25);
    this.news(`${suspect.name} identified during police investigation`,`A town officer saw ${suspect.name} near ${incident.zone==='town'?'the reported street':building(incident.zone)?.name||'the reported location'} and is pursuing them.`,suspect.id);
  }
  private crime(p:RichActor,kind:string,targetId:string){
    if(p.lastCrime!==undefined&&this.state.minutes-p.lastCrime<8)return 'Wait before attempting another crime.';
    let target=this.actor(targetId);const b=building(p.zone);
    if(kind==='assault'||kind==='shoot'){
      if(!target||target.id===p.id||target.zone!==p.zone)return 'Choose a nearby person.';
      if(this.state.players[target.id]&&!this.state.pvp)return 'Player-target damage is disabled in this private town.';
      const gun=kind==='shoot'||p.inventory.pistol>0;if(distance(p,target)>(gun?10:2.5)||!lineOfSight(p.zone,p,target,this.props(p.zone)))return 'The target is out of reach or behind an obstruction.';
      if(gun){if(!p.inventory.pistol||!p.inventory.ammo)return 'A pistol and ammunition are required.';p.inventory.ammo--;recordBurst(this.state,p,target,{shots:1,hits:1,damagePerHit:65,side:'player'});}
      p.lastCrime=this.state.minutes;this.gangCombat.recordHit(p,target,gun?65:30);this.injure(target,gun?65:30,'assault');p.activity=gun?'Firing a weapon':'Fighting';const seen=this.recordCrime(p,gun?'gun assault':'assault',target.id);return `${target.name} was injured. ${seen?'Police witnessed it and are pursuing you.':'Your identity is not known to police.'}`;
    }
    if(kind==='arson'){
      const location=b||TOWN.buildings.find(v=>distance(v.door,p)<4);if(!location)return 'Move inside a building or near its entrance before attempting arson.';
      if(location.id==='playerhome')return 'Fire safety prevents setting the community shelter on fire.';p.lastCrime=this.state.minutes;const result=this.proposeEvent({kind:'fire',buildingId:location.id});if(!result.includes('physical fire'))return result;this.recordCrime(p,'arson');return 'A fire has started. Firefighters will respond; residents are at risk.';
    }
    if(kind==='vehicle'){
      const v=this.state.vehicles.find(v=>v.id===targetId)||this.state.vehicles.find(v=>v.zone===p.zone&&distance(v,p)<3);if(!v||v.driver||p.zone!=='town'||distance(v,p)>3)return 'Move next to an unattended vehicle.';
      if(activePatelRepair(this.state,v.id))return 'Gaadi Patel Motors repair bay me locked hai.';
      if(['ambulance','fireengine','police'].includes(v.kind))return 'Emergency service vehicles are secured.';p.lastCrime=this.state.minutes;const theft=this.beginVehicleUse(p,v);v.driver=p.id;p.vehicle=v.id;p.x=v.x;p.y=v.y;p.activity='Driving '+v.name;
      if(!theft)return `Driving ${v.name} — tumhari apni / permission wali gaadi hai, chori nahi.`;
      const owner=this.actor(v.ownerId||'');const policeSaw=Object.values(this.state.npcs).some(n=>this.capableOfficer(n)&&this.visible(n,p));
      if(policeSaw)this.recordCrime(p,VEHICLE_THEFT_KIND,v.ownerId);
      return `Stole ${v.name}. ${policeSaw?'Police ne dekh liya — pursuit shuru!':genderedTemplate(`${owner?.name||'Owner'} ko pata chalte hi woh police station jaakar report karega/karegi, phir wanted star lagega.`, owner?.gender)}`;
    }
    if(kind==='atm'){
      if(p.zone!=='bank'&&(p.zone!=='town'||Math.min(distance(p,building('bank')!.door),distance(p,STREET_PROPS[0]))>4))return 'Move to the bank ATM.';
      const stock=this.state.stock.bank,amount=Math.min(350,stock.cash??2500);if(amount<=0)return 'The ATM is empty. Wait for a cash delivery.';stock.cash=(stock.cash??2500)-amount;p.lastCrime=this.state.minutes;this.transaction(p,amount,'ATM robbery');this.recordCrime(p,'atm robbery');return `Took ₹${amount}. The ATM alarm triggered an investigation.`;
    }
    if(kind==='robbery'||kind==='home'||kind==='shop'){
       if(target){if(target.zone!==p.zone||distance(target,p)>2.8)return 'Move close to the person.';if(this.state.players[target.id]&&!this.state.pvp)return 'Player-target theft is disabled.';const amount=Math.min(target.cash,200);if(amount<=0)return 'They have no cash.';target.cash-=amount;this.transaction(p,amount,'Mugging');p.lastCrime=this.state.minutes;const seen=this.recordCrime(p,'robbery',target.id);this.remember(target,p.id,'They robbed me.');this.relation(target,p.id).trust=0;return `Stole ₹${Math.round(amount)} from ${target.name}. ${seen?'Police witnessed it and are pursuing you.':'Your identity is not known to police.'}`;}
      if(!b||['landmark','playerhome'].includes(b.kind)||p.zone===p.home)return 'Enter another home or a shop to attempt a robbery.';
      if(isNight(this.state.minutes))return this.underworld.command(p,{type:'searchLoot'});
       const stash=this.state.stock[b.id];const amount=Math.min(stash?.cash??350,Math.floor(500*heistNightLootMultiplier(p.inventory,this.state.minutes)));if(amount<=0)return 'There is no cash left here.';p.lastCrime=this.state.minutes;if(stash)stash.cash=(stash.cash??350)-amount;this.transaction(p,amount,'Robbery at '+b.name);const officerSaw=Object.values(this.state.npcs).some(n=>n.id!==p.id&&this.capableOfficer(n)&&this.visible(n,p));if(officerSaw&&(p.inventory.smoke_grenade||0)>0){p.inventory.smoke_grenade--;return `Stole ₹${amount} from ${b.name}. Your smoke grenade covered your escape before police could identify you.`;}const seen=this.recordCrime(p,'robbery');return `Stole ₹${amount} from ${b.name}. ${seen?'Police witnessed it and are pursuing you.':'Nearby witnesses may report you to police.'}`;
    }
    return 'Choose robbery, ATM robbery, assault, vehicle theft or arson.';
  }
  private emergencyCall(caller:Actor,c:Command):string {
    const service=c.service;if(service!=='police'&&service!=='ambulance')return 'Choose Police or Ambulance.';
    const target=c.targetId?this.actor(String(c.targetId)):caller;
    if(!target||target!==caller&&(target.zone!==caller.zone||distance(caller,target)>12||!lineOfSight(caller.zone,caller,target,this.props(caller.zone))))return 'Select someone within 12 tiles in the same zone and line of sight.';
    if(target.hospitalUntil>this.state.minutes)return 'Hospital care is already in progress.';
    if(target.jailUntil>this.state.minutes)return 'Police custody includes medical care; contact station staff.';
    const calls=this.state.emergencyCalls||=[];
    // A crew that came, gave first aid / left without transporting must not
    // strand the patient: stale calls (incident treated/resolved/gone) are
    // closed here so 108 can be booked again immediately from Contacts.
    for(const call of calls)if(call.status!=='resolved'){const inc=this.state.incidents.find(i=>i.id===call.incidentId);if(!inc||['treated','resolved','extinguished'].includes(inc.status))call.status='resolved';}
    const existing=calls.find(call=>call.service===service&&call.status!=='resolved'&&(service==='ambulance'?call.actorId===target.id:call.zone===target.zone&&distance(call.point,target)<12));
    if(existing){
      if(service==='ambulance'){const incident=this.state.incidents.find(i=>i.id===existing.incidentId);if(incident)incident.hospitalTransport=true;}
      return `${service==='police'?'Police':'Ambulance'} already responding; ${existing.status}.`;
    }
    if(service==='ambulance'&&target.needs.health>=80)return 'No medical treatment is needed.';
    // Injured patients can always re-book 108: if the first ambulance left
    // without picking them up, the 30-minute cooldown must not block care.
    if(service==='ambulance'&&target.needs.health<80&&caller.emergencyCooldowns)delete caller.emergencyCooldowns.ambulance;
    else if((caller.emergencyCooldowns?.[service]||0)>this.state.minutes)return 'Please wait for the 30-minute service call cooldown.';
    caller.emergencyCooldowns||={};caller.emergencyCooldowns[service]=this.state.minutes+30;
    let incident:Incident;
    if(service==='ambulance'){this.injure(target,0,'requested medical assistance');incident=this.state.incidents.find(i=>i.kind==='injury'&&i.actorId===target.id&&!['treated','resolved'].includes(i.status))!;incident.hospitalTransport=true;}
    else {incident={id:uid('report'),kind:'crime',zone:target.zone,x:target.x,y:target.y,identified:false,status:'investigating',crimeKind:'reported violence',progress:0,at:this.state.minutes};this.state.incidents.push(incident);}
    const auto=calls.find(call=>call.service===service&&call.incidentId===incident.id);
    if(auto){auto.callerId=caller.id;return 'Ambulance queued for dispatch.';}
    calls.push({id:uid('call'),callerId:caller.id,service,actorId:service==='ambulance'?target.id:undefined,zone:target.zone,point:{x:target.x,y:target.y},at:this.state.minutes,status:'queued',incidentId:incident.id,severity:100-target.needs.health});
    return `${service==='police'?'Police':'Ambulance'} queued for dispatch.`;
  }
  private gangFatalBlow(attacker:Actor,target:Actor):boolean{
    if(!this.state.npcs[target.id]||isProtectedFromGangDeath(this.state,target))return false;
    if(Math.random()>=GANG_FATALITY_CHANCE)return false;
    const gang=attacker.gangResident?.gang||attacker.gangCareer?.gang;
    this.goals.delete(target.id);this.inputs.delete(target.id);
    const obituary=processNpcDeath(this.state,target,'gang_violence',{killerId:attacker.id,location:target.zone==='town'?'Indore streets':building(target.zone)?.name||target.zone});
    if(!obituary)return false;
    this.state.incidents.push({id:uid('murder'),kind:'crime',crimeKind:'murder',x:target.x,y:target.y,zone:target.zone,actorId:target.id,suspectId:attacker.id,identified:true,status:'pursuit',progress:0,at:this.state.minutes});
    this.recordCrime(attacker,'murder',target.id);attacker.wanted=5;
    attacker.wantedState={...(attacker.wantedState||{}),lastSeenAt:this.state.minutes,lastKnown:{zone:attacker.zone,x:attacker.x,y:attacker.y,at:this.state.minutes},radioAt:this.state.minutes,unseenMinutes:0};
    if(gang)this.gangCombat.heat(gang,25);
    publishGangDeathNews(this.state,obituary);
    return true;
  }
  private injure(a:Actor,damage:number,reason:string){
    a.needs.health=clamp(a.needs.health-damage);
    if(a.hospitalUntil>this.state.minutes||a.jailUntil>this.state.minutes)return;
    if(a.needs.health>25&&damage<=0&&a.needs.health>=80)return;
    if(a.needs.health<=25){a.activity='Injured · awaiting ambulance';this.goals.delete(a.id);this.inputs.delete(a.id);delete a.target;delete a.targetZone;}
    let incident=this.state.incidents.find(i=>i.kind==='injury'&&i.actorId===a.id&&!['treated','resolved'].includes(i.status));
    if(!incident){incident={id:uid('medical'),kind:'injury',x:a.x,y:a.y,zone:a.zone,actorId:a.id,status:'reported',identified:false,progress:0,at:this.state.minutes};this.state.incidents.push(incident);}
    const calls=this.state.emergencyCalls||=[];const call=calls.find(call=>call.incidentId===incident!.id);
    if(call)call.severity=Math.max(call.severity,100-a.needs.health);
    else calls.push({id:uid('call'),callerId:a.id,service:'ambulance',actorId:a.id,zone:a.zone,point:{x:a.x,y:a.y},at:this.state.minutes,status:'queued',incidentId:incident.id,severity:100-a.needs.health});
    if(this.state.players[a.id]&&!call)this.say(a.id,`Emergency medical call: ${reason}. Ambulance dispatched when available.`);
  }
  private releaseFromJail(a:Actor){if(a.activeCourtCase&&this.state.players[a.id])resolveCourtChoice(a,'guilty',this.state.minutes,Math.random,(amount,reason)=>{this.state.ledger.push({at:this.state.minutes,actor:a.id,amount:-amount,reason});});a.jailUntil=0;a.handcuffProgress=0;a.wanted=0;a.zone='town';Object.assign(a,building('police')!.door);a.activity='Released from custody';this.goals.delete(a.id);this.inputs.delete(a.id)} private handcuff(a:Actor,gm:number){if(a.jailUntil>this.state.minutes||a.online===false){a.handcuffProgress=0;return false}a.handcuffProgress=(a.handcuffProgress||0)+gm;a.activity='Being handcuffed';if(a.handcuffProgress>=2){a.handcuffProgress=0;this.arrest(a);return true}return false} private arrest(a:Actor,surrendered=false){a.handcuffProgress=0;if(isMinor(a)){a.wanted=0;a.jailUntil=0;return;}
    if(a.medicalIncidentId||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<=25||a.online===false)return;
    const duiCase=this.state.incidents.find(i=>i.suspectId===a.id&&i.crimeKind==='drink-driving'&&i.identified&&i.status==='pursuit'&&i.id!==a.dui?.chargedCaseId);
    let fine=wantedFine(a.wanted)+1000*theftCaseForThief(this.state,a.id).length,sentence=wantedSentence(a.wanted);if(surrendered){fine=Math.round(fine*.7);sentence=Math.round(sentence*.7);}
    if(duiCase){const record=a.dui||={offences:0};record.offences++;record.chargedCaseId=duiCase.id;record.chargedEpisode=record.episode;fine=Math.min(3000,record.offences*1000);sentence=record.offences===1?720:1440;}
    const courtCase=!duiCase&&this.state.players[a.id]?openCourtCase(a,this.state.minutes,fine,sentence,{surrendered}):undefined;
    for(const team of this.state.policeTeams||[])if(team.suspectId===a.id)for(const id of team.officerIds){const officer=this.state.npcs[id];if(officer)this.releaseResponder(officer);}
    this.state.policeTeams=this.state.policeTeams?.filter(t=>t.suspectId!==a.id);
    a.inventory.gang_drugs=0;if(a.gangMission)this.gangs.cancel(a,'Police confiscated your contraband and cancelled the unpaid gang job.');
    a.jailUntil=this.state.minutes+sentence;a.wanted=0;delete a.wantedState;a.zone='police';this.recoverStolenVehicles(a);for(const v of this.state.vehicles)if(v.pursuit&&!this.state.policeTeams?.some(t=>t.suspectId!==a.id&&t.vehicleIds.includes(v.id)))delete v.pursuit;
    if(a.vehicle){const vehicle=this.state.vehicles.find(item=>item.id===a.vehicle);if(vehicle?.driver===a.id)delete vehicle.driver;delete a.vehicle;}
    Object.assign(a,safePosition('police',{x:20.5,y:6.5},this.props('police')));a.activity='In police custody';this.goals.delete(a.id);this.inputs.delete(a.id);this.nightlife.cancel(a);
    delete a.target;delete a.targetZone;
    // A recovered suspect may still have a saved ambulance pickup in progress.
    // Settle that call now so it cannot move them out of custody or restart later.
    for(const incident of this.state.incidents)if(incident.kind==='injury'&&incident.actorId===a.id&&!['treated','resolved'].includes(incident.status)){
      incident.status='resolved';const responder=this.state.npcs[incident.responderId||''];delete incident.responderId;delete incident.vehicleId;
      if(responder&&!this.state.incidents.some(other=>other!==incident&&other.responderId===responder.id&&!['resolved','treated','extinguished'].includes(other.status)))this.releaseResponder(responder);
    }
    if(!courtCase)for(const memory of a.crimeMemory||[])memory.resolvedAt??=this.state.minutes;
    const paid=courtCase?0:Math.min(fine,Math.max(0,a.cash));if(paid)this.transaction(a,-paid,duiCase?'Drink-driving fine':'Court fine');if(!courtCase)a.debt=(a.debt||0)+fine-paid;
    if(duiCase)recordPlayerBill(a,{id:`traffic-${duiCase.id}`,category:'traffic_fine',title:'Drink-driving fine',amount:fine,paidAmount:paid,outstanding:fine-paid,createdAt:this.state.minutes,status:paid===fine?'paid':'unpaid',...(paid===fine?{paidAt:this.state.minutes}:{}),debtBacked:paid<fine});
    if(a.vehicle){const v=this.state.vehicles.find(v=>v.id===a.vehicle);if(v){delete v.driver;delete v.parkingTarget;}delete a.vehicle;}
    this.say(a.id,courtCase?`Arrested — Indore District Court (Adalat) hearing: ${courtCase.charges.join(', ')} · ${courtCase.wantedStars}★ · fine ₹${courtCase.fine} · custody up to ${Math.round(courtCase.sentenceMinutes/60*10)/10} game-hours. Police app me bail, lawyer ya guilty chuno.`:`Arrested. Fine ₹${fine}${duiCase?`; ${sentence/60} game hours in custody. Open Bills to view your traffic fine`:''}. Your sentence follows the shared clock.`);
    for(const i of this.state.incidents)if(i.kind==='crime'&&i.suspectId===a.id){
      i.status='resolved';const officer=this.state.npcs[i.responderId||''];delete i.responderId;
      if(officer&&!this.gangCombat.busy(officer)&&!this.state.incidents.some(other=>other!==i&&other.responderId===officer.id&&!['resolved','treated','extinguished'].includes(other.status)))this.releaseResponder(officer);
    }
  }
  private policeResponse(i:Incident,suspect:Actor,gm:number,used:Set<string>){
    const teams=this.state.policeTeams||=[];
    let team=teams.find(t=>t.suspectId===suspect.id);
    if(team&&team.incidentId!==i.id){i.status='resolved';delete i.responderId;return;}
    if(!team){team={suspectId:suspect.id,incidentId:i.id,officerIds:[],vehicleIds:[],desiredOfficers:1};teams.push(team);}
    const seenBy=Object.values(this.state.npcs).find(a=>this.capableOfficer(a)&&this.visible(a,suspect));
    const searching=!seenBy;
    team.desiredOfficers=desiredOfficers(suspect.wanted,searching);team.dispatchedAt??=this.state.minutes;
    if(searching)team.searchSince??=this.state.minutes;else delete team.searchSince;
    team.armedAggression=!!suspect.crimeMemory?.some(m=>m.identified&&m.resolvedAt===undefined&&/gun|shoot/.test(m.kind));
    team.officerIds=team.officerIds.filter(id=>{const a=this.state.npcs[id];if(a&&this.capableOfficer(a)&&!this.gangCombat.busy(a))return true;if(a)this.releaseResponder(a);return false;});
    const available=Object.values(this.state.npcs).filter(a=>this.capableOfficer(a)&&!a.activity.includes('Constable duty')&&!(a.activity.includes('Station duty')&&suspect.wanted<5)&&(this.activeShift(a)||searching&&suspect.wanted>=4)&&!this.gangCombat.busy(a)&&!teams.some(t=>t.officerIds.includes(a.id))&&!this.state.incidents.some(other=>other!==i&&other.responderId===a.id&&!['resolved','treated'].includes(other.status)))
      .sort((a,b)=>(a.activity.includes('Patrolling')?-1000:a.activity.includes('Constable duty')?5000:a.activity.includes('Station duty')?2000:0)+distance(a,i)-((b.activity.includes('Patrolling')?-1000:b.activity.includes('Constable duty')?5000:b.activity.includes('Station duty')?2000:0)+distance(b,i)));
    const lead=this.state.npcs[i.responderId||''];if(lead&&this.capableOfficer(lead)&&!lead.activity.includes('Constable duty')&&!(lead.activity.includes('Station duty')&&suspect.wanted<5)&&!this.gangCombat.busy(lead)&&!team.officerIds.includes(lead.id)&&!teams.some(t=>t!==team&&t.officerIds.includes(lead.id)))team.officerIds.push(lead.id);
    while(team.officerIds.length<team.desiredOfficers&&available.length){const a=available.shift()!;if(!team.officerIds.includes(a.id))team.officerIds.push(a.id);}
    for(const id of team.officerIds.slice(team.desiredOfficers)){const a=this.state.npcs[id];if(a)this.releaseResponder(a);}
    team.officerIds=team.officerIds.slice(0,team.desiredOfficers);
    i.responderId=team.officerIds[0];
    const maxCars=Math.ceil(team.desiredOfficers/2);
    team.vehicleIds=team.vehicleIds.filter(id=>this.state.vehicles.some(v=>v.id===id&&v.health>=5&&v.fuel>0)).slice(0,maxCars);
    for(const v of this.state.vehicles.filter(v=>v.kind==='police'&&v.health>=5&&v.fuel>0&&(!v.driver||team!.officerIds.includes(v.driver))&&!teams.some(t=>t!==team&&t.vehicleIds.includes(v.id))).sort((a,b)=>distance(a,i)-distance(b,i)))if(team.vehicleIds.length<maxCars&&!team.vehicleIds.includes(v.id))team.vehicleIds.push(v.id);
    const officers=team.officerIds.map(id=>this.state.npcs[id]).filter(Boolean);
    const observer=officers.find(a=>this.visible(a,suspect));
    if(observer){i.x=suspect.x;i.y=suspect.y;i.zone=suspect.zone;i.progress=0;team.lastKnown={zone:i.zone,point:{x:i.x,y:i.y},at:this.state.minutes};}
    const ws=suspect.wantedState||={};
    if(observer){
      ws.lastSeenAt=this.state.minutes;ws.unseenMinutes=0;
      ws.lastKnown={zone:suspect.zone,x:suspect.x,y:suspect.y,at:this.state.minutes};
      // Only a responding officer shouts/chases. A raid officer who merely
      // witnesses the suspect updates last-known (above) but keeps the
      // raid activity and goal instead of being stolen for this pursuit.
      if((ws.shoutAt||0)<=this.state.minutes&&!this.gangCombat.busy(observer)){
        ws.shoutAt=this.state.minutes+3;
        observer.speech={text:'Stop! Police! Haath upar!',until:this.state.minutes+2};
        observer.activity='Pursuing identified suspect · shouting stop';
        this.say(suspect.id,`🚨 Police: "Stop!" ${team.desiredOfficers>1?`Backup radioed — ${team.desiredOfficers} officers responding.`:'An officer is chasing you.'} Stop and surrender, or break line of sight and hide.`);
      }
    }
    for(const v of this.state.vehicles)if(team.vehicleIds.includes(v.id))v.pursuit=!!observer||suspect.wanted>=3;
    const roadblockCount=!observer?0:suspect.wanted>=5?2:suspect.wanted>=3?1:0;
    const chaseCount=Math.max(1,officers.length-roadblockCount);
    const heading={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}}[suspect.facing]||{x:0,y:1};
    team.roadblocks=[];
    for(const [index,a] of officers.entries()){
      used.add(a.id);
      const isRoadblock=index>=chaseCount&&suspect.zone==='town';
      const known=observer?suspect:(team.lastKnown?{zone:team.lastKnown.zone,...team.lastKnown.point}:i);
      // Intercept ahead of a moving suspect instead of tailing the exact spot.
      const lead=suspect.vehicle&&(ws.speed||0)>1.2?Math.min(7,distance(a,suspect)*.35):0;
      const intercept=observer&&suspect.zone==='town'?{x:suspect.x+heading.x*lead,y:suspect.y+heading.y*lead}:known;
      // Grid sweep: the lead searcher checks the exact last-known point
      // (never the hidden suspect's live position); the rest own sectors
      // around it (golden-angle spread = approaches from all directions),
      // radius expanding the longer the suspect stays unseen.
      const sweep=searching&&index>0&&known.zone==='town'?closestOnRoad(searchSectorPoint(known,a.id,this.state.minutes-(team.searchSince??this.state.minutes))):undefined;
      const point=isRoadblock?closestOnRoad({x:suspect.x+heading.x*(10+(index-chaseCount)*7),y:suspect.y+heading.y*(10+(index-chaseCount)*7)}):sweep||intercept;
      const pointZone=isRoadblock?'town':known.zone;
      if(isRoadblock)team.roadblocks.push({officerId:a.id,vehicleId:a.vehicle,x:point.x,y:point.y,at:this.state.minutes});
      const suspectStopped=(ws.speed||0)<1.2;
      // On foot and close: handcuff tick takes over (stopped/cornered only).
      if(!a.vehicle&&a.zone===suspect.zone&&distance(a,suspect)<1.6){a.activity='Arresting wanted suspect';continue;}
      // Driving officer beside a stopped suspect: get out and arrest.
      if(a.vehicle&&suspect.zone==='town'&&a.zone==='town'&&distance(a,suspect)<(suspect.vehicle?2.6:4.2)&&(suspectStopped||!suspect.vehicle)){this.exitServiceVehicle(a);a.activity=distance(a,suspect)<1.6?'Arresting wanted suspect':'Pursuing identified suspect on foot';continue;}
      if(a.vehicle&&(pointZone!=='town')){this.exitServiceVehicle(a);}
      const wantCar=a.zone==='town'&&pointZone==='town'&&((a as any).pursuitFootUntil||0)<=this.state.minutes&&(!searching||index<6)&&(!!suspect.vehicle&&!searching||distance(a,point)>(searching?14:9)||isRoadblock);
      if(!a.vehicle&&wantCar){
        // Only collect a patrol car the officer can actually walk to
        // (reachable bay); an unreachable car must not strand them
        // against a hedge/wall while the suspect escapes.
        const car=this.state.vehicles.filter(v=>team!.vehicleIds.includes(v.id)&&(!v.driver||v.driver===a.id))
          .sort((x,y)=>distance(a,x)-distance(a,y))
          .find(v=>distance(a,v)<2.2||a.zone!=='town'||findPath('town',a,standAt('town',v,this.props('town')),this.props('town')).length>0);
        if(car){if(distance(a,car)<2.2){a.vehicle=car.id;car.driver=a.id;car.pursuit=true;a.x=car.x;a.y=car.y;}else{this.pursuitGoal(a,'town',car,searching?'Searching last known location · collecting patrol car':'Collecting patrol car');if(searching)a.target={x:point.x,y:point.y};continue;}}
      }
      if(isRoadblock&&a.vehicle&&distance(a,point)<2.2){this.exitServiceVehicle(a);a.activity='Roadblock · waiting for wanted suspect';a.speech={text:'Roadblock! Ruko!',until:this.state.minutes+2};continue;}
      if(isRoadblock&&!a.vehicle&&distance(a,point)<2){a.activity='Roadblock · waiting for wanted suspect';continue;}
      this.pursuitGoal(a,pointZone,point,isRoadblock?'Setting up roadblock ahead':observer?'Pursuing identified suspect':index===0?'Investigating last known location':'Searching last known location · grid sweep');
    }
    if(!observer&&officers.some(a=>a.zone===i.zone&&distance(a,i)<3)){
      i.progress+=gm;
      // Search ring around last-known; wanted decay (hiding) ends the hunt,
      // the case never silently closes while stars remain.
      // Sweep sectors are computed per-officer in policeResponse; the
      // incident point stays the exact last-known location.
      if(i.progress>12)i.progress=0;
    }
  }
  private incidents(gm:number){
    const assigned=(a:Actor)=>this.gangCombat.busy(a)||!!this.state.policeTeams?.some(t=>t.officerIds.includes(a.id))||this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status));
    const availableOfficer=(a:Actor)=>this.capableOfficer(a)&&!assigned(a);
    const available=(job:string)=>Object.values(this.state.npcs).filter(a=>a.job===job&&this.capableEmergencyResponder(a)&&this.activeShift(a)&&!assigned(a));
    this.state.policeTeams=(this.state.policeTeams||[]).filter(team=>{const i=this.state.incidents.find(i=>i.id===team.incidentId);if(i&&!['resolved','treated'].includes(i.status))return true;for(const id of team.officerIds){const a=this.state.npcs[id];if(a)this.releaseResponder(a);}return false;});
    this.reportObservedBurglaryAttempts();
    this.dispatchWantedSuspects(gm);
    // Injured watchdog: a critical patient must never wait in the queue
    // for days because three ambulances cannot clear a mass-casualty
    // backlog. After 120 game-minutes with no crew (or 240 with a crew
    // still not arrived), a hospital van / bystander auto brings them in
    // abstractly: real travel time is added to the hospital stay and the
    // same ₹250 treatment charge applies. Recovery, not zombie limbo.
    for(const i of this.state.incidents){
      if(i.kind!=='injury'||['treated','resolved'].includes(i.status))continue;
      const victim=i.actorId?this.actor(i.actorId):undefined;
      if(!victim||victim.needs.health>25||victim.hospitalUntil>this.state.minutes||victim.jailUntil>this.state.minutes||victim.online===false)continue;
      const age=this.state.minutes-i.at;
      const stuckCrew=!!i.responderId&&age>240&&['dispatching','responding'].includes(i.status);
      if((i.responderId&&!stuckCrew)||age<=120||this.activeGunfire(victim))continue;
      if(stuckCrew){const responder=this.state.npcs[i.responderId||''];const vehicle=this.state.vehicles.find(v=>v.id===i.vehicleId);if(vehicle&&vehicle.driver===i.responderId)delete vehicle.driver;if(responder)this.releaseResponder(responder);delete i.responderId;delete i.vehicleId;}
      const from=victim.zone==='town'?victim:building(victim.zone)?.door||victim;
      const travel=Math.ceil(distance(from,building('hospital')!.door)/7.5)+10;
      i.status='treated';i.progress=0;
      this.releasePatient(victim);this.goals.delete(victim.id);this.inputs.delete(victim.id);
      if(victim.vehicle){const v=this.state.vehicles.find(item=>item.id===victim.vehicle);if(v?.driver===victim.id)delete v.driver;delete victim.vehicle;}
      victim.hospitalUntil=this.state.minutes+travel+180;
      victim.needs.health=Math.max(8,victim.needs.health);
      for(const k of Object.keys(victim.needs))(victim.needs as any)[k]=Math.max(20,(victim.needs as any)[k]??20);
      victim.zone='hospital';Object.assign(victim,safePosition('hospital',{x:10,y:9},this.props('hospital')));
      victim.activity='Hospital recovery';
      if(!i.treatmentPrepaid){const paid=Math.min(250,Math.max(0,victim.cash));if(paid)this.transaction(victim,-paid,'Emergency ambulance and treatment');victim.debt=(victim.debt||0)+250-paid;recordPlayerBill(victim,{id:`medical-${i.id}`,category:'medical',title:'Emergency ambulance and treatment',amount:250,paidAmount:paid,outstanding:250-paid,createdAt:this.state.minutes,status:paid===250?'paid':'unpaid',...(paid===250?{paidAt:this.state.minutes}:{}),debtBacked:paid<250});i.treatmentPrepaid=true;}
      this.say(victim.id,'Hospital van laayi hai — treatment shuru ho gaya hai.');
    }
    const crimeResponders=new Set<string>();
    for(const i of this.state.incidents){
      if(['resolved','treated','extinguished'].includes(i.status))continue;
      if(i.kind==='crime'){
        // Old saves can contain an officer assigned to both a raid and a case.
        // Keep the evidence, but let a free officer take the ordinary case.
        const assignedOfficer=this.state.npcs[i.responderId||''];
        if(assignedOfficer&&(!this.capableOfficer(assignedOfficer)||this.gangCombat.busy(assignedOfficer)||crimeResponders.has(assignedOfficer.id))){
          delete i.responderId;
          if(!crimeResponders.has(assignedOfficer.id)&&!this.gangCombat.busy(assignedOfficer)){
            const activity=assignedOfficer.activity;this.releaseResponder(assignedOfficer);assignedOfficer.activity=activity;
          }
        }
        if(i.status==='gang'){
          const a=this.actor(i.actorId||''),b=this.actor(i.suspectId||'');if(!a||!b){i.status='resolved';continue;}if(a.zone===b.zone&&distance(a,b)<3){a.activity=b.activity='Gang fight';this.injure(a,gm*1.8,'gang fight');this.injure(b,gm*1.8,'gang fight');i.progress+=gm;if(a.needs.health<25||b.needs.health<25||i.progress>45){i.status='resolved';this.news('Gang clash leaves residents injured','Emergency services responded after a confrontation near Sarafa. Police have not identified a suspect unless they directly witnessed the crime.');}else if(i.progress<gm*2)this.recordCrime(a,'gang assault',b.id);}continue;
        }
        const suspect=this.actor(i.suspectId||'');
        const memory=suspect?.crimeMemory?.find(record=>record.id===i.crimeMemoryId);
        if(memory?.resolvedAt!==undefined||suspect&&suspect.jailUntil>this.state.minutes){i.status='resolved';delete i.responderId;continue;}
        if(suspect?.online===false||suspect&&(suspect.hospitalUntil>this.state.minutes||suspect.needs.health<=25)){
          const officer=this.state.npcs[i.responderId||''];delete i.responderId;if(officer)this.releaseResponder(officer);
          // Cold case: an incapacitated/offline suspect cannot hold an
          // incident open for weeks. Wanted stars and crime memory stay
          // on the suspect, so a fresh pursuit starts on recovery.
          if(this.state.minutes-i.at>3*1440)i.status='resolved';
          continue;
        }
        if(i.identified&&suspect&&suspect.wanted){
          this.policeResponse(i,suspect,gm,crimeResponders);
        }else{
          let officer=this.state.npcs[i.responderId||''];if(!officer){const localBurglary=i.crimeKind?.startsWith('burglary');const position=(a:Actor)=>a.zone==='town'?a:building(a.zone)?.door||a;
            const candidates=(localBurglary?Object.values(this.state.npcs).filter(a=>a.job==='Police officer'&&a.zone==='town'&&availableOfficer(a)&&distance(a,i)<=BURGLARY_NOTICE_RADIUS):available('Police officer')).filter(a=>!a.activity.includes('Constable duty')&&!a.activity.includes('Station duty'));
            officer=candidates.sort((a,b)=>(a.activity.includes('Constable duty')?5000:a.activity.includes('Station duty')?2000:a.zone===i.zone?-1000:0)+distance(position(a),i)-((b.activity.includes('Constable duty')?5000:b.activity.includes('Station duty')?2000:b.zone===i.zone?-1000:0)+distance(position(b),i)))[0];if(officer)i.responderId=officer.id;}
          if(officer){
            crimeResponders.add(officer.id);
            if(suspect&&this.activeCrimeEvidence(i,suspect)&&this.visible(officer,suspect)){i.x=suspect.x;i.y=suspect.y;i.zone=suspect.zone;i.progress=0;this.identifyCrime(i,suspect,officer);}
            if(i.identified&&suspect){this.setGoal(officer,suspect.zone,suspect,'Pursuing identified suspect');if(officer.zone===suspect.zone&&distance(officer,suspect)<1.4&&lineOfSight(officer.zone,officer,suspect,this.props(officer.zone)))void suspect;}
            else{this.setGoal(officer,i.zone,i,'Investigating anonymous incident');if(officer.zone===i.zone&&distance(officer,i)<3)i.progress+=gm;}
          }
          if(i.progress>20||this.state.minutes-i.at>180){i.status='resolved';const officer=this.state.npcs[i.responderId||''];delete i.responderId;if(officer)this.releaseResponder(officer);}
        }continue;
      }
      if(i.kind==='fire'){
        for(const a of this.actors())if(a.zone===i.zone&&distance(a,i)<4&&!a.hospitalUntil)this.injure(a,gm*.35,'smoke and fire');
      }
      const victim=i.actorId?this.actor(i.actorId):undefined;
      if(i.kind==='injury'&&!victim){i.status='resolved';const medic=this.state.npcs[i.responderId||''];if(medic)this.releaseResponder(medic);delete i.responderId;delete i.vehicleId;continue;}
      if(i.kind==='injury'&&victim&&(victim.online===false||victim.jailUntil>this.state.minutes)){
        this.releasePatient(victim);
        const responder=this.state.npcs[i.responderId||''];delete i.responderId;delete i.vehicleId;i.progress=0;
        i.status=victim.jailUntil>this.state.minutes?'resolved':'reported';
        if(responder)this.releaseResponder(responder);continue;
      }
      if(victim&&['reported','dispatching','responding','arrived','loading','firstaid'].includes(i.status)){i.zone=victim.zone;i.x=victim.x;i.y=victim.y;}
      let responder:Actor|undefined=this.state.npcs[i.responderId||''];
      let vehicle=this.state.vehicles.find(v=>v.id===i.vehicleId);
      // Indoor coordinates are room-local: rank crews/vans by their town
      // door, not by interior x/y (which picked a medic whose home was
      // across town from the van, adding an ~80-minute collect walk).
      const townPos=(p:{zone:string,x:number,y:number})=>p.zone==='town'?p:building(p.zone)?.door||p;
      const freeVehicle=()=>this.state.vehicles.filter(v=>v.kind===(i.kind==='fire'?'fireengine':'ambulance')&&!v.driver&&v.fuel>0&&v.health>=5&&!this.state.incidents.some(other=>other!==i&&other.vehicleId===v.id&&!['treated','resolved','extinguished'].includes(other.status))).sort((a,b)=>distance(a,townPos(i))-distance(b,townPos(i)))[0];
      if(!i.vehicleId)vehicle??=freeVehicle();
      if(i.responderId&&(!responder||!vehicle||vehicle.health<5||vehicle.fuel<=0||!this.capableEmergencyResponder(responder))){
        if(vehicle?.driver===i.responderId)delete vehicle.driver;
        if(responder)this.releaseResponder(responder);
        delete i.responderId;delete i.vehicleId;i.status='reported';responder=undefined;
        if(i.kind==='injury'&&victim){
          this.releasePatient(victim);
          this.restorePosition(victim);
          // A patient already on a stretcher may be far from the original call.
          // The replacement crew must collect them at their current location.
          i.zone=victim.zone;i.x=victim.x;i.y=victim.y;
        }
        vehicle=freeVehicle();
      }
      // Status watchdog: a crew stuck in one stage (blocked path, van
      // wedged, goal never reached) must not lock the patient, the crew
      // and the vehicle for days. After 150 game-minutes in one stage
      // the call goes back to the queue for a fresh crew/vehicle; the
      // stuck crew is skipped for this call for 30 minutes.
      if(i.statusSince===undefined||i.status!==i.statusTracked){i.statusSince=this.state.minutes;i.statusTracked=i.status;}
      else if(responder&&this.state.minutes-i.statusSince>150&&['dispatching','responding','arrived','loading','firstaid','returning','transporting','escorting','extinguishing'].includes(i.status)){
        i.watchdogResponderId=responder.id;i.watchdogAt=this.state.minutes;
        if(vehicle?.driver===responder.id)delete vehicle.driver;
        this.exitServiceVehicle(responder);responder.activity='Returning to duty';
        delete i.responderId;delete i.vehicleId;i.status='reported';i.progress=0;i.statusSince=this.state.minutes;i.statusTracked=i.status;
        if(i.kind==='injury'&&victim){this.releasePatient(victim);this.restorePosition(victim);i.zone=victim.zone;i.x=victim.x;i.y=victim.y;if(victim.needs.health<=25)victim.activity='Injured · awaiting ambulance';}
        continue;
      }
      if(!responder){
        const job=i.kind==='fire'?'Firefighter':'Paramedic';
        const notStuck=(a:Actor)=>a.id!==i.watchdogResponderId||this.state.minutes-(i.watchdogAt||0)>30;
        responder=available(job).filter(notStuck).sort((a,b)=>distance(townPos(a),vehicle||townPos(i))-distance(townPos(b),vehicle||townPos(i)))[0];
        // Call-in: wake a capable off-shift crew member only when no
        // on-shift crew exists at all (night gap / whole shift injured)
        // or the call has waited 4+ hours. Waking someone at home while
        // on-shift crews are merely busy locks a van behind their long
        // collect walk and slows the queue down.
        const onShiftCrewExists=Object.values(this.state.npcs).some(a=>a.job===job&&this.capableEmergencyResponder(a)&&this.activeShift(a));
        const queuedCalls=this.state.incidents.filter(other=>other.kind===i.kind&&!['treated','resolved','extinguished'].includes(other.status)&&!other.responderId).length;
        if(!responder&&(!onShiftCrewExists||this.state.minutes-i.at>60||queuedCalls>3)){
          responder=Object.values(this.state.npcs).filter(a=>a.job===job&&this.capableEmergencyResponder(a)&&!assigned(a)&&notStuck(a))
            .sort((a,b)=>distance(townPos(a),vehicle||townPos(i))-distance(townPos(b),vehicle||townPos(i)))[0];
        }
        // Empty-tank rescue: every idle ambulance/fire engine is dry
        // (legacy saves from before service refuelling). The Patel
        // Motors mechanic fills one on the spot — charged to the crew
        // member, debt if they cannot pay — so dispatch can proceed
        // instead of the patient waiting forever.
        if(responder&&!vehicle){
          const dry=this.state.vehicles.filter(v=>v.kind===(i.kind==='fire'?'fireengine':'ambulance')&&!v.driver&&v.fuel<=0&&v.health>=5&&!this.state.incidents.some(other=>other!==i&&other.vehicleId===v.id&&!['treated','resolved','extinguished'].includes(other.status))).sort((a,b)=>distance(a,townPos(i))-distance(b,townPos(i)))[0];
          if(dry){callMechanicForFuel(this.state,responder,dry);vehicle=dry;}
        }
        if(!responder||!vehicle||vehicle.driver)continue;
        i.responderId=responder.id;i.vehicleId=vehicle.id;i.status='dispatching';i.statusSince=this.state.minutes;i.statusTracked=i.status;
        // The dispatched crew owns this vehicle afterwards, including
        // driving it to the petrol pump when fuel runs low.
        vehicle.assignedTo=responder.id;
        this.setGoal(responder,'town',vehicle,'Collecting emergency vehicle');
      }
      if(!vehicle)continue;
      if(i.status==='dispatching'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'town',vehicle,'Collecting emergency vehicle');
        if(responder.zone==='town'&&distance(responder,vehicle)<2){responder.vehicle=vehicle.id;vehicle.driver=responder.id;i.status='responding';this.setGoal(responder,i.zone,i,i.kind==='fire'?'Responding to fire':'Responding to medical call');}
      }else if(i.status==='responding'){
        if(victim&&this.activeGunfire(victim)){this.goals.delete(responder.id);this.setGoal(responder,'town',{x:i.x-12,y:i.y},'Staging ambulance away from active gunfire');continue;}
        this.setGoal(responder,i.zone,i,i.kind==='fire'?'Responding to fire':'Responding to medical call');
        // A crew still driving/parking has not arrived, even when the van
        // passes within reach of the patient: finish parking at the
        // emergency stop, get out, then load. Exiting mid-manoeuvre left
        // the ambulance stopped short of the patient.
        const stillParking=!!responder.vehicle&&!!this.goals.get(responder.id)?.commute;
        if(!stillParking&&responder.zone===i.zone&&distance(responder,i)<2.5&&lineOfSight(i.zone,responder,i,this.props(i.zone))){if(responder.vehicle)this.releaseResponder(responder);this.goals.delete(responder.id);delete responder.target;delete responder.targetZone;i.status=i.kind==='fire'?'extinguishing':victim&&victim.needs.health>25&&!i.hospitalTransport?'firstaid':'arrived';i.progress=i.status==='firstaid'?gm:0;responder.activity=i.kind==='fire'?'Fighting fire with hose':'Loading patient on stretcher';}
      }else if(i.status==='extinguishing'){
        i.progress+=gm;if(i.progress>35){i.status='extinguished';this.news('Firefighters extinguish local fire',`A fire at ${building(i.zone)?.name||'a town location'} was brought under control. Repairs and replacement supplies are needed.`);const stock=this.state.stock[i.zone];if(stock)stock.ingredients=Math.max(0,stock.ingredients-30);this.releaseResponder(responder);}
      }else if(['arrived','loading','firstaid'].includes(i.status)){
        const gunfire=!!victim&&this.activeGunfire(victim);
        if(!victim||responder.zone!==victim.zone||distance(responder,victim)>2.5||!lineOfSight(victim.zone,responder,victim,this.props(victim.zone))||gunfire){i.progress=0;i.status='responding';if(gunfire){this.setGoal(responder,'town',{x:i.x-12,y:i.y},'Staging ambulance away from active gunfire');}else this.setGoal(responder,i.zone,i,'Approaching patient for first aid');continue;}
        this.goals.delete(responder.id);delete responder.target;delete responder.targetZone;
        const transport=i.hospitalTransport||victim.needs.health<=25||i.status==='loading';
        i.status=transport?'loading':'firstaid';
        if(!transport){i.progress+=gm;responder.activity='Providing physical first aid';if(i.progress>=5){victim.needs.health=Math.max(80,victim.needs.health);i.status='treated';this.releaseResponder(responder);}continue;}
        i.progress+=gm;if(i.progress>6){
          this.taxis.handoverToMedic(victim);this.releaseResponder(victim);this.inputs.delete(victim.id);this.endConversationPanel(victim.id);
          this.underworld.cancelAttempt(victim.id);this.nightlife.cancel(victim);this.restaurant.leaveTable(victim);
          if(victim.taskUntil)this.cancelWork(victim,'Medical transport interrupted your work.');
          delete victim.urgentNeed;delete victim.following;
          victim.medicalIncidentId=i.id;i.status='returning';this.setGoal(responder,'town',vehicle,'Carrying patient to ambulance');victim.activity='Being carried on a stretcher';
        }
      }else if(i.status==='returning'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'town',vehicle,'Carrying patient to ambulance');
        if(victim){victim.medicalIncidentId=i.id;victim.zone=responder.zone;victim.x=responder.x;victim.y=responder.y;victim.activity='Being carried on a stretcher';}
        if(responder.zone==='town'&&distance(responder,vehicle)<2&&!vehicle.driver){
          responder.vehicle=vehicle.id;vehicle.driver=responder.id;Object.assign(responder,{x:vehicle.x,y:vehicle.y});i.status='transporting';
          if(victim){victim.ridingVehicleId=vehicle.id;Object.assign(victim,{zone:vehicle.zone,x:vehicle.x,y:vehicle.y,activity:'Ambulance transport'});this.say(victim.id,'You are aboard the ambulance. The medic is driving you to hospital.');}
          this.setGoal(responder,'hospital',{x:10,y:9},'Transporting patient to hospital');
        }
      }else if(i.status==='transporting'||i.status==='escorting'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'hospital',{x:10,y:9},i.status==='escorting'?'Taking patient to hospital treatment':'Transporting patient to hospital');
        const aboard=i.status==='transporting'&&responder.vehicle===vehicle.id&&vehicle.driver===responder.id;
        if(aboard&&responder.zone==='town'&&distance(responder,building('hospital')!.door)<3.5){
          // The van is already on the hospital apron approach (its emergency
          // stop). Leave it exactly there: snapping it sideways into a
          // nominal slot moved it further from the door than where it
          // actually stopped, sometimes into another parked ambulance.
          delete vehicle.driver;delete responder.vehicle;responder.zone='hospital';Object.assign(responder,building('hospital')!.interior.spawn);i.status='escorting';
        }
        if(i.status==='transporting'&&!aboard&&responder.zone!=='hospital'&&!(vehicle.parking?.buildingId==='hospital'&&distance(vehicle,vehicle.parking)<2)){
          // A failed route or stolen/broken van is a new pickup, never a walk
          // across town disguised as an ambulance journey.
          if(victim){this.releasePatient(victim);this.restorePosition(victim);i.zone=victim.zone;i.x=victim.x;i.y=victim.y;}
          this.releaseResponder(responder);delete i.responderId;delete i.vehicleId;i.status='reported';i.progress=0;continue;
        }
        if(!aboard)i.status='escorting';
        if(victim){
          victim.medicalIncidentId=i.id;
          // Re-check status: arriving at the apron above flips transporting
          // to escorting in this same tick, and the patient is then on the
          // stretcher, no longer riding in the van.
          if(aboard&&i.status==='transporting'){victim.ridingVehicleId=vehicle.id;Object.assign(victim,{zone:vehicle.zone,x:vehicle.x,y:vehicle.y,facing:vehicle.facing,activity:'Ambulance transport'});}
          else {delete victim.ridingVehicleId;Object.assign(victim,{zone:responder.zone,x:responder.x,y:responder.y,activity:'Being carried on a stretcher'});}
          i.zone=victim.zone;i.x=victim.x;i.y=victim.y;
        }
        if(responder.zone==='hospital'&&distance(responder,{x:10,y:9})<2.5&&victim){i.status='treated';this.releasePatient(victim);victim.hospitalUntil=this.state.minutes+180;victim.needs.health=Math.max(8,victim.needs.health);victim.activity='Hospital recovery';(i as any).transportSince??=this.state.minutes;if(victim.needs)for(const k of Object.keys(victim.needs))(victim.needs as any)[k]=Math.max(20,(victim.needs as any)[k]??20);Object.assign(victim,safePosition('hospital',{x:10,y:9},this.props('hospital')));this.goals.delete(victim.id);if(!i.treatmentPrepaid){const paid=Math.min(250,Math.max(0,victim.cash));if(paid)this.transaction(victim,-paid,'Emergency ambulance and treatment');victim.debt=(victim.debt||0)+250-paid;recordPlayerBill(victim,{id:`medical-${i.id}`,category:'medical',title:'Emergency ambulance and treatment',amount:250,paidAmount:paid,outstanding:250-paid,createdAt:this.state.minutes,status:paid===250?'paid':'unpaid',...(paid===250?{paidAt:this.state.minutes}:{}),debtBacked:paid<250});i.treatmentPrepaid=true;}this.releaseResponder(responder);const doctor=this.state.npcs.neha;if(doctor)this.setGoal(doctor,'hospital',{x:9,y:9},'Treating emergency patient');this.say(victim.id,'You reached the hospital. Treatment is underway.');}
      }
    }
    for(const call of this.state.emergencyCalls||[]){const i=this.state.incidents.find(i=>i.id===call.incidentId);const done=!i||['resolved','treated','extinguished'].includes(i.status);call.status=done?'resolved':i.responderId?i.status==='dispatching'?'dispatched':'responding':'queued';if(i){call.zone=i.zone;call.point={x:i.x,y:i.y};}if(done&&call.service==='ambulance'){const caller=this.actor(call.callerId);if(caller?.emergencyCooldowns)delete caller.emergencyCooldowns.ambulance;}}
    pruneIncidentsAndCalls(this.state);
  }
  private activeGunfire(victim:Actor){
    return victim.zone==='town'&&!!this.state.gangs?.clashes?.some(c=>c.lastGunfireAt!==undefined&&this.state.minutes>=c.lastGunfireAt&&this.state.minutes-c.lastGunfireAt<=5
      &&(distance(victim,c.point)<12||c.actorIds.some(id=>{const a=this.actor(id);return a&&a.zone===victim.zone&&distance(a,victim)<10;})));
  }
  private capableEmergencyResponder(a:Actor){return a.online!==false&&a.needs.health>30&&a.jailUntil<=this.state.minutes&&a.hospitalUntil<=this.state.minutes&&!npcNeedsRecovery(a)&&alcoholLevel(a)<20&&(a.intoxication?.blackoutUntil||0)<=this.state.minutes;}
  private releasePatient(a:Actor){if(a.medicalIncidentId||this.state.vehicles.some(v=>v.id===a.ridingVehicleId&&v.kind==='ambulance'))delete a.ridingVehicleId;delete a.medicalIncidentId;this.inputs.delete(a.id);this.goals.delete(a.id);}
  /** Step out of a service vehicle mid-call (arrest, roadblock, stuck):
   * the vehicle stays at the scene, assigned to this crew member so they
   * recollect it — and return it to base — when the call ends. */
  private exitServiceVehicle(a:Actor){
    if(a.vehicle){const v=this.state.vehicles.find(v=>v.id===a.vehicle);if(v?.driver===a.id){delete v.driver;delete v.pursuit;v.assignedTo=a.id;}delete a.vehicle;}
    this.goals.delete(a.id);delete a.target;delete a.targetZone;
  }
  /** Call over: never abandon a service vehicle in the road. The crew
   * drives it back to its home bay first; only then do duty needs
   * (dinner, rest, shift end) take over. Ambulance/fire/taxi included:
   * taxi cabs return to Patel Motors via their own duty loop, and an
   * idle service vehicle left behind is retrieved by retrieveParkedVehicle. */
  private releaseResponder(a:Actor){
    const v=a.vehicle?this.state.vehicles.find(item=>item.id===a.vehicle):undefined;
    const home=v&&a.zone==='town'?serviceHomeBuilding(v):undefined;
    if(v&&home&&v.driver===a.id&&!vehicleInServiceHomeBay(v)){
      delete v.pursuit;v.assignedTo=a.id;
      a.role=v.kind==='ambulance'?'paramedic':v.kind==='fireengine'?'firefighter':'police';
      this.goals.delete(a.id);
      const label=v.kind==='ambulance'?'Returning ambulance to hospital':v.kind==='fireengine'?'Returning fire engine to station':'Returning police car to station';
      this.setGoal(a,home,building(home)!.door,label);
      if(this.goals.has(a.id))return;
    }
    this.exitServiceVehicle(a);a.activity='Returning to duty';
  }
  eventPlanningContext(): import('./types').EventProposalContext {
    return {minutes:this.state.minutes,actorIds:Object.values(this.state.npcs).filter(a=>a.needs.health>30&&a.jailUntil<=this.state.minutes&&a.hospitalUntil<=this.state.minutes&&!a.urgentNeed&&!a.gangMission&&!a.delivery&&!a.vehicle&&!residentAssigned(this.state,a.id)&&(!this.activeShift(a)||a.gangResident?.duty==='enforcer')).map(a=>a.id),buildingIds:TOWN.buildings.filter(b=>b.id!=='playerhome'&&b.kind!=='home').map(b=>b.id)};
  }
  applyEventProposal(event:import('./types').EventProposal,plannedAt:number):boolean {
    if(!this.state.eventsEnabled||!isNight(this.state.minutes)||this.state.minutes-plannedAt>60||this.state.minutes<plannedAt)return false;
    const context=this.eventPlanningContext();
    if(event.kind==='injury'&&!event.targetId)return false;
    if(event.targetId&&!context.actorIds.includes(event.targetId)||event.actorIds?.some(id=>!context.actorIds.includes(id))||event.buildingId&&!context.buildingIds.includes(event.buildingId))return false;
    if(this.state.incidents.filter(i=>!['resolved','treated','extinguished'].includes(i.status)).length>=4)return false;
    const revision=this.state.incidents.length,clashes=this.state.gangs?.clashes?.length||0;
    if(event.kind==='gang'){if(!event.actorIds?.length||!event.buildingId)return false;return !!this.gangCombat.startClash(undefined,{actorIds:event.actorIds,point:building(event.buildingId)!.door});}
    if(event.kind==='gathering'){const ids=event.actorIds?.length?event.actorIds:context.actorIds.slice(0,3),zone=event.buildingId||'rajwada';if(!ids.length)return false;for(const id of ids){const a=this.actor(id)!;a.engagedUntil=this.state.minutes+45;this.setGoal(a,zone,building(zone)!.interior.spawn,'Community gathering');}this.news('Neighbours gather',event.summary||'Off-duty neighbours are meeting.');return true;}
    const result=this.proposeEvent(event);
    return this.state.incidents.length>revision||(this.state.gangs?.clashes?.length||0)>clashes||result.startsWith('Available residents');
  }
  proposeEvent(event:WorldEvent):string{
    const active=this.state.incidents.filter(i=>!['resolved','treated','extinguished'].includes(i.status));if(active.length>=4)return 'Town emergency capacity is occupied; event postponed.';
    const b=building(event.buildingId||'garage');if(!b)return 'No valid event location.';
    if(event.kind==='fire'){
      if(b.id==='playerhome'||active.some(i=>i.kind==='fire'&&i.zone===b.id))return 'Fire event not permitted at that location.';
      this.state.incidents.push({id:uid('fire'),kind:'fire',x:12,y:9,zone:b.id,status:'reported',identified:false,progress:0,at:this.state.minutes});this.broadcast(`Fire reported at ${b.name}. Emergency crews responding.`);return `A physical fire has started at ${b.name}.`;
    }
    if(event.kind==='injury'){
      const a=this.actor(event.targetId||'rohan');if(!a||a.hospitalUntil||a.needs.health<30)return 'No eligible injury subject.';this.injure(a,80,'workplace accident');this.broadcast(`An ambulance was requested for ${a.name}.`);return `${a.name} was injured; medical dispatch created.`;
    }
    if(event.kind==='gang'){
      const before=this.state.gangs?.clashes?.length||0;this.gangCombat.startClash(undefined,undefined,true);
      return (this.state.gangs?.clashes?.length||0)>before?'Dedicated rival gang crews are travelling to a nighttime confrontation.':'Gang confrontations require nighttime and available healthy rival crews.';
    }
    if(event.kind==='gathering'){
      for(const id of ['rahul','ananya','sunita']){const a=this.state.npcs[id] as RichActor;if(a&&!this.activeShift(a)&&!a.hospitalUntil){a.engagedUntil=this.state.minutes+90;this.setGoal(a,'rajwada',{x:9+id.length%5,y:12},'Community gathering');}}
      this.news('Neighbours arrange a Rajwada gathering','Off-duty residents are heading to the courtyard for a small community meet-up.');return 'Available residents invited to a physical courtyard gathering.';
    }
    return 'Unsupported world event.';
  }
  private animals(gm:number){this.pets.tick(gm);}
  private traffic(gm:number){
    const car=this.state.vehicles.find(v=>v.id==='traffic1');if(!car||car.driver)return;const road=TOWN.roads[0].points,t=mod(this.state.minutes*.03,road.length-1),i=Math.floor(t),f=t-i,a=road[i],b=road[i+1];car.x=a.x+(b.x-a.x)*f;car.y=a.y+(b.y-a.y)*f;car.facing=b.x>a.x?'right':'left';
  }
  private furniture(p:Actor,c:Command){
    if(p.zone!==p.home)return 'You can arrange furniture only inside your own home.';const props=this.props(p.zone),action=String(c.action),id=String(c.propId||'');if(!['buy','move','remove'].includes(action))return 'Choose buy, move or remove for furniture.';const old=action==='buy'?undefined:props.find(v=>v.id===id);
    const ownFlat=isApartmentBuilding(p.zone)?flatForActor(p,props,this.actors()):undefined;
    if(old&&ownFlat&&old.flatId&&old.flatId!==ownFlat.id)return 'That furniture is inside another household\'s private flat.';
    if(old&&old.kind==='door')return 'The exit cannot be moved or removed.';
    if(old&&['toilet','shower','stove','fridge'].includes(old.kind)&&action==='remove')return 'Essential sanitation and cooking facilities must remain available.';
    if(old?.kind==='desk'&&old.id.includes(':freelance-')&&action==='remove')return 'Keep the household freelance laptop available. You can move its desk.';
    if(old?.kind==='bed'&&action==='remove'&&props.filter(v=>v.id!==id&&v.kind==='bed').reduce((t,v)=>t+(v.bedCapacity||1),0)<Math.max(1,this.actors().filter(a=>a.home===p.home).length))return 'Keep one bed for every household member, including residents who are offline.';
    if(old?.kind==='bed'&&action==='remove'){
      const household=this.actors().filter(a=>a.home===p.home),remaining=props.filter(v=>v.id!==id);
      if(household.some(a=>!assignedBed(a,remaining,household)))return 'Keep an available bed for every household member. Reserved roommate beds cannot be replaced by guest beds.';
    }
    if(action==='remove'){if(!old)return 'Select a furniture item.';this.state.furniture[p.zone]=props.filter(v=>v.id!==id);this.transaction(p,Math.round((FURNITURE_PRICES[old.bedVariant==='king'?'king_bed':old.bedVariant==='bunk'?'kids_bunk':old.kind]||0)*.4),'Sold used furniture');return 'Furniture sold.';}
    const kind=action==='move'?old?.kind:String(c.kind),price=FURNITURE_PRICES[kind||''];if(!kind||(!price&&action!=='move'))return 'Choose a listed furniture item.';
    if(action==='move'&&!old)return 'Select a furniture item.';if(action==='buy'&&p.cash<price)return 'Not enough cash for this furniture.';
    const room=building(p.zone)!.interior;
    const x=Number(c.x),y=Number(c.y);if(!Number.isFinite(x)||!Number.isFinite(y)||x<1||x>room.width-3||y<1||y>room.height-4)return 'Place furniture within the room, away from the exit.';
    const catalog=FURNITURE_CATALOG[kind];
    const dims:Record<string,[number,number]>={bed:[2,3],desk:[2,1],sofa:[3,1],stove:[2,1],fridge:[1,2],table:[2,2],shower:[1,2]};let [w,h]=old?[old.w||1,old.h||1]:catalog?[catalog.w,catalog.h]:dims[kind]||[1,1];const rotation=mod(Math.round((Number(c.rotation)||0)/90)*90,360);if(mod(rotation-(old?.rotation||0),180)===90)[w,h]=[h,w];
    const candidate:Prop={id:old?.id||uid('furniture'),kind:old?.kind||catalog?.kind||kind,name:old?.name||catalog?.name||kind.charAt(0).toUpperCase()+kind.slice(1),x:Math.floor(x),y:Math.floor(y),w,h,rotation,...((old?.bedCapacity||catalog?.bedCapacity)?{bedCapacity:old?.bedCapacity||catalog?.bedCapacity}:{}),...((old?.bedVariant||catalog?.bedVariant)?{bedVariant:old?.bedVariant||catalog?.bedVariant}:{}),...(old?.bedReservedFor?{bedReservedFor:old.bedReservedFor}:{}),...((old?.flatId||ownFlat?.id)?{flatId:old?.flatId||ownFlat!.id}:{})};
    if(ownFlat&&(candidate.x<ownFlat.x+.4||candidate.y<ownFlat.y+.4||candidate.x+w>ownFlat.x+ownFlat.w-.4||candidate.y+h>ownFlat.y+ownFlat.h-.4))
      return `Place furniture inside your own Flat ${ownFlat.number}, not in a neighbour's flat or the corridor.`;
    if(candidate.x+w>room.width-1||candidate.y+h>room.height-2)return 'Furniture extends beyond the room.';
    if(this.actors().some(a=>a.zone===p.zone&&a.x>=candidate.x-.3&&a.x<candidate.x+w&&a.y>=candidate.y-.3&&a.y<candidate.y+h))return 'That space is occupied by a person. Choose a clear area.';
    const rest=props.filter(v=>v.id!==old?.id);if(rest.some(v=>candidate.x<v.x+(v.w||1)&&candidate.x+w>v.x&&candidate.y<v.y+(v.h||1)&&candidate.y+h>v.y))return 'Furniture overlaps an existing object.';
    const updated=[...rest,candidate],spawn=building(p.zone)!.interior.spawn;
    for(const prop of updated.filter(v=>['bed','toilet','shower','stove','desk','door'].includes(v.kind)&&(!ownFlat||v.flatId===ownFlat.id||v.id.endsWith(':exit')))){const target=standAt(p.zone,{x:prop.x,y:prop.y+(prop.h||1)+.5},updated);if(!findPath(p.zone,spawn,target,updated).length&&distance(spawn,target)>1)return 'That would block access to a bed, workstation, bathroom or exit.';}
    this.state.furniture[p.zone]=updated;if(action==='buy')this.transaction(p,-price,'Furniture: '+kind);this.goals.clear();this.failedRoutes.clear();return `${kind} ${action==='move'?'moved':'purchased and placed'}.`;
  }
  getContext(playerId:string,npcId:string):object{
    const p=this.actor(playerId),n=this.state.npcs[npcId];if(!p||!n)return {error:'Unknown person'};
    const r=this.relation(n,p.id),day=Math.floor(this.state.minutes/1440),m=mod(this.state.minutes,1440);
    return {game:'Fictional adult Indore life simulation',clock:{absoluteMinutes:Math.floor(this.state.minutes),day:day+1,weekday:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][day%7],time:`${Math.floor(m/60)}:${String(Math.floor(m%60)).padStart(2,'0')}`},
      npc:{id:n.id,name:n.name,age:n.age,gender:n.gender,job:n.job,home:building(n.home)?.name,workplace:building(n.workplace)?.name,shift:n.shift,workdays:n.workdays,location:building(n.zone)?.name||'Town street',activity:n.activity,needs:n.needs,language:['Office manager','Banker','Software developer','Doctor'].includes(n.job)?'Mostly English, natural Hinglish when comfortable':'Natural Hinglish and English; individual personality, no stereotypes',knownRelationships:Object.entries(n.relationships).filter(([id])=>id!==p.id).slice(0,8).map(([id,r])=>({name:this.actor(id)?.name,status:r.status,trust:r.trust}))},
      player:{id:p.id,name:p.name,gender:p.gender,inPerson:p.zone===n.zone&&distance(p,n)<5,hasContact:n.contacts.includes(p.id)},relationship:r,
      influence:{trust:Math.round(r.trust),requiredTrust:INFLUENCE_TRUST,leave:n.workLeave||null,leaveBalance:ensureLeaveBalance(n,this.state),onShift:this.activeShift(n),rules:'Trusted NPCs may agree to a break (55), skip work (65), visit player home (60), follow (55), restaurant hangout (50) or hangout (45). They remain autonomous and emergencies/work can still refuse.'},persona:npcPersonaContext(this.state,n,p),contactSharing:{autonomy:'NPC apni marzi se khud decide karta/karti hai number/insta/photo dena hai ya nahi — personality, mood aur trust dekh kar. Koi hard gate nahi.',hasContact:p.contacts.includes(n.id),completedConversations:conversationCount(r)},conversation:this.conversationAvailability(playerId,npcId),
      ...workplaceMessageContext(this.state,p,n),
      tenancy:p.rental?.landlordId===n.id?{relationship:'landlord and tenant',home:building(p.home)?.name,weeklyRent:PLAYER_WEEKLY_RENT,nextDue:p.rentDue,lastBill:p.rental.lastBill,automaticPayment:true,debt:p.debt}:undefined,
      gangConnection:n.gangResident||n.gang?{crew:n.gangResident?.gang||n.gang,playerCareer:p.gangCareer?.gang||null,
        nightOperations:'20:00–06:00',jobs:'Lab work ₹300 twice nightly, selling ₹450 twice nightly, assigned clash ₹600 once nightly; all require physical completion.',
        recruitment:p.gangRecruitment?.[n.gangResident?.gang||n.gang as 'malwa'|'sarafa']?.status||'no invitation',
        rules:'Gang membership replaces legal employment only after the player explicitly accepts an earned invitation in Underworld. Existing home, rent, debts and police record remain. Conversation cannot grant membership, stock, wages, immunity or mission completion. Discuss fictional game mechanics only; no real drug-production instructions.'}:undefined,
      knownMemories:r.memories,recentConversation:(r.history||[]).slice(-12),knownNews:this.state.news.filter(v=>!v.suspect||v.suspect===p.id&&r.memories.some(t=>t.includes('personally saw'))).slice(0,3),
      knownCrimeHistory:(p.crimeMemory||[]).filter(record=>record.witnessIds.includes(n.id)||n.job==='Police officer'&&record.identified).slice(-12)
        .map(record=>({kind:record.kind,at:record.at,personallyWitnessed:record.witnessIds.includes(n.id),status:record.resolvedAt!==undefined?'Case settled; personal memory remains':record.identified?'Unresolved identified case':'Unidentified report; no confirmed suspect'})),
      appointments:this.state.appointments.filter(v=>v.npcId===n.id&&['scheduled','arrived'].includes(v.status)),smart:buildSmartAiContext(this.state,p,n,(r.history||[]).at(-1)?.text||'').context,places:TOWN.buildings.map(v=>({id:v.id,name:v.name,kind:v.kind})),
      autonomy:{trust:Math.round(r.trust),affection:Math.round(r.affection),status:r.status,onShift:this.activeShift(n),
        npcMoney:{cash:Math.round(n.cash),bank:Math.round(n.bank)},npcAge:n.age??null,
        npcVehicle:(()=>{const v=this.state.vehicles.find(v=>v.ownerId===n.id||v.assignedTo===n.id);return v?{name:v.name,kind:v.kind,fuel:Math.round(v.fuel),health:Math.round(v.health),parkedAt:v.zone}:null;})(),
        npcSchedule:{shift:n.shift||null,workdays:n.workdays??null,leave:n.workLeave||null,onBreak:onWorkBreak(n,this.state.minutes)},
        npcCurrent:{zone:n.zone,place:building(n.zone)?.name||'Town street',activity:n.activity,autonomy:n.autonomy||null},
        playerCurrent:{zone:p.zone,place:building(p.zone)?.name||'Town street',home:building(p.home)?.name,homeId:p.home},
        actions:Object.keys(AUTONOMY_TRUST),requiredTrust:AUTONOMY_TRUST,
        rules:'You are autonomous: decide yourself whether to agree. If you agree to DO something physical, return intent {kind,buildingId (from places),waitMinutes,transport} alongside reply — e.g. asked to walk to Sharma House and stand there: intent go_to_place_and_wait with that buildingId. High trust means you happily do unusual favours; low trust, duty, illness or danger means refuse or ask why (intent refuse). The game validates trust/safety/schedule and physically moves you; never claim you already arrived.'},
      rules:'Only propose actions. The game validates them. Never claim a meeting, purchase, relationship or physical act has happened without validation. No hidden world knowledge. A phone message cannot physically kiss, eat or teleport. Opposite-sex adult romance only, consent required. Be a person with a schedule, not an assistant.'};
  }
  socialPlanningContext(){
    const now=this.state.minutes,rotation=Math.floor(now/30),adults=this.actors().filter(a=>(a.age??0)>=18&&a.online!==false).sort((a,b)=>a.id.localeCompare(b.id));
    // Bound context by plausible pairs, rather than cutting serialized actors in half.
    const ranked:{a:Actor;b:Actor;partner:boolean;rank:number}[]=[];
    const anchor=adults.filter(a=>!!this.state.npcs[a.id]);
    for(let index=0;index<anchor.length;index++){
      const a=anchor[index];
      for(const b of adults){
        if(a.id===b.id||this.state.npcs[b.id]&&b.id<a.id)continue;
        const partner=['dating','married'].includes(a.relationships[b.id]?.status||'')||['dating','married'].includes(b.relationships[a.id]?.status||'');
        if(!partner&&(a.zone!==b.zone||distance(a,b)>10))continue;
        const eligible=socialEligibility(this.state,a,b,'date',false);
        if(!eligible.ready&&!/unavailable|work|urgent needs/.test(eligible.reason))continue;
        ranked.push({a,b,partner,rank:mod(index-rotation,Math.max(1,anchor.length))});
      }
    }
    ranked.sort((a,b)=>Number(b.partner)-Number(a.partner)||a.rank-b.rank||a.b.id.localeCompare(b.b.id));
    const selected=ranked.slice(0,6),ids=new Set(selected.flatMap(pair=>[pair.a.id,pair.b.id]));
    const actors=adults.filter(a=>ids.has(a.id)).map(a=>{
      const duty=shiftAt(a,now),next=nextShift(a,now);
      return {id:a.id,age:a.age,gender:a.gender,zone:a.zone,home:a.home,job:a.job.slice(0,60),workplace:a.workplace,shift:a.shift,workdays:a.workdays,
        duty:duty?{start:duty.start,end:duty.end}:null,nextShift:next?{start:next.start,end:next.end}:null,
        activity:a.activity.slice(0,80),householdId:a.householdId,needs:{energy:Math.round(a.needs.energy),hunger:Math.round(a.needs.hunger),health:Math.round(a.needs.health)},
        relationships:Object.fromEntries(selected.filter(pair=>pair.a.id===a.id||pair.b.id===a.id).map(pair=>{const id=pair.a.id===a.id?pair.b.id:pair.a.id,r=a.relationships[id];return [id,{trust:r?.trust??35,affection:r?.affection??5,status:r?.status||'acquaintance'}];}))};
    });
    const pairs=selected.map(({a,b,partner})=>({fromId:a.id,toId:b.id,partner,nearby:a.zone===b.zone&&distance(a,b)<=4,
      available:socialEligibility(this.state,a,b,'date',false).ready,
      reason:socialEligibility(this.state,a,b,'date',false).reason,
      soberForIntimacy:socialEligibility(this.state,a,b,'private',false).ready}));
    const homes=[...new Set(actors.map(a=>a.home))];
    return {minutes:now,actors,pairs,places:[{id:'cafe',hours:'06:00–24:00'},{id:'bar',hours:'16:00–24:00'},{id:'pub',hours:'18:00–02:00'},{id:'nightclub',hours:'20:00–04:00'},...homes.map(id=>({id,kind:'participant home'}))],rules:'Propose at most one available pair activity. Respect jobs and next shift; never move a player. Home/private activities require explicit invitation acceptance. No immediate relationship or money mutations.'};
  }

  applySocialPlan(proposal:{fromId:string;toId:string;kind:string;buildingId?:string},plannedAt:number):boolean{
    if(!Number.isFinite(plannedAt)||plannedAt>this.state.minutes||this.state.minutes-plannedAt>15)return false;
    const from=this.actor(proposal.fromId),to=this.actor(proposal.toId);if(!from||!to||!this.state.npcs[from.id]||!['dating','casual','kiss','makeout','private','date','cohabit','shareFinances'].includes(proposal.kind))return false;
    const night=socialNight(this.state.minutes);if(this.state.players[to.id]&&(from.approachNights?.[to.id]??-999)===night)return false;
    const before=this.state.invitations?.length||0;this.relationships.propose(from,to,proposal.kind as import('./types').InvitationKind,proposal.buildingId);const proposed=(this.state.invitations?.length||0)>before;if(proposed&&this.state.players[to.id])(from.approachNights||={})[to.id]=night;return proposed;
  }
  applyAI(playerId:string,npcId:string,proposal:AIProposal,channel:'nearby'|'phone'='nearby',text=''):string{
    const p=this.actor(playerId),n=this.state.npcs[npcId];
    const heard=!!p&&!!n&&(channel==='phone'?p.contacts.includes(n.id):n.zone===p.zone&&distance(n,p)<=5);
    const reply=this.applyAIInner(playerId,npcId,proposal,channel,text);
    if(heard&&p&&n&&text.trim()){
      // Persist the actual spoken turns in the saved world (not just an
      // AI-supplied memory note), so the NPC remembers this chat after a
      // save/reload even when the proposal carried no memory field.
      const r=this.relation(n,p.id),turns=r.history??=[];
      turns.push({at:this.state.minutes,from:'player',text:text.trim().slice(0,240)});
      if(reply.trim())turns.push({at:this.state.minutes,from:'npc',text:reply.trim().slice(0,240)});
      r.history=turns.slice(-20);
      if(!proposal.memory)this.remember(n,p.id,`${p.name} told me: ${text.trim().slice(0,180)}`);
    }
    return reply;
  }
  private applyAIInner(playerId:string,npcId:string,proposal:AIProposal,channel:'nearby'|'phone'='nearby',text=''):string{
    const p=this.actor(playerId),n=this.state.npcs[npcId];if(!p||!n)return 'This resident is unavailable.';
    if(channel==='phone'&&!p.contacts.includes(n.id))return 'Exchange phone numbers in person before messaging this resident.';
    if(channel==='nearby'&&(n.zone!==p.zone||distance(n,p)>5))return `${n.name} is too far away. Walk closer or use your phone.`;
    const r=this.relation(n,p.id);
    if(proposal.action!=='contact')this.conversationProgress(p,n,text,Number(proposal.trustDelta)||0,Number(proposal.affectionDelta)||0);
    if(proposal.memory)this.remember(n,p.id,proposal.memory.slice(0,280));p.needs.social=clamp(p.needs.social+3);n.needs.social=clamp(n.needs.social+3);
    if(isExplicitPhotoRequest(text))return 'Aisi photo main kabhi nahi bhejta/bhejti. Izzat se baat karo.';
    const action=proposal.action||'none';
    // General autonomy: the NPC AI's own structured intent wins; otherwise
    // the authored generic parser understands the request (any place +
    // movement/wait verb), unless the AI reply clearly refused.
    const aiIntent=sanitiseIntent(proposal.intent,TOWN.buildings)
      ||(AUTONOMY_TRUST[action as keyof typeof AUTONOMY_TRUST]!==undefined
        ?sanitiseIntent({kind:action,buildingId:proposal.buildingId},TOWN.buildings):undefined);
    if(aiIntent?.kind==='refuse')return String(proposal.reply||'Nahi, ye main nahi kar sakta/sakti.').slice(0,1600);
    const aiRefused=/\b(no|nahi|nahin|cannot|can't|won't|mana|mushkil|not possible)\b/i.test(proposal.reply||'');
    const intent=aiIntent||(!aiRefused&&!['kiss','makeout','dating','casual','private','date','cohabit','shareFinances','contact','appointment','meet','schedule'].includes(action)
      ?parseAutonomyRequest(text,TOWN.buildings):undefined);
    if(intent&&['take_break','skip_work','eat_together','visit_player_home'].includes(intent.kind))
      return this.influenceNpc(p,n,intent.kind==='take_break'?'break':intent.kind==='skip_work'?'skip_work':intent.kind==='visit_player_home'?'visit_home':'restaurant',/tomorrow|kal/i.test(text)?1:0);
    if(intent)return this.executeAutonomy(p,n,intent,String(proposal.reply||''));
    const influenceActions=['break','skip_work','visit_home','follow','restaurant','hangout','go_to_wait','meet_here','coffee','garden','walk','movie','bar','pub','nightclub','hug'];
    const autonomy=parseSmartAutonomy(text);
    const parsed=parseInfluenceRequest(text);
    const refused=/\b(no|nahi|nahin|cannot|can't|won't|mana|mushkil)\b/i.test(proposal.reply||'');
    const placeId=proposal.buildingId&&building(proposal.buildingId)?proposal.buildingId:resolveSmartPlace(text)?.id;
    if(action==='share_insta')return r.trust>=40?`Mera Insta hai ${instaHandleFor(n)} — follow kar lena!`:'Abhi Insta nahi dunga/dungi, pehle thoda aur jaan-pehchaan karte hain.';
    if(action==='send_photo')return r.trust>=50?`Photo bhej diya hai, dekho! Main ${building(n.zone)?.name||'town'} par hoon.`:'Abhi photo nahi bhejunga/bhejungi, pehle bharosa banao.';
    if(influenceActions.includes(action))return this.influenceNpc(p,n,action as InfluenceKind,/tomorrow|kal/i.test(text)?1:0,{buildingId:placeId,waitOnly:action==='go_to_wait'});
    if(autonomy&&!refused&&['none','eat','follow'].includes(action))return this.influenceNpc(p,n,autonomy.kind,/tomorrow|kal/i.test(text)?1:0,{buildingId:placeId,waitOnly:autonomy.waitOnly});
    if(action==='appointment'||action==='meet'||action==='schedule')return this.schedule(p,n,proposal.buildingId||'cafe',Number(proposal.at));
    if(action==='contact'||proposal.share==='share_number'){
      if(!p.contacts.includes(n.id))p.contacts.push(n.id);
      if(!n.contacts.includes(p.id))n.contacts.push(p.id);
      this.remember(n,p.id,'We exchanged phone numbers.');
      const base=String(proposal.reply||'Theek hai, number de raha/rahi hoon.');
      return base.includes(phoneNumberFor(n))?base:`${base} Mera number hai ${phoneNumberFor(n)} — Contacts mein add kar lo, call kar lena!`;
    }
    if(proposal.share==='share_insta'){
      const handle=instagramHandleFor(n),base=String(proposal.reply||'Haan, mera IndoreGram le lo!');
      this.remember(n,p.id,`I shared my IndoreGram @${handle} with ${p.name}.`);
      return base.includes(handle)?base:`${base} Mera IndoreGram hai @${handle} — follow kar lena!`;
    }
    if(proposal.share==='send_photo'){
      this.remember(n,p.id,`I sent ${p.name} a normal photo of myself.`);
      const base=String(proposal.reply||'Ye lo meri photo 📸');
      return /photo|selfie/i.test(base)?base:`${base} Ye lo meri photo 📸`;
    }
    if(['kiss','makeout','dating','casual','private','date','cohabit','shareFinances'].includes(action))return this.relationships.propose(n,p,action as import('./types').InvitationKind,proposal.buildingId);
    if(action==='outing')return this.relationships.propose(n,p,'date',proposal.buildingId);
    if(action==='flirt')return this.social(p,n,action);
    if(action==='breakup'){const result=this.relationships.breakup(n,p);return result.startsWith('You are not')?'Hum to relationship me hain hi nahi.':`${proposal.reply||'Mujhe ye relationship khatam karna hai.'} ${result}`;}
    if(action==='follow'){if(n.zone!==p.zone||distance(n,p)>4)return 'Meet me in person first.';if(this.activeShift(n)||r.trust<55)return 'I cannot come along right now; I have work or need to know you better.';n.following=p.id;(n as RichActor).followUntil=this.state.minutes+120;return `I'll walk with you for a while, ${p.name}.`;}
    if(action==='eat'){if(n.zone!==p.zone)return 'Let’s meet somewhere before we eat together.';const result=this.eat(n);return result.startsWith('No food')?'Let’s order something from the counter first.':proposal.reply||'Let’s eat together.';}
    const conversation=this.conversationAvailability(playerId,npcId),reply=String(proposal.reply||'Haan, bolo.');
    if(channel==='nearby'&&conversation.busy){const brief=reply.slice(0,240);return conversation.remainingReplies===0?`${brief} I need to get back to ${conversation.activity.toLowerCase()}. Let’s catch up later.`:brief;}
    return reply.slice(0,1600);
  }
}
