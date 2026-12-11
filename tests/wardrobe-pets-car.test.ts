import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { clothingKey, uniformForRole } from '../shared/clothing';
import { wardrobeAppHtml, petsAppHtml, carAppHtml, healthRing, petWellbeing } from '../client/wardrobe-pets-car-ui';

function town() {
  const sim = new Simulation(), player = sim.addPlayer('owner', 'Companion owner', 'female');
  sim.state.minutes = 600; sim.state.eventsEnabled = false; sim.state.npcs = {}; sim.state.vehicles = [];
  sim.state.gangs!.nextClashAt = 1e9;
  sim.state.animals = sim.state.animals.slice(0, 1);
  const pet = sim.state.animals[0];
  Object.assign(player, { zone: 'town', x: 50, y: 30, rentDue: 1e9, inventory: { petfood: 2 }, cash: 1000, bank: 500 });
  Object.assign(pet, { zone: 'town', x: 51, y: 30, hunger: 20 });
  return { sim, player, pet };
}

describe('pets feed / play / vet modes', () => {
  it('play does not consume pet food, feed requires and consumes one portion', () => {
    const { sim, player, pet } = town();
    sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'adopt' });
    expect(pet.owner).toBe(player.id);
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'play' })).toContain('play');
    expect(player.inventory.petfood).toBe(2); expect(pet.activity).toBe('Playing');
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'feed' })).toContain('enjoyed');
    expect(player.inventory.petfood).toBe(1); expect(pet.hunger).toBe(100);
    player.inventory.petfood = 0; pet.hunger = 30;
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'feed' })).toContain('pet food nahi');
    expect(pet.hunger).toBe(30);
    // Legacy no-mode action still feeds first, as before.
    player.inventory.petfood = 1;
    sim.command(player.id, { type: 'pet', animalId: pet.id });
    expect(player.inventory.petfood).toBe(0); expect(pet.hunger).toBe(100);
  });

  it('vet checkup needs the hospital, charges ₹200 once and restores fullness', () => {
    const { sim, player, pet } = town();
    sim.command(player.id, { type: 'pet', animalId: pet.id });
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'vet' })).toContain('Community Hospital');
    expect(player.cash).toBe(1000);
    const door = building('hospital')!.door;
    Object.assign(player, { x: door.x, y: door.y + 2 }); Object.assign(pet, { x: door.x + 1, y: door.y + 2, hunger: 25 });
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'vet' })).toContain('Vet');
    expect(player.cash).toBe(800); expect(pet.hunger).toBe(85); expect(pet.activity).toBe('Vet checkup');
    expect(sim.state.ledger.some(e => e.reason.includes('Vet checkup'))).toBe(true);
    player.cash = 0; player.bank = 50;
    expect(sim.command(player.id, { type: 'pet', animalId: pet.id, mode: 'vet' })).toContain('paise kam');
    expect(player.bank).toBe(50);
  });
});

describe('wardrobe / pets / car redesign markup', () => {
  it('wardrobe shows preview, uniform status, wear and gift actions', () => {
    const { player } = town();
    player.role = 'coder'; player.job = 'Software developer';
    player.inventory[clothingKey('teal-linen')] = 1;
    player.outfitId = 'teal-linen';
    const html = wardrobeAppHtml(player, '<span class="avatar"></span>');
    expect(html).toContain('wpc-preview'); expect(html).toContain('Teal linen shirt');
    expect(html).toContain('data-action="clothing-wear"'); expect(html).toContain('data-outfit-id=""');
    expect(html).toContain('Gift'); expect(html).toContain('data-app="contacts"');
    // Uniform missing -> buy path; owned -> ready.
    expect(html).toContain('WORK UNIFORM'); expect(html).toContain('Buy uniform');
    player.inventory[clothingKey(uniformForRole('coder')!.id)] = 1;
    expect(wardrobeAppHtml(player, '')).toContain('Ready for your shift');
    expect(html).toContain('data-app="tailor"'); expect(html).toContain('data-id="tailor"');
  });

  it('pets show health ring and feed/play/vet actions with honest disabling', () => {
    const { sim, player, pet } = town();
    pet.owner = player.id;
    const html = petsAppHtml(sim.state, player, true);
    expect(html).toContain('wpc-ring'); expect(html).toContain('aria-valuenow="20"');
    expect(html).toContain('data-mode="feed"'); expect(html).toContain('data-mode="play"'); expect(html).toContain('data-mode="vet"');
    expect(html).toContain('data-action="locate-pet"'); expect(html).toContain('Hungry');
    expect(petWellbeing(pet).label).toBe('Hungry');
    expect(healthRing(150, 'x', 'good', '')).toContain('aria-valuenow="100"');
  });

  it('car hero shows fuel/health rings, Patel repair and GPS pin', () => {
    const { sim, player } = town();
    sim.state.vehicles = [{ id: 'v1', kind: 'sedan', name: 'Test Sedan', color: 0x336699, facing: 'right', zone: 'town', x: 52, y: 30, fuel: 22, health: 50, ownerId: player.id } as any];
    const html = carAppHtml(sim.state, player, true);
    expect(html).toContain('wpc-car-hero'); expect(html).toContain('data-hero-vehicle="v1"');
    expect(html).toContain('Fuel'); expect(html).toContain('Health');
    expect(html).toContain('Patel Motors'); expect(html).toContain('data-action="locate-vehicle"');
    expect(html).toContain('data-action="enter-vehicle"'); expect(html).toContain('data-service="repair"');
    expect(html).toContain('data-action="vehicle-purchase"'); // showroom preserved
  });
});
