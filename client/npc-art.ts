import type { Actor } from '../shared/types';

/** Original modular CC0 sheets from JIK-A-4's MetroCity character pack. */
export const NPC_SPRITE_SOURCES = {
  body: '/assets/additional/metrocity/MetroCity/CharacterModel/Character Model.png',
  hair: '/assets/additional/metrocity/MetroCity/Hair/Hairs.png',
  uniforms: '/assets/additional/metrocity/MetroCity 2.0/Suit.png',
  shirts: '/assets/additional/metrocity/MetroCity 2.0/Suit1.png',
  coat: '/assets/additional/metrocity/MetroCity/Outfits/Outfit1.png',
  casual: '/assets/additional/metrocity/MetroCity/Outfits/Outfit5.png',
} as const;

export type NpcSpriteSources = Record<keyof typeof NPC_SPRITE_SOURCES, CanvasImageSource>;
export type ActorPose = 'run' | 'sit' | 'sit-front';
export type NpcStyle = 'police' | 'firefighter' | 'medical' | 'office' | 'chef' | 'service' | 'workwear' | 'civilian';
type AppearanceActor = Pick<Actor, 'id' | 'gender' | 'job' | 'online' | 'skin' | 'hair' | 'color'>;
const identity = (id: string) => Array.from(id).reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 0);

export function npcStyle(actor: Pick<Actor, 'job' | 'online'>): NpcStyle | undefined {
  // Network players explicitly carry online=true/false, including offline saves.
  if (actor.online !== undefined) return;
  if (actor.job === 'Police officer') return 'police';
  if (actor.job === 'Firefighter') return 'firefighter';
  if (['Doctor', 'Nurse', 'Paramedic', 'Pharmacist'].includes(actor.job)) return 'medical';
  if (['Software developer', 'Office manager', 'Banker', 'Vehicle salesperson'].includes(actor.job)) return 'office';
  if (actor.job === 'Restaurant chef') return 'chef';
  if (['Barista', 'Bartender', 'Bar server', 'Pub server', 'Club server', 'Bouncer', 'DJ', 'Restaurant server', 'Food delivery rider', 'Grocer', 'Shop assistant', 'Tailor', 'Taxi driver'].includes(actor.job)) return 'service';
  if (['Mechanic', 'Electrician', 'Cleaner', 'Courier'].includes(actor.job)) return 'workwear';
  return 'civilian';
}

export function npcAppearance(actor: AppearanceActor): string | undefined {
  const style = npcStyle(actor);
  return style ? `metro-${style}-${actor.gender}-${actor.skin}-${actor.hair}-${actor.color}-${identity(actor.id) % 6}` : undefined;
}

/** Compose the downloaded layers into the same frame order as the existing art. */
export function paintNpcSheet(ctx: CanvasRenderingContext2D, sources: NpcSpriteSources, actor: AppearanceActor, pose: ActorPose): void {
  const style = npcStyle(actor)!, seed = identity(actor.id);
  const dark = actor.skin < 0xc00000;
  const bodyRow = dark ? actor.gender === 'female' ? 5 : 3 : actor.gender === 'female' ? 1 : 2;
  const hairRow = actor.gender === 'female' ? [6, 5, 4][seed % 3] : [0, 4, 7][seed % 3];
  const outfit: [keyof typeof NPC_SPRITE_SOURCES, number] = style === 'police' ? ['uniforms', 0]
    : style === 'firefighter' ? ['uniforms', 1] : style === 'office' ? ['uniforms', 2]
    : style === 'workwear' ? ['uniforms', 3] : style === 'medical' || style === 'chef' ? ['coat', 0]
    : style === 'service' ? ['shirts', seed % 2 ? 0 : 3] : ['casual', 0];
  const frameWidth = pose === 'sit' ? 32 : 16, count = pose === 'run' ? 24 : 12;
  const layer = document.createElement('canvas'); layer.width = 384; layer.height = 32;
  const c = layer.getContext('2d')!;
  // MetroCity runs down/right/up/left; LimeZu runs right/up/left/down.
  const sourceFrame = (frame: number) => {
    const direction = pose === 'run' ? [1, 2, 3, 0][Math.floor(frame / 6)]
      : pose === 'sit-front' ? [0, 2][Math.floor(frame / 6)] : [1, 3][Math.floor(frame / 6)];
    return direction * 6 + (pose === 'run' ? frame % 6 : 0);
  };
  const drawLayer = (source: keyof NpcSpriteSources, row: number) => {
    for (let frame = 0; frame < count; frame++) {
      c.drawImage(sources[source], sourceFrame(frame) * 32 + 8, row * 32, 16, 32, frame * 16, 0, 16, 32);
    }
  };
  const recolor = (color: number, condition: (r: number, g: number, b: number, y: number) => boolean) => {
    const pixels = c.getImageData(0, 0, count * 16, 32);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const [r, g, b, alpha] = pixels.data.subarray(i, i + 4);
      if (!alpha || !condition(r, g, b, Math.floor(i / 4 / (count * 16)))) continue;
      const light = Math.max(.35, (r + g + b) / 430);
      pixels.data[i] = Math.min(255, (color >> 16) * light);
      pixels.data[i + 1] = Math.min(255, ((color >> 8) & 255) * light);
      pixels.data[i + 2] = Math.min(255, (color & 255) * light);
    }
    c.putImageData(pixels, 0, 0);
  };
  drawLayer('body', bodyRow);
  recolor(actor.skin, (r, g, b) => r > g * 1.07 && g > b * 1.04 && r > 90);
  ctx.drawImage(layer, 0, 0);
  c.clearRect(0, 0, 384, 32); drawLayer('hair', hairRow);
  recolor(actor.hair, (r, g, b) => Math.max(r, g, b) > 45);
  ctx.drawImage(layer, 0, 0);
  c.clearRect(0, 0, 384, 32); drawLayer(...outfit);
  // Local khaki service uniform, retaining the source badge, belt and cap shape.
  if (style === 'police') recolor(0xb49a69, (r, g, b) => b > r * 1.1 && b > g * 1.03);
  if (style === 'service' || style === 'civilian') recolor(actor.color, (_r, _g, _b, y) => y >= 14 && y <= 23);
  ctx.drawImage(layer, 0, 0);
  if (style === 'medical' || style === 'chef') for (let frame = 0; frame < count; frame++) {
    const x = frame * 16, direction = Math.floor(sourceFrame(frame) / 6);
    if (style === 'medical' && direction === 0) { ctx.fillStyle = '#bc4d4a'; ctx.fillRect(x + 4, 17, 3, 1); ctx.fillRect(x + 5, 16, 1, 3); }
    if (style === 'chef') { ctx.fillStyle = '#eee9d8'; ctx.fillRect(x + 2, 2, 12, 4); ctx.fillStyle = '#fff9eb'; ctx.fillRect(x + 3, 1, 10, 4); }
  }
  // Retain a seated silhouette for dining and desks instead of standing on chairs.
  if (pose !== 'run') {
    const full = document.createElement('canvas'); full.width = 384; full.height = 32;
    full.getContext('2d')!.drawImage(ctx.canvas, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, 32);
    for (let frame = 0; frame < count; frame++) {
      const x = frame * frameWidth + (frameWidth - 16) / 2;
      ctx.drawImage(full, frame * 16, 0, 16, 23, x, 4, 16, 23);
      ctx.drawImage(full, frame * 16, 23, 16, 8, x, 27, 16, 4);
    }
  }
}
