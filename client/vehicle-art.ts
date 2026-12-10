import Phaser from 'phaser';
import type { Vehicle } from '../shared/types';
import { damageStateFor } from '../shared/vehicle-damage';

const VEHICLES = {
  car: { label: 'Compact car', icon: '🚗' }, hatchback: { label: 'Hatchback', icon: '🚙' },
  sedan: { label: 'Sedan', icon: '🚘' }, suv: { label: 'SUV', icon: '🚙' },
  van: { label: 'Van', icon: '🚐' }, pickup: { label: 'Pickup', icon: '🛻' },
  auto: { label: 'Auto rickshaw', icon: '🛺' }, motorcycle: { label: 'Motorcycle', icon: '🏍' },
  scooter: { label: 'Scooter', icon: '🛵' }, police: { label: 'Police car', icon: '🚓' },
  sports: { label: 'Performance coupe', icon: '🏎️' }, school_bus: { label: 'School bus', icon: '🚌' }, muscle: { label: 'V8 muscle car', icon: '🏎️' }, supercar: { label: 'Supercar', icon: '🏎️' }, ambulance: { label: 'Ambulance', icon: '🚑' }, fireengine: { label: 'Fire engine', icon: '🚒' },
} as const;
type VehicleKind = keyof typeof VEHICLES;

export function vehicleKind(kind: string): VehicleKind {
  if (kind === 'fire') return 'fireengine';
  if (kind === 'bike') return 'motorcycle';
  return Object.hasOwn(VEHICLES, kind) ? kind as VehicleKind : 'car';
}
export const vehicleInfo = (kind: string) => VEHICLES[vehicleKind(kind)];

const rgb = (value: number) => `#${value.toString(16).padStart(6, '0')}`;
const shade = (value: number, amount: number) => rgb(
  (Math.max(0, Math.min(255, (value >> 16) + amount)) << 16)
  | (Math.max(0, Math.min(255, ((value >> 8) & 255) + amount)) << 8)
  | Math.max(0, Math.min(255, (value & 255) + amount)));

