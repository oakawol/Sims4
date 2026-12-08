/** Shared game minutes drive the view even while the town is paused. */
export function daylightAt(minutes: number): { darkness: number; color: number } {
  const hour = ((minutes % 1440) + 1440) % 1440 / 60;
  const transition = hour < 5 || hour >= 20 ? 1
    : hour < 7 ? (7 - hour) / 2
    : hour >= 18 ? (hour - 18) / 2 : 0;
  const darkness = transition * transition * (3 - 2 * transition);
  // Warm dusk/dawn gives way to deep blue after sunset.
  const channel = (warm: number, night: number) => Math.round(warm + (night - warm) * darkness);
  const color = (channel(0xb0, 0x17) << 16) | (channel(0x75, 0x24) << 8) | channel(0x74, 0x49);
  return { darkness, color };
}
