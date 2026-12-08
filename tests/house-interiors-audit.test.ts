import { describe, expect, it } from 'vitest';
import { findPath, isOpen } from '../shared/pathfinding';
import { TOWN } from '../shared/world';

describe('house interiors audit', () => {
  const homes = TOWN.buildings.filter(b => b.kind === 'home' || b.kind === 'playerhome');

  it('has no overlapping solid props or out-of-bounds props in any house', () => {
    const issues: string[] = [];
    for (const h of homes) {
      const { width, height, props } = h.interior;
      for (const p of props) {
        const w = p.w || 1;
        const hh = p.h || 1;
        if (p.x < 0 || p.y < 0 || p.x + w > width || p.y + hh > height) {
          issues.push(`${h.id} OOB: ${p.id} (${p.x},${p.y} ${w}x${hh}) in ${width}x${height}`);
        }
      }
      const solid = props.filter(p => !['door', 'loot', 'secretGate'].includes(p.kind));
      for (let i = 0; i < solid.length; i++) {
        for (let j = i + 1; j < solid.length; j++) {
          const a = solid[i], b = solid[j];
          if (a.kind === 'wall' && b.kind === 'wall') continue;
          const aw = a.w || 1, ah = a.h || 1, bw = b.w || 1, bh = b.h || 1;
          if (
            a.x < b.x + bw - 0.05 &&
            a.x + aw - 0.05 > b.x &&
            a.y < b.y + bh - 0.05 &&
            a.y + ah - 0.05 > b.y
          ) {
            issues.push(`${h.id} OVERLAP: ${a.id} (${a.x},${a.y} ${aw}x${ah}) & ${b.id} (${b.x},${b.y} ${bw}x${bh})`);
          }
        }
      }
    }
    expect(issues).toEqual([]);
  });

  it('can reach every interactive prop from spawn in every house', () => {
    const unreachable: string[] = [];
    for (const h of homes) {
      const { width, height, spawn, props } = h.interior;
      if (!isOpen(h.id, spawn.x, spawn.y, props)) {
        unreachable.push(`${h.id} SPAWN BLOCKED at (${spawn.x}, ${spawn.y})`);
        continue;
      }
      for (const p of props) {
        if (['wall', 'plant', 'loot', 'secretGate'].includes(p.kind)) continue;
        const w = p.w || 1;
        const hh = p.h || 1;
        const candidates = [
          { x: p.x + w / 2, y: p.y + hh + 0.6 },
          { x: p.x + w / 2, y: p.y - 0.6 },
          { x: p.x - 0.6, y: p.y + hh / 2 },
          { x: p.x + w + 0.6, y: p.y + hh / 2 },
        ].filter(c => c.x >= 0.5 && c.y >= 0.5 && c.x <= width - 0.5 && c.y <= height - 0.5);

        const reachable = candidates.some(
          c => isOpen(h.id, c.x, c.y, props) && findPath(h.id, spawn, c, props).length > 0
        );
        if (!reachable) {
          unreachable.push(`${h.id} UNREACHABLE: ${p.id} (${p.kind}) at (${p.x},${p.y} ${w}x${hh})`);
        }
      }
    }
    expect(unreachable).toEqual([]);
  });
});
