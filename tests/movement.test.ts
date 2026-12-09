import {describe,it,expect} from 'vitest';
import {RemoteMovement} from '../client/movement';
const actor=(x:number)=>({id:'a',x,y:0,zone:'bar'} as any);
describe('remote movement smoothing',()=>{it('interpolates across 400ms broadcast without freezing',()=>{const m=new RemoteMovement();m.receive([actor(0)],0);m.receive([actor(4)],400);m.receive([actor(8)],800);const p1=m.position(actor(8),900);const p2=m.position(actor(8),1100);expect(p2.x).toBeGreaterThan(p1.x);});it('extrapolates briefly after last sample',()=>{const m=new RemoteMovement();m.receive([actor(0)],0);m.receive([actor(4)],400);const p=m.position(actor(4),1000);expect(p.x).toBeGreaterThan(4);});});
