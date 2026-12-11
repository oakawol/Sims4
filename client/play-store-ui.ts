import {
  PLAY_STORE_APPS, PLAY_STORE_CATEGORIES, appNeedsRecharge, ensurePlayStore, formatDownloads,
  formatReviewCount, formatSize, ratingBreakdown, reviewStamp, searchPlayStoreApps,
  type PlayStoreAppInfo, type PlayStoreAppState,
} from '../shared/play-store';
import './play-store.css';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Clean line icons (no emoji), one per app. */
const ICON_PATHS: Record<string, string> = {
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  travel: '<path d="M5 17h14M6 17l1.5-6A2 2 0 0 1 9.4 9.5h5.2a2 2 0 0 1 1.9 1.5L18 17"/><circle cx="7.5" cy="19" r="1.6"/><circle cx="16.5" cy="19" r="1.6"/><path d="M9 9.5 10 6h4l1 3.5"/>',
  food: '<path d="M4 3v7a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3M6 3v18M18 3c-2 0-3 3-3 6 0 2 1 3 3 3v9"/>',
  inventory: '<path d="M6 8V7a6 6 0 0 1 12 0v1M4 8h16l-1 12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2ZM9 13h6"/>',
  house: '<path d="m3 11 9-8 9 8M5 9.5V21h14V9.5M9.5 21v-6h5v6"/>',
  bank: '<path d="m2 8 10-6 10 6ZM4 10v8M9 10v8M15 10v8M20 10v8M2 21h20M2 18h20"/>',
  bills: '<path d="M6 2h12v20l-2-1.5L14 22l-2-1.5L10 22l-2-1.5L6 22ZM9 7h6M9 11h6M9 15h4"/>',
  news: '<path d="M4 4h13v16H6a2 2 0 0 1-2-2ZM17 8h3v10a2 2 0 0 1-2 2M7 8h7M7 12h7M7 16h4"/>',
  underworld: '<circle cx="12" cy="10" r="7"/><path d="M9 21v-4M15 21v-4M9.5 10h.01M14.5 10h.01M10 14.5c1.2.8 2.8.8 4 0"/>',
  aid: '<path d="M12 21s-7-4.6-9.3-9A5.4 5.4 0 0 1 12 6.5 5.4 5.4 0 0 1 21.3 12C19 16.4 12 21 12 21Z"/><path d="M12 8v6M9 11h6"/>',
  election: '<path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1ZM9 11V4h6v7M9 15l2 2 4-4"/>',
  police: '<path d="M12 2 4 5v6c0 5 3.4 8.7 8 11 4.6-2.3 8-6 8-11V5ZM12 7l1.2 2.4L16 10l-2 1.9.5 2.8L12 13.4l-2.5 1.3L10 11.9 8 10l2.8-.6Z"/>',
  wardrobe: '<path d="M9 4a3 3 0 0 0 6 0M9 4 3 8l3 3 2-1v10h8V10l2 1 3-3-6-4"/>',
  pets: '<circle cx="7" cy="8" r="2"/><circle cx="12" cy="5.5" r="2"/><circle cx="17" cy="8" r="2"/><path d="M12 11c3.6 0 6.5 2.8 6.5 6 0 2-1.6 3.2-3.6 3.2-1 0-1.7-.4-2.9-.4s-1.9.4-2.9.4c-2 0-3.6-1.2-3.6-3.2 0-3.2 2.9-6 6.5-6Z"/>',
  indoregram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="#fff"/>',
  dating: '<path d="M12 3c.8 2.8-.6 4.4-1.9 6C8.7 10.7 7.5 12.3 7.5 14.4A4.6 4.6 0 0 0 12 19a4.6 4.6 0 0 0 4.5-4.6c0-1.5-.7-2.8-1.5-4-.3 1-.9 1.7-1.7 2.2.4-3.1-.3-6.6-1.3-9.6Z"/>',
  car: '<path d="M4 16v3M20 16v3M3 16l1.6-6A2 2 0 0 1 6.5 8.5h11a2 2 0 0 1 1.9 1.5L21 16ZM3 16h18"/><circle cx="7" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/>',
};

export const appIconHtml = (app: PlayStoreAppInfo, cls = '') =>
  `<span class="ps-icon ${cls}" style="--ps-c1:${app.color};--ps-c2:${app.color2}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[app.icon] || ICON_PATHS.food}</svg></span>`;

