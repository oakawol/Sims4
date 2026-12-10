import type { Actor, Role, WorldState } from './types';
import { building, CAREERS } from './world';
import { onShift } from './work';

/** Saved on the employee so reloads and disconnected days cannot replay a chat. */
export interface WorkplaceMessagesState {
  role: Role;
  workplace: string;
  joinedAt: number;
  lastMessageDay: number;
  coworkerIds: string[];
}

const CREWS: Record<Role, string[]> = {
  coder: ['vikram', 'rahul', 'ananya', 'yash', 'tanya'],
  barista: ['sunita', 'kabir', 'restaurant_server_day', 'priya'],
  shop: ['amit', 'om'],
  courier: ['deepak', 'rohan', 'manoj', 'ritu'],
  mechanic: ['rohan', 'manoj', 'ritu', 'deepak'],
  police: ['rajesh', 'kavita', 'alok', 'sneha', 'arjun'],
  paramedic: ['imran', 'neha', 'farah', 'pooja', 'harish', 'simran'],
  firefighter: ['suresh', 'meena', 'vinod', 'geeta'],
  bartender: [],
  teacher: ['teacher_school_1','teacher_school_2','teacher_college_1','teacher_college_2'],
};
const ADVICE: Record<Role, [string, string]> = {
  coder: ['Pick up a development ticket at an office laptop, or your own home laptop on at most two days per week. Stand beside the desk and start through WorkPlace or press E. Workplace shows your weekly home-day allowance; email confirms and verifies laptop work.', 'Finish the ticket before leaving your desk; starting one alone does not count as completed work. Home and office work share the same six paid tasks per day. Your two home days reset on Monday.'],
  barista: ['Come to the restaurant counter for coffee orders. The dining tables are for customers; your work starts at the counter.', 'Keep an eye on the counter during the meal rush. Start the coffee task beside it and stay until the order is ready.'],
  shop: ['Find me at Gupta Kirana. Use the shop counter to stock shelves and finish customer sales.', 'The manager checks completed sales, not just time spent standing behind the counter. Finish each task before stepping away.'],
  courier: ['Collect your supplies at the Patel Motors dispatch desk or workbench, then drive your assigned company delivery vehicle to the marked shop.', 'Collection is only the first half of a delivery. Drive the parcel in your assigned company vehicle, park near the marked shop, then finish the handoff at its counter.'],
  mechanic: ['Bring your tools to a workbench at Patel Motors. Stand beside the bench to start a repair.', 'Let the repair task finish before you leave the bench. An unfinished repair will not earn a task payment.'],
  police: ['Report to a desk at Rajwada Police Station to start your work. Dispatch can send you out when an incident needs attention.', 'Check the incident marker before heading out, and finish the assigned patrol or response before taking another job.'],
  paramedic: ['Start at a medical station in the hospital. If a resident needs help, follow the response waypoint to them.', 'Keep your response waypoint in view. Finish the treatment or assigned medical task so the shift records it.'],
  firefighter: ['Report to a workbench at Nagar Fire Station for equipment checks and response assignments.', 'If dispatch assigns a fire, follow its marker and finish the response. Otherwise, equipment checks at the station still count as work.'],
  teacher: ['Report to the classroom podium at Indore Public School or Holkar College for the 08:30–14:30 shift, Monday to Saturday. Lecture, take attendance and check notebooks from the podium.', 'Students arrive by school bus before 08:30 and leave at 14:30. Finish each lecture task at the podium before stepping away.'],
  bartender: ['Report to the Sarafa Social counter for your Monday–Friday evening shift. Wear your bartender waistcoat and stay beside the counter while preparing each order.', 'Keep the bar staffed, serve drinks responsibly, and complete your tasks before leaving. Our shift runs from 16:00 to midnight.'],
};

