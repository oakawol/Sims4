import type { GangId } from './gang-world';
import type { GangMission, GangState } from './gang-types';
import type { Intoxication, LeisureVisit } from './nightlife';
import type { TaxiRide, TaxiStatEntry } from './taxis';
import type { BankLoan } from './loans';
import type { CourtCase } from './court';
export type Point = { x: number; y: number };
export type Gender = 'male' | 'female';
export type Need = 'hunger' | 'water' | 'energy' | 'hygiene' | 'health' | 'social';
export type Role = 'coder' | 'barista' | 'shop' | 'courier' | 'mechanic' | 'police' | 'paramedic' | 'firefighter' | 'bartender' | 'teacher';
export type AgeGroup = 'kid' | 'teen' | 'adult' | 'elder';
export type LifeStage = AgeGroup;
export interface Obituary { id:string; name:string; age?:number; job?:string; home?:string; diedAt?:number; at?:number; cause:string; location?:string; killerId?:string; killerName?:string }
export interface BusStop { id: string; name: string; x: number; y: number; buildingId?: string }
export interface Prop extends Point { id: string; kind: string; name: string; w?: number; h?: number; rotation?: number; bedReservedFor?: string; /** Sleepers this bed holds (King Family Double Bed 3, Kids Bunk 2, ordinary bed 1). */ bedCapacity?: number; bedVariant?: 'king' | 'bunk' | 'single' | 'dorm'; /** Apartment flat this prop belongs to (e.g. 'flat101'); absent for common areas. */ flatId?: string }
export interface Building extends Point { id: string; name: string; kind: string; w: number; h: number; door: Point; /** Centre anchor (town tiles) for map/overview name labels. */ labelAnchor?: Point; interior: { width: number; height: number; spawn: Point; props: Prop[] } }
/** A spot (town tiles) where a road's name can be drawn; angle in degrees. */
export interface RoadLabelAnchor extends Point { angle: number }
export interface Road { id?: string; name?: string; points: Point[]; width: number; labelAnchors?: RoadLabelAnchor[]; /** Divided expressway metadata (Phase 1: 4 lanes, 2+2, central median). */ lanes?: number; lanesPerDirection?: number; medianWidth?: number; divided?: boolean }
/** Named district of the 240x180 masterplan, for map watermarks/labels.
    Bounds and label anchor are in town tiles; alpha is the suggested
    watermark opacity so renderers stay consistent. */
