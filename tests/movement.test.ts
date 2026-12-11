import {describe,it,expect} from 'vitest';
import {RemoteMovement} from '../client/movement';
const actor=(x:number)=>({id:'a',x,y:0,zone:'bar'} as any);
describe('remote movement smoothing',()=>{it('interpolates across 400ms broadcast without freezing',()=>{const m=new RemoteMovement();m.receive([actor(0)],0);m.receive([actor(4)],400);m.receive([actor(8)],800);const p1=m.position(actor(8),900);const p2=m.position(actor(8),1100);expect(p2.x).toBeGreaterThan(p1.x);});it('never extrapolates a walking NPC past their stop point (restaurant jitter)',()=>{const m=new RemoteMovement();m.receive([actor(0)],0);m.receive([actor(4)],400);const p=m.position(actor(4),1000);expect(p.x).toBe(4);});it('deadband keeps seated diners still',()=>{const m=new RemoteMovement();m.receive([actor(4)],0);m.receive([actor(4.01)],50);m.receive([actor(3.99)],100);expect(m.position(actor(4),300).x).toBe(4);});});

import { ClickMove } from '../client/movement';
describe('click-to-move', () => {
  it('steers through waypoints and stops at the target', () => {
    const move = new ClickMove();
    move.start([{ x: 2, y: 0 }, { x: 2, y: 3 }], { x: 2, y: 3 }, 'town', 0);
    expect(move.direction({ x: 0, y: 0 }, 0)).toMatchObject({ dx: 1, dy: 0 });
    expect(move.direction({ x: 1.9, y: 0 }, 100).dy).toBeGreaterThan(.9);
    expect(move.direction({ x: 2, y: 2.9 }, 200)).toEqual({ dx: 0, dy: 0 });
    expect(move.active).toBe(false);
  });
  it('repaths once when stuck against furniture, then stops instead of walking in place', () => {
    const move = new ClickMove();
    move.start([{ x: 5, y: 0 }], { x: 5, y: 0 }, 'town', 0);
    expect(move.direction({ x: 0, y: 0 }, 0).dx).toBe(1);
    expect(move.direction({ x: 0, y: 0 }, 1300)).toMatchObject({ repath: true });
    move.restart([{ x: 5, y: 1 }], 1300);
    expect(move.direction({ x: 0, y: 0 }, 1400).dx).toBeGreaterThan(0);
    expect(move.direction({ x: 0, y: 0 }, 2800)).toEqual({ dx: 0, dy: 0 });
    expect(move.active).toBe(false);
  });
});