const dayOf = (state: WorldState) => Math.floor(state.minutes / 1440);
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.floor(minute % 60)).padStart(2, '0')}`;
const firstName = (actor: Actor) => actor.name.replace(/^Dr\s+/i, '').split(' ')[0];
type Employee = Actor & { workplaceMessages?: WorkplaceMessagesState };

function colleagues(state: WorldState, employee: Actor): Actor[] {
  if (!employee.role) return [];
  const sameWorkplace = Object.values(state.npcs).filter(npc => npc.workplace === employee.workplace);
  const preferred = CREWS[employee.role].map(id => state.npcs[id]).filter((npc): npc is Actor => !!npc && npc.workplace === employee.workplace);
  return [...preferred, ...sameWorkplace.filter(npc => !preferred.includes(npc))].slice(0, 2);
}

function send(state: WorldState, from: Actor, to: Actor, text: string): void {
  state.messages.push({
    id: `coworker-${to.id}-${Math.floor(state.minutes * 1000)}-${Math.random().toString(36).slice(2, 10)}`,
    from: from.id, to: to.id, text, at: state.minutes, channel: 'phone',
  });
}

function exchangeWorkContacts(employee: Actor, colleague: Actor, place: string): void {
  if (!employee.contacts.includes(colleague.id)) employee.contacts.push(colleague.id);
  if (!colleague.contacts.includes(employee.id)) colleague.contacts.push(employee.id);
  const memory = `${employee.name} joined our team at ${place} as ${employee.job}; we exchanged work numbers.`;
  for (const [actor, other] of [[employee, colleague], [colleague, employee]]) {
    const relation = actor.relationships[other.id] ||= { trust: 35, affection: 5, attraction: 0, status: 'coworkers', memories: [], conversations: 0 };
    // A work introduction shares a number; personal trust and romance still need time.
    if (!relation.memories.includes(memory)) relation.memories.push(memory);
    relation.memories = relation.memories.slice(-32);
  }
}

function bossAdvice(state: WorldState, employee: Actor): string {
  const manager = employee.role === 'coder' && state.npcs.vikram?.workplace === employee.workplace ? state.npcs.vikram : undefined;
  return `${manager ? `${firstName(manager)}, our office manager,` : 'The boss'} expects at least three completed tasks and attendance for half your online shift. Repeated missed shifts bring deductions and longer hours, so keep an eye on the WorkPlace emails.`;
}

/** Job onboarding intentionally exchanges business contacts without inflating trust. */
export function onboardWorkplaceMessages(state: WorldState, player: Actor): number {
  if (!state.players[player.id] || !player.online || !player.role || !CAREERS[player.role]) return 0;
  const employee = player as Employee, role = player.role;
  const joinedAt = player.employment?.role === role ? player.employment.hiredAt : state.minutes;
  const previous = employee.workplaceMessages;
  if (previous?.role === role && previous.workplace === player.workplace && previous.joinedAt === joinedAt) return 0;
  const crew = colleagues(state, player), place = building(player.workplace)?.name || player.workplace;
  employee.workplaceMessages = { role, workplace: player.workplace, joinedAt, lastMessageDay: dayOf(state), coworkerIds: crew.map(npc => npc.id) };
  crew.forEach((npc, index) => {
    exchangeWorkContacts(player, npc, place);
    send(state, npc, player, index === 0
      ? `Hey ${firstName(player)}, ${firstName(npc)} here from ${place}. Welcome to the team! Saved your work number. ${ADVICE[role][0]}`
      : `Hi ${firstName(player)}, I'm ${firstName(npc)}, ${npc.job.toLowerCase()} at ${place}. Message me if you get stuck with work. ${bossAdvice(state, player)}`);
  });
  return crew.length;
}

/** One colleague checks in per scheduled game day; suspended days are never backfilled. */
export function workplaceMessagesTick(state: WorldState): number {
  let sent = 0;
  for (const player of Object.values(state.players)) {
    if (!player.online || !player.role || !CAREERS[player.role]) continue;
    sent += onboardWorkplaceMessages(state, player);
    const employee = player as Employee, messages = employee.workplaceMessages;
    if (!messages || messages.lastMessageDay === dayOf(state) || !onShift(player, state.minutes)) continue;
    const crew = messages.coworkerIds.map(id => state.npcs[id]).filter((npc): npc is Actor => !!npc && npc.workplace === player.workplace && player.contacts.includes(npc.id));
    if (!crew.length) continue;
    const day = dayOf(state), colleague = crew[day % crew.length], shift = player.shift || CAREERS[player.role].shift;
    const text = [
      `Ready for the shift, ${firstName(player)}? Your roster today is ${clock(shift[0])}–${clock(shift[1])}. ${ADVICE[player.role][0]}`,
      `Quick heads-up from work: ${bossAdvice(state, player)} WorkPlace keeps your completed tasks and today's progress.`,
      `How's the ${CAREERS[player.role].name.toLowerCase()} work going? ${ADVICE[player.role][1]} Ping me here if you want to talk it through.`,
      `Another shift at ${building(player.workplace)?.name || player.workplace}! The boss likes seeing jobs finished before we head out for chai. ${ADVICE[player.role][1]}`,
    ][day % 4];
    send(state, colleague, player, text);
    messages.lastMessageDay = day;
    sent++;
  }
  return sent;
}

/** Ground AI replies about coworkers, tasks and the boss in the current contract. */
export function workplaceMessageContext(state: WorldState, player: Actor, npc: Actor): object {
  if (!player.role || !CAREERS[player.role] || player.workplace !== npc.workplace) return {};
  const manager = Object.values(state.npcs).find(colleague => colleague.workplace === player.workplace && colleague.job === 'Office manager');
  return {
    workplaceConnection: {
      relationship: 'coworkers', workplace: building(player.workplace)?.name || player.workplace,
      playerJob: player.job, colleagueJob: npc.job,
      manager: manager ? { id: manager.id, name: manager.name, job: manager.job } : undefined,
      task: CAREERS[player.role].task, taskAdvice: ADVICE[player.role],
      contract: { shift: player.shift, workdays: player.workdays, dailyPay: player.salary, minimumDailyTasks: 3, minimumAttendance: 'half of the online scheduled shift' },
      bossStyle: 'The manager expects completed tasks and attendance. Repeated missed shifts bring the existing email warnings, deductions and longer shifts. Coworkers can discuss work and their opinions, but cannot invent new penalties or grant leave, pay or task completion.',
    },
  };
}
