/** Ultra-compact foot nameplates: tight pill under the ground shadow. */
export const NAMEPLATE_MAX_CHARS = 18;
export const NAMEPLATE_STYLE = {
  fontSize: '6.5px', padding: { x: 5, y: 2 },
  backgroundColor: 'rgba(12,18,28,0.68)', strokeThickness: 1, offsetY: 4,
} as const;
export function formatNameplate(name: string, opts: { self?: boolean; gang?: boolean; wanted?: number; full?: boolean } = {}): string {
  if (opts.full === false) return '•';
  const clean = name.trim().replace(/\s+/g, ' ');
  const short = clean.length > NAMEPLATE_MAX_CHARS ? `${clean.slice(0, NAMEPLATE_MAX_CHARS - 1).trimEnd()}…` : clean;
  return `${opts.self ? '✦ ' : opts.gang ? '· ' : ''}${short}${opts.wanted ? ' ★'.repeat(Math.min(5, opts.wanted)) : ''}`;
}
export const nameplateAlpha = (self: boolean, selected: boolean) => self || selected ? 1 : .78;
