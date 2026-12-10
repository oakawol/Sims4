import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { applyNewsStories, collectNewsEvents, fallbackNewsStories, validateNewsStories } from '../shared/news-desk';

describe('news desk khabar and afwah', () => {
  it('uses real in-game events, labels rumours, and never feeds AI stories back', () => {
    const sim = new Simulation();
    sim.state.news.unshift({ id: 'real-1', title: 'Fire extinguished', body: 'Firefighters controlled a fire at the cafe.', at: sim.state.minutes });
    sim.state.incidents.push({ id: 'inc-1', kind: 'crime', zone: 'town', x: 10, y: 10, status: 'reported', identified: false, suspectId: 'secret-suspect', progress: 0, at: sim.state.minutes });
    const events = collectNewsEvents(sim.state);
    expect(events.some(event => event.id === 'real-1')).toBe(true);
    expect(events.find(event => event.id.startsWith('incident:'))?.summary).toContain('no suspect identified');
    expect(events.map(event => event.summary).join(' ')).not.toContain('secret-suspect');

    const stories = validateNewsStories({ stories: [
      { kind: 'khabar', title: 'Cafe fire controlled', body: 'Firefighters controlled the cafe fire.', basedOn: ['real-1'] },
      { kind: 'afwah', title: 'Afwah at the chai stall', body: 'Unconfirmed afwah says the cafe will stay shut all week.', basedOn: ['real-1'] },
      { kind: 'khabar', title: 'Invented', body: 'Made up.', basedOn: ['not-real'] },
      { kind: 'afwah', title: 'Certain claim', body: 'This definitely happened.', basedOn: ['real-1'] },
    ] }, events);
    expect(stories.map(story => story.kind)).toEqual(['khabar', 'afwah']);
    const added = applyNewsStories(sim.state, stories, true);
    expect(added).toHaveLength(2);
    expect(sim.state.news[0]).toMatchObject({ kind: 'afwah', aiGenerated: true, sourceEventIds: ['real-1'] });
    expect(collectNewsEvents(sim.state).some(event => event.id === 'real-1')).toBe(false);
  });

  it('authored fallback still separates khabar from afwah', () => {
    const stories = fallbackNewsStories([{ id: 'e1', at: 10, kind: 'town', summary: 'Neighbours gathered at Rajwada.' }]);
    expect(stories.map(story => story.kind)).toEqual(['khabar', 'afwah']);
    expect(stories[1].body).toMatch(/unconfirmed afwah/i);
  });
});
