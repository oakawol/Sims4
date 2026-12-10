import type { Point } from './types';
import type { GangId } from './gang-world';

export type GangJobKind = 'lab' | 'sale' | 'clash';
export interface GangMission {
  id:string; kind:GangJobKind; gang:GangId; night:number; startedAt:number; expiresAt:number;
  reward:number; stationId?:string; targetId?:string; clashId?:string;
  progress:number; package:boolean; buyerReserved:number;
}
export interface GangClash {
  id:string; night:number; point:Point; actorIds:string[]; startedAt:number; expiresAt:number;
  status:'travelling'|'fighting'|'resolved'; participants:Record<string,{damage:number;minutes:number}>;
  lastStrikeAt:number; winner?:GangId;
  lastGunfireAt?:number; startNotified?:boolean; gunfireNotified?:boolean; policeWarnedAt?:number; policeShots?:number; policeResponderIds?:string[]; policeDispatchedAt?:number; coverPoints?:Record<string,Point>;
}
export interface GangFactionState {
  heat:number; discovered:boolean; lastActivityAt:number; night:number;
  budget:number; stock:number; reservedBudget:number; ingredients?:number; lastEconomyDay?:number; lastSales?:number; lastExport?:number; lastRevenue?:number; lastWages?:number; productionTarget?:number; marketLog?:string; aiExportTarget?:number; lastRaidNight?:number; lastPatrolAt?:number;
  patrolOfficerId?:string; patrolUntil?:number;
  raid?:{id:string;night:number;officerIds:string[];startedAt:number;enteredAt?:number;lastShotAt?:number;status:'approaching'|'searching'|'resolved'};
}
export type RangdariController = GangId | 'independent';
export type RangdariOutcome = 'paid'|'refused'|'fight'|'police'|'rivals'|'defended'|'joined'|'tipped'|'collected';
/** Per-target hafta record. All fields optional in old saves; ensureRangdari fills them. */
export interface RangdariTargetState {
  id:string; name:string; kind:'business'|'vendor'|'npc';
  buildingId?:string; zone:string; point:Point; territory:GangId|'contested';
  baseAmount:number;
  /** Protection expiry (game minutes): no second demand before this. */
  rangdariPaidUntil?:number;
  controllingGang?:RangdariController;
  amount?:number; lastCollectionAt?:number; lastCollectorId?:string;
  cooldownUntil?:number; collections?:number; totalCollected?:number;
  lastOutcome?:RangdariOutcome; lastAttemptAt?:number; lastHeat?:number;
}
export interface RangdariCollection { at:number; targetId:string; gang:RangdariController; amount:number; collectorId:string; outcome:RangdariOutcome }
export interface RangdariState {
  targets:Record<string,RangdariTargetState>;
  collections?:RangdariCollection[];
  lastAutonomousAt?:number; lastAutonomousSlot?:string;
}
export interface GangState {
  factions:Record<GangId,GangFactionState>;
  clashes?:GangClash[]; nextClashAt?:number; lastHeatTick?:number;
  rangdari?:RangdariState;
}
