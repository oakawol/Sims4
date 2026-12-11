import { describe, expect, it } from 'vitest';
import { hireEmployment } from '../shared/employment';
import { Simulation } from '../shared/sim';
import type { Actor, Role, WorldState } from '../shared/types';
import { CAREERS, createState } from '../shared/world';
import { onboardWorkplaceMessages, workplaceMessageContext, workplaceMessagesTick, type WorkplaceMessagesState } from '../shared/workplace-messages';

type Employee = Actor & { workplaceMessages?: WorkplaceMessagesState };
const hooks = { transaction: () => {}, say: () => {} };
function hire(state: WorldState, player: Actor, role: Role): void {
  const job = CAREERS[role];
  Object.assign(player, { role, job: job.name, workplace: job.buildingId, shift: [...job.shift], workdays: job.workdays });
  hireEmployment(state, player, hooks);
}
function fixture(role: Role = 'coder') {
  const state = createState();
  const player: Employee = { ...structuredClone(state.npcs.rahul), id: 'worker', name: 'New Worker', contacts: [], relationships: {}, online: true };
  const other: Actor = { ...structuredClone(player), id: 'friend', name: 'Other Resident', contacts: [], relationships: {} };
  state.players = { worker: player, friend: other };
  hire(state, player, role);
  return { state, player, other };
}
const inbox = (state: WorldState, player: Actor) => state.messages.filter(message => message.to === player.id);