export interface TownDistrict { id: string; name: string; x: number; y: number; w: number; h: number; label: Point; alpha: number }
export interface BusStop extends Point { id: string; name: string; buildingId?: string; zone?: 'west' | 'center' | 'east' }
export interface Town { width: number; height: number; buildings: Building[]; roads: Road[]; trees: Point[]; busStops: BusStop[]; districts?: TownDistrict[] }
export interface ConversationTurn { at: number; from: 'player' | 'npc'; text: string }
export interface Relationship {
  trust: number; affection: number; attraction: number; status: string; memories: string[];
  conversations?: number; firstConversationAt?: number; lastConversationAt?: number; lastConversationText?: string;
  /** Recent spoken turns, kept in the saved world so NPCs remember chats across reloads. */
  history?: ConversationTurn[];
}
export type WorkEmailReply = {text:string;at:number;from:'player'|'boss';source?:'authored'|'ai';aiAttempted?:boolean;pending?:boolean;pendingSince?:number;fallback?:string;decision?:string};
export interface WorkEmail {
  id:string; playerId:string; subject:string; body:string; at:number;
  kind:'welcome'|'assignment'|'warning'|'fine'|'schedule'|'rent'|'reply'|'legal'|'bonus'|'promotion'|'remote'|'overtime';
  /** Saturday overtime offer (20% chance, even on a scheduled rest day). */
  overtime?: { day:number; week:number; status:'offered'|'accepted'|'declined'|'expired'; payMultiplier:number; dailyPay:number };
  remoteWork?: { week:number; day:number; used:number; limit:number; status:'approved'|'verified' };
  workplaceRole?: Role;
  source:'authored'|'ai'; aiAttempted?:boolean; needsReply?:boolean;
  replies?:WorkEmailReply[];
}
export interface WorkShiftReview {
  day:number; attendance:number; tasks:number; perfect:boolean;
  uniformBonus:number; dayBonus:number; weekBonus:number; points:number;
}
export interface EmploymentRewards {
  level:number; points:number; qualifyingShifts:number; perfectShifts:number; managerPoints:number;
  lastManagerDay?:number; lastManagerText?:string; lastReviewedDay?:number;
  day:{day:number;uniformTasks:number;uniformBonus:number;uniformMinutes:number;failedTasks:number};
  week:{week:number;perfectDays:number[];reviewedDays:number[];paid:boolean};
  lastReview?:WorkShiftReview;
}
export type LeaveKind='sick'|'holiday'|'break';
export interface WorkLeave { kind:LeaveKind; day:number; requestedAt:number; paid:boolean; source:'self'|'influence'; influencedBy?:string; breakUntil?:number; paidAt?:number }
export interface LeaveBalance { sick:number; holiday:number; lastAccrualDay:number }
export type SocialPlanKind='visit_home'|'restaurant'|'hangout'|'go_to_wait'|'meet'|'coffee'|'garden'|'walk'|'movie'|'bar'|'pub'|'nightclub'|'hug'|'kiss'|'makeout'|'intimate';
export interface SocialPlan { id:string; hostId:string; guestId:string; kind:SocialPlanKind; buildingId:string; phase:'travel'|'socialize'|'finished'|'cancelled'; startedAt:number; updatedAt:number; endsAt:number; mealStarted?:boolean; reason?:string; label?:string; waitOnly?:boolean; interaction?:'hug'|'kiss'|'makeout'|'intimate'; via?:string }
export interface EmploymentState {
  role:Role; day:number; hiredAt:number; attendanceMinutes:number; scheduledMinutes:number; tasks:number;
  misses:number; fines:number; extraShift:number; extraWorkdays:number; reviewEligible:boolean;
  /** Workplace fines already included in aggregate Actor.debt. */
  fineDebt?: number;
  lastReviewDay?:number; lastAssignmentDay?:number; lastRentNoticeDay?:number;
  uniformCheck?: { day: number; missingMinutes: number; warned: boolean; fined: boolean };
  /** Last Saturday an overtime offer was rolled, so it never duplicates. */
  lastOvertimeOfferWeek?: number;
  /** Accepted Saturday overtime shift for one day, paid at 1.5x per task. */
  overtime?: { day:number; week:number; status:'accepted'|'declined'; payMultiplier:number; tasksDone:number };
  rewards?: EmploymentRewards;
  /** Phase 2 tech-office assignment: chosen venue, shift and job title.
   * Absent for legacy careers (CAREERS defaults apply). */
  venueId?: string; shiftChoice?: [number, number]; jobTitle?: string;
}
export interface RentalState {
  homeId: string; landlordId: string; startedAt: number; lastReminderDay?: number;
  lastBill?: { at: number; amount: number; status: 'paid' | 'missed' };
}
export interface PlayerBill {
  id: string; category: 'rent' | 'workplace_fine' | 'traffic_fine' | 'medical' | 'electricity' | 'education'; title: string;
  amount: number; paidAmount: number; outstanding: number; createdAt: number; dueAt?: number;
  status: 'paid' | 'unpaid' | 'recorded'; paidAt?: number; debtBacked: boolean;
  /** Electricity enforcement: one-time late fee once past dueAt. */
  lateFee?: number; lateFeeAt?: number;
}
export type InvitationKind = 'dating' | 'casual' | 'kiss' | 'makeout' | 'private' | 'date' | 'cohabit' | 'shareFinances' | 'marriage';
/** Live wedding ceremony; compact (ids only), capped in snapshot. */
export interface WeddingEvent { id:string; spouseIds:[string,string]; venueId:string; guestIds:string[]; phase:'gathering'|'celebrating'|'finished'; startedAt:number; endsAt:number; celebratedAt?:number; officiantId?:string }
export interface SocialInvitation { id:string; fromId:string; toId:string; kind:InvitationKind; createdAt:number; expiresAt:number; night:number; status:'pending'|'accepted'|'declined'|'expired'; buildingId?:string }
export interface DateActivity { encounterKind?:'casual'|'private'; id:string; participantIds:[string,string]; buildingId:string; phase:'travel'|'meet'|'socialize'|'finished'|'cancelled'; startedAt:number; updatedAt:number; endsAt:number; reason?:string }
export interface Household { id:string; homeId:string; memberIds:string[]; previousHousing:Record<string,{home:string;rentDue?:number;rental?:RentalState}>; married?:boolean; billsSplit?:boolean; mealBuffUntil?:number }
export interface JointTransaction { id:string; at:number; actorId:string; amount:number; reason:string }
export interface JointAccount { id:string; memberIds:[string,string]; balance:number; active:boolean; createdAt:number; transactions:JointTransaction[] }
export interface SocialCommandReceipt { actorId:string; requestId:string; text:string; ok?:boolean }
export interface Actor extends Point {
  age?:number; ageGroup?:AgeGroup; lifeStage?:LifeStage; retired?:boolean; retiredAt?:number; parents?:string[]; parentIds?:string[]; childrenIds?:string[]; generationNumber?:number; familySurname?:string; schoolEnrollment?:'none'|'school'|'college'|'graduated'; educationProgress?:number; grades?:number; lastEducationFeeWeek?:number; lastEducationProgressDay?:number; bornAt?:number; pfBalance?:number; lastPensionDay?:number; griefUntil?:number; education?: { kind:'school'|'college'|'teacher'|'driver'; seatIndex?:number; busStopId?:string; classRoom?:'a'|'b' }; householdId?:string; jointAccountId?:string; approachNights?:Record<string,number>;