export const starsHtml = (rating: number, cls = '') => {
  const full = Math.round(rating);
  return `<span class="ps-stars ${cls}" role="img" aria-label="${rating.toFixed(1)} out of 5 stars">${[1, 2, 3, 4, 5].map(i =>
    `<svg viewBox="0 0 24 24" class="${i <= full ? 'on' : ''}" aria-hidden="true"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/></svg>`).join('')}</span>`;
};

export interface PlayStoreViewOpts {
  state: { minutes: number; playStore?: any };
  installed: Set<string>;
  downloading: Set<string>;
  rechargeActive: boolean;
  query: string;
  category: string;
  detailId: string;
  /** Free phone storage in MB (shared size model); install blocked if app bigger. */
  storageFreeMb: number;
  /** Total phone storage in MB, for the storage meter. Optional (older callers). */
  storageTotalMb?: number;
  downloadProgressHtml: (app: PlayStoreAppInfo) => string;
}

const installButton = (app: PlayStoreAppInfo, o: PlayStoreViewOpts, big = false) => {
  const cls = big ? 'ps-btn ps-btn-big' : 'ps-btn';
  if (o.installed.has(app.id))
    return `<button type="button" class="${cls} ps-open" data-action="app" data-app="${app.id}">Open</button>`;
  if (o.downloading.has(app.id)) return o.downloadProgressHtml(app);
  if (app.sizeMb > o.storageFreeMb)
    return `<button type="button" class="${cls}" disabled title="Not enough storage">No storage</button>`;
  if (!o.rechargeActive && appNeedsRecharge(app.id))
    return `<button type="button" class="${cls}" data-action="recharge-buy" title="Mobile recharge needed to download this app">Recharge ₹149</button>`;
  return `<button type="button" class="${cls}" data-action="download-app" data-app="${app.id}">Install</button>`;
};

/** Download gates, in the order a player hits them: mobile data, then storage. */
export function playStoreGateState(o: PlayStoreViewOpts) {
  const free = Math.max(0, Math.floor(o.storageFreeMb));
  const total = o.storageTotalMb && o.storageTotalMb > 0 ? o.storageTotalMb : undefined;
  const usedPct = total ? Math.max(0, Math.min(100, Math.round((total - free) / total * 100))) : undefined;
  return { dataOk: o.rechargeActive, freeMb: free, totalMb: total, usedPct, lowStorage: free < 200 };
}

export function playStoreGateHtml(o: PlayStoreViewOpts): string {
  const g = playStoreGateState(o);
  const storageLine = g.totalMb
    ? `${formatSize(g.freeMb)} free of ${formatSize(g.totalMb)} · ${g.usedPct}% used`
    : `${formatSize(g.freeMb)} storage free`;
  return `<div class="ps-gates" aria-label="Download requirements">
    <div class="ps-gate ${g.dataOk ? 'is-ok' : 'is-blocked'}" data-gate="data">
      <span class="ps-gate-icon" aria-hidden="true">${g.dataOk ? '✓' : '!'}</span>
      <span class="ps-gate-text"><strong>${g.dataOk ? 'Mobile data active' : 'No mobile data'}</strong>
      <small>${g.dataOk ? 'Recharge active — downloads enabled.' : 'Active recharge ke bina koi app download nahi hoga.'}</small></span>
      ${g.dataOk ? '' : '<button type="button" class="ps-btn" data-action="recharge-buy">Recharge ₹149</button>'}
    </div>
    <div class="ps-gate ${g.lowStorage ? 'is-blocked' : 'is-ok'}" data-gate="storage">
      <span class="ps-gate-icon" aria-hidden="true">${g.lowStorage ? '!' : '✓'}</span>
      <span class="ps-gate-text"><strong>${g.lowStorage ? 'Storage almost full' : 'Storage'}</strong>
      <small>${storageLine}${g.lowStorage ? ' · uninstall an app to make space.' : ''}</small>
      ${g.usedPct !== undefined ? `<span class="ps-storage-meter" role="meter" aria-label="Phone storage used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g.usedPct}"><i style="width:${g.usedPct}%"></i></span>` : ''}</span>
    </div>
  </div>`;
}

