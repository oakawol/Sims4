import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor, Role, WorldState } from '../shared/types';
import {
  buildCareerViews, careersHtml, epfoHtml, filterCareers, isDayShift, promotionLadder,
  shiftPill, vacanciesHtml, workplaceStatusHtml, workplaceUiState, type CareerMeta,
} from '../client/workplace-ui';

const META: CareerMeta[] = [
  { id: 'coder', name: 'Software developer', subtitle: 'Office + 2 home days / week', icon: 'code', color: '#6d80a7', task: 'Resolve tickets.' },
  { id: 'barista', name: 'Barista', subtitle: 'Restaurant', icon: 'coffee', color: '#b88c65', task: 'Serve coffee.' },
  { id: 'bartender', name: 'Bartender', subtitle: 'Evening bar service', icon: 'coffee', color: '#916b93', task: 'Serve drinks.' },
  { id: 'shop', name: 'Shop assistant', subtitle: 'Retail', icon: 'shop', color: '#ba9e5d', task: 'Stock shelves.' },
  { id: 'courier', name: 'Delivery rider', subtitle: 'Deliveries', icon: 'truck', color: '#c77f69', task: 'Deliver parcels.' },
  { id: 'mechanic', name: 'Mechanic', subtitle: 'Garage', icon: 'tool', color: '#84977c', task: 'Repair vehicles.' },
  { id: 'police', name: 'Police officer', subtitle: 'Patrol', icon: 'shield', color: '#7b8e9a', task: 'Patrol town.' },
  { id: 'paramedic', name: 'Paramedic', subtitle: 'Ambulance duty', icon: 'medical', color: '#b57777', task: 'Treat patients.' },
  { id: 'firefighter', name: 'Firefighter', subtitle: 'Emergency response', icon: 'fire', color: '#c57d50', task: 'Fight fires.' },
  { id: 'teacher', name: 'Teacher', subtitle: 'School/College', icon: 'book', color: '#4a6b8a', task: 'Lecture.' },
];

const actor = (over: Partial<Actor>): Actor => ({
  id: 'p1', name: 'Aviral', gender: 'male', x: 10, y: 10, zone: 'town', home: 'home_office',
  job: 'Unemployed', workplace: '', color: 1, skin: 1, hair: 1, facing: 'down', activity: 'Walking',
  cash: 0, bank: 0, needs: { hunger: 80, water: 80, health: 90, energy: 80, social: 50, hygiene: 80 },
  inventory: {}, relationships: {}, contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0, ...over,
} as Actor);

const state = (over: Partial<WorldState> = {}): WorldState => ({
  minutes: 600, pensionFund: 1060, jobOpenings: [], players: {}, npcs: {}, ...over,
} as WorldState);

beforeEach(() => {
  workplaceUiState.jobSearchQuery = '';
  workplaceUiState.jobFilterTab = 'all';
  workplaceUiState.expandedRoleId = '';
  workplaceUiState.pfDetailsOpen = false;
});

describe('workplace career search & filters', () => {
  const views = buildCareerViews(META);
  it('builds pay, workplace and weekly pay for every role', () => {
    expect(views).toHaveLength(10);
    const coder = views.find(v => v.id === 'coder')!;
    expect(coder.pay).toBeGreaterThan(400);
    expect(coder.weeklyPay).toBe(coder.pay * coder.workdays);
    expect(coder.buildingName.length).toBeGreaterThan(0);
  });
  it('search matches role, workplace and shift text', () => {
    expect(filterCareers(views, 'software', 'all').map(v => v.id)).toEqual(['coder']);
    expect(filterCareers(views, 'police', 'all').map(v => v.id)).toEqual(['police']);
    expect(filterCareers(views, 'zzz-no-match', 'all')).toEqual([]);
  });
  it('filter chips split pay, day/night and civic', () => {
    expect(filterCareers(views, '', 'high_pay').every(v => v.pay >= 400)).toBe(true);
    expect(filterCareers(views, '', 'day').every(v => isDayShift(v.shift))).toBe(true);
    const night = filterCareers(views, '', 'night').map(v => v.id);
    expect(night).toContain('bartender');
    expect(night).not.toContain('teacher');
    expect(filterCareers(views, '', 'civic').map(v => v.id).sort())
      .toEqual(['firefighter', 'paramedic', 'police', 'teacher']);
  });
  it('degree holders see promoted pay and a ladder without entry post', () => {
    const deg = buildCareerViews(META, true).find(v => v.id === 'coder')!;
    const plain = views.find(v => v.id === 'coder')!;
    expect(deg.pay).toBeGreaterThan(plain.pay);
    expect(promotionLadder('coder', true)).toHaveLength(3);
    expect(promotionLadder('coder', false)).toHaveLength(4);
  });
});

