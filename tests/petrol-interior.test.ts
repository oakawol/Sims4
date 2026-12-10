import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import type { WorldState } from '../shared/types';

const KIRANA = /kirana|groceries|staples|snacks and spices|household essentials|cold drinks/i;

describe('petrol pump interior', () => {
  it('is a pump office, not Gupta Kirana, while the grocer keeps its shelves', () => {
    const pump = building('petrol')!.interior.props;
    expect(pump.some(p => KIRANA.test(p.name))).toBe(false);
    expect(pump.find(p => p.id === 'petrol:counter')?.name).toBe('Fuel payment counter');
    expect(pump.some(p => p.kind === 'toilet')).toBe(true);
    const grocer = building('grocer')!.interior.props;
    expect(grocer.find(p => p.id === 'grocer:counter')?.name).toBe('Kirana checkout');
  });

  it('repairs kirana furniture stored inside the pump in existing saves', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    // Recreate the pre-fix generated layout inside the pump.
    state.furniture.petrol = state.furniture.petrol.filter(p => !['petrol:bench', 'petrol:locker', 'petrol:chair', 'petrol:shelf1'].includes(p.id));
    const rename = (id: string, name: string) => { state.furniture.petrol.find(p => p.id === id)!.name = name; };
    rename('petrol:counter', 'Kirana checkout');
    rename('petrol:desk', 'Orders and accounts');
    rename('petrol:workbench', 'Pack customer groceries');
    rename('petrol:shelf0', 'Staples and grains');
    state.furniture.petrol.push(
      { id: 'petrol:shelf2', kind: 'shelf', name: 'Household essentials', x: 14, y: 5, w: 3, h: 1 },
      { id: 'petrol:fridge', kind: 'fridge', name: 'Cold drinks and dairy', x: 19, y: 3, w: 2, h: 2 },
      { id: 'bought-plant-1', kind: 'plant', name: 'My plant', x: 6, y: 15, w: 1, h: 1 },
    );
    expect(migrateLayouts(state)).toBe(true);
    const pump = state.furniture.petrol;
    expect(pump.some(p => KIRANA.test(p.name))).toBe(false);
    expect(pump.find(p => p.id === 'petrol:counter')?.name).toBe('Fuel payment counter');
    expect(pump.some(p => p.id === 'petrol:fridge')).toBe(false);
    expect(pump.some(p => p.id === 'bought-plant-1')).toBe(true);
    expect(migrateLayouts(state)).toBe(false);
  });
});
