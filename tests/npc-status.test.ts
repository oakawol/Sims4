import { describe, expect, it } from 'vitest';
import { hideDiningCustomerBubble, npcStatusBox } from '../client/npc-status';

const actor = (over: any = {}) => ({
  name: 'Test', activity: 'Preparing chai', zone: 'cafe', x: 1, y: 1,
  needs: { hunger: 80, water: 80, energy: 80, health: 100, social: 50, hygiene: 80 },
  jailUntil: 0, hospitalUntil: 0, workplace: 'cafe', shift: [480, 960], ...over,
}) as any;
const names = (id?: string) => ({ cafe: 'Aangan Cafe', home: 'Home' } as any)[id || ''];

describe('npc status box', () => {
  it('shows doing and next shift end', () => {
    expect(npcStatusBox(actor(), 600, names)).toBe('Preparing chai\nNext: finish shift 16:00');
  });
  it('shows destination when travelling', () => {
    expect(npcStatusBox(actor({ activity: 'Walking', targetZone: 'cafe', zone: 'town' }), 600, names))
      .toContain('Next: reach Aangan Cafe');
  });
  it('hides the activity box above dining customers only', () => {
    const customer = (over: any = {}) => actor({ workplace: 'office', job: 'Software developer', ...over });
    // Aangan diners in every seated state lose the box.
    expect(hideDiningCustomerBubble(customer({ activity: 'Sitting at table · Waiting to order' }))).toBe(true);
    expect(hideDiningCustomerBubble(customer({ activity: 'Sitting at table · Waiting for the kitchen' }))).toBe(true);
    expect(hideDiningCustomerBubble(customer({ activity: 'Eating breakfast with neighbours' }))).toBe(true);
    expect(hideDiningCustomerBubble(customer({ activity: 'Standing' }), { hasDiningOrder: true })).toBe(true);
    // Bar/pub table customers too, via their reserved seat.
    expect(hideDiningCustomerBubble(customer({
      zone: 'pub', activity: 'Drinking Beer',
      leisure: { venueId: 'pub', seatId: 'pub:chair1' },
    }))).toBe(true);
    expect(hideDiningCustomerBubble(customer({ zone: 'poha', activity: 'Eating Poha' }))).toBe(true);
  });

  it('keeps the activity box above dining staff and outside dining', () => {
    // Servers, chefs and bartenders working the venue keep theirs.
    expect(hideDiningCustomerBubble(actor({ job: 'Restaurant server', activity: 'Serving Masala dosa at the table' }))).toBe(false);
    expect(hideDiningCustomerBubble(actor({ job: 'Restaurant server', activity: 'Taking a table food order' }))).toBe(false);
    expect(hideDiningCustomerBubble(actor({ job: 'Restaurant chef', activity: 'Preparing a restaurant dish' }))).toBe(false);
    expect(hideDiningCustomerBubble(actor({ job: 'Restaurant chef', activity: 'Cooking restaurant meals' }))).toBe(false);
    expect(hideDiningCustomerBubble(actor({
      zone: 'bar', workplace: 'bar', job: 'Bartender', activity: 'Serving drinks at the bar',
    }))).toBe(false);
    // Same customer activity outside a dining place: bubble stays.
    expect(hideDiningCustomerBubble(actor({
      zone: 'town', workplace: 'office', job: 'Software developer', activity: 'Eating Poha',
    }))).toBe(false);
    expect(hideDiningCustomerBubble(actor({
      zone: 'home_vendor', workplace: 'office', job: 'Software developer', activity: 'Eating breakfast with neighbours',
    }))).toBe(false);
    // Selecting a diner reveals just their box.
    expect(hideDiningCustomerBubble(
      actor({ workplace: 'office', job: 'Software developer', activity: 'Sitting at table · Waiting to order' }),
      { selected: true },
    )).toBe(false);
  });

  it('prioritises urgent needs', () => {
    expect(npcStatusBox(actor({ needs: { hunger: 80, water: 10, energy: 80 } }), 600, names))
      .toContain('Next: drink water');
  });
});
