import Phaser from 'phaser';
import { TOWN } from '../shared/world';

/** Straight asphalt and continuous pavements, with clear right-angle junctions. */
export function drawRoadArt(g: Phaser.GameObjects.Graphics) {
  const TILE = 16;
  const segments = TOWN.roads.flatMap(road => road.points.slice(1).map((b, i) => ({ a: road.points[i], b, width: road.width, horizontal: road.points[i].y === b.y, divided: !!road.divided, medianWidth: road.medianWidth || 0 })));
  const strip = (a: { x: number; y: number }, b: { x: number; y: number }, width: number, color: number) => {
    g.fillStyle(color);
    g.fillRect((Math.min(a.x, b.x) - width / 2) * TILE, (Math.min(a.y, b.y) - width / 2) * TILE, (Math.abs(a.x - b.x) + width) * TILE, (Math.abs(a.y - b.y) + width) * TILE);
  };
  for (const s of segments) strip(s.a, s.b, s.width + 2, 0xd7c49f);
  for (const s of segments) strip(s.a, s.b, s.width, 0x4b5961);
  // Divided expressway: planted central median between the 2+2 lanes.
  for (const s of segments.filter(segment => segment.divided)) {
    strip(s.a, s.b, s.medianWidth, 0x5d8a48);
    strip(s.a, s.b, s.medianWidth * .45, 0x8fbc67);
  }
  for (const s of segments) {
    const length = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    for (let distance = .8; distance < length; distance += 1.7) {
      const x = s.a.x + (s.b.x - s.a.x) * distance / length, y = s.a.y + (s.b.y - s.a.y) * distance / length;
      const junction = segments.some(other => other.horizontal !== s.horizontal && (s.horizontal
        ? Math.abs(x - other.a.x) < other.width / 2 + 1.3 && y >= Math.min(other.a.y, other.b.y) - .1 && y <= Math.max(other.a.y, other.b.y) + .1
        : Math.abs(y - other.a.y) < other.width / 2 + 1.3 && x >= Math.min(other.a.x, other.b.x) - .1 && x <= Math.max(other.a.x, other.b.x) + .1));
      if (!junction) {
        g.fillStyle(0xe4d8b2, .8);
        if (s.divided) {
          // Lane dashes either side of the median (2 lanes each way).
          for (const offset of [-2.25, 2.25]) {
            if (s.horizontal) g.fillRect(x * TILE, (y + offset) * TILE, 10, 1);
            else g.fillRect((x + offset) * TILE, y * TILE, 1, 10);
          }
        } else g.fillRect(x * TILE, y * TILE, s.horizontal ? 10 : 1, s.horizontal ? 1 : 10);
      }
    }
  }
  for (const horizontal of segments.filter(s => s.horizontal)) for (const vertical of segments.filter(s => !s.horizontal)) {
    const x = vertical.a.x, y = horizontal.a.y;
    if (x < Math.min(horizontal.a.x, horizontal.b.x) || x > Math.max(horizontal.a.x, horizontal.b.x) || y < Math.min(vertical.a.y, vertical.b.y) || y > Math.max(vertical.a.y, vertical.b.y)) continue;
    // Crossings sit beyond the turning space; lane markings stop before them.
    g.fillStyle(0xe5dfc7, .8);
    for (const sign of [-1, 1]) {
      const crossY = y + sign * (horizontal.width / 2 + 1);
      if (crossY > Math.min(vertical.a.y, vertical.b.y) && crossY < Math.max(vertical.a.y, vertical.b.y)) {
        for (let offset = -vertical.width / 2 + .35; offset < vertical.width / 2 - .2; offset += .65) g.fillRect((x + offset) * TILE, crossY * TILE - 4, 6, 8);
      }
      const crossX = x + sign * (vertical.width / 2 + 1);
      if (crossX > Math.min(horizontal.a.x, horizontal.b.x) && crossX < Math.max(horizontal.a.x, horizontal.b.x)) {
        for (let offset = -horizontal.width / 2 + .35; offset < horizontal.width / 2 - .2; offset += .65) g.fillRect(crossX * TILE - 4, (y + offset) * TILE, 8, 6);
      }
    }
  }
}