  id: string; name: string; gender: Gender; zone: string; home: string; job: string; workplace: string;
  color: number; skin: number; hair: number; facing: string; activity: string; cash: number; bank: number;
  needs: Record<Need, number>; inventory: Record<string, number>; relationships: Record<string, Relationship>;
  contacts: string[]; /** Where each contact came from, e.g. 'DilSe'. */ contactSources?: Record<string,string>; wanted: number; jailUntil: number; hospitalUntil: number; role?: Role;
  shift?: [number, number]; /** Deterministic -20..+25 min schedule jitter. */ scheduleOffset?: number; workdays?: number; gang?: string; online?: boolean; vehicle?: string;
  /** Police rank shown on station duty (constable desk, roaming officers). */
  policeRank?: 'Constable' | 'Head Constable' | 'Sub-Inspector';
  /** Monday-first roster; overnight ends may exceed 1440. */
  npcRoster?: ([number, number] | null)[];
  npcRosterVersion?: number; npcGangRosterVersion?:number;
  intoxication?: Intoxication;
  leisure?: LeisureVisit;
  lastNightlifeVisitAt?: number;
  leisureReturnUntil?: number;
  taxiRideId?: string; ridingVehicleId?: string;
  /** iBus journey (East vehicle-first travel); optional for old saves. */
  ibusTrip?: { destinationId: string; fromStopId: string; toStopId: string; stage: 'to-stop' | 'waiting' | 'riding' | 'done'; bookedAt: number; fare: number; vehicleId?: string; resumeActivity?: string; resumePoint?: Point };
  /** Gig Earn Mode (player taxi/food duty); optional for old saves. */
  playerGigMode?: 'off'|'taxi'|'food'; activePlayerGigId?: string; gigEarningsToday?: number; gigEarningsDay?: number;
  /** Patient is in the medic's care, including stretcher and hospital handoff. */
  medicalIncidentId?: string; assignedIncident?: string;
  dui?: { offences: number; episode?: number; chargedEpisode?: number; chargedCaseId?: string; lastMovedAt?: number };
  target?: Point; targetZone?: string; salary?: number; taskProgress?: number; lastPaidDay?: number;
  npcWork?: { day: number; minutes: number };
  npcCareer?: NpcCareer;
  careerSummary?:{title:string;dailyRate:number;recentPay:number};
  freelance?: { day:number; tasks:number; progress:number; deskId?:string };
  homeActivity?: { day:number; watched:number; until?:number; televisionId?:string; seat?:Point; sessionMinutes?:number; spotId?:string; spotKind?:string; facing?:string; seatPropId?:string; seated?:boolean; activity?:string };
  homeDeskId?:string;
  /** Reserved public seat (waiting sofa/bench/chair slot) while sitting. */
  seatedAt?: { zone:string; propId:string; slot:number; x:number; y:number; facing:string; since:number };
  /** Weekend Rajwada Garden hangout visit (see shared/weekend-garden.ts). */
  weekendGarden?: { day:number; admittedAt:number; leaveAt:number; until:number; step:number;
    mode:'stroll'|'sit'|'fountain'|'chat'|'snack'; x:number; y:number;
    seatPropId?:string; seatSlot?:number; facing?:string; group?:number;
    snackDone?:boolean; boosted?:boolean; done?:boolean };
  /** Subah ka routine progress for one calendar day (toilet/brush/bath/dress/chai). */
  morningRoutine?: { day:number; step:number; until?:number; done?:boolean; eveningWashDay?:number };
  emergencyCooldowns?: Partial<Record<EmergencyService,number>>;
  lastSupportDay?: number; engagedUntil?: number;
  lastWorshipDay?: number; faithPlace?: 'mandir'|'masjid'; worshipUntil?: number; karma?: number; lastPrayerAt?: number;
  npcFoodBudget?: { day: number; spent: number };
  spriteVersion?: number; outfitId?: string; casualOutfitId?: string; baseOutfitColor?: number; autoWorkOutfit?: boolean;
  sleepBedId?: string;
  /** Player applied to live at Community Aid Bhavan while unemployed. */
  aidResident?: boolean; aidPreviousHome?: string; aidPreviousBedId?: string;
  /** Applied once for Community Aid: ₹400/day auto-credit while unemployed. */
  aidEnrolled?: boolean; aidEnrolledDay?: number;
  handcuffProgress?: number;
  /** Personal wanted tracking: police last-seen knowledge, radio delay and
   * hiding/decay clock. Gang heat lives in gang state, never here. */
  wantedState?: { lastSeenAt?: number; lastKnown?: { zone: string; x: number; y: number; at: number }; radioAt?: number; unseenMinutes?: number; speed?: number; prevX?: number; prevY?: number; prevZone?: string; shoutAt?: number }; performance?: number; jobLevel?: number; urgentNeed?: { kind: 'water' | 'food' | 'rest' | 'hygiene'; startedAt: number };
  deliveryVehicleId?: string; deliveryTrip?: { vehicleId: string; distance: number; collectedAt: number; pickup?: Point; lastDrivenPosition?: Point };
  /** Where this resident last parked their own vehicle; they walk back to
   *  that exact vehicle instead of it respawning beside them. */
  parkedVehicle?: { vehicleId: string; x: number; y: number; facing: string; buildingId?: string; at?: number };
  deliveryReturn?: { vehicleId: string; companyId: string; startedAt: number; resting?: boolean };
  earnedIncome?: number; lastVehiclePurchaseDay?: number;
  employment?: EmploymentState;
  previousEmployment?: EmploymentState;
  remoteWork?: { week:number; days:number[]; verifiedDays:number[] };
  careerProgress?: Partial<Record<Role,EmploymentRewards>>;
  rental?: RentalState;
  /** Purchased homes remain owned when the resident moves elsewhere. */
  ownedHomes?: string[];
  workplaceMessages?: { role: Role; workplace: string; joinedAt: number; lastMessageDay: number; coworkerIds: string[] };
  workDay?: number; workCount?: number; taskUntil?: number; workStarted?: number; delivery?: string; taskZone?: string; taskStationId?: string; taskTargetId?: string;
  lastMeal?: number; mealSlot?: number; diningUntil?: number;
  speech?: { text: string; until: number };
  debt?: number; loan?: BankLoan; creditScore?: number; rentDue?: number; electricityDue?: number; bills?: PlayerBill[];
  /** Earmarked Patel Motors repair money already advanced (bank loan /
   *  Community Aid / employer) for one damaged vehicle, so a broke NPC can
   *  still get repaired and the advance is never credited twice. */
  repairAdvance?: { vehicleId: string; amount: number; at: number; source: string };
  /** Bijli cut for an overdue electricity bill; restored on payment. */
  powerCut?: boolean; powerCutAt?: number;
  /** Lifetime workplace fines represented in Bills, including trimmed receipts. */
  workplaceFinesAccounted?: number;
  hasDegree?: boolean; degreeProgress?: number; collegeEnrolled?: boolean; movieTicket?: {day:number;title:string;companionId?:string;popcorn?:boolean;drink?:boolean;boughtAt:number;watched?:boolean};
  marriedTo?: string; marriedAt?: number; /** Married + shared house/apartment: generational births may add a child. */ childrenEligible?: boolean; following?: string; followUntil?: number; suspendedAt?: number;
  /** Autonomous action the NPC agreed to (AI intent or authored parser):
   *  physically travel there, then wait/sit until waitUntil, then resume. */
  autonomy?: { kind: string; buildingId?: string; placeName?: string; requestedBy: string;
    startedAt: number; waitUntil?: number; phase: 'travel' | 'waiting' | 'sitting';
    transport?: 'walk' | 'taxi' | 'drive'; arrivedAt?: number; notified?: boolean };
  workLeave?: WorkLeave; leaveBalance?: LeaveBalance; socialBreakUntil?: number;
  underworldAccess?: boolean;
  gangCareer?: { gang:GangId; joinedAt:number };
  /** Temporary out-of-town visitor (unknown drug buyer); removed after leaving. */
  nightVisitor?: { gang:GangId; night:number };
  gangResident?: { gang:GangId; duty:'leader'|'lab'|'runner'|'enforcer' };
  party?: 'bjp'|'congress';
  gangRecruitment?: Partial<Record<GangId,{status:'accepted'|'delivered'|'invited';startedAt:number;expiresAt:number;targetId:string}>>;
  discoveredGangs?: GangId[];
  gangQuota?: { night:number; lab:number; sale:number; clash:number };
  gangMission?: GangMission;
  gangFleeUntil?: number;
  /** Rangdari protection mirror for NPC targets (central record: gangs.rangdari). */
  rangdariPaidUntil?: number; rangdariGang?: string;
  /** Civic reputation earned e.g. defending a rangdari victim. */
  civicReputation?: number;
  /** Saved police record: crimes remain on the actor even after wanted stars are cleared. */
  crimeMemory?: CrimeMemory[];
  /** Adalat: pending hearing, bail status and conviction record (optional, old saves default clean). */
  activeCourtCase?: CourtCase | null; criminalConvictions?: number; onBail?: boolean;
  felonyDisqualified?: boolean; lastConvictionAt?: number; crimeFreeSince?: number;
  /** Festival participation / gulal tint (see shared/town-life.ts). */
  festival?: { day:number; kind:string; until:number; tint?:number };
  /** Monsoon: minutes spent soaked outdoors; fever from sustained rain. */
  hasFever?: boolean; hasUmbrella?: boolean;
  /** Monsoon soak accumulator + sardi-bukhar from rain exposure. */
  rainExposure?: { wetMinutes:number };
  rainSickness?: { kind:'sardi-bukhar'; since:number; until:number };
}
export interface VehicleParking extends Point { road: Point; facing: string; buildingId?: string; ownerId?: string; parkedAt?: number; temporary?: boolean; /** Actor who deliberately parked here; a manual spot is never migrated/retrieved away. */ parkedBy?: string; manual?: boolean }
export interface Vehicle extends Point { id: string; kind: string; name: string; color: number; facing: string; driver?: string; occupants?: string[]; /** Flashing lights + siren while actively pursuing a wanted suspect. */ pursuit?: boolean; zone: string; fuel: number; health: number; /** Derived from health: >65 pristine, 25-65 dented, <25 wrecked. */ damageState?: 'pristine'|'dented'|'wrecked'; dentSide?: 'front'|'rear'|'side'; /** Game-minute of last collision/vandalism hit, drives client shake/sparks. */ lastImpactAt?: number; parking?: VehicleParking; parkingTarget?: VehicleParking; ownerId?: string; companyId?: string; assignedTo?: string; modelId?: string; purchasedAt?: number; power?: number; topSpeed?: number; /** Owner-granted borrowing permission (family needs none). */ permission?: { actorId: string; grantedBy: string; until: number }; /** Active vehicle-theft case id while stolen/unrecovered. */ theftCaseId?: string }
/** Vehicle theft: owner discovers, walks to the police station, reports;
 * only then (or if police/owner saw it) do wanted stars + pursuit start. */
