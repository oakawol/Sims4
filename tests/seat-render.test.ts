import { describe, expect, it } from 'vitest';
import { isSeatedActor, seatRender } from '../client/seat-render';
import type { Actor, Prop } from '../shared/types';

const TILE = 32;
const actor = (patch: Partial<Actor>): Actor => ({
  id: 'a', name: 'A', zone: 'showroom', x: 5.5, y: 5.55, facing: 'down',
  activity: 'Sitting on chair', needs: {} as Actor['needs'], ...patch,
} as Actor);
const chair: Prop = { id: 'showroom:chair1', kind: 'chair', name: 'Chair', x: 5, y: 5, w: 1, h: 1 };
const sofa: Prop = { id: 'home:sofa', kind: 'sofa', name: 'Sofa', x: 4, y: 5, w: 3, h: 1 };
const bench: Prop = { id: 'hospital:bench', kind: 'bench', name: 'Bench', x: 4, y: 5, w: 3, h: 1 };

describe('seated sprite rendering', () => {
  it.each([chair, sofa, bench])('draws the actor above the $kind cushion, lifted onto it', prop => {
    const a = actor({ seatedAt: { zone: 'showroom', propId: prop.id, slot: 0, x: 5.5, y: 5.55, facing: 'up', since: 0 } });
    const seat = seatRender(a, a, [prop], TILE)!;
    // Prop paints at its bottom edge; actor depth must beat it.
    expect(seat.depth).toBeGreaterThan((prop.y + (prop.h || 1)) * TILE);
    expect(seat.liftPx).toBeGreaterThan(0);
    expect(seat.facing).toBe('up');
    expect(isSeatedActor(a, false)).toBe(true);
    expect(isSeatedActor(a, true)).toBe(false);
  });

  it('finds the cushion under a dining/desk actor with no seat id', () => {
    const a = actor({ activity: 'Coding at laptop', facing: 'up' });
    expect(seatRender(a, a, [chair], TILE)?.prop.id).toBe(chair.id);
  });

  it('uses the reserved home seat prop and facing', () => {
    const a = actor({ zone: 'playerhome', activity: 'Watching TV on sofa', facing: 'down',
      homeActivity: { day: 0, watched: 0, until: 100, seat: { x: 5.5, y: 5.55 },
        seatPropId: sofa.id, seated: true, facing: 'up' } });
    const seat = seatRender(a, a, [sofa], TILE)!;
    expect(seat.prop.id).toBe(sofa.id);
    expect(seat.facing).toBe('up');
    expect(isSeatedActor(a, false)).toBe(true);
  });
});
