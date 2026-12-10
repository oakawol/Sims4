export const SHOWROOM_ID = 'showroom';

/** Single source of truth for every purchasable showroom model. */
export const VEHICLE_CATALOGUE = [
  { id: 'city-scooter', name: 'City commuter scooter', kind: 'scooter', price: 6500, power: 12, topSpeed: 90, color: 0xd5b365, description: 'Affordable two-wheeler for everyday trips.' },
  { id: 'roadster-bike', name: 'Roadster motorcycle', kind: 'motorcycle', price: 12500, power: 45, topSpeed: 140, color: 0xa34d43, description: 'A personal motorbike for a longer commute.' },
  { id: 'city-hatchback', name: 'City hatchback', kind: 'hatchback', price: 28000, power: 110, topSpeed: 170, color: 0x6e93bb, description: 'A compact car to work toward.' },
  { id: 'family-sedan', name: 'Family sedan', kind: 'sedan', price: 42000, power: 150, topSpeed: 190, color: 0x73917c, description: 'A comfortable car bought with your savings.' },
  { id: 'performance-coupe', name: 'Performance coupe', kind: 'sports', price: 85000, power: 320, topSpeed: 240, color: 0xc0392b, description: 'A powerful turbo coupe for fast highway runs.' },
  { id: 'v8-muscle', name: 'V8 muscle car', kind: 'muscle', price: 140000, power: 510, topSpeed: 270, color: 0x222222, description: 'A thundering V8 muscle car with huge torque.' },
  { id: 'apex-supercar', name: 'Apex supercar', kind: 'supercar', price: 250000, power: 720, topSpeed: 320, color: 0xf1c40f, description: 'A flagship supercar: the most powerful car in the catalogue.' },
] as const;

export type VehicleCatalogueModel = typeof VEHICLE_CATALOGUE[number];
export const vehicleCatalogueModel = (id: string) => VEHICLE_CATALOGUE.find(model => model.id === id);
export const vehicleGroup = (model: VehicleCatalogueModel): 'Cars' | 'Bikes' | 'Scooters' =>
  model.kind === 'scooter' ? 'Scooters' : model.kind === 'motorcycle' ? 'Bikes' : 'Cars';
