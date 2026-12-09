import type { GangId } from './gang-world';
import type { GangMission, GangState } from './gang-types';
import type { Intoxication, LeisureVisit } from './nightlife';
import type { TaxiRide } from './taxis';
export type Point = { x: number; y: number };
export type Gender = 'male' | 'female';
export type Need = 'hunger' | 'water' | 'energy' | 'hygiene' | 'health' | 'social';
export type Role = 'coder' | 'barista' | 'shop' | 'courier' | 'mechanic' | 'police' | 'paramedic' | 'firefighter' | 'bartender';
export interface Prop extends Point { id: string; kind: string; name: string; w?: number; h?: number; rotation?: number; bedReservedFor?: string }
export interface Building extends Point { id: string; name: string; kind: string; w: number; h: number; door: Point; interior: { width: number; height: number; spawn: Point; props: Prop[] } }
export interface Road { points: Point[]; width: number }
export interface Town { width: number; height: number; buildings: Building[]; roads: Road[]; trees: Point[] }
export interface Relationship {
  trust: number; affection: number; attraction: number; status: string; memories: string[];
  conversations?: number; firstConversationAt?: number; lastConversationAt?: number; lastConversationText?: string;
}
export interface WorkEmail {
  id:string; playerId:string; subject:string; body:string; at:number;
  kind:'welcome'|'assignment'|'warning'|'fine'|'schedule'|'rent'|'reply'|'legal'|'bonus'|'promotion'|'remote';
  remoteWork?: { week:number; day:number; used:number; limit:number; status:'approved'|'verified' };
  workplaceRole?: Role;
  source:'authored'|'ai'; aiAttempted?:boolean; needsReply?:boolean;
  replies?:{text:string;at:number;from:'player'|'boss';source?:'authored'|'ai';aiAttempted?:boolean}[];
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
export interface EmploymentState {
  role:Role; day:number; hiredAt:number; attendanceMinutes:number; scheduledMinutes:number; tasks:number;
  misses:number; fines:number; extraShift:number; extraWorkdays:number; reviewEligible:boolean;
  /** Workplace fines already included in aggregate Actor.debt. */
  fineDebt?: number;
  lastReviewDay?:number; lastAssignmentDay?:number; lastRentNoticeDay?:number;
  uniformCheck?: { day: number; missingMinutes: number; warned: boolean; fined: boolean };
  rewards?: EmploymentRewards;
}
export interface RentalState {
  homeId: string; landlordId: string; startedAt: number; lastReminderDay?: number;
  lastBill?: { at: number; amount: number; status: 'paid' | 'missed' };
}
export interface PlayerBill {
  id: string; category: 'rent' | 'workplace_fine' | 'traffic_fine' | 'medical' | 'electricity'; title: string;
  amount: number; paidAmount: number; outstanding: number; createdAt: number; dueAt?: number;
  status: 'paid' | 'unpaid' | 'recorded'; paidAt?: number; debtBacked: boolean;
}
export type InvitationKind = 'dating' | 'casual' | 'kiss' | 'makeout' | 'private' | 'date' | 'cohabit' | 'shareFinances';
export interface SocialInvitation { id:string; fromId:string; toId:string; kind:InvitationKind; createdAt:number; expiresAt:number; night:number; status:'pending'|'accepted'|'declined'|'expired'; buildingId?:string }
export interface DateActivity { encounterKind?:'casual'|'private'; id:string; participantIds:[string,string]; buildingId:string; phase:'travel'|'meet'|'socialize'|'finished'|'cancelled'; startedAt:number; updatedAt:number; endsAt:number; reason?:string }
export interface Household { id:string; homeId:string; memberIds:string[]; previousHousing:Record<string,{home:string;rentDue?:number;rental?:RentalState}> }
export interface JointTransaction { id:string; at:number; actorId:string; amount:number; reason:string }
export interface JointAccount { id:string; memberIds:[string,string]; balance:number; active:boolean; createdAt:number; transactions:JointTransaction[] }
export interface SocialCommandReceipt { actorId:string; requestId:string; text:string; ok?:boolean }
export interface Actor extends Point {
  age?:number; householdId?:string; jointAccountId?:string; approachNights?:Record<string,number>;

