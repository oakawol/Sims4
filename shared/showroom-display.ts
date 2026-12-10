import type { Prop } from './types';
import { VEHICLE_CATALOGUE, vehicleGroup, type VehicleCatalogueModel } from './vehicle-catalogue';

export interface ShowroomDisplay {
  model: VehicleCatalogueModel;
  group: 'Cars' | 'Bikes' | 'Scooters';
  x: number; y: number; w: number; h: number;
}

/**
 * Every catalogue model gets a floor slot, derived from the catalogue itself
 * so a new model can never silently be missing from the showroom floor.
 * Cars fill the top row; bikes and scooters sit on the second row, leaving
 * the sales counter, waiting chairs, bathroom (x>=19) and exit aisle clear.
 */
export const SHOWROOM_DISPLAYS: ShowroomDisplay[] = (() => {
  const cars = VEHICLE_CATALOGUE.filter(model => vehicleGroup(model) === 'Cars');
  const twoWheelers = VEHICLE_CATALOGUE.filter(model => vehicleGroup(model) !== 'Cars').sort((a,b) => vehicleGroup(a).localeCompare(vehicleGroup(b)));
  const carSlots = cars.map((model, index) => ({
    model, group: 'Cars' as const, x: 1.1 + index * 3.25, y: 2.3, w: 2.7, h: 3.4,
  }));
  const twoWheelerSlots = twoWheelers.map((model, index) => ({
    model, group: vehicleGroup(model), x: 3.4 + index * 4.2, y: 7.4, w: 2.4, h: 3.2,
  }));
  return [...carSlots, ...twoWheelerSlots];
})();

export const showroomDisplayPropId = (modelId: string) => `showroom:display-${modelId}`;
export const showroomDisplayModelId = (propId: string) =>
  propId.startsWith('showroom:display-') ? propId.slice('showroom:display-'.length) : undefined;

export function showroomDisplayProps(): Prop[] {
  return SHOWROOM_DISPLAYS.map(display => ({
    id: showroomDisplayPropId(display.model.id),
    kind: 'vehicle',
    name: `${display.model.name} · ₹${display.model.price.toLocaleString('en-IN')}`,
    x: display.x, y: display.y, w: display.w, h: display.h,
    // Vehicle art faces north; rotate so headlights face customers entering
    // from the south door instead of showing every model from behind.
    rotation: 180,
  }));
}