function appRow(app: PlayStoreAppInfo, st: PlayStoreAppState, o: PlayStoreViewOpts): string {
  return `<div class="ps-row">
    <button type="button" class="ps-row-main" data-action="store-open" data-app="${app.id}" aria-label="${esc(app.name)} details">
      ${appIconHtml(app)}
      <span class="ps-row-text"><strong>${esc(app.name)}</strong>
      <small>${esc(app.developer)}</small>
      <small class="ps-meta">${st.rating.toFixed(1)} ${starsHtml(st.rating, 'ps-stars-sm')} · ${formatReviewCount(st.ratingCount)} reviews · ${formatDownloads(st.downloads)} · ${formatSize(app.sizeMb)}</small></span>
    </button>
    ${installButton(app, o)}
  </div>`;
}

function detailPage(app: PlayStoreAppInfo, st: PlayStoreAppState, o: PlayStoreViewOpts): string {
  const breakdown = ratingBreakdown(st);
  const reviews = [...st.reviews].sort((a, b) => b.at - a.at);
  const topHelpfulId = [...st.reviews].sort((a, b) => b.helpful - a.helpful)[0]?.id;
  const happyPct = (breakdown[0] || 0) + (breakdown[1] || 0);
  return `<div class="ps-detail">
    <button type="button" class="ps-back" data-action="store-back">← All apps</button>
    <div class="ps-detail-head">
      ${appIconHtml(app, 'ps-icon-lg')}
      <div><h2>${esc(app.name)}</h2><p class="ps-dev">${esc(app.developer)}</p>
      <p class="ps-tagline">${esc(app.tagline)}</p></div>
    </div>
    <div class="ps-stats">
      <span><strong>${st.rating.toFixed(1)}</strong>${starsHtml(st.rating, 'ps-stars-sm')}<small>${formatReviewCount(st.ratingCount)} reviews</small></span>
      <span><strong>${formatDownloads(st.downloads)}</strong><small>Downloads</small></span>
      <span><strong>${formatSize(app.sizeMb)}</strong><small>Size</small></span>
      <span><strong>${esc(app.age)}</strong><small>Age</small></span>
    </div>
    <div class="ps-detail-actions">
      ${installButton(app, o, true)}
      ${o.installed.has(app.id) ? `<button type="button" class="ps-btn ps-btn-big ps-uninstall" data-action="store-uninstall" data-app="${app.id}">Uninstall</button>` : ''}
    </div>
    ${!o.installed.has(app.id) ? playStoreGateHtml(o) : ''}
    ${!o.installed.has(app.id) && app.sizeMb > o.storageFreeMb ? `<p class="ps-warn" role="status">Not enough storage — this app needs ${formatSize(app.sizeMb)}, only ${formatSize(Math.max(0, Math.floor(o.storageFreeMb)))} free. Uninstall an app to make space.</p>` : ''}
    ${!o.installed.has(app.id) && !o.rechargeActive && appNeedsRecharge(app.id) ? `<p class="ps-warn" role="status">Mobile recharge needed to download this app. Active recharge ke bina koi app download nahi hoga.</p>` : ''}
    <div class="ps-shots" data-hscroll="ps-shots" aria-label="App previews">${app.screenshots.map((caption, i) => `
      <figure class="ps-shot" style="--ps-c1:${app.color};--ps-c2:${app.color2}">
        <span class="ps-shot-bar"></span><span class="ps-shot-line w80"></span><span class="ps-shot-line w55"></span>
        <span class="ps-shot-card">${appIconHtml(app, 'ps-icon-shot')}</span>
        <span class="ps-shot-line w70"></span><span class="ps-shot-line w40"></span>
        <figcaption>${esc(caption)}</figcaption>
      </figure>`).join('')}
    </div>
    <section class="ps-section"><h3>About this app</h3><p>${esc(app.about)}</p>
      <div class="ps-chips">${app.features.map(f => `<span>${esc(f)}</span>`).join('')}</div></section>
    <section class="ps-section"><h3>What's new</h3><p>${esc(app.whatsNew)}</p></section>
    <section class="ps-section"><h3>Ratings and reviews</h3>
      <div class="ps-breakdown">
        <div class="ps-breakdown-score"><strong>${st.rating.toFixed(1)}</strong>${starsHtml(st.rating)}<small>${formatReviewCount(st.ratingCount)} reviews</small></div>
        <div class="ps-bars">${breakdown.map((pct, i) => `<div class="ps-bar-row"><span>${5 - i}</span><span class="ps-bar"><i style="width:${pct}%"></i></span><small>${pct}%</small></div>`).join('')}</div>
      </div>
      <p class="ps-review-summary">${happyPct}% of ratings are 4–5 stars · newest reviews first · refresh every 3–4 days</p>
      <div class="ps-reviews">${reviews.map(r => `
        <article class="ps-review" data-review-id="${esc(r.id)}">
          <span class="ps-avatar" style="--ps-c1:${app.color}" aria-hidden="true">${esc(r.author.trim()[0]?.toUpperCase() || '?')}</span>
          <div class="ps-review-main">
            <div class="ps-review-head"><strong>${esc(r.author)}${r.id === topHelpfulId && r.helpful > 0 ? ' <em class="ps-helpful-badge">Most helpful</em>' : ''}</strong><time>${reviewStamp(r.at)}</time></div>
            ${starsHtml(r.stars, 'ps-stars-sm')}
            <p>${esc(r.text)}</p>
            <small>${r.helpful} people found this helpful</small>
          </div>
        </article>`).join('')}
      </div>
    </section>
  </div>`;
}