describe('coworker messages', () => {
  it.each(Object.keys(CAREERS) as Role[])('introduces two real %s coworkers with usable contacts and work and boss advice', role => {
    const { state, player, other } = fixture(role);
    expect(onboardWorkplaceMessages(state, player)).toBe(2);
    const messages = inbox(state, player);
    expect(messages).toHaveLength(2);
    expect(new Set(messages.map(message => message.from)).size).toBe(2);
    for (const message of messages) {
      const colleague = state.npcs[message.from];
      expect(colleague).toBeDefined();
      expect(colleague.workplace).toBe(player.workplace);
      expect(message.channel).toBe('phone');
      expect(player.contacts).toContain(colleague.id);
      expect(colleague.contacts).toContain(player.id);
      expect(colleague.relationships[player.id].trust).toBe(35);
      expect(colleague.relationships[player.id].conversations).toBe(0);
      expect(colleague.relationships[player.id].affection).toBe(5);
    }
    expect(messages[0].text).toContain('Welcome to the team');
    expect(messages[1].text).toContain('at least three completed tasks');
    expect(inbox(state, other)).toHaveLength(0);
    expect(other.contacts).toHaveLength(0);
  });

  it('preserves existing personal relationships and never duplicates an introduction on tick or save reload', () => {
    const { state, player } = fixture();
    player.relationships.rahul = { trust: 76, affection: 40, attraction: 0, status: 'friends', memories: ['We know each other.'], conversations: 6 };
    state.npcs.rahul.relationships[player.id] = structuredClone(player.relationships.rahul);
    onboardWorkplaceMessages(state, player);
    const saved = JSON.parse(JSON.stringify(state)) as WorldState;
    const restored = saved.players[player.id] as Employee;
    expect(onboardWorkplaceMessages(saved, restored)).toBe(0);
    workplaceMessagesTick(saved);
    workplaceMessagesTick(saved);
    expect(inbox(saved, restored)).toHaveLength(2);
    expect(new Set(restored.contacts).size).toBe(restored.contacts.length);
    expect(restored.relationships.rahul).toMatchObject({ trust: 76, affection: 40, status: 'friends', conversations: 6 });
    expect(saved.npcs.rahul.relationships[restored.id]).toMatchObject({ trust: 76, affection: 40, status: 'friends', conversations: 6 });
    expect(saved.npcs.rahul.relationships[restored.id].memories).toContain('We know each other.');
  });

  it('sends one shift check-in on later working days and respects the contracted roster and days off', () => {
    const { state, player } = fixture();
    onboardWorkplaceMessages(state, player);
    state.minutes = 1440 + player.shift![0] - 1;
    expect(workplaceMessagesTick(state)).toBe(0);
    state.minutes++;
    expect(workplaceMessagesTick(state)).toBe(1);
    for (let i = 0; i < 50; i++) { state.minutes += 0.25; workplaceMessagesTick(state); }
    expect(inbox(state, player)).toHaveLength(3);
    state.minutes = 2 * 1440 + player.shift![0];
    expect(workplaceMessagesTick(state)).toBe(1);
    state.minutes = 6 * 1440 + player.shift![0];
    expect(workplaceMessagesTick(state)).toBe(0);
    state.minutes = 7 * 1440 + player.shift![0];
    expect(workplaceMessagesTick(state)).toBe(1);
    const saved = JSON.parse(JSON.stringify(state)) as WorldState;
    expect(workplaceMessagesTick(saved)).toBe(0);
    expect(inbox(saved, saved.players.worker)).toHaveLength(5);
  });

  it('skips disconnected days and catches up with only the current day when the resident returns', () => {
    const { state, player } = fixture();
    onboardWorkplaceMessages(state, player);
    player.online = false;
    for (let day = 1; day < 5; day++) {
      state.minutes = day * 1440 + player.shift![0];
      expect(workplaceMessagesTick(state)).toBe(0);
    }
    expect(inbox(state, player)).toHaveLength(2);
    player.online = true;
    expect(workplaceMessagesTick(state)).toBe(1);
    expect(workplaceMessagesTick(state)).toBe(0);
    expect(inbox(state, player)).toHaveLength(3);
    expect(inbox(state, player).at(-1)!.at).toBe(state.minutes);
  });

  it('starts messages for the new job while old coworkers stop sending work prompts', () => {
    const { state, player } = fixture();
    onboardWorkplaceMessages(state, player);
    const oldColleagues = [...player.contacts];
    state.minutes += 30;
    hire(state, player, 'mechanic');
    expect(onboardWorkplaceMessages(state, player)).toBe(2);
    expect(player.workplaceMessages!.coworkerIds).toEqual(['rohan', 'manoj']);
    for (const id of oldColleagues) expect(player.contacts).toContain(id);
    state.minutes = 1440 + player.shift![0];
    expect(workplaceMessagesTick(state)).toBe(1);
    expect(oldColleagues).not.toContain(inbox(state, player).at(-1)!.from);
    // A role change in the same workplace still needs an introduction to its tasks.
    hire(state, player, 'courier');
    expect(onboardWorkplaceMessages(state, player)).toBe(2);
    expect(inbox(state, player).at(-2)!.text).toContain('dispatch');
    expect(new Set(state.messages.map(message => message.id)).size).toBe(state.messages.length);
    delete player.role;
    state.minutes += 1440;
    expect(workplaceMessagesTick(state)).toBe(0);
  });

  it('grounds further phone replies in the actual coworker, named manager and current employment contract', () => {
    const { state, player } = fixture();
    onboardWorkplaceMessages(state, player);
    expect(workplaceMessageContext(state, player, state.npcs.rahul)).toMatchObject({
      workplaceConnection: {
        relationship: 'coworkers', colleagueJob: 'Software developer',
        manager: { id: 'vikram', name: 'Vikram Rao' },
        contract: { shift: [540, 1140], workdays: 6, dailyPay: 1330 },
      },
    });
    expect(workplaceMessageContext(state, player, state.npcs.sunita)).toEqual({});
    hire(state, player, 'mechanic');
    expect(workplaceMessageContext(state, player, state.npcs.rahul)).toEqual({});
    expect(workplaceMessageContext(state, player, state.npcs.rohan)).toMatchObject({
      workplaceConnection: { playerJob: 'Mechanic', colleagueJob: 'Mechanic', contract: { dailyPay: 980 } },
    });
  });

  it('introduces coworkers through the actual job command, permits paused phone replies and saves without replaying messages', () => {
    const sim = new Simulation(), player = sim.addPlayer('worker', 'New Worker', 'male');
    sim.state.eventsEnabled = false;
    const workChats = (state: WorldState) => state.messages.filter(message => message.to === player.id && message.id.startsWith('coworker-'));
    expect(sim.command(player.id, { type: 'job', role: 'coder' })).toContain('Hired');
    expect(workChats(sim.state)).toHaveLength(2);
    expect(player.contacts).toEqual(expect.arrayContaining(['vikram', 'rahul']));
    expect(sim.getContext(player.id, 'rahul')).toMatchObject({ workplaceConnection: { relationship: 'coworkers', manager: { id: 'vikram' } } });
    sim.command(player.id, { type: 'time', speed: 0 });
    expect(sim.state.speed).toBe(0);
    const at = sim.state.minutes;
    // Apply the same phone-channel validation as a completed server AI reply.
    expect(sim.applyAI(player.id, 'rahul', { reply: 'Happy to help with your first ticket.' }, 'phone', 'Can you help me with work?')).toBe('Happy to help with your first ticket.');
    sim.tick(10);
    expect(sim.state.minutes).toBe(at);
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    restored.command(player.id, { type: 'time', speed: 1 });
    restored.tick(0.25);
    expect(workChats(restored.state)).toHaveLength(2);
    expect(restored.command(player.id, { type: 'job', role: 'coder' })).toContain('already');
    expect(workChats(restored.state)).toHaveLength(2);
    expect(restored.command(player.id, { type: 'job', role: 'mechanic' })).toContain('Hired');
    expect(workChats(restored.state)).toHaveLength(4);
    expect(restored.getContext(player.id, 'rohan')).toMatchObject({ workplaceConnection: { playerJob: 'Mechanic' } });
    expect(restored.getContext(player.id, 'rahul')).not.toHaveProperty('workplaceConnection');
  });

  it('backfills coworker introductions once for an employed legacy save on its next online tick', () => {
    const { state, player } = fixture('courier');
    const sim = new Simulation(JSON.parse(JSON.stringify(state)));
    expect(inbox(sim.state, sim.state.players.worker).filter(message => message.id.startsWith('coworker-'))).toHaveLength(0);
    sim.tick(0.25);
    const messages = inbox(sim.state, sim.state.players.worker).filter(message => message.id.startsWith('coworker-'));
    expect(messages).toHaveLength(2);
    expect(messages[0].text).toContain('assigned company delivery vehicle');
    expect(sim.state.players.worker.workplaceMessages!.role).toBe('courier');
    const restored = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    restored.tick(0.25);
    expect(inbox(restored.state, restored.state.players[player.id]).filter(message => message.id.startsWith('coworker-'))).toHaveLength(2);
  });
});
