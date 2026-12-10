import {describe,it,expect} from 'vitest';
import {buyMovieTicket,watchMovie,multiplexVisitors,MOVIE_TICKET_PRICE} from '../shared/multiplex';
import {enrollCollege,studyClass,takeExam,degreeStartingLevel,rankTitle,RANK_TITLES} from '../shared/degree';
import {createState} from '../shared/world';
function setup(){const s=createState() as any;const p=Object.values(s.players)[0] as any||{id:'p1',name:'Aviral',zone:'multiplex',cash:5000,bank:0,needs:{hunger:50,water:50,energy:50,hygiene:50,health:90,social:40},inventory:{},relationships:{}};s.players[p.id]=p;return{s,p};}
describe('multiplex',()=>{
 it('ticket 180 + popcorn, watch boosts',()=>{const{s,p}=setup();p.zone='multiplex';p.cash=5000;const before=p.cash;expect(buyMovieTicket(s,p,{popcorn:true})).toContain('ticket');expect(before-p.cash).toBe(MOVIE_TICKET_PRICE+80);expect(watchMovie(s,p)).toContain('Mood');expect(p.needs.social).toBeGreaterThan(40);});
 it('companion date affection',()=>{const{s,p}=setup();p.zone='multiplex';p.cash=5000;const c=Object.values(s.npcs)[0] as any;buyMovieTicket(s,p,{companionId:c.id});watchMovie(s,p);expect(p.relationships[c.id].affection).toBeGreaterThan(20);});
 it('visitors exclude kids',()=>{const{s}=setup();s.minutes=3*1440+18*60;const v=multiplexVisitors(s);expect(v.every((n:any)=>n.ageGroup!=='kid')).toBe(true);});
});
describe('degree',()=>{
 it('enroll 1500 study exam unlocks rank1 all jobs',()=>{const{p}=setup();p.zone='college';p.cash=5000;expect(enrollCollege(p)).toContain('enrollment');expect(p.cash).toBe(3500);
  for(let d=0;d<12;d++)studyClass(p,d*1440+600);
  expect(p.degreeProgress).toBe(100);expect(takeExam(p)).toContain('Degree Promotion');expect(degreeStartingLevel(p)).toBe(1);
  for(const role of Object.keys(RANK_TITLES))expect(rankTitle(role,1)).not.toBe(rankTitle(role,0));});
 it('no study sunday/night',()=>{const{p}=setup();p.zone='college';p.cash=5000;enrollCollege(p);expect(studyClass(p,6*1440+600)).toContain('Sunday');expect(studyClass(p,1200)).toContain('08:30');});
});