/** Native pixel cars face up; the scene rotates them for the authoritative facing. */
export function vehicleTexture(scene: Phaser.Scene, vehicle: Pick<Vehicle, 'kind' | 'color'> & Partial<Pick<Vehicle, 'health' | 'damageState' | 'dentSide'>>): string {
  const kind = vehicleKind(vehicle.kind), paint = Number.isFinite(vehicle.color) ? vehicle.color & 0xffffff : 0x43848b;
  const damage = vehicle.damageState ?? (vehicle.health !== undefined ? damageStateFor(vehicle.health) : 'pristine');
  const dentSide = vehicle.dentSide ?? 'front';
  const key = `vehicle-art-${kind}-${paint.toString(16)}-${damage}-${damage === 'pristine' ? 'x' : dentSide}`;
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, 32, 48)!, ctx = tex.getContext();
  const r = (x: number, y: number, w: number, h: number, fill: string) => { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); };
  const color = rgb(paint), light = shade(paint, 30), dark = shade(paint, -35);
  const tire = '#233036', glass = '#284b59', glint = '#8cb8bd', steel = '#b9c6be';
  const wheels = (x: number, y: number, width: number, wheelbase: number) => {
    r(x, y, 3, 7, tire); r(x + width - 3, y, 3, 7, tire);
    r(x, y + wheelbase, 3, 7, tire); r(x + width - 3, y + wheelbase, 3, 7, tire);
  };
  const body = (x: number, y: number, w: number, h: number) => {
    r(x + 2, y, w - 4, h, dark); r(x, y + 3, w, h - 6, dark);
    r(x + 1, y + 3, w - 2, h - 7, color); r(x + 3, y + 1, w - 6, 3, light);
    r(x + 2, y + 4, 1, h - 9, light); r(x + w - 3, y + 4, 1, h - 9, dark);
    r(x + 2, y + h - 3, w - 4, 2, steel);
  };
  const windscreen = (x: number, y: number, w: number, h: number) => {
    r(x, y, w, h, glass); r(x + 1, y + 1, w - 2, 2, glint); r(x + 2, y + h - 1, w - 4, 1, '#162e3b');
  };
  const lamps = (x: number, y: number, w: number, rear: number) => {
    r(x, y, 4, 3, '#fff0ac'); r(x + w - 4, y, 4, 3, '#fff0ac');
    r(x, rear, 4, 2, '#d0614f'); r(x + w - 4, rear, 4, 2, '#d0614f');
  };
  r(5, 40, 22, 5, '#15272c33');
  if (kind === 'scooter' || kind === 'motorcycle') {
    ctx.clearRect(0, 0, 32, 48);
    r(13, 2, 6, 13, tire); r(13, 33, 6, 13, tire);
    r(14, 3, 2, 10, steel); r(14, 35, 2, 9, steel);
    r(8, 12, 16, 3, steel); r(6, 11, 4, 3, tire); r(22, 11, 4, 3, tire);
    if (kind === 'scooter') {
      r(10, 6, 12, 6, dark); r(11, 6, 10, 5, light); r(13, 6, 6, 2, '#fff0ac');
      r(8, 17, 16, 18, dark); r(9, 17, 14, 16, color); r(10, 18, 3, 14, light);
      r(13, 17, 6, 15, '#394e4d'); r(11, 29, 10, 9, '#202e35'); r(12, 30, 8, 2, '#65716b');
      r(11, 38, 10, 3, color); r(13, 39, 6, 2, '#d96553');
    } else {
      r(12, 11, 8, 7, color); r(13, 11, 6, 3, '#fff0ac');
      r(11, 18, 10, 11, dark); r(12, 18, 8, 9, color); r(13, 19, 2, 7, light);
      r(12, 29, 8, 11, '#202e35'); r(13, 30, 6, 2, '#66716b');
      r(8, 27, 3, 8, steel); r(21, 26, 3, 14, '#9caaa6'); r(22, 28, 1, 10, '#e5dfbe');
      r(13, 41, 6, 2, '#d0614f');
    }
  } else if (kind === 'auto') {
    ctx.clearRect(0, 0, 32, 48);
    r(13, 2, 6, 8, tire); r(3, 33, 4, 10, tire); r(25, 33, 4, 10, tire);
    r(10, 7, 12, 12, '#d5a43f'); r(9, 11, 14, 9, '#efc45d');
    windscreen(11, 10, 10, 7); r(14, 7, 4, 2, '#fff0ac');
    r(5, 20, 22, 24, dark); r(6, 20, 20, 22, color); r(7, 21, 18, 3, light);
    r(7, 25, 18, 13, '#243737'); r(9, 27, 14, 8, '#3e4d42');
    r(7, 38, 18, 4, '#e4b44e'); r(6, 42, 5, 2, '#d0614f'); r(21, 42, 5, 2, '#d0614f');
  } else if (kind === 'school_bus') {
    // Bright yellow school bus: long body, window rows, black stripes.
    wheels(1, 7, 30, 29); body(3, 0, 26, 48); windscreen(6, 7, 20, 7); lamps(5, 3, 22, 44);
    r(3, 16, 26, 2, '#263238'); r(3, 34, 26, 2, '#263238');
    for (let y = 19; y < 34; y += 5) { r(5, y, 4, 3, glass); r(23, y, 4, 3, glass); }
    r(11, 20, 10, 12, light); r(13, 22, 6, 8, color);
    r(12, 38, 8, 4, '#263238'); r(14, 39, 4, 2, '#f7d154');
  } else if (kind === 'van' || kind === 'ambulance' || kind === 'fireengine') {
    wheels(2, 8, 28, 27); body(4, 1, 24, 46); windscreen(7, 9, 18, 8); lamps(6, 4, 20, 43);
    r(7, 20, 18, 20, light); r(9, 22, 14, 16, color); r(7, 40, 18, 2, dark);
    r(14, 42, 4, 3, '#e4dfbd'); r(15, 22, 1, 18, dark);
    if (kind === 'van') {
      r(6, 18, 2, 14, glass); r(24, 18, 2, 14, glass); r(10, 22, 12, 2, light);
    } else if (kind === 'ambulance') {
      r(4, 22, 3, 16, '#bd5146'); r(25, 22, 3, 16, '#bd5146');
      r(13, 25, 6, 12, '#d06352'); r(10, 28, 12, 6, '#d06352');
      r(9, 18, 14, 3, steel); r(9, 18, 5, 3, '#d14d47'); r(18, 18, 5, 3, '#568ab7');
    } else {
      r(8, 21, 16, 20, '#637c7c'); r(10, 21, 2, 21, steel); r(20, 21, 2, 21, steel);
      for (let y = 23; y < 42; y += 4) r(10, y, 12, 2, '#d1d4bf');
      r(4, 24, 3, 13, '#d7c6a1'); r(25, 24, 3, 13, '#d7c6a1');
      r(7, 18, 6, 3, '#d35f4f'); r(19, 18, 6, 3, '#6999c3');
    }
  } else if (kind === 'pickup') {
    wheels(2, 9, 28, 26); body(5, 2, 22, 44); lamps(7, 5, 18, 42); windscreen(8, 12, 16, 8);
    r(8, 22, 16, 5, light); r(7, 28, 18, 14, dark); r(9, 29, 14, 11, '#5e6760');
    for (let x = 10; x < 23; x += 4) r(x, 29, 1, 11, '#7d8475'); r(7, 41, 18, 2, light);
  } else if (kind === 'suv') {
    wheels(1, 8, 30, 27); body(4, 1, 24, 45); windscreen(7, 12, 18, 8); lamps(6, 5, 20, 41);
    r(7, 22, 18, 10, light); r(9, 23, 14, 8, color); r(9, 23, 2, 8, dark); r(21, 23, 2, 8, dark);
    windscreen(8, 34, 16, 6); r(11, 40, 10, 6, tire); r(13, 41, 6, 4, '#687772');
    r(2, 15, 2, 7, steel); r(28, 15, 2, 7, steel);
  } else {
    const hatch = kind === 'hatchback', sedan = kind === 'sedan' || kind === 'police';
    const top = hatch ? 5 : sedan ? 1 : 3, length = hatch ? 37 : sedan ? 46 : 41;
    wheels(3, top + 7, 26, hatch ? 19 : 25); body(6, top, 20, length); lamps(8, top + 3, 16, top + length - 5);
    windscreen(8, top + (hatch ? 9 : 11), 16, 8);
    r(9, top + 19, 14, hatch ? 8 : 10, light); r(10, top + 20, 12, hatch ? 6 : 8, color);
    windscreen(9, top + (hatch ? 27 : 31), 14, hatch ? 7 : 5);
    r(4, top + 14, 3, 3, dark); r(25, top + 14, 3, 3, dark);
    if (hatch) { r(8, top + 34, 16, 2, light); r(13, top + 33, 6, 1, '#25383b'); }
    if (kind === 'sports') { r(13, top + 2, 6, length - 4, '#f3ead2'); r(4, top + length - 3, 24, 3, dark); r(5, top + length - 6, 3, 4, dark); r(24, top + length - 6, 3, 4, dark); }
    if (kind === 'muscle') { r(11, top + 6, 10, 9, dark); r(13, top + 7, 6, 5, '#111'); r(7, top + 2, 18, 2, light); r(5, top + length - 5, 22, 3, steel); }
    if (kind === 'supercar') { r(3, top + 8, 26, 3, dark); r(2, top + length - 4, 28, 4, dark); r(14, top + 2, 4, length - 6, '#263238'); r(6, top + 18, 4, 12, dark); r(22, top + 18, 4, 12, dark); }
    if (kind === 'police') {
      r(6, 22, 3, 15, '#365b8c'); r(23, 22, 3, 15, '#365b8c');
      r(9, 20, 14, 4, '#36474e'); r(9, 20, 5, 4, '#d75f53'); r(18, 20, 5, 4, '#5d94c8');
      r(13, 27, 6, 5, '#e2d6a3'); r(15, 26, 2, 7, '#d4ba68');
    }
  }
  if (damage !== 'pristine') {
    // Dented: crumpled bumper/side, paint scratches, ek cracked/dim headlight.
    // Wrecked: crushed hood, shattered windshield, scorch marks (dhuaan scene me).
    const wrecked = damage === 'wrecked';
    const crumple = '#3a3f42', scratch = '#cfd4cd', scorch = '#1d1a17';
    if (dentSide === 'front') {
      r(6, 2, 9, 4, crumple); r(8, 5, 6, 3, scratch); r(6, 3, 4, 3, '#6b6f66'); // crushed front-left + dim headlight
      if (wrecked) { r(12, 1, 12, 6, crumple); r(14, 4, 8, 3, scorch); }
    } else if (dentSide === 'rear') {
      r(17, 41, 9, 4, crumple); r(18, 38, 6, 3, scratch); r(21, 42, 4, 2, '#7a3a32');
      if (wrecked) { r(8, 42, 12, 5, crumple); r(10, 43, 8, 3, scorch); }
    } else {
      r(4, 18, 4, 12, crumple); r(7, 21, 2, 7, scratch); r(5, 24, 3, 3, '#6b6f66');
      if (wrecked) { r(24, 16, 4, 14, crumple); r(25, 20, 2, 8, scorch); }
    }
    // Paint scratches har haal me.
    r(9, 14, 5, 1, scratch); r(18, 30, 6, 1, scratch); r(11, 34, 4, 1, scratch);
    if (wrecked) {
      // Shattered windshield: safed crack lines glass par.
      r(10, 12, 1, 7, '#e8f2f2'); r(11, 14, 6, 1, '#e8f2f2'); r(16, 12, 1, 6, '#cfe0e0');
      r(12, 16, 5, 1, '#e8f2f2'); r(20, 13, 1, 5, '#cfe0e0');
      r(13, 6, 7, 4, scorch); r(8, 24, 4, 5, scorch);
    }
  }
  tex.refresh(); tex.setFilter(Phaser.Textures.FilterMode.NEAREST); return key;
}

/** Parked two-wheelers stand upright; only moving vehicles turn sideways. */
export function vehicleAngle(kind:string,facing:string,driven:boolean):number{
  if(!driven && (kind==='scooter'||kind==='motorcycle'||kind==='bike')) return facing==='down'?180:0;
  return facing==='left'?-90:facing==='right'?90:facing==='down'?180:0;
}
