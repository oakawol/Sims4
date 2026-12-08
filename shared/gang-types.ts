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
  lastGunfireAt?:number; startNotified?:boolean; gunfireNotified?:boolean;
}
export interface GangFactionState {
  heat:number; discovered:boolean; lastActivityAt:number; night:number;
  budget:number; stock:number; reservedBudget:number; lastRaidNight?:number; lastPatrolAt?:number;
  patrolOfficerId?:string; patrolUntil?:number;
  raid?:{id:string;night:number;officerIds:string[];startedAt:number;enteredAt?:number;status:'approaching'|'searching'|'resolved'};
}
export interface GangState {
  factions:Record<GangId,GangFactionState>;
  clashes?:GangClash[]; nextClashAt?:number; lastHeatTick?:number;
}