export interface VehicleTheftCase {
  id: string; vehicleId: string; ownerId: string; thiefId: string; stolenAt: number;
  lastParked: { x: number; y: number; facing: string };
  status: 'undiscovered' | 'owner-reporting' | 'reported' | 'recovered' | 'returned';
  seenByOwner?: boolean; discoveredAt?: number; reportAt?: number; reportedAt?: number;
  recoveredAt?: number; returnedAt?: number; crimeMemoryId?: string;
}
export interface Animal extends Point { id: string; name: string; kind: 'dog' | 'cat'; zone: string; owner?: string; activity: string; hunger: number; home: Point; homeZone?: string; facing: string; interactionUntil?: number; speech?: { text: string; until: number } }
export interface Animal extends Point { id: string; name: string; kind: 'dog' | 'cat'; zone: string; owner?: string; activity: string; hunger: number; home: Point; homeZone?: string; packId?: string; facing: string; interactionUntil?: number; speech?: { text: string; until: number } }
/** Patel Motors exterior full-repair job: queued until a mechanic is free,
 *  then the mechanic walks out and repairs for 20 game minutes. */
export interface PatelRepairJob {
  id: string; customerId: string; vehicleId: string; mechanicId?: string;
  status: 'queued' | 'mechanic-coming' | 'repairing' | 'done' | 'cancelled';
  createdAt: number; startedAt?: number; completesAt?: number; finishedAt?: number;
  cost: number; paidCash: number; paidBank: number; startHealth: number;
  bay: Point; lastSoundAt?: number;
}
export interface AccidentScene {
  id:string; vehicleIds:string[]; driverIds:string[]; responsibleId:string;
  x:number; y:number;
  phase:'arguing'|'mechanic-coming'|'repairing'|'done'|'timeout';
  createdAt:number; expiresAt:number; finishedAt?:number;
  mechanicId?:string; policeId?:string;
  costs:Record<string,number>; paid?:boolean;
  /** Raat (22:00-06:00) collision: Patel worker neend se uth kar aata
   *  hai, dono involved driver normal repair ka 2x dete hain. */
  nightCall?:boolean; charges?:Record<string,number>; chargeBreakdown?:string;
  standPoints:Record<string,Point>;
  argueStep:number; nextArgueAt:number; lastSoundAt?:number;
  repairVehicleId?:string; repairStartedAt?:number; repairUntil?:number; repairStartHealth?:number;
}
export interface Appointment { id: string; npcId: string; playerId: string; buildingId: string; at: number; status: 'scheduled' | 'arrived' | 'completed' | 'cancelled'; reason?: string }
export interface Message { id: string; from: string; to: string; text: string; at: number; channel: 'nearby' | 'phone' | 'system'; source?: 'ai' | 'offline'; requestId?: string }
export interface News { id: string; title: string; body: string; at: number; suspect?: string; kind?: 'khabar'|'afwah'; aiGenerated?: boolean; sourceEventIds?: string[] }
export interface CrimeMemory { id: string; kind: string; at: number; identified: boolean; witnessIds: string[]; wantedPoints?: number; resolvedAt?: number; /** Civilian witness report reaches police at this minute. */ reportAt?: number }
export interface Incident extends Point { id: string; kind: 'injury' | 'fire' | 'crime'; zone: string; status: string; actorId?: string; suspectId?: string; identified: boolean; responderId?: string; vehicleId?: string; crimeKind?: string; crimeMemoryId?: string; treatmentPrepaid?: boolean; hospitalTransport?: boolean; progress: number; at: number;
  /** Rangdari shake-down fields (crimeKind 'rangdari'); live ones use status 'rangdari-live'. */
  rangdariTargetId?: string; rangdariGang?: string; rangdariAmount?: number; rangdariExpiresAt?: number; rangdariOutcome?: string; rescueDeadlineAt?: number; savedNewsAt?: number;
  /** Emergency-stage watchdog: when the current status began, and the
   *  crew member last released for being stuck in one stage. */
  statusSince?: number; statusTracked?: string; watchdogResponderId?: string; watchdogAt?: number }
