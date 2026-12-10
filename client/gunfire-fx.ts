import type Phaser from 'phaser';
import type { Gunshot } from '../shared/gunfire';
import type { WorldState } from '../shared/types';

const TILE = 16;
interface LiveShot { shot: Gunshot; startAt: number }

/** Muzzle flash, tracer, shell casing, hit spark, recoil and flinch for
 *  every recorded shot. Shots arrive in the 1 Hz snapshot as a burst with
 *  delayMs, then replay here in real time so gang and police fire both
 *  read clearly on screen. */
export class GunfireFx {
  private seen = new Set<string>();
  private live: LiveShot[] = [];
  private primed = false;

  update(state: WorldState, zone: string, now: number, fx: Phaser.GameObjects.Graphics,
    actors: Map<string, Phaser.GameObjects.Sprite>): void {
    for (const shot of state.gunfire?.shots || []) {
      if (this.seen.has(shot.id)) continue;
      this.seen.add(shot.id);
      if (this.seen.size > 240) this.seen = new Set([...this.seen].slice(-120));
      if (!this.primed && state.minutes - shot.at > 2) continue;
      if (state.minutes - shot.at > 6) continue;
      this.live.push({ shot, startAt: now + (shot.delayMs || 0) });
    }
    this.primed = true;
    this.live = this.live.filter(item => now - item.startAt < 520);
    for (const { shot, startAt } of this.live) {
      if (shot.zone !== zone || now < startAt) continue;
      const age = now - startAt;
      const sx = shot.x * TILE, sy = shot.y * TILE - 10;
      const tx = shot.tx * TILE, ty = shot.ty * TILE - 10;
      const dx = tx - sx, dy = ty - sy, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const muzzleX = sx + ux * 11, muzzleY = sy + uy * 11;
      // Tracer: a fast bright head with a fading tail.
      if (age < 190) {
        const head = Math.min(1, age / 70);
        const hx = muzzleX + dx * head, hy = muzzleY + dy * head;
        const tail = Math.max(0, head - 0.35);
        fx.lineStyle(2.4, shot.side === 'police' ? 0x9fd8ff : 0xffd76a, 0.95 * (1 - age / 190));
        fx.lineBetween(muzzleX + dx * tail, muzzleY + dy * tail, hx, hy);
        fx.fillStyle(0xfff6d8, 0.95); fx.fillCircle(hx, hy, 1.8);
      }
      // Muzzle flash star.
      if (age < 110) {
        const r = 7 - age / 22;
        fx.fillStyle(0xffe8a3, 0.95); fx.fillCircle(muzzleX, muzzleY, Math.max(2, r * 0.55));
        fx.lineStyle(2, 0xffb84d, 0.9);
        fx.lineBetween(muzzleX - ux * r, muzzleY - uy * r, muzzleX + ux * r * 1.5, muzzleY + uy * r * 1.5);
        fx.lineBetween(muzzleX + uy * r * 0.7, muzzleY - ux * r * 0.7, muzzleX - uy * r * 0.7, muzzleY + ux * r * 0.7);
      }
      // Ejected shell casing arcing sideways.
      if (age < 420) {
        const t = age / 420;
        const cx = sx - uy * (4 + t * 12), cy = sy - 4 - Math.sin(t * Math.PI) * 9 + t * 13;
        fx.fillStyle(0xd9a441, 1 - t * 0.5); fx.fillRect(cx, cy, 3, 1.6);
      }
      // Hit spark / dust at the impact point.
      if (age > 55 && age < 360) {
        const t = (age - 55) / 305;
        fx.fillStyle(shot.hit ? 0xff8a5c : 0xd8cdb4, 0.9 * (1 - t));
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + shot.x;
          fx.fillCircle(tx + Math.cos(a) * t * 10, ty + Math.sin(a) * t * 7, 1.7 - t);
        }
      }
      // Recoil kick on the shooter, flinch on a hit target.
      const shooter = actors.get(shot.shooterId);
      if (shooter && age < 150) {
        const kick = Math.sin((age / 150) * Math.PI) * 2.6;
        shooter.x -= ux * kick; shooter.y -= uy * kick * 0.5;
        shooter.setAngle(shooter.angle - ux * kick * 1.4);
      }
      if (shot.hit && shot.targetId && age > 55 && age < 320) {
        const target = actors.get(shot.targetId);
        if (target) {
          const flinch = Math.sin(((age - 55) / 265) * Math.PI);
          target.x += ux * flinch * 2.2;
          target.setAngle(target.angle + flinch * 5);
          target.setTint(0xffb3a0);
        }
      }
    }
  }
}
