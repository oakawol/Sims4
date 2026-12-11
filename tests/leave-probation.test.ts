import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { LEAVE_PROBATION_DAYS, leaveProbation } from '../shared/social-influence';
import { leaveCardHtml } from '../client/workplace-ui';

function joined(minutes = 500) {
  const sim = new Simulation(); sim.state.minutes = minutes; sim.state.eventsEnabled = false;
  const p = sim.addPlayer('p1', 'Aviral', 'male');
  sim.command(p.id, { type: 'job', role: 'coder' });
  return { sim, p };
}

describe('leave probation anti-abuse', () => {
  it('day 1 joining: sick/holiday/tomorrow greyed with reason, no Take a break', () => {
    const { sim, p } = joined();
    const html = leaveCardHtml(p, sim.state);
    expect(html).not.toContain('Take a break');
    expect(html).not.toContain('data-kind="break"');
    expect(html.match(/leave-locked/g)).toHaveLength(3);
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('Probation');
    expect(html).toContain('abuse');
    // Buttons stay clickable (not disabled) so the reason can show.
    expect(html).not.toContain('disabled>');
  });

  it('clicking locked leave returns the probation reason and grants nothing', () => {
    const { sim, p } = joined();
    for (const cmd of [{ type: 'workLeave', kind: 'holiday' }, { type: 'workLeave', kind: 'holiday', daysAhead: 1 }, { type: 'workLeave', kind: 'sick' }]) {
      const reply = sim.command(p.id, cmd as any);
      expect(reply).toContain('Probation');
      expect(reply).toContain('abuse');
    }
    expect(p.workLeave).toBeUndefined();
    expect(p.leaveBalance?.holiday ?? 10).toBe(10);
  });

  it('genuinely sick during probation: unpaid excused, balance untouched', () => {
    const { sim, p } = joined();
    p.needs.health = 50;
    const reply = sim.command(p.id, { type: 'workLeave', kind: 'sick' });
    expect(reply).toContain('unpaid');
    expect(p.workLeave).toMatchObject({ kind: 'sick', paid: false });
    expect(p.leaveBalance!.sick).toBe(5);
  });

  it('Take a break command is removed for the player', () => {
    const { sim, p } = joined();
    p.employment!.hiredAt -= 30 * 1440;
    expect(sim.command(p.id, { type: 'workLeave', kind: 'break' })).toContain('hata diya');
    expect(p.socialBreakUntil || 0).toBeLessThanOrEqual(sim.state.minutes);
  });

  it('leave unlocks after probation and paid holiday works', () => {
    const { sim, p } = joined();
    expect(leaveProbation(p, sim.state).locked).toBe(true);
    sim.state.minutes += LEAVE_PROBATION_DAYS * 1440;
    expect(leaveProbation(p, sim.state).locked).toBe(false);
    expect(leaveCardHtml(p, sim.state)).not.toContain('leave-locked');
    expect(sim.command(p.id, { type: 'workLeave', kind: 'holiday' })).toContain('paid');
    expect(p.leaveBalance!.holiday).toBe(9);
  });

  it('manager email cannot bypass probation', () => {
    const { sim, p } = joined();
    const mail = sim.state.workEmails![0];
    sim.command(p.id, { type: 'workEmailReply', emailId: mail.id, text: 'can i take leave today' });
    expect(mail.replies!.at(-1)!.fallback).toContain('Probation');
    expect(p.workLeave).toBeUndefined();
  });
});

describe('work email quick reply chips', () => {
  it('wrap inside the phone instead of horizontal overflow, and click fills the live textarea', async () => {
    const fs = await import('node:fs');
    const css = fs.readFileSync('client/gmail-app.css', 'utf8');
    const row = css.match(/\.gmail-quick-replies \{([^}]*)\}/)![1];
    expect(row).toContain('flex-wrap: wrap');
    expect(row).not.toContain('overflow-x');
    const ui = fs.readFileSync('client/ui.ts', 'utf8');
    // Draft map alone gets wiped by form-value preservation on re-render;
    // the handler must also write the live textarea before rendering.
    expect(ui).toContain("case 'gmail-quick'");
    expect(ui).toMatch(/gmail-quick[\s\S]{0,400}box\.value = text/);
  });
});