export interface FoodOrder {
  id: string; customerId: string; playerId: string; item: string; quantity: number; total: number;
  /** Optional multi-item cart; item/quantity remain for older saves and NPC orders. */
  items?: FoodOrderLine[];
  waterQuantity?: number;
  deliveryFee?: number; deliveryDistance?: number;
  /** Payment split for refund-to-source (cash first, then bank/UPI). */
  paidCash?: number; paidBank?: number;
  status: 'queued' | 'preparing' | 'delivering' | 'delivered' | 'cancelled';
  createdAt: number; updatedAt: number; expiresAt: number; courierId?: string; eta?: number;
  destinationZone?: string; destination?: Point; routedAt?: number; mealSlot?: number;
  kitchenId?: string;
  tip?:number; /** Total tip paid for this order (checkout + instant); hides duplicate tip UI. */ tipAmount?:number; rating?:number; ratedAt?:number; pingedAt?:number;
  address?: { kind:'home'|'work'; zone:string; point:Point; availableUntil:number;
    /** Ordered from another building; customer is travelling to the address. */ orderedAway?:boolean };
  refundedAt?:number; gigCollectedAt?:number;
}
export interface FoodOrderLine { item: string; quantity: number }
/** Compact live rider telemetry for the ordering player's snapshot. */
export interface ActiveOrderTracking {
  orderId:string; stage:'queued'|'preparing'|'out_for_delivery'|'arriving'|'delivered';
  status:FoodOrder['status']; riderId?:string; riderName?:string; riderX:number; riderY:number; riderZone:string;
  restaurantId:string; restaurantName:string; restaurantX:number; restaurantY:number;
  playerX:number; playerY:number; stepsRemaining:number; etaMinutes:number; headline:string; tipAmount?:number;
}
/** Compact live taxi telemetry for the passenger's snapshot (see
 *  getActiveTaxiTracking in shared/taxis.ts). Coordinates are town
 *  tiles; driver/vehicle fields appear once a driver is assigned. */