describe('workplace rendering', () => {
  it('career cards render high-contrast Apply with data-action intact', () => {
    const html = careersHtml(actor({}), buildCareerViews(META));
    expect(html).toContain('data-input="job-search"');
    expect(html).toContain('data-action="wp-filter"');
    expect(html).toContain('data-action="job" data-role="coder"');
    expect(html).toContain('>Apply</button>');
    expect(html).toContain('/day</b>');
    expect(html).toContain('data-action="waypoint"');
  });
  it('current job shows badge, others show Switch; expanded drawer shows ladder', () => {
    workplaceUiState.expandedRoleId = 'coder';
    const html = careersHtml(actor({ role: 'coder' as Role }), buildCareerViews(META));
    expect(html).toContain('Current Job ✓');
    expect(html).toContain('>Switch</button>');
    expect(html).toContain('wp-ladder');
  });
  it('search state survives in module state and filters the list', () => {
    workplaceUiState.jobSearchQuery = 'teacher';
    const html = careersHtml(actor({}), buildCareerViews(META));
    expect(html).toContain('value="teacher"');
    expect(html).toContain('1 of 10 roles');
    expect(html).not.toContain('data-role-card="coder"');
  });
  it('unemployed status strip and employed shift card render', () => {
    expect(workplaceStatusHtml(actor({}), state(), 10)).toContain('₹400/day Community Aid');
    const employed = actor({ role: 'coder' as Role, job: 'Software developer', workplace: 'office', shift: [540, 1020], workdays: 5, salary: 585 }); // stale stored salary must not win over design rate
    const onShiftHtml = workplaceStatusHtml(employed, state({ minutes: 600 }), 10);
    expect(onShiftHtml).toContain('ON SHIFT NOW');
    expect(onShiftHtml).toContain('₹1,330/day');expect(onShiftHtml).toContain('Payslip/day');expect(onShiftHtml).toContain('salary tax 5%');expect(onShiftHtml).toContain('PF 2%');
    expect(onShiftHtml).toContain('Pin Workplace');
    expect(shiftPill(employed, 300).label).toContain('Next Shift: 09:00–17:00');
  });
  it('EPFO card shows PF, treasury, pension and age progress', () => {
    const html = epfoHtml(actor({ pfBalance: 250, age: 30 }), state());
    expect(html).toContain('Indore EPFO');
    expect(html).toContain('2% Auto-Deduct');
    expect(html).toContain('₹250');
    expect(html).toContain('₹1,060');
    expect(html).toContain('₹500/day');
    expect(html).toContain('30 yrs · 30 yrs to 60');
    expect(html).toContain('Community Aid Backstop');
    workplaceUiState.pfDetailsOpen = true;
    expect(epfoHtml(actor({}), state())).toContain('Har salary se 2% PF');
  });
  it('vacancies: empty banner, hiring card with applicants and Apply Now', () => {
    expect(vacanciesHtml(state(), actor({}))).toContain('0 urgent openings');
    const s = state({ jobOpenings: [{
      id: 'op1', jobId: 'teacher', workplaceId: 'school', title: 'Teacher', rank: 1,
      applicants: ['n1', 'n2'], closesAt: 1440 * 3, salary: 900, degreeRequired: false,
    } as never], npcs: { n1: actor({ id: 'n1', name: 'Meera' }), n2: actor({ id: 'n2', name: 'Rohan' }) } as never });
    const html = vacanciesHtml(s, actor({}));
    expect(html).toContain('HIRING NOW');
    expect(html).toContain('2 log applied');
    expect(html).toContain('Meera, Rohan');
    expect(html).toContain('data-action="apply-opening"');
    expect(html).toContain('Apply Now');
  });
});