  id: string; name: string; gender: Gender; zone: string; home: string; job: string; workplace: string;
  color: number; skin: number; hair: number; facing: string; activity: string; cash: number; bank: number;
  needs: Record<Need, number>; inventory: Record<string, number>; relationships: Record<string, Relationship>;
  contacts: string[]; wanted: number; jailUntil: number; hospitalUntil: number; role?: Role;
  shift?: [number, number]; workdays?: number; gang?: string; online?: boolean; vehicle?: string;
  /** Monday-first roster; overnight ends may exceed 1440. */
  npcRoster?: ([number, number] | null)[];
  npcRosterVersion?: number; npcGangRosterVersion?:number;
  intoxication?: Intoxication;
  leisure?: LeisureVisit;
  lastNightlifeVisitAt?: number;
  leisureReturnUntil?: number;
  taxiRideId?: string; ridingVehicleId?: string; busDestination?: string;
  /** Patient is in the medic's care, including stretcher and hospital handoff. */
  medicalIncidentId?: string;
  dui?: { offences: number; episode?: number; chargedEpisode?: number; chargedCaseId?: string; lastMovedAt?: number };
  target?: Point; targetZone?: string; salary?: number; taskProgress?: number; lastPaidDay?: number;
  npcWork?: { day: number; minutes: number };
  npcCareer?: NpcCareer;
  careerSummary?:{title:string;dailyRate:number;recentPay:number};
  freelance?: { day:number; tasks:number; progress:number; deskId?:string };
  homeActivity?: { day:number; watched:number; until?:number; televisionId?:string; seat?:Point; sessionMinutes?:number };
  homeDeskId?:string;
  emergencyCooldowns?: Partial<Record<EmergencyService,number>>;
  lastSupportDay?: number; engagedUntil?: number;
  npcFoodBudget?: { day: number; spent: number };
  outfitId?: string; casualOutfitId?: string; baseOutfitColor?: number; autoWorkOutfit?: boolean;
  sleepBedId?: string;
  handcuffProgress?: number; performance?: number; jobLevel?: number; urgentNeed?: { kind: 'water' | 'food' | 'rest' | 'hygiene'; startedAt: number };
  deliveryVehicleId?: string; deliveryTrip?: { vehicleId: string; distance: number; collectedAt: number; pickup?: Point; lastDrivenPosition?: Point };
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
  debt?: number; rentDue?: number; electricityDue?: number; bills?: PlayerBill[];
  /** Lifetime workplace fines represented in Bills, including trimmed receipts. */
  workplaceFinesAccounted?: number;
  marriedTo?: string; following?: string; suspendedAt?: number;
  underworldAccess?: boolean;
  gangCareer?: { gang:GangId; joinedAt:number };
  gangResident?: { gang:GangId; duty:'leader'|'lab'|'runner'|'enforcer' };
  gangRecruitment?: Partial<Record<GangId,{status:'accepted'|'delivered'|'invited';startedAt:number;expiresAt:number;targetId:string}>>;
  discoveredGangs?: GangId[];
  gangQuota?: { night:number; lab:number; sale:number; clash:number };
  gangMission?: GangMission;
  gangFleeUntil?: number;
  /** Saved police record: crimes remain on the actor even after wanted stars are cleared. */
  crimeMemory?: CrimeMemory[];
}
export interface VehicleParking extends Point { road: Point; facing: string; buildingId?: string }
export interface Vehicle extends Point { id: string; kind: string; name: string; color: number; facing: string; driver?: string; occupants?: string[]; busRoute?: { stopIndex: number; dwell: number; path: { x: number; y: number }[] }; zone: string; fuel: number; health: number; parking?: VehicleParking; parkingTarget?: VehicleParking; ownerId?: string; companyId?: string; assignedTo?: string; modelId?: string; purchasedAt?: number }
export interface Animal extends Point { id: string; name: string; kind: 'dog' | 'cat'; zone: string; owner?: string; activity: string; hunger: number; home: Point; homeZone?: string; facing: string; interactionUntil?: number }
export interface Appointment { id: string; npcId: string; playerId: string; buildingId: string; at: number; status: 'scheduled' | 'arrived' | 'completed' | 'cancelled'; reason?: string }
export interface Message { id: string; from: string; to: string; text: string; at: number; channel: 'nearby' | 'phone' | 'system'; source?: 'ai' | 'offline'; requestId?: string }
export interface News { id: string; title: string; body: string; at: number; suspect?: string }
export interface CrimeMemory { id: string; kind: string; at: number; identified: boolean; witnessIds: string[]; wantedPoints?: number; resolvedAt?: number }
export interface Incident extends Point { id: string; kind: 'injury' | 'fire' | 'crime'; zone: string; status: string; actorId?: string; suspectId?: string; identified: boolean; responderId?: string; vehicleId?: string; crimeKind?: string; crimeMemoryId?: string; treatmentPrepaid?: boolean; hospitalTransport?: boolean; progress: number; at: number }
export interface FoodOrder {
  id: string; customerId: string; playerId: string; item: string; quantity: number; total: number;
  /** Optional multi-item cart; item/quantity remain for older saves and NPC orders. */
  items?: FoodOrderLine[];
  waterQuantity?: number;
  deliveryFee?: number; deliveryDistance?: number;
  status: 'queued' | 'preparing' | 'delivering' | 'delivered' | 'cancelled';
  createdAt: number; updatedAt: number; expiresAt: number; courierId?: string; eta?: number;
  destinationZone?: string; destination?: Point; routedAt?: number; mealSlot?: number;
  address?: { kind:'home'|'work'; zone:string; point:Point; availableUntil:number };
  refundedAt?:number;
}
export interface FoodOrderLine { item: string; quantity: number }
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
  orderedAt?: number; prepareUntil?: number; paidAt?: number; servedAt?: number; eatenAt?: number;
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
export interface PoliceTeam { suspectId?:string; incidentId:string; officerIds:string[]; vehicleIds:string[]; desiredOfficers:number; lastKnown?:{zone:string;point:Point;at:number}; armedAggression?:boolean }
export interface NpcCareer { level:number; points:number; qualifyingShifts:number; perfectShifts:number; title:string; dailyRate:number; recentPay:number; day:number; tasks:number; productiveMinutes:number; attendance:number; uniformMinutes:number; missingUniform:number; uniformFined:boolean; misses:number; reviewed?:boolean; excused?:boolean; perfectDays:number[]; scheduledMinutes?:number; reviewEligible?:boolean; uniformTasks?:number; excusedMinutes?:number; baseRate?:number; paidWeek?:number; pendingPay?:number }
export interface EventProposalContext { minutes:number; actorIds:string[]; buildingIds:string[] }
export interface EventProposal { kind:'fire'|'injury'|'gathering'|'gang'; targetId?:string; actorIds?:string[]; buildingId?:string; summary?:string; proposedAt?:number }
export interface WorldState {
  roomId: string; name: string; hostId: string; minutes: number; speed: number; revision: number;
  players: Record<string, Actor>; npcs: Record<string, Actor>; vehicles: Vehicle[]; communityAid?: any; businessRevenue?: any; townLife?: any; animals: Animal[];
  vehicleEconomyVersion?: number; lastVehicleEconomyDay?: number;
  populationVersion?: number; npcRosterVersion?: number; gangRosterVersion?:number;
  lifeExpansionVersion?:number; emergencyCalls?:EmergencyCall[]; policeTeams?:PoliceTeam[];
  clashCooldowns?:Record<string,number>; lastRivalCheckAt?:number;
  invitations?:SocialInvitation[]; dates?:DateActivity[]; households?:Record<string,Household>; jointAccounts?:Record<string,JointAccount>; socialCommandReceipts?:SocialCommandReceipt[]; socialSequence?:number;
  taxiRides?: TaxiRide[];
  businesses?: Record<string, { ownerId: string; purchasedAt: number; price: number; revenueCursor?: number }>;
  workEmails?: WorkEmail[];
  foodOrders?: FoodOrder[]; restaurantSupplyDay?: number;
  restaurantDeliverySummary?: RestaurantDeliverySummary;
  dineInOrders?: DineInOrder[];
  underworld?: UnderworldState;
  gangs?: GangState;
  appointments: Appointment[]; messages: Message[]; news: News[]; incidents: Incident[];
  furniture: Record<string, Prop[]>; stock: Record<string, Record<string, number>>;
  ledger: { at: number; actor: string; amount: number; reason: string; incomeKind?:'work'|'freelance'|'tip'|'commission'|'mission' }[];
  eventsEnabled: boolean; lastEventDay: number; pvp: boolean;
}
export type Command = { type: string; [key: string]: unknown };
export type AcknowledgedCommand = Command & { type: 'emergencyCall' | 'foodOrder' | 'workEmailReply' | 'invitationRespond' | 'relationship' | 'dateCancel' | 'moveOut' | 'financialSharing' | 'jointTransfer' };
export interface CommandResult { type: 'commandResult'; requestId: string; ok: boolean; text?: string }
export interface AIProposal { reply: string; action?: string; target?: string; buildingId?: string; at?: number; memory?: string; trustDelta?: number; affectionDelta?: number }
export interface Notice { playerId: string; text: string; kind?: string }
export interface AIRouteStatus { enabled:boolean; model:string; provider:'zai'|'google'|'kilo'; status:'disabled'|'unverified'|'connected'|'fallback'; reason?:string }
export interface WorldSnapshot { state: WorldState; playerId: string; notices?: Notice[]; ai?: { enabled: boolean; queued: number; models: string[]; status?: 'unverified' | 'connected' | 'fallback' | 'disabled'; reason?: string; lastModel?: string; routes?: Record<'nearby'|'phone'|'background',AIRouteStatus> } }
export interface ClientApi {
  getState(): WorldState | undefined; getPlayerId(): string; send(command: Command): void;
  request?(command: AcknowledgedCommand): Promise<CommandResult>;
  onSnapshot(listener: (snapshot: WorldSnapshot) => void): void;
  onNotice(listener: (text: string) => void): void;
  chat(npcId: string, text: string, channel: 'nearby' | 'phone'): Promise<void>;
  getConnection(): string;
}