export interface ActiveTaxiTracking {
  rideId: string; stage: string; tier: string; otp?: string; fare: number;
  destinationId: string; etaMinutes?: number;
  driverId?: string; driverName?: string; driverX?: number; driverY?: number; driverZone?: string;
  vehicleId?: string; vehicleName?: string; vehicleX?: number; vehicleY?: number;
  pickupX: number; pickupY: number; dropoffX: number; dropoffY: number;
  driversOnDuty: number; headline: string;
}
/** Public, anonymous counts of NPC orders; player deliveries stay private. */
export interface RestaurantDeliverySummary {
  day: number; queued: number; preparing: number; delivering: number;
  deliveredToday: number; orderedToday: number;
}
export interface DineInOrder {
  id: string; customerId: string; seatId: string; tableId: string; item: string; price: number; mealSlot: number;
  /** Optional multi-item cart; item remains the primary dish for older saves. */
  items?: FoodOrderLine[];
  /** Portions already consumed from a served cart through Inventory or the table menu. */
  eatenItems?: FoodOrderLine[];
  waterQuantity?: number;
  status: 'walking' | 'choosing' | 'seated' | 'ordered' | 'preparing' | 'ready' | 'serving' | 'served' | 'eating' | 'leaving' | 'completed' | 'rejected' | 'cancelled';
  createdAt: number; updatedAt: number; waiterId?: string; takenBy?: string; chefId?: string;
  orderedAt?: number; prepareUntil?: number; paidAt?: number; refundedAt?: number; servedAt?: number; eatenAt?: number;
  foodGivenAt?: number; eatUntil?: number; stockReserved?: boolean;
  servicePoint?: Point;
  needPausedAt?: number; needPauseMinutes?: number;
  result?: 'completed' | 'rejected' | 'cancelled';
}
export interface BreakInAttempt {
  buildingId: string; tool: 'lockpick' | 'crowbar'; startedAt: number; completeAt: number;
  origin: Point; night: number; crimeMemoryId?: string;
}
/** A visitor is deliberately not a town resident: no routines, contacts or needs. */
export interface UnderworldCourier extends Point { id: string; name: string; zone: 'town'; facing: string }
export interface UnderworldDelivery {
  id: string; playerId: string; item: string; quantity: number; total: number;
  status: 'outbound' | 'leaving' | 'delivered' | 'cancelled';
  createdAt: number; updatedAt: number; expiresAt: number; deliveredAt?: number;
  meetingPoint?: Point; courier?: UnderworldCourier; returnPoint?: Point;
}
export interface UnderworldState {
  opened: Record<string, { night: number; by: string[] }>;
  loot: Record<string, { night: number; remaining: number }>;
  attempts: Record<string, BreakInAttempt>;
  deliveries: UnderworldDelivery[];
}
export type EmergencyService = 'police'|'ambulance';
export interface EmergencyCall { id:string; callerId:string; service:EmergencyService; actorId?:string; zone:string; point:Point; at:number; status:'queued'|'dispatched'|'responding'|'resolved'; incidentId?:string; severity:number }
export interface PoliceTeam { suspectId?:string; incidentId:string; officerIds:string[]; vehicleIds:string[]; desiredOfficers:number; lastKnown?:{zone:string;point:Point;at:number}; armedAggression?:boolean; roadblocks?:{officerId:string;vehicleId?:string;x:number;y:number;at:number}[]; dispatchedAt?:number; searchSince?:number }
export interface NpcCareer { level:number; points:number; qualifyingShifts:number; perfectShifts:number; title:string; dailyRate:number; recentPay:number; day:number; tasks:number; productiveMinutes:number; attendance:number; uniformMinutes:number; missingUniform:number; uniformFined:boolean; misses:number; reviewed?:boolean; excused?:boolean; perfectDays:number[]; scheduledMinutes?:number; reviewEligible?:boolean; uniformTasks?:number; excusedMinutes?:number; baseRate?:number; paidWeek?:number; pendingPay?:number }
export interface EventProposalContext { minutes:number; actorIds:string[]; buildingIds:string[] }
export interface EventProposal { kind:'fire'|'injury'|'gathering'|'gang'; targetId?:string; actorIds?:string[]; buildingId?:string; summary?:string; proposedAt?:number }
export type GramFilter = 'normal' | 'warm' | 'sarafa_neon' | 'retro' | 'noir';
/** Compact scene descriptor only — never base64. `seed` (short, per post/story) makes every rendered photo unique yet deterministic; optional for old saves. */
/** AI vector-art shape on a 0..100 grid: r=[x,y,w,h], c=[cx,cy,r], p=[x1,y1,x2,y2,...]. Never raw SVG. */
export interface GramArtShape { t: 'r' | 'c' | 'p'; coords: number[]; fill: string }
export interface GramAiArt { bg: string; shapes: GramArtShape[] }
export interface GramPhoto { kind: 'moment' | 'food' | 'incident' | 'gang' | 'nightlife' | 'weather' | 'selfie'; zone: string; buildingId?: string; x: number; y: number; actorIds: string[]; filter: GramFilter; propTag?: string; seed?: string; aiArt?: GramAiArt; /** Server file id for a real AI view photo (/gram-photos/<imageId>); never base64. NPC view posts/stories only. */ imageId?: string }
export interface GramComment { id: string; authorId: string; authorName: string; text: string; at: number }
export interface GramPost { id: string; authorId: string; authorName: string; isNpc: boolean; handle: string; roleTag?: string; location: string; buildingId?: string; photo: GramPhoto; caption: string; likes: string[]; comments: GramComment[]; at: number; category: 'buzz' | 'food' | 'crime' | 'lifestyle' }
export interface GramStory { id: string; authorId: string; authorName: string; handle: string; location: string; photo: GramPhoto; caption: string; viewedBy: string[]; at: number; expiresAt: number }
export interface GramProfileMeta { actorId: string; handle: string; bio: string; verified?: boolean; followers: string[]; following: string[] }
export interface GramDmMessage { id: string; fromId: string; toId: string; text: string; sharedPostId?: string; storyReplyText?: string; at: number; seen: boolean;
  /** NPC reply held until AI/authored words final; redacted in snapshots. */
  aiPending?: boolean; pendingSince?: number; typingUntil?: number }
