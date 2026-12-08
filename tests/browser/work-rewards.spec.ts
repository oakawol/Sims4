import { expect, test, type Page } from '@playwright/test';
import { openNewSave } from './startup';

async function mountRewards(page: Page) {
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, rewards, employment, clothing] = await Promise.all([
      load('/client/ui.ts'), load('/shared/sim.ts'), load('/shared/work-rewards.ts'), load('/shared/employment.ts'), load('/shared/clothing.ts'),
    ]);
    let sim = new Simulation(); sim.addPlayer('rewards-ui', 'Steady worker', 'female');
    sim.state.minutes = 300; sim.state.eventsEnabled = false;
    let player = sim.state.players['rewards-ui']; const listeners: Function[] = [];
    let ui: any;
    const control: any = { sim, player, rewards, employment, clothing, result: '' };
    control.emit = () => {
      listeners.forEach(fn => fn({state:sim.state, playerId:player.id})); ui?.renderPhone(true);
    };
    control.seedPromotion = (role: string, level = 1) => {
      sim.state.minutes = 3 * 1440 + 300;
      sim.command(player.id, {type:'job',role});
      const record = rewards.ensureWorkRewards(player, player.employment);
      Object.assign(record, {level,points:70,qualifyingShifts:10,perfectShifts:6,managerPoints:.45,
        day:{day:3,uniformTasks:4,uniformBonus:20,uniformMinutes:0,failedTasks:0},
        week:{week:0,perfectDays:[0,1,2],reviewedDays:[0,1,2],paid:false},
        lastReview:{day:2,attendance:100,tasks:6,perfect:true,uniformBonus:29,dayBonus:98,weekBonus:0,points:6}});
      player.job = rewards.careerTitle(role,level); player.salary = rewards.careerDailyPay(role,level);
      const expected = rewards.promotionStatus(player);
      control.emit(); return expected;
    };
    control.restore = () => {
      sim = new Simulation(structuredClone(sim.state)); player = sim.state.players['rewards-ui'];
      control.sim = sim; control.player = player; control.emit();
    };
    const api = {
      getState: () => sim.state, getPlayerId: () => player.id, getConnection: () => 'connected',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, chat: async () => {},
      send: (command: any) => { control.result = sim.command(player.id, command); control.emit(); },
    };
    ui = new GameUI(api); (window as any).__WORK_REWARDS_TEST__ = control;
  });
  await page.getByRole('button', {name:'Open phone',exact:true}).click();
  await page.getByRole('button', {name:'WorkPlace',exact:true}).click();
}

test('all careers show promotion requirements and the three work bonuses', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await mountRewards(page);
  const careers = ['Software developer','Barista','Shop assistant','Delivery rider','Mechanic','Police officer','Paramedic','Firefighter'];
  const progression = page.getByRole('region', {name:'Career progression',exact:true});
  const bonuses = page.getByRole('region', {name:'Work bonuses',exact:true});
  for (const career of careers) {
    await page.getByRole('button', {name:`Apply as ${career}`,exact:true}).click();
    await expect(page.locator('.current-job>div:first-child strong')).toHaveText(career);
    await expect(progression.getByRole('progressbar', {name:'Promotion progress',exact:true})).toHaveAttribute('aria-valuenow','0');
    await expect(progression).toContainText('0 / 100 points');
    await expect(progression).toContainText('0 / 14');
    await expect(progression).toContainText('0 / 8');
    await expect(progression).toContainText('Manager replies: 0 / 3');
    await expect(bonuses).toContainText('+5%');
    await expect(bonuses).toContainText('+15%');
    await expect(bonuses).toContainText('+50%');
  }
  await bonuses.getByText('What makes a perfect shift?',{exact:true}).click();
  await expect(bonuses).toContainText('at least 95%');
  await expect(bonuses).toContainText('Cancelled tasks');
  const overflow = await page.locator('#phone-content').evaluate(element => element.scrollWidth > element.clientWidth + 1);
  expect(overflow).toBe(false);
  await progression.scrollIntoViewIfNeeded();
  await page.locator('#phone-wrap').screenshot({path:`artifacts/work-rewards-${test.info().project.name}.png`,animations:'disabled'});
  expect(errors).toEqual([]);
});

test('promotion bars, promoted titles and earned bonuses persist for every career', async ({ page }) => {
  await mountRewards(page);
  const roles = ['coder','barista','shop','courier','mechanic','police','paramedic','firefighter'];
  const progression = page.getByRole('region', {name:'Career progression',exact:true});
  const bonuses = page.getByRole('region', {name:'Work bonuses',exact:true});
  for (const role of roles) {
    const expected = await page.evaluate(role => (window as any).__WORK_REWARDS_TEST__.seedPromotion(role), role);
    await expect(page.locator('.current-job>div:first-child strong')).toHaveText(expected.title);
    await expect(progression.getByRole('progressbar', {name:'Promotion progress',exact:true})).toHaveAttribute('aria-valuenow','50');
    await expect(progression).toContainText('70 / 140 points');
    await expect(progression).toContainText('10 / 21');
    await expect(progression).toContainText('6 / 12');
    await expect(progression).toContainText('Manager replies: 0.45 / 3');
    await expect(progression.getByRole('heading')).toHaveText(`Next: ${expected.nextTitle}`);
    await expect(bonuses).toContainText('Uniform bonus today ₹20');
    await expect(bonuses).toContainText('3 / 6 perfect shifts this week');
    await expect(bonuses.locator('[data-work-review]')).toContainText('Perfect shift · 6/6 tasks');
    await expect(bonuses.locator('[data-work-review]')).toContainText('Uniform ₹29 · Shift ₹98 · Week ₹0');
    await page.evaluate(() => (window as any).__WORK_REWARDS_TEST__.restore());
    await expect(page.locator('.current-job>div:first-child strong')).toHaveText(expected.title);
    await expect(progression.getByRole('progressbar')).toHaveAttribute('aria-valuenow','50');
  }
  await progression.scrollIntoViewIfNeeded();
  await page.locator('#phone-wrap').screenshot({path:`artifacts/work-promotion-progress-${test.info().project.name}.png`,animations:'disabled'});
  await page.evaluate(() => (window as any).__WORK_REWARDS_TEST__.seedPromotion('coder',3));
  await expect(page.locator('.current-job>div:first-child strong')).toHaveText('Engineering manager');
  await expect(progression.getByRole('progressbar')).toHaveAttribute('aria-valuenow','100');
  await expect(progression).toContainText('Highest grade earned');
  await expect(progression).not.toContainText('Next:');
  await expect(bonuses).toContainText('+50%');
});