export function playStoreCatalogueHtml(o: PlayStoreViewOpts): string {
  const store = ensurePlayStore(o.state as any);
  const detail = PLAY_STORE_APPS.find(a => a.id === o.detailId);
  if (detail) return detailPage(detail, store.apps[detail.id], o);

  const query = o.query.trim().toLowerCase();
  // Ranked keyword/synonym search: "dating", "tinder", "love" -> DilSe first.
  const visible = searchPlayStoreApps(o.query, o.category, o.installed);
  const featured = [...PLAY_STORE_APPS].sort((a, b) => store.apps[b.id].downloads - store.apps[a.id].downloads).slice(0, 5);

  return `<div class="ps-store">
    <form data-form="play-store-search" class="ps-search" role="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" name="q" value="${esc(o.query)}" placeholder="Search apps" aria-label="Search apps" autocomplete="off">
    </form>
    <div class="ps-categories" data-hscroll="ps-categories" role="tablist" aria-label="App categories">
      ${PLAY_STORE_CATEGORIES.map(c => `<button type="button" role="tab" aria-selected="${o.category === c}" class="ps-chip${o.category === c ? ' active' : ''}" data-action="store-category" data-category="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    ${playStoreGateHtml(o)}
    ${!query && o.category === 'All' ? `<section class="ps-section"><div class="ps-list-head"><h3>Top charts</h3><span>by downloads</span></div>
      <div class="ps-featured" data-hscroll="ps-featured">${featured.map((app, i) => `
        <button type="button" class="ps-featured-card" data-action="store-open" data-app="${app.id}" data-chart-rank="${i + 1}" aria-label="#${i + 1} ${esc(app.name)} details">
          <span class="ps-rank">#${i + 1}</span>
          ${appIconHtml(app, 'ps-icon-md')}<strong>${esc(app.name)}</strong>
          <small>${store.apps[app.id].rating.toFixed(1)} ★ · ${formatDownloads(store.apps[app.id].downloads)}</small>
          <span class="ps-chart-bar" aria-hidden="true"><i style="width:${Math.max(8, Math.round(store.apps[app.id].downloads / Math.max(1, store.apps[featured[0].id].downloads) * 100))}%"></i></span>
        </button>`).join('')}</div></section>` : ''}
    <section class="ps-section">
      <div class="ps-list-head"><h3>${o.category === 'All' ? 'All apps' : esc(o.category)}</h3><span>${o.installed.size} installed</span></div>
      ${visible.length ? visible.map(app => appRow(app, store.apps[app.id], o)).join('')
        : `<p class="ps-empty">No apps found${query ? ` for “${esc(o.query)}”` : ''}. Try another search.</p>`}
    </section>
    <p class="ps-footnote">Reviews refresh every 3–4 days · ${formatSize(Math.max(0, Math.floor(o.storageFreeMb)))} storage free</p>
  </div>`;
}