export interface GramActivityEvent { id: string; kind: 'like' | 'comment' | 'follow' | 'story_view' | 'dm'; actorId: string; actorName?: string; targetId: string; postId?: string; storyId?: string; text: string; at: number; seen?: boolean }
export interface IndoreGramState { posts: GramPost[]; stories: GramStory[]; lastNpcPostAt: number; lastNpcStoryAt: number; profiles?: Record<string, GramProfileMeta>; dms?: GramDmMessage[]; activityLog?: GramActivityEvent[]; lastAutonomousAt?: number; /** Real-photo generation budget per room (game day + count + last attempt minute). */ imageGen?: { day: number; count: number; lastAt: number } }
/** DilSe dating app. Compact state only — portraits are client-rendered, never base64. */
export type DatingLookingFor = 'casual' | 'serious' | 'vibe';
export type DatingPreference = 'everyone' | 'men' | 'women';
export type DatingStage = 'matched' | 'talking' | 'crush' | 'dating' | 'partner';
export interface DatingProfile {
  actorId: string; isPlayer: boolean; optIn: boolean;
  bio: string; interests: string[]; lookingFor: DatingLookingFor; preference: DatingPreference;
  prompts: { question: string; answer: string }[];
  updatedAt: number;
  superLikesDay: number; superLikesUsed: number;
  blockedIds: string[]; reportedIds: string[];
  /** DilSe account warnings earned by abusing matches (report + block). */
  accountWarnings?: number;
  /** Last passed actor, for a single limited Rewind. */
  lastPassId?: string; rewindsDay: number; rewindsUsed: number;
}
export interface DatingSwipe {
  id: string; fromId: string; toId: string;
  kind: 'pass' | 'like' | 'super';
  status: 'pending' | 'matched' | 'declined' | 'passed' | 'expired';
  at: number; reviewAfter?: number; reason?: string; autonomous?: boolean;
}
export interface DatingMessage {
  id: string; matchId: string; fromId: string; text: string; at: number;
  /** Photo / Instagram / number share bubbles (NPC chose to share). */
  kind?: 'text' | 'photo' | 'insta' | 'number';
  photo?: GramPhoto; instaHandle?: string; phoneNumber?: string;
  seenBy: string[];
  /** seen = read receipt; delivered = sent, other side busy/offline; pendingReply = NPC catch-up queued. */
  status: 'seen' | 'delivered' | 'pendingReply';
  /** NPC reply held back until AI/fallback words are final, then revealed
   *  once after a typing bubble. Text is redacted from snapshots meanwhile. */
  aiPending?: boolean;
  /** Real epoch ms when the held reply started (bubble delay anchor). */
  pendingSince?: number;
  /** Real epoch ms when the final reply may be revealed (typing done). */
  typingUntil?: number;
}
export type DatingMeetupKind = 'meet' | 'hug' | 'kiss' | 'makeout' | 'intimate';
export interface DatingMeetup {
  venueId: string; venueName: string; proposedBy: string; at: number;
  status: 'proposed' | 'accepted' | 'declined' | 'done';
  reviewAfter?: number; cost: number;
  /** Real building the pair travels to (venueId may be an option like 'coffee'). */
  buildingId?: string;
  /** Call-arranged preselect option id + intimacy kind, when via phone call. */
  optionId?: string; kind?: DatingMeetupKind; viaCall?: boolean;
  /** Relationship/needs effect applied once the pair actually meets. */
  effectApplied?: boolean;
  /** Travel estimate + arrival stamp for the physical meetup. */
  etaMinutes?: number; arrivedAt?: number; travelMode?: string;
  /** Proposed from DilSe chat location-marker menu (not a call). */
  viaChat?: boolean; counterText?: string;
}
export interface DatingMatch {
  id: string; participantIds: [string, string]; stage: DatingStage;
  createdAt: number; updatedAt: number;
  messages: DatingMessage[];
  unreadBy: Record<string, number>;
  /** NPC owes a late reply once free (busy/sleeping when messaged). */
  pendingReply?: { forId: string; since: number; lastText: string; kind?: 'chat' | 'number' | 'photo' | 'insta' | 'abuse'; abuseLevel?: number; abuseCount?: number };
  /** Actor ids this match has shared a phone number with (DilSe -> Contacts). */
  numberSharedWith?: string[];
  meetup?: DatingMeetup; meetupsDone: number;
  blockedBy?: string; reportedBy?: string[];
  /** How the match ended, so the final message stays readable in the UI. */
  endedReason?: 'unmatched' | 'blocked' | 'reported';
  /** Abuse strikes by the abusive side: warnings given, worst level seen. */
  abuse?: { warnings: number; strikes: number; worstLevel: number; lastAt: number };
  /** NPC↔NPC DilSe couple progressing without any player involvement. */
  autonomous?: boolean; lastNpcActionAt?: number; engagedAt?: number; proposalPlanAt?: number; proposalVenueId?: string;
}
export interface DatingState {
  profiles: Record<string, DatingProfile>;
  swipes: DatingSwipe[]; matches: DatingMatch[];
  lastTickAt: number; sequence: number; lastNpcDilSeAt?: number; npcDilSeCursor?: number;
}
export interface JobOpening {
  id:string; jobId:string; workplaceId:string; title:string; rank:number;
  degreeRequired:boolean; applicants:string[]; openedAt:number; closesAt:number;
  filledBy?:string; status?:'open'|'filled'|'closed'; reason?:'retirement'|'death'|'vacancy';
  previousHolderId?:string; salary?:number; extensions?:number;
}
export interface GigOffer { id:string; kind:'taxi'|'food'; playerId:string; passengerId?:string; orderId?:string;
  destinationId?:string; fare?:number; tier?:'bike'|'auto'|'mini'|'premier'; otp?:string;
  pickup?:Point; drop?:Point; createdAt:number; expiresAt:number; status:'pending'|'accepted'|'skipped'|'expired' }
