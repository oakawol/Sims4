import type { News } from '../shared/types';
import './news-app.css';

/**
 * Indore Post — Inshorts-style short cards, pure render (no DOM, no state).
 *
 * Trust rule (never blurred in the UI):
 *  - `afwah`            -> RUMOUR section, "UNCONFIRMED" badge.
 *  - `khabar` / no kind -> VERIFIED section. No-kind items are town/police
 *    reports written from events that actually happened; khabar is written
 *    from real town events (see shared/news-desk.ts).
 * A rumour is never promoted to breaking, however fresh it is.
 */
export type NewsTrust = 'verified' | 'rumour';

export const newsTrust = (item: Pick<News, 'kind'>): NewsTrust =>
  item.kind === 'afwah' ? 'rumour' : 'verified';

/** Fresh verified story (<= 6 game-hours old) earns the breaking strip. */
export const BREAKING_WINDOW_MINUTES = 360;

export interface NewsSections {
  verified: News[];
  rumours: News[];
  breaking?: News;
}

export function partitionNews(news: readonly News[] | undefined, now: number): NewsSections {
  const sorted = [...(news || [])]
    .filter(item => item && typeof item.title === 'string' && typeof item.body === 'string')
    .sort((a, b) => b.at - a.at);
  const verified = sorted.filter(item => newsTrust(item) === 'verified');
  const rumours = sorted.filter(item => newsTrust(item) === 'rumour');
  const latest = verified[0];
  const breaking = latest && now - latest.at >= 0 && now - latest.at <= BREAKING_WINDOW_MINUTES
    ? latest : undefined;
  return { verified, rumours, breaking };
}

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export const newsClock = (minutes: number) => {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function newsAge(at: number, now: number): string {
  const diff = Math.max(0, Math.floor(now - at));
  if (diff < 1) return 'just now';
  if (diff < 60) return `${diff} min ago`;
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
  return `${Math.floor(diff / 1440)}d ago`;
}

const weekday = (minutes: number) =>
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Math.floor(minutes / 1440) % 7];

function category(item: News): string {
  if (item.kind === 'afwah') return 'AFWAH · UNCONFIRMED';
  if (item.kind === 'khabar') return 'KHABAR';
  return item.suspect ? 'POLICE REPORT' : 'AROUND TOWN';
}

function card(item: News, now: number, lead = false): string {
  const trust = newsTrust(item);
  const sources = item.sourceEventIds?.length || 0;
  return `<article class="news-story inshort-card is-${trust}${lead ? ' news-lead' : ''}" data-news-id="${esc(item.id)}" data-news-trust="${trust}">
    <div class="inshort-meta">
      <span class="inshort-badge ${trust === 'verified' ? 'badge-verified' : 'badge-rumour'}">${trust === 'verified' ? '✓ VERIFIED' : '? UNCONFIRMED'}</span>
      <span class="news-category">${category(item)}</span>
      <time>${newsAge(item.at, now)}</time>
    </div>
    <h3>${esc(item.title)}</h3>
    <p>${esc(item.body)}</p>
    <small>Day ${Math.floor(item.at / 1440) + 1} · ${newsClock(item.at)} · ${item.aiGenerated ? 'Kilo Auto desk' : 'Mohalla desk'}${sources ? ` · based on ${sources} town record${sources === 1 ? '' : 's'}` : ''}</small>
  </article>`;
}

export interface NewsAppOpts {
  minutes: number;
  news?: readonly News[];
}

/** Full Indore Post screen. Pure: same input -> same HTML. */
export function newsAppHtml(state: NewsAppOpts): string {
  const now = state.minutes || 0;
  const { verified, rumours, breaking } = partitionNews(state.news, now);
  const total = verified.length + rumours.length;

  const breakingStrip = breaking
    ? `<div class="news-breaking" role="status" data-breaking-id="${esc(breaking.id)}">
        <span class="news-breaking-tag"><i aria-hidden="true"></i>BREAKING</span>
        <strong>${esc(breaking.title)}</strong>
        <time>${newsClock(breaking.at)} · ${newsAge(breaking.at, now)}</time>
      </div>`
    : '';

  const verifiedSection = `<section class="news-section" aria-label="Verified khabar">
      <div class="news-section-head is-verified"><h3>✓ Verified khabar</h3><span>${verified.length} confirmed</span></div>
      <p class="news-section-note">Happened in town — police reports and desk stories checked against town records.</p>
      ${verified.length
        ? verified.map((item, i) => card(item, now, i === 0)).join('')
        : '<p class="news-empty">No verified khabar yet. Town events and witnessed crimes will land here first.</p>'}
    </section>`;

  const rumourSection = `<section class="news-section" aria-label="Rumours and afwah">
      <div class="news-section-head is-rumour"><h3>? Afwah · rumours</h3><span>${rumours.length} unconfirmed</span></div>
      <p class="news-section-note">Chai-stall charcha. The Indore Post has <strong>not</strong> verified anything in this section — do not treat it as fact.</p>
      ${rumours.length
        ? rumours.map(item => card(item, now)).join('')
        : '<p class="news-empty">No afwah today. Mohalla is quiet — suspiciously quiet.</p>'}
    </section>`;

  return `<div class="indore-post">
    <div class="newspaper-head">
      <span>EST. IN YOUR MOHALLA · SHORT NEWS, NO NOISE</span>
      <h2>THE INDORE POST</h2>
      <p>${esc(weekday(now))} · Day ${Math.floor(now / 1440) + 1} · ${newsClock(now)}<i>LOCAL LIVES. REAL STORIES.</i></p>
    </div>
    ${breakingStrip}
    <div class="news-trust-bar" aria-label="News summary">
      <span class="is-verified"><strong>${verified.length}</strong> verified</span>
      <span class="is-rumour"><strong>${rumours.length}</strong> rumours</span>
      <span><strong>${total}</strong> stories</span>
    </div>
    ${total ? `${verifiedSection}${rumourSection}`
      : '<div class="news-empty news-empty-hero"><h3>A quiet day in the neighbourhood.</h3><p>Town events, emergency responses and witnessed crimes will make the local headlines.</p></div>'}
    <p class="news-footnote">Verified = checked against town records · Afwah = unconfirmed charcha, labelled as such.</p>
  </div>`;
}