export interface WorldState {
  gigOffers?: GigOffer[];
  /** Town masterplan version; 2 = 240x180 spaced districts. */
  layoutVersion?: number;
  jobOpenings?: JobOpening[];
  roomId: string; name: string; hostId: string; minutes: number; speed: number; revision: number;
  players: Record<string, Actor>; npcs: Record<string, Actor>; vehicles: Vehicle[]; communityAid?: any; election?: import('./elections').ElectionState; businessRevenue?: any; businessRevenueSettledDay?: number; townLife?: any; animals: Animal[];
  /** City pension treasury: 2% PF from all salaried wages; pays elder pensions. */
  pensionFund?: number; lastBijliCollectionDay?: number;
  vehicleEconomyVersion?: number; lastVehicleEconomyDay?: number;
  populationVersion?: number; npcRosterVersion?: number; gangRosterVersion?:number;
  /** Phase 3 450-NPC seeding version; absent on pre-Phase-3 saves. */
  town450Version?: number; town450Day?: number;
  /** iBus east-corridor service state (compact; buses are vehicles). */
  ibus?: { revenue: number; passengersCarried: number; lastDepartureAt?: number };
  lifeExpansionVersion?:number; emergencyCalls?:EmergencyCall[]; policeTeams?:PoliceTeam[];
  clashCooldowns?:Record<string,number>; lastRivalCheckAt?:number;
  invitations?:SocialInvitation[]; weddings?:WeddingEvent[]; /** Mirror of the latest unfinished wedding (compact, snapshot-capped). */ activeWedding?:WeddingEvent; dates?:DateActivity[]; socialPlans?:SocialPlan[]; households?:Record<string,Household>; jointAccounts?:Record<string,JointAccount>; socialCommandReceipts?:SocialCommandReceipt[]; socialSequence?:number;
  taxiRides?: TaxiRide[]; taxiStats?: TaxiStatEntry[];
  /** Snapshot-only live telemetry for the viewing passenger's active ride. */
  taxiTracking?: ActiveTaxiTracking;
  /** Patel Motors repair queue (player + NPC vehicles). */
  patelRepairs?: PatelRepairJob[];
  accidents?: AccidentScene[];
  vehicleTheftCases?: VehicleTheftCase[];
  businesses?: Record<string, { ownerId: string; purchasedAt: number; price: number; revenueCursor?: number; lastPayoutDay?: number; totalPayout?: number }>;
  workEmails?: WorkEmail[];
  /** Play Store ratings/downloads/reviews; Z.ai refreshes every 3-4 days. */
  playStore?: import('./play-store').PlayStoreState;
  /** IndoreGram feed/stories; compact descriptors only, no images. */
  indoreGram?: IndoreGramState;
  /** DilSe dating app state; snapshot-redacted per player. */
  dating?: DatingState;
  /** Night ambience/theft/outsider state (dogs, whistle, gang theft, drug buyer). */
  nightEvents?: import('./night-events').NightEventsState;
  /** Recent gunshots for client audio/tracer/muzzle-flash replay. */
  gunfire?: import('./gunfire').GunfireState;
  foodOrders?: FoodOrder[]; foodOrderTracking?: ActiveOrderTracking; restaurantSupplyDay?: number;
  restaurantDeliverySummary?: RestaurantDeliverySummary;
  dineInOrders?: DineInOrder[];
  underworld?: UnderworldState;
  gangs?: GangState; gangCrimes?: import('./gang-crimes').GangCrimeState;
  education?: import('./education').EducationState;
  obituaries?: Obituary[]; lifecycle?: { lastDay:number; sequence:number };
  appointments: Appointment[]; messages: Message[]; news: News[]; incidents: Incident[];
  furniture: Record<string, Prop[]>; stock: Record<string, Record<string, number>>;
  ledger: { at: number; actor: string; amount: number; reason: string; incomeKind?:'work'|'freelance'|'tip'|'commission'|'mission'|'gig' }[];
  eventsEnabled: boolean; lastEventDay: number; pvp: boolean;
}
export type Command = { type: string; [key: string]: unknown };
export type AcknowledgedCommand = Command & { type: 'emergencyCall' | 'foodOrder' | 'workEmailReply' | 'invitationRespond' | 'relationship' | 'dateCancel' | 'moveOut' | 'financialSharing' | 'jointTransfer' | 'proposeMarriage' | 'householdUpgrade' };
export interface CommandResult { type: 'commandResult'; requestId: string; ok: boolean; text?: string }
export interface AIProposal { reply: string; action?: string; share?: 'send_photo' | 'share_insta' | 'share_number' | 'none'; target?: string; buildingId?: string; at?: number; memory?: string; trustDelta?: number; affectionDelta?: number;
  /** Structured autonomous-action intent chosen by the NPC AI itself. */
  intent?: { kind: string; buildingId?: string; placeText?: string; waitMinutes?: number; transport?: string; reason?: string } }
export interface Notice { playerId: string; text: string; kind?: string }
export interface AIRouteStatus { enabled:boolean; model:string; provider:'zai'|'google'|'kilo'|'cloudflare'; status:'disabled'|'unverified'|'connected'|'fallback'; reason?:string }
export interface WorldSnapshot { state: WorldState; playerId: string; notices?: Notice[]; ai?: { enabled: boolean; queued: number; models: string[]; status?: 'unverified' | 'connected' | 'fallback' | 'disabled'; reason?: string; lastModel?: string; routes?: Record<'nearby'|'phone'|'background',AIRouteStatus> } }
export interface ClientApi {
  getState(): WorldState | undefined; getPlayerId(): string; send(command: Command): void;
  request?(command: AcknowledgedCommand): Promise<CommandResult>;
  onSnapshot(listener: (snapshot: WorldSnapshot) => void): void;
  onMovement?(listener: (packet: import('./movement-sync').MovementPacket, structural: boolean) => void): void;
  offMovement?(listener: (packet: import('./movement-sync').MovementPacket, structural: boolean) => void): void;
  onNotice(listener: (text: string) => void): void;
  chat(npcId: string, text: string, channel: 'nearby' | 'phone'): Promise<void>;
  getConnection(): string;
}
