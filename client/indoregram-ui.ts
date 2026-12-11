/**
 * IndoreGram phone app UI — flagship Instagram-style dark mode
 * (stories / feed / explore / AI camera / profile / DMs / comments).
 * Plain HTML template strings; the parent (client/ui.ts) delegates clicks
 * for data-action="gram-*" to handleGramAction and submits for
 * data-form="gram-*" to handleGramSubmit, imports indoregram.css, and
 * calls hydrateGramPhotos(root, state) after render. This module never
 * imports CSS itself.
 */
import type { Actor, GramFilter, GramPhoto, GramPost, GramStory, WorldState } from '../shared/types';
import { GRAM_FILTERS, gramHandle, gramLocation, gramProfileFor, gramFollowerCount, gramFollowingCount, gramIsFollowing } from '../shared/indoregram';
import { instagramHandleFor, npcLikes } from '../shared/npc-persona';
import { captureLiveViewfinderPhoto, renderGramPhotoDataUrl } from './indoregram-photo';

type GramTab = 'feed' | 'explore' | 'camera' | 'profile';
type GramView = 'tab' | 'notifications' | 'dm_inbox' | 'dm_thread' | 'post';

interface GramCtx {
  state: WorldState;
  player: Actor;
  send: (cmd: any) => void;
  toast: (t: string) => void;
  rerender: () => void;
  waypoint: (buildingId: string, x: number, y: number, label: string) => void;
}

/** Ephemeral UI state; only `saved` is persisted (localStorage, per player). */
export const gramUiState: {
  tab: GramTab;
  exploreChip: string;
  storyId: string;
  openComments: Set<string>;
  filter: GramFilter;
  captionDraft: string;
  saved: Set<string>;
  postTarget: 'feed' | 'story';
  burstId: string;
  draftSeed: string;
  lastPhotoClick: { id: string; at: number };
  savedFor: string;
  profileActorId: string;
  searchQuery: string;
  view: GramView;
  dmPartnerId: string;
  dmDrafts: Record<string, string>;
  selectedPostId: string;
  storyReplyDraft: string;
  /** Per-post comment drafts, so the 900ms rerender never eats typing. */
  commentDrafts: Record<string, string>;
  dmSearchQuery: string;
} = {
  tab: 'feed',
  exploreChip: 'all',
  storyId: '',
  openComments: new Set<string>(),
  filter: 'normal',
  captionDraft: '',
  saved: new Set<string>(),
  postTarget: 'feed',
  burstId: '',
  draftSeed: '',
  lastPhotoClick: { id: '', at: 0 },
  savedFor: '',
  profileActorId: '',
  searchQuery: '',
  view: 'tab',
  dmPartnerId: '',
  dmDrafts: {},
  selectedPostId: '',
  storyReplyDraft: '',
  commentDrafts: {},
  dmSearchQuery: '',
};

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Escape first, then highlight #hashtags (safe: # and word chars survive esc). */
const richText = (value: unknown) =>
  esc(value).replace(/#([\p{L}\p{N}_]+)/gu, '<span class="gram-tag">#$1</span>');

const FILTER_LABELS: Record<GramFilter, string> = {
  normal: 'Normal', warm: 'Warm', sarafa_neon: 'Sarafa Neon', retro: 'Retro', noir: 'Noir',
};
const CHIPS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'trending', label: 'Trending' },
  { id: 'food', label: 'Food & Sarafa' },
  { id: 'crime', label: 'Crime & Gangs' },
  { id: 'rajwada', label: 'Rajwada' },
];

/* ---------- inline SVG icons (no emoji as UI icons) ---------- */
const svg = (paths: string, filled = false) =>
  `<svg class="gram-icon" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICON = {
  heart: (filled = false) => svg('<path d="M12 20.7C6.4 17 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.4.9 4.4 2.4C13 5.9 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7.1-9 10.8Z"/>', filled),
  comment: () => svg('<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z"/>'),
  bookmark: (filled = false) => svg('<path d="M6 3.5h12V21l-6-4.2L6 21Z"/>', filled),
  pin: () => svg('<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11Z"/><circle cx="12" cy="10" r="2.6"/>'),
  home: () => svg('<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v10h12V10"/>'),
  compass: () => svg('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5Z"/>'),
  plus: () => svg('<path d="M12 5v14M5 12h14"/>'),
  user: () => svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5"/>'),
  close: () => svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  chevron: () => svg('<path d="m9 5 7 7-7 7"/>'),
  camera: () => svg('<path d="M4 8h3l2-2.5h6L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3.4"/>'),
  dm: () => svg('<path d="M21 3 10.5 13.5"/><path d="M21 3l-6.8 18-3.7-7.5L3 9.8Z"/>'),
  back: () => svg('<path d="m14.5 5-7 7 7 7"/>'),
  search: () => svg('<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.6-4.6"/>'),
  grid: () => svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>'),
  sparkle: () => svg('<path d="M12 3.5 13.8 9 19.5 12 13.8 15 12 20.5 10.2 15 4.5 12 10.2 9Z"/><path d="M18.5 3v3M17 4.5h3"/>'),
  verified: () => svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>', true),
};

/* ---------- saved posts (localStorage, lazily loaded per player) ---------- */
function loadSaved(playerId: string): void {
  if (!playerId || gramUiState.savedFor === playerId) return;
  gramUiState.savedFor = playerId;
  gramUiState.saved = new Set<string>();
  try {
    const raw = localStorage.getItem(`indoregram-saved:${playerId}`);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) gramUiState.saved = new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch { /* private mode / corrupt value: keep empty set */ }
}
function persistSaved(playerId: string): void {
  loadSaved(playerId);
  try { localStorage.setItem(`indoregram-saved:${playerId}`, JSON.stringify([...gramUiState.saved])); }
  catch { /* storage unavailable: saved stays in-memory */ }
}

/* ---------- small helpers ---------- */
const photoJson = (photo: GramPhoto, id = '') =>
  esc(encodeURIComponent(JSON.stringify({ ...photo, seed: photo.seed || id })));
/** Stable while composing (no viewfinder flicker); fresh after each post. */
function ensureDraftSeed(): string {
  if (!gramUiState.draftSeed) {
    gramUiState.draftSeed = `draft-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
  }
  return gramUiState.draftSeed;
}
const photoImg = (photo: GramPhoto, id: string, cls: string, alt: string) =>
  `<img class="${cls}" ${photo.imageId ? `src="/gram-photos/${esc(photo.imageId)}" data-gram-real="1" ` : ''}data-gram-photo-json="${photoJson(photo, id)}" data-gram-photo="${esc(id)}" alt="${esc(alt)}" loading="lazy">`;

const avatar = (authorId: string, name: string, cls = '') =>
  `<span class="gram-avatar ${cls}"><span class="gram-avatar-initial" aria-hidden="true">${esc((name || '?').trim().charAt(0).toUpperCase() || '?')}</span><img data-actor-portrait="${esc(authorId)}" alt="" hidden></span>`;

function clockTime(at: number): string { const mins=((Math.floor(at)%1440)+1440)%1440; return `${String(Math.floor(mins/60)).padStart(2,'0')}:${String(mins%60).padStart(2,'0')}`; }
function relTime(state: WorldState, at: number): string {
  const diff = Math.max(0, Math.floor(state.minutes - at));
  if (diff < 1) return 'just now';
  if (diff < 60) return `${diff}m ago`;
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`;
  const day = Math.floor(at / 1440) + 1;
  const mins = ((Math.floor(at) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `Day ${day} · ${hh}:${mm}`;
}

const actorName = (state: WorldState, id: string) =>
  state.npcs[id]?.name || state.players[id]?.name || '';

const liveStories = (state: WorldState): GramStory[] =>
  (state.indoreGram?.stories ?? []).filter(s => state.minutes < s.expiresAt);

/**
 * Instagram tray order: your story first, then unseen rings, then seen
 * (grey) rings — newest first inside each group. One ring per author:
 * an author's first unseen story wins, else their newest story.
 */
function orderedStories(state: WorldState, player: Actor): GramStory[] {
  const byAuthor = new Map<string, GramStory>();
  for (const story of [...liveStories(state)].sort((a, b) => b.at - a.at)) {
    const kept = byAuthor.get(story.authorId);
    if (!kept || (kept.viewedBy.includes(player.id) && !story.viewedBy.includes(player.id))) {
      byAuthor.set(story.authorId, story);
    }
  }
  const rank = (story: GramStory) =>
    story.authorId === player.id ? 0 : story.viewedBy.includes(player.id) ? 2 : 1;
  return [...byAuthor.values()].sort((a, b) => rank(a) - rank(b) || b.at - a.at);
}
const hasUnseenStory = (state: WorldState, player: Actor, authorId: string) =>
  liveStories(state).some(s => s.authorId === authorId && !s.viewedBy.includes(player.id));

const waypointAttrs = (post: GramPost) =>
  `data-action="gram-waypoint" data-building="${esc(post.buildingId || post.photo?.buildingId || '')}" data-x="${esc(post.photo?.x ?? 0)}" data-y="${esc(post.photo?.y ?? 0)}" data-label="${esc(post.location)}"`;

/** Preserve the camera caption draft across rerenders (tab/filter/target). */
function captureDraftFromDom(): void {
  try {
    const field = document.querySelector<HTMLTextAreaElement>('.app-indoregram textarea[name="caption"]');
    if (field) gramUiState.captionDraft = field.value.slice(0, 220);
  } catch { /* no DOM (tests) */ }
}

/* ---------- header + stories ---------- */
function unreadDmCount(state: WorldState, player: Actor): number {
  return (state.indoreGram?.dms ?? []).filter(m => m.toId === player.id && !m.seen).length;
}
function unreadActivityCount(state: WorldState, player: Actor): number {
  return (state.indoreGram?.activityLog ?? []).filter(e => e.targetId === player.id && !e.seen).length;
}
const badge = (n: number) => n ? `<span class="gram-badge">${n > 99 ? '99+' : n}</span>` : '';
function headerHtml(state: WorldState, player: Actor): string {
  const inSub = gramUiState.view !== 'tab' || (gramUiState.tab === 'profile' && gramUiState.profileActorId && gramUiState.profileActorId !== player.id);
  const title = gramUiState.view === 'notifications' ? 'Notifications'
    : gramUiState.view === 'dm_inbox' ? 'Messages'
    : gramUiState.view === 'dm_thread' ? 'Direct'
    : gramUiState.view === 'post' ? 'Post' : 'IndoreGram';
  return `<header class="gram-header">
    ${inSub ? `<button type="button" class="gram-icon-btn" data-action="gram-back" aria-label="Back">${ICON.back()}</button>` : ''}
    <h2 class="gram-logo ${title !== 'IndoreGram' ? 'gram-logo-sm' : ''}">${esc(title)}${title === 'IndoreGram' ? '<span class="gram-logo-dot" aria-hidden="true"></span>' : ''}</h2>
    <div class="gram-header-actions">
      <button type="button" class="gram-icon-btn" data-action="gram-notifications" aria-label="Notifications">${ICON.heart(gramUiState.view === 'notifications')}${badge(unreadActivityCount(state, player))}</button>
      <button type="button" class="gram-icon-btn" data-action="gram-dm-inbox" aria-label="Direct messages">${ICON.dm()}${badge(unreadDmCount(state, player))}</button>
      <button type="button" class="gram-icon-btn" data-action="gram-tab" data-tab="camera" aria-label="New post">${ICON.plus()}</button>
    </div>
  </header>`;
}

function storiesHtml(state: WorldState, player: Actor): string {
  const stories = orderedStories(state, player);
  const own = stories.find(s => s.authorId === player.id);
  const others = stories.filter(s => s.authorId !== player.id);
  const tile = (story: GramStory) => {
    const seen = story.viewedBy.includes(player.id);
    return `<button type="button" class="gram-story ${seen ? 'gram-story-seen' : 'gram-story-unseen'}" data-action="gram-story" data-id="${esc(story.id)}" aria-label="Story by ${esc(story.authorName)}${seen ? ' (seen)' : ''}">
      <span class="gram-ring ${seen ? 'gram-ring-seen' : ''}">${avatar(story.authorId, story.authorName)}</span>
      <span class="gram-story-handle">${esc(story.handle)}</span>
    </button>`;
  };
  const playerTile = own ? tile(own) : `<button type="button" class="gram-story" data-action="gram-tab" data-tab="camera" data-post-target="story" aria-label="Add your story">
      <span class="gram-ring gram-ring-own">${avatar(player.id, player.name)}<span class="gram-story-plus">${ICON.plus()}</span></span>
      <span class="gram-story-handle">Your story</span>
    </button>`;
  return `<div class="gram-stories" data-hscroll="gram-stories" aria-label="Stories">${playerTile}${others.map(tile).join('')}</div>`;
}

function storyViewerHtml(state: WorldState, player: Actor): string {
  const ordered = orderedStories(state, player);
  // A story opened before its author posted a newer one is not in the
  // deduped tray list; keep showing it instead of vanishing mid-view.
  const opened = liveStories(state).find(s => s.id === gramUiState.storyId);
  if (!opened) return '';
  const stories = ordered.some(s => s.id === opened.id)
    ? ordered
    : [opened, ...ordered.filter(s => s.authorId !== opened.authorId)];
  const story = opened;
  const index = stories.indexOf(story);
  const hasNext = index >= 0 && index < stories.length - 1;
  return `<div class="gram-story-viewer" role="dialog" aria-label="Story by ${esc(story.authorName)}">
    <div class="gram-story-progress"><span key="${esc(story.id)}"></span></div>
    <div class="gram-story-head">
      <button type="button" class="gram-story-author" data-action="gram-profile" data-id="${esc(story.authorId)}">${avatar(story.authorId, story.authorName, 'gram-avatar-sm')}
      <span class="gram-story-meta"><strong>@${esc(story.handle)}</strong><small>${esc(story.location)} · ${esc(relTime(state, story.at))}</small></span></button>
      <button type="button" class="gram-icon-btn gram-icon-btn-light" data-action="gram-story-close" aria-label="Close story">${ICON.close()}</button>
    </div>
    ${photoImg(story.photo, story.id, 'gram-story-photo', `Story photo by ${story.authorName}`)}
    ${story.caption ? `<p class="gram-story-caption">${richText(story.caption)}</p>` : ''}
    ${hasNext ? `<button type="button" class="gram-story-next" data-action="gram-story-next" aria-label="Next story">${ICON.chevron()}</button>` : ''}
    <span class="gram-story-count">${index + 1} / ${stories.length}</span>
    ${story.authorId !== player.id ? `<form class="gram-story-reply" data-form="gram-story-reply" data-recipient="${esc(story.authorId)}" data-story-text="${esc(story.caption || story.location)}">
      <input name="text" value="${esc(gramUiState.storyReplyDraft)}" data-input="gram-story-reply-draft" maxlength="500" placeholder="Reply to @${esc(story.handle)}…" aria-label="Reply to story" autocomplete="off">
      <button type="submit" aria-label="Send reply">${ICON.dm()}</button>
    </form>` : ''}
    <span hidden data-gram-viewer-for="${esc(player.id)}"></span>
  </div>`;
}

/* ---------- feed ---------- */
function likedByHtml(state: WorldState, player: Actor, post: GramPost): string {
  if (!post.likes.length) return '<p class="gram-liked-by gram-muted">Be the first to like this</p>';
  const firstId = post.likes.find(id => id !== player.id) ?? post.likes[0];
  const firstName = firstId === player.id ? 'you' : (actorName(state, firstId) || 'a neighbour');
  const others = post.likes.length - 1;
  const text = others > 0
    ? `Liked by <strong>${esc(firstName)}</strong> and <strong>${others} ${others === 1 ? 'other' : 'others'}</strong>`
    : `Liked by <strong>${esc(firstName)}</strong>`;
  return `<p class="gram-liked-by">${text}</p>`;
}

function commentsHtml(state: WorldState, post: GramPost): string {
  const open = gramUiState.openComments.has(post.id);
  const shown = open ? post.comments : post.comments.slice(-2);
  const list = shown.map(c => `<div class="gram-comment">${avatar(c.authorId, c.authorName, 'gram-avatar-xs')}<p class="gram-comment-text"><button type="button" class="gram-comment-author" data-action="gram-profile" data-id="${esc(c.authorId)}"><strong>${esc(c.authorName)}</strong></button> ${richText(c.text)} <span class="gram-muted gram-comment-time">${esc(relTime(state, c.at))}</span></p></div>`).join('');
  const toggle = post.comments.length > 2
    ? `<button type="button" class="gram-view-comments" data-action="gram-comments" data-id="${esc(post.id)}">${open ? 'Hide comments' : `View all ${post.comments.length} comments`}</button>`
    : '';
  return `${toggle}${list}`;
}

function postCardHtml(state: WorldState, player: Actor, post: GramPost): string {
  const liked = post.likes.includes(player.id);
  const saved = gramUiState.saved.has(post.id);
  const burst = gramUiState.burstId === post.id;
  return `<article class="gram-card" data-gram-card="${esc(post.id)}">
    <div class="gram-card-head">
      <button type="button" class="gram-avatar-btn ${hasUnseenStory(state, player, post.authorId) ? 'gram-avatar-story' : ''}" data-action="gram-profile" data-id="${esc(post.authorId)}" aria-label="Open @${esc(post.handle)} profile">${avatar(post.authorId, post.authorName)}</button>
      <span class="gram-card-who">
        <span class="gram-card-name-row">
          <button type="button" class="gram-card-name gram-author-btn" data-action="gram-profile" data-id="${esc(post.authorId)}"><strong>@${esc(post.handle)}</strong>${post.roleTag ? `<span class="gram-role">${esc(post.roleTag)}</span>` : ''}</button>
          <span class="gram-muted gram-card-time">· ${esc(relTime(state, post.at))}</span>
        </span>
        <button type="button" class="gram-location" ${waypointAttrs(post)}>${ICON.pin()}<span>${esc(post.location)}</span></button>
      </span>
    </div>
    <div class="gram-photo-wrap" data-action="gram-photo" data-id="${esc(post.id)}" role="button" aria-label="Photo by ${esc(post.authorName)}. Double-tap to like">
      ${photoImg(post.photo, post.id, 'gram-photo', `Photo by ${post.authorName} at ${post.location}`)}
      ${burst ? `<span class="gram-burst">${ICON.heart(true)}</span>` : ''}
    </div>
    <div class="gram-actions">
      <button type="button" class="gram-icon-btn ${liked ? 'gram-liked' : ''}" data-action="gram-like" data-id="${esc(post.id)}" aria-label="${liked ? 'Unlike' : 'Like'} post" aria-pressed="${liked}">${ICON.heart(liked)}</button>
      <button type="button" class="gram-icon-btn gram-icon-btn-count" data-action="gram-comments" data-id="${esc(post.id)}" aria-label="Comments (${post.comments.length})">${ICON.comment()}${post.comments.length ? `<span class="gram-action-count">${post.comments.length}</span>` : ''}</button>
      ${post.authorId !== player.id ? `<button type="button" class="gram-icon-btn" data-action="gram-share-post" data-id="${esc(post.id)}" data-author="${esc(post.authorId)}" aria-label="Share post in DM">${ICON.dm()}</button>` : ''}
      <button type="button" class="gram-icon-btn" ${waypointAttrs(post)} aria-label="Show ${esc(post.location)} on map">${ICON.pin()}</button>
      <span class="gram-actions-spacer"></span>
      <button type="button" class="gram-icon-btn ${saved ? 'gram-saved' : ''}" data-action="gram-save" data-id="${esc(post.id)}" aria-label="${saved ? 'Remove from saved' : 'Save post'}" aria-pressed="${saved}">${ICON.bookmark(saved)}</button>
    </div>
    <div class="gram-card-body">
      ${likedByHtml(state, player, post)}
      <p class="gram-caption"><strong>@${esc(post.handle)}</strong> ${richText(post.caption)}</p>
      ${commentsHtml(state, post)}
      <form class="gram-comment-form" data-form="gram-comment" data-post-id="${esc(post.id)}" data-recipient="${esc(post.id)}">
        ${avatar(player.id, player.name, 'gram-avatar-xs')}
        <input name="text" value="${esc(gramUiState.commentDrafts[post.id] || '')}" data-input="gram-comment-draft" maxlength="140" placeholder="Add a comment…" aria-label="Add a comment" autocomplete="off">
        <button type="submit" class="gram-post-btn">Post</button>
      </form>
    </div>
  </article>`;
}

function feedHtml(state: WorldState, player: Actor): string {
  const posts = [...(state.indoreGram?.posts ?? [])].sort((a, b) => b.at - a.at).slice(0, 25);
  if (!posts.length) {
    return `<div class="gram-empty">${ICON.camera()}<h3>No posts yet</h3><p>Indore is quiet for now. Be the first to share a moment from the mohalla.</p>
      <button type="button" class="gram-primary-btn" data-action="gram-tab" data-tab="camera">Share a photo</button></div>`;
  }
  return posts.map(post => postCardHtml(state, player, post)).join('');
}

/* ---------- explore ---------- */
function explorePosts(state: WorldState): GramPost[] {
  const posts = [...(state.indoreGram?.posts ?? [])];
  switch (gramUiState.exploreChip) {
    case 'trending':
      return posts.sort((a, b) => (b.likes.length + b.comments.length) - (a.likes.length + a.comments.length) || b.at - a.at);
    case 'food':
      return posts.filter(p => p.category === 'food').sort((a, b) => b.at - a.at);
    case 'crime':
      return posts.filter(p => p.category === 'crime').sort((a, b) => b.at - a.at);
    case 'rajwada':
      return posts.filter(p => p.buildingId === 'rajwada' || p.photo?.buildingId === 'rajwada' || /rajwada/i.test(p.location))
        .sort((a, b) => b.at - a.at);
    default:
      return posts.sort((a, b) => b.at - a.at);
  }
}

const thumbHtml = (post: GramPost, cls = '') =>
  `<button type="button" class="gram-thumb ${cls}" data-action="gram-open" data-id="${esc(post.id)}" aria-label="Open post by ${esc(post.authorName)} at ${esc(post.location)}">
    ${photoImg(post.photo, post.id, 'gram-thumb-img', '')}
    <span class="gram-thumb-meta">${ICON.heart(true)} ${post.likes.length}${post.comments.length ? ` · ${ICON.comment()} ${post.comments.length}` : ''}</span>
  </button>`;

function followBtn(state: WorldState, player: Actor, targetId: string, cls = ''): string {
  if (targetId === player.id) return '';
  const following = gramIsFollowing(state, player.id, targetId);
  return `<button type="button" class="gram-follow-btn ${following ? 'gram-following' : ''} ${cls}" data-action="gram-follow" data-id="${esc(targetId)}" aria-pressed="${following}">${following ? 'Following ✓' : 'Follow'}</button>`;
}
/** "Suggested for you" rail: adults you don't follow yet, most-followed first. */
function suggestedHtml(state: WorldState, player: Actor): string {
  const people = [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(a => a.id !== player.id && (a.age === undefined || a.age >= 18) && !gramIsFollowing(state, player.id, a.id))
    .sort((a, b) => gramFollowerCount(state, b) - gramFollowerCount(state, a))
    .slice(0, 8);
  if (!people.length) return '';
  return `<div class="gram-suggested"><h3 class="gram-section-title gram-suggested-title">Suggested for you</h3>
    <div class="gram-suggested-rail" data-hscroll="gram-suggested">${people.map(a => `<div class="gram-suggested-card">
      <button type="button" class="gram-suggested-main" data-action="gram-profile" data-id="${esc(a.id)}">
        <span class="gram-ring gram-ring-md ${hasUnseenStory(state, player, a.id) ? '' : 'gram-ring-seen'}">${avatar(a.id, a.name)}</span>
        <strong>@${esc(instagramHandleFor(a))}</strong>
        <small>${esc(a.job || 'Indori')} · ${gramFollowerCount(state, a)} followers</small>
      </button>${followBtn(state, player, a.id, 'gram-follow-sm')}
    </div>`).join('')}</div></div>`;
}
function exploreHtml(state: WorldState, player: Actor): string {
  const query = gramUiState.searchQuery.trim().toLowerCase().replace(/^@/, '');
  const people = query ? [...Object.values(state.npcs), ...Object.values(state.players)]
    .filter(a => a.id !== player.id && `${a.name} ${instagramHandleFor(a)} ${a.job} ${gramLocation(a).location}`.toLowerCase().includes(query))
    .sort((a, b) => gramFollowerCount(state, b) - gramFollowerCount(state, a)).slice(0, 15) : [];
  const peopleHtml = query ? `<div class="gram-people">${people.length ? people.map(a => `
    <div class="gram-person-row">
      <button type="button" class="gram-person-main" data-action="gram-profile" data-id="${esc(a.id)}">
        ${avatar(a.id, a.name)}<span><strong>@${esc(instagramHandleFor(a))}${gramProfileFor(state, a).verified ? ` <span class="gram-verified">${ICON.verified()}</span>` : ''}</strong><small>${esc(a.name)} · ${esc(a.job || 'Indori')} · ${esc(gramLocation(a).location)} · ${gramFollowerCount(state, a)} followers</small></span>
      </button>${followBtn(state, player, a.id)}
    </div>`).join('') : '<p class="gram-muted gram-people-empty">Is handle/naam se koi nahi mila.</p>'}</div>` : '';
  const chips = CHIPS.map(chip =>
    `<button type="button" class="gram-chip ${gramUiState.exploreChip === chip.id ? 'gram-chip-active' : ''}" data-action="gram-chip" data-chip="${esc(chip.id)}" aria-pressed="${gramUiState.exploreChip === chip.id}">${esc(chip.label)}</button>`).join('');
  const posts = explorePosts(state);
  // Explore mosaic: every 10th tile runs large (2x2), like Instagram Explore.
  const grid = posts.length
    ? `<div class="gram-grid gram-grid-explore">${posts.map((post, i) => thumbHtml(post, i % 10 === 4 ? 'gram-thumb-large' : '')).join('')}</div>`
    : `<div class="gram-empty"><h3>Nothing here yet</h3><p>No posts in this corner of Indore right now. Try another chip, or post the first one.</p></div>`;
  const suggested = query ? '' : suggestedHtml(state, player);
  return `<form class="gram-search-form" data-form="gram-search"><span class="gram-search-icon">${ICON.search()}</span><input name="query" value="${esc(gramUiState.searchQuery)}" data-input="gram-search" placeholder="Search people, @handles, jobs, Rajwada, Sarafa…" autocomplete="off" aria-label="Search IndoreGram people">${gramUiState.searchQuery ? `<button type="button" class="gram-search-clear" data-action="gram-search-clear" aria-label="Clear search">${ICON.close()}</button>` : ''}</form>${peopleHtml}<div class="gram-chips" data-hscroll="gram-chips">${chips}</div>${suggested}${grid}`;
}

/* ---------- camera ---------- */
let viewfinderCache: { key: string; url: string } = { key: '', url: '' };
function viewfinderUrl(state: WorldState, player: Actor): string {
  const key = [player.id, player.zone, Math.round(player.x), Math.round(player.y),
    gramUiState.filter, ensureDraftSeed(), Math.floor(state.minutes / 2)].join('|');
  if (viewfinderCache.key === key && viewfinderCache.url) return viewfinderCache.url;
  try {
    const url = renderGramPhotoDataUrl(captureLiveViewfinderPhoto(state, player, gramUiState.filter, ensureDraftSeed()), state);
    viewfinderCache = { key, url };
    return url;
  } catch {
    return '';
  }
}

function cameraHtml(state: WorldState, player: Actor): string {
  const url = viewfinderUrl(state, player);
  const target = gramUiState.postTarget;
  const filters = GRAM_FILTERS.map(filter =>
    `<button type="button" class="gram-filter-chip ${gramUiState.filter === filter ? 'gram-filter-active' : ''}" data-action="gram-filter" data-filter="${esc(filter)}" aria-pressed="${gramUiState.filter === filter}"><span class="gram-filter-swatch gram-filter-${esc(filter)}" aria-hidden="true"></span>${esc(FILTER_LABELS[filter])}</button>`).join('');
  return `<div class="gram-camera">
    <div class="gram-viewfinder">
      ${url ? `<img class="gram-viewfinder-img" src="${esc(url)}" alt="Live viewfinder preview">` : `<div class="gram-viewfinder-empty">${ICON.camera()}<span>Viewfinder warming up…</span></div>`}
      <span class="gram-viewfinder-ai">${ICON.sparkle()} AI scene photo</span>
      <span class="gram-viewfinder-loc">${ICON.pin()} ${esc(gramLocation(player).location)}</span>
      <span class="gram-viewfinder-filter">${esc(FILTER_LABELS[gramUiState.filter])}</span>
    </div>
    <p class="gram-note">AI paints a photo of your current surroundings — where you stand is what Indore sees.</p>
    <div class="gram-filter-rail" data-hscroll="gram-filters" aria-label="Photo filter">${filters}</div>
    <form class="gram-post-form" data-form="gram-post">
      <div class="gram-target-toggle" role="group" aria-label="Share to">
        <button type="button" class="gram-target ${target === 'feed' ? 'gram-target-active' : ''}" data-action="gram-post-target" data-target="feed" aria-pressed="${target === 'feed'}">Feed</button>
        <button type="button" class="gram-target ${target === 'story' ? 'gram-target-active' : ''}" data-action="gram-post-target" data-target="story" aria-pressed="${target === 'story'}">Story</button>
      </div>
      <textarea name="caption" data-input="gram-caption-draft" maxlength="220" rows="3" placeholder="${target === 'story' ? 'Add a line for your story…' : 'Write a caption… #IndoreGram'}" aria-label="Caption">${esc(gramUiState.captionDraft)}</textarea>
      <span class="gram-caption-count" aria-hidden="true">${gramUiState.captionDraft.length} / 220</span>
      <div class="gram-camera-actions">
        <button type="submit" class="gram-primary-btn gram-grow">${target === 'story' ? 'Share Story' : 'Post'}</button>
        <button type="button" class="gram-secondary-btn" data-action="gram-add-story">Add Story</button>
      </div>
    </form>
  </div>`;
}

/* ---------- profile ---------- */
function profileHtml(state: WorldState, player: Actor): string {
  const subject = (gramUiState.profileActorId && (state.npcs[gramUiState.profileActorId] || state.players[gramUiState.profileActorId])) || player;
  const isOwn = subject.id === player.id;
  const meta = gramProfileFor(state, subject);
  const posts = [...(state.indoreGram?.posts ?? [])].sort((a, b) => b.at - a.at);
  const own = posts.filter(p => p.authorId === subject.id);
  const savedPosts = posts.filter(p => gramUiState.saved.has(p.id));
  const story = liveStories(state).find(st => st.authorId === subject.id);
  const stat = (value: number, label: string) =>
    `<span class="gram-stat"><strong>${value}</strong><small>${esc(label)}</small></span>`;
  const avatarBlock = `<span class="gram-ring gram-ring-lg ${story ? '' : 'gram-ring-seen'}">${avatar(subject.id, subject.name, 'gram-avatar-lg')}</span>`;
  return `<div class="gram-profile">
    <div class="gram-profile-head">
      ${story ? `<button type="button" class="gram-profile-story-btn" data-action="gram-story" data-id="${esc(story.id)}" aria-label="View story">${avatarBlock}</button>` : avatarBlock}
      <div class="gram-profile-stats">${stat(own.length, 'Posts')}${stat(gramFollowerCount(state, subject), 'Followers')}${stat(gramFollowingCount(state, subject), 'Following')}</div>
    </div>
    <p class="gram-profile-handle">@${esc(meta.handle)}${meta.verified ? ` <span class="gram-verified">${ICON.verified()}</span>` : ''}</p>
    <p class="gram-profile-name"><strong>${esc(subject.name)}</strong>${subject.age ? `, ${subject.age}` : ''}</p>
    <p class="gram-muted gram-profile-job">${esc(subject.job || 'Indori')} · ${esc(gramLocation(subject).location)}</p>
    <p class="gram-profile-bio">${esc(state.dating?.profiles?.[subject.id]?.bio || meta.bio || `Pasand: ${npcLikes(subject).slice(0, 3).join(', ')}`)}</p>
    ${isOwn
      ? `<div class="gram-profile-actions"><button type="button" class="gram-secondary-btn gram-grow" data-action="gram-tab" data-tab="camera">Share a photo</button><button type="button" class="gram-secondary-btn gram-grow" data-action="gram-dm-inbox">Messages${unreadDmCount(state, player) ? ` (${unreadDmCount(state, player)})` : ''}</button></div>`
      : `<div class="gram-profile-actions">${followBtn(state, player, subject.id, 'gram-grow')}<button type="button" class="gram-secondary-btn gram-grow" data-action="gram-open-dm" data-id="${esc(subject.id)}">Message</button></div>`}
    <div class="gram-profile-tabs" aria-hidden="true"><span class="gram-profile-tab gram-profile-tab-active">${ICON.grid()}</span><span class="gram-profile-tab">${ICON.bookmark()}</span></div>
    <h3 class="gram-section-title">${isOwn ? 'Your posts' : 'Posts'}</h3>
    ${own.length ? `<div class="gram-grid">${own.map(post => thumbHtml(post)).join('')}</div>`
      : `<div class="gram-empty gram-empty-sm"><p>${isOwn ? 'No posts yet — your first Indore moment is waiting.' : 'Abhi koi post nahi hai.'}</p></div>`}
    ${isOwn ? '<h3 class="gram-section-title">Saved</h3>' : ''}
    ${isOwn ? (savedPosts.length ? `<div class="gram-grid">${savedPosts.map(post => thumbHtml(post)).join('')}</div>`
      : `<div class="gram-empty gram-empty-sm"><p>Nothing saved yet. Tap the bookmark on any post to keep it here.</p></div>`) : ''}
  </div>`;
}

/* ---------- notifications + DMs + post detail ---------- */
function notificationsHtml(state: WorldState, player: Actor): string {
  const events = [...(state.indoreGram?.activityLog ?? [])].filter(e => e.targetId === player.id).reverse();
  if (!events.length) return `<div class="gram-empty">${ICON.heart()}<h3>No notifications yet</h3><p>Likes, comments, follows aur story views yahan dikhenge.</p></div>`;
  const row = (e: typeof events[number]) => `
    <div class="gram-notif-row ${e.seen ? '' : 'gram-notif-unread'}">
      <button type="button" class="gram-person-main" data-action="gram-profile" data-id="${esc(e.actorId)}">
        ${avatar(e.actorId, e.actorName || e.actorId)}<span><strong>${esc(e.text)}</strong><small>${esc(relTime(state, e.at))}</small></span>
      </button>
      ${e.postId ? `<button type="button" class="gram-notif-post" data-action="gram-open" data-id="${esc(e.postId)}">Post</button>` : followBtn(state, player, e.actorId)}
    </div>`;
  const fresh = events.filter(e => !e.seen);
  const earlier = events.filter(e => e.seen);
  return `<div class="gram-notifications">
    ${fresh.length ? `<h3 class="gram-section-title">New</h3>${fresh.map(row).join('')}` : ''}
    ${earlier.length ? `<h3 class="gram-section-title">Earlier</h3>${earlier.map(row).join('')}` : ''}
  </div>`;
}
const gramFree = (a: Actor) => !/sleep|work|shift|duty|jail|hospital|teaching|studying/i.test(a.activity || '');
function dmInboxHtml(state: WorldState, player: Actor): string {
  const dms = state.indoreGram?.dms ?? [];
  const partners = new Map<string, { lastAt: number; lastText: string; unread: number }>();
  for (const m of dms) {
    if (m.aiPending || !m.text.trim()) continue;
    const partner = m.fromId === player.id ? m.toId : m.fromId;
    const cur = partners.get(partner) || { lastAt: 0, lastText: '', unread: 0 };
    if (m.at >= cur.lastAt) { cur.lastAt = m.at; cur.lastText = (m.fromId === player.id ? 'You: ' : '') + m.text; }
    if (m.toId === player.id && !m.seen) cur.unread++;
    partners.set(partner, cur);
  }
  // Suggestions: people you follow / mutuals, even before first DM.
  for (const id of state.indoreGram?.profiles?.[player.id]?.following ?? [])
    if (!partners.has(id)) partners.set(id, { lastAt: 0, lastText: 'Say hello 👋', unread: 0 });
  const query = gramUiState.dmSearchQuery.trim().toLowerCase().replace(/^@/, '');
  const rows = [...partners.entries()]
    .map(([id, info]) => ({ actor: state.npcs[id] || state.players[id], info }))
    .filter(r => r.actor && (!query ||
      `${r.actor.name} ${instagramHandleFor(r.actor)} ${r.info.lastText}`.toLowerCase().includes(query)))
    .sort((a, b) => b.info.lastAt - a.info.lastAt);
  const search = `<form class="gram-search-form gram-dm-search" data-form="gram-dm-search"><span class="gram-search-icon">${ICON.search()}</span><input name="query" value="${esc(gramUiState.dmSearchQuery)}" data-input="gram-dm-search" placeholder="Search messages…" autocomplete="off" aria-label="Search messages">${gramUiState.dmSearchQuery ? `<button type="button" class="gram-search-clear" data-action="gram-dm-search-clear" aria-label="Clear message search">${ICON.close()}</button>` : ''}</form>`;
  if (!rows.length && !query) return `${search}<div class="gram-empty">${ICON.dm()}<h3>No messages yet</h3><p>Explore me kisi ko follow karo, phir Message dabao.</p>
    <button type="button" class="gram-primary-btn" data-action="gram-tab" data-tab="explore">Explore people</button></div>`;
  const notes = orderedStories(state, player).filter(st => st.authorId !== player.id).slice(0, 10);
  const notesHtml = !query && notes.length ? `<div class="gram-dm-notes" data-hscroll="gram-dm-notes" aria-label="Stories">${notes.map(st => {
    const seen = st.viewedBy.includes(player.id);
    return `<button type="button" class="gram-story gram-story-sm ${seen ? 'gram-story-seen' : ''}" data-action="gram-story" data-id="${esc(st.id)}" aria-label="Story by ${esc(st.authorName)}">
      <span class="gram-ring gram-ring-sm ${seen ? 'gram-ring-seen' : ''}">${avatar(st.authorId, st.authorName)}</span>
      <span class="gram-story-handle">${esc(st.handle)}</span></button>`;
  }).join('')}</div>` : '';
  const list = rows.length ? rows.map(({ actor, info }) => `
    <button type="button" class="gram-dm-row" data-action="gram-open-dm" data-id="${esc(actor!.id)}">
      <span class="gram-dm-avatar">${avatar(actor!.id, actor!.name)}${gramFree(actor!) ? '<span class="gram-online-dot" aria-label="Free now"></span>' : ''}</span>
      <span class="gram-dm-row-main"><strong>@${esc(instagramHandleFor(actor!))}</strong><small class="${info.unread ? 'gram-dm-unread-text' : ''}">${esc(info.lastText)}</small></span>
      <span class="gram-dm-row-side"><small>${info.lastAt ? esc(relTime(state, info.lastAt)) : ''}</small>${info.unread ? `<span class="gram-badge gram-badge-inline">${info.unread}</span>` : ''}</span>
    </button>`).join('') : '<p class="gram-muted gram-people-empty gram-dm-no-match">Is search se koi chat nahi mili.</p>';
  return `${search}${notesHtml}<div class="gram-dm-inbox">${list}</div>`;
}
function dmThreadHtml(state: WorldState, player: Actor): string {
  const partner = state.npcs[gramUiState.dmPartnerId] || state.players[gramUiState.dmPartnerId];
  if (!partner) return `<div class="gram-empty"><h3>Chat nahi mili</h3></div>`;
const thread = (state.indoreGram?.dms ?? [])
    .filter(m => (m.fromId === player.id && m.toId === partner.id) || (m.fromId === partner.id && m.toId === player.id));
  const seenIds = new Set<string>();
  const msgs = [...thread].sort((a, b) => a.at - b.at)
    .filter(m => !m.aiPending && m.text.trim() && !seenIds.has(m.id) && (seenIds.add(m.id), true))
    .filter((m,i,arr)=>i===0||!(arr[i-1].fromId===m.fromId&&arr[i-1].text===m.text&&Math.abs(arr[i-1].at-m.at)<=2)).slice(-30);
  const lastMine = [...msgs].reverse().find(m => m.fromId === player.id);
  const typing = thread.some(m => m.aiPending && m.fromId === partner.id) || (!!lastMine && !msgs.some(m => m.fromId === partner.id && m.at >= lastMine.at) && !!state.npcs[partner.id]);
  const sharedPost = (id?: string) => id ? (state.indoreGram?.posts ?? []).find(p => p.id === id) : undefined;
  let lastDay = -1;
  const bubbles = msgs.map(m => {
    const mine = m.fromId === player.id;
    const post = sharedPost(m.sharedPostId);
    const day = Math.floor(m.at / 1440);
    const divider = day !== lastDay ? `<div class="gram-dm-day"><span>Day ${day + 1}</span></div>` : '';
    lastDay = day;
    return `${divider}<div class="gram-dm-bubble-row ${mine ? 'gram-dm-mine' : ''}">
      ${mine ? '' : avatar(partner.id, partner.name, 'gram-avatar-xs')}
      <div class="gram-dm-bubble">
        ${m.storyReplyText ? `<span class="gram-dm-quote">Story: ${esc(m.storyReplyText)}</span>` : ''}
        ${post ? `<button type="button" class="gram-dm-shared" data-action="gram-open" data-id="${esc(post.id)}">${photoImg(post.photo, post.id, 'gram-dm-shared-img', '')}<small>@${esc(post.handle)} · ${esc(post.location)}</small></button>` : ''}
        <span>${esc(m.text)}</span>
<small class="gram-dm-time">${esc(clockTime(m.at))}${mine && m.seen && m === lastMine ? ' · Seen' : ''}</small>
      </div>
    </div>`;
  }).join('');
  return `<div class="gram-dm-thread">
    <button type="button" class="gram-dm-head" data-action="gram-profile" data-id="${esc(partner.id)}">
      ${avatar(partner.id, partner.name)}<span><strong>@${esc(instagramHandleFor(partner))}</strong><small>${esc(partner.name)} · ${gramFree(partner) ? 'Free now' : esc(partner.activity || 'Busy')}</small></span>
    </button>
    <div class="gram-dm-messages">${bubbles || '<p class="gram-muted gram-dm-empty">Pehla message bhejo 👋</p>'}
      ${typing ? `<div class="gram-dm-bubble-row" role="status" aria-label="${esc(partner.name)} is typing">${avatar(partner.id, partner.name, 'gram-avatar-xs')}<div class="gram-dm-bubble gram-typing"><span></span><span></span><span></span></div></div>` : ''}
    </div>
    <form class="gram-dm-form" data-form="gram-dm" data-recipient="${esc(partner.id)}">
      <input name="text" value="${esc(gramUiState.dmDrafts[partner.id] || '')}" data-input="gram-dm-draft" maxlength="500" placeholder="Message…" aria-label="Message @${esc(instagramHandleFor(partner))}" autocomplete="off">
      <button type="submit" aria-label="Send message">${ICON.dm()}</button>
    </form>
  </div>`;
}
function postDetailHtml(state: WorldState, player: Actor): string {
  const post = (state.indoreGram?.posts ?? []).find(p => p.id === gramUiState.selectedPostId);
  if (!post) return `<div class="gram-empty"><h3>Post nahi mili</h3></div>`;
  gramUiState.openComments.add(post.id);
  return postCardHtml(state, player, post);
}

/* ---------- bottom nav + root ---------- */
function bottomNavHtml(player: Actor): string {
  const item = (tab: GramTab, label: string, icon: string) =>
    `<button type="button" class="gram-nav-item ${gramUiState.tab === tab ? 'gram-nav-active' : ''}" data-action="gram-tab" data-tab="${tab}" aria-label="${label}" aria-pressed="${gramUiState.tab === tab}">${icon}<small>${label}</small></button>`;
  const profileIcon = `<span class="gram-nav-avatar ${gramUiState.tab === 'profile' ? 'gram-nav-avatar-active' : ''}">${avatar(player.id, player.name, 'gram-avatar-xs')}</span>`;
  return `<nav class="gram-bottom-nav" aria-label="IndoreGram">
    ${item('feed', 'Feed', ICON.home())}
    ${item('explore', 'Explore', ICON.compass())}
    <button type="button" class="gram-nav-item gram-nav-camera ${gramUiState.tab === 'camera' ? 'gram-nav-active' : ''}" data-action="gram-tab" data-tab="camera" aria-label="Camera" aria-pressed="${gramUiState.tab === 'camera'}"><span class="gram-nav-plus">${ICON.plus()}</span><small>Camera</small></button>
    ${item('profile', 'Profile', profileIcon)}
  </nav>`;
}

export function indoreGramHtml(state: WorldState, player: Actor): string {
  loadSaved(player.id);
  const body = gramUiState.view === 'notifications' ? notificationsHtml(state, player)
    : gramUiState.view === 'dm_inbox' ? dmInboxHtml(state, player)
    : gramUiState.view === 'dm_thread' ? dmThreadHtml(state, player)
    : gramUiState.view === 'post' ? postDetailHtml(state, player)
    : gramUiState.tab === 'explore' ? exploreHtml(state, player)
    : gramUiState.tab === 'camera' ? cameraHtml(state, player)
    : gramUiState.tab === 'profile' ? profileHtml(state, player)
    : feedHtml(state, player);
  const showStories = gramUiState.view === 'tab' && gramUiState.tab === 'feed';
  return `<section class="app-indoregram gram-dark" data-gram-view="${gramUiState.view === 'tab' ? gramUiState.tab : gramUiState.view}" aria-label="IndoreGram">
    ${headerHtml(state, player)}
    ${showStories ? storiesHtml(state, player) : ''}
    <div class="gram-body gram-body-${gramUiState.view === 'tab' ? gramUiState.tab : gramUiState.view}">${body}</div>
    ${bottomNavHtml(player)}
    ${storyViewerHtml(state, player)}
  </section>`;
}

/* ---------- actions ---------- */
function openStory(ctx: GramCtx, storyId: string): void {
  gramUiState.storyId = storyId;
  ctx.send({ type: 'gramStoryView', storyId });
  ctx.rerender();
}

export function handleGramAction(action: string, dataset: DOMStringMap, ctx: GramCtx): boolean {
  if (!action.startsWith('gram-')) return false;
  loadSaved(ctx.player.id);
  const id = dataset.id || '';
  switch (action) {
    case 'gram-tab': {
      captureDraftFromDom();
      const tab = dataset.tab as GramTab;
      if (tab === 'feed' || tab === 'explore' || tab === 'camera' || tab === 'profile') {
        if (tab === 'camera' && gramUiState.tab !== 'camera') gramUiState.draftSeed = '';
        gramUiState.tab = tab;
        gramUiState.view = 'tab';
        if (tab === 'profile') gramUiState.profileActorId = ctx.player.id;
      }
      if (dataset.postTarget === 'feed' || dataset.postTarget === 'story') gramUiState.postTarget = dataset.postTarget;
      ctx.rerender();
      return true;
    }
    case 'gram-search-clear':
      gramUiState.searchQuery = '';
      ctx.rerender();
      return true;
    case 'gram-dm-search-clear':
      gramUiState.dmSearchQuery = '';
      ctx.rerender();
      return true;
    case 'gram-chip':
      if (CHIPS.some(chip => chip.id === dataset.chip)) gramUiState.exploreChip = dataset.chip!;
      ctx.rerender();
      return true;
    case 'gram-filter': {
      captureDraftFromDom();
      const filter = dataset.filter as GramFilter;
      if (GRAM_FILTERS.includes(filter)) gramUiState.filter = filter;
      ctx.rerender();
      return true;
    }
    case 'gram-post-target': {
      captureDraftFromDom();
      if (dataset.target === 'feed' || dataset.target === 'story') gramUiState.postTarget = dataset.target;
      ctx.rerender();
      return true;
    }
    case 'gram-activity':
    case 'gram-notifications':
      gramUiState.view = 'notifications';
      ctx.send({ type: 'gramMarkActivitySeen' });
      ctx.rerender();
      return true;
    case 'gram-dm-inbox':
      gramUiState.view = 'dm_inbox';
      ctx.rerender();
      return true;
    case 'gram-open-dm':
      if (id) {
        gramUiState.dmPartnerId = id;
        gramUiState.view = 'dm_thread';
        gramUiState.storyId = '';
        ctx.send({ type: 'gramMarkDmSeen', partnerId: id });
        ctx.rerender();
      }
      return true;
    case 'gram-follow':
      if (id) ctx.send({ type: 'gramFollow', targetId: id });
      return true;
    case 'gram-share-post':
      if (id && dataset.author) {
        ctx.send({ type: 'gramDm', toId: dataset.author, text: 'Ye post dekho 📸', sharedPostId: id });
        gramUiState.dmPartnerId = dataset.author;
        gramUiState.view = 'dm_thread';
        ctx.rerender();
      }
      return true;
    case 'gram-back':
      if (gramUiState.view === 'dm_thread') gramUiState.view = 'dm_inbox';
      else if (gramUiState.view !== 'tab') gramUiState.view = 'tab';
      else if (gramUiState.tab === 'profile' && gramUiState.profileActorId !== ctx.player.id) {
        gramUiState.profileActorId = ctx.player.id;
      }
      ctx.rerender();
      return true;
    case 'gram-profile':
      if (id) { gramUiState.profileActorId = id; gramUiState.tab = 'profile'; gramUiState.view = 'tab'; gramUiState.storyId = ''; ctx.rerender(); }
      return true;
    case 'gram-like':
      if (id) ctx.send({ type: 'gramLike', postId: id });
      return true;
    case 'gram-photo': {
      if (!id) return true;
      const now = Date.now();
      const isDouble = gramUiState.lastPhotoClick.id === id && now - gramUiState.lastPhotoClick.at <= 350;
      gramUiState.lastPhotoClick = { id, at: isDouble ? 0 : now };
      if (isDouble) {
        const post = ctx.state.indoreGram?.posts.find(p => p.id === id);
        gramUiState.burstId = id;
        if (post && !post.likes.includes(ctx.player.id)) ctx.send({ type: 'gramLike', postId: id });
        ctx.rerender();
        setTimeout(() => {
          if (gramUiState.burstId === id) { gramUiState.burstId = ''; ctx.rerender(); }
        }, 750);
      }
      return true;
    }
    case 'gram-comments':
      if (id) {
        if (gramUiState.openComments.has(id)) gramUiState.openComments.delete(id);
        else gramUiState.openComments.add(id);
        ctx.rerender();
      }
      return true;
    case 'gram-save':
      if (id) {
        if (gramUiState.saved.has(id)) { gramUiState.saved.delete(id); ctx.toast('Removed from saved'); }
        else { gramUiState.saved.add(id); ctx.toast('Saved to your profile'); }
        persistSaved(ctx.player.id);
        ctx.rerender();
      }
      return true;
    case 'gram-open':
      if (id) {
        gramUiState.selectedPostId = id;
        gramUiState.view = 'post';
        gramUiState.openComments.add(id);
        ctx.rerender();
      }
      return true;
    case 'gram-waypoint': {
      const x = Number(dataset.x);
      const y = Number(dataset.y);
      ctx.waypoint(dataset.building || '', Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0, dataset.label || 'IndoreGram spot');
      return true;
    }
    case 'gram-story':
      if (id) openStory(ctx, id);
      return true;
    case 'gram-story-next': {
      const stories = orderedStories(ctx.state, ctx.player);
      const index = stories.findIndex(s => s.id === gramUiState.storyId);
      const next = index >= 0 ? stories[index + 1] : undefined;
      if (next) openStory(ctx, next.id);
      else { gramUiState.storyId = ''; ctx.rerender(); }
      return true;
    }
    case 'gram-story-close':
      gramUiState.storyId = '';
      ctx.rerender();
      return true;
    case 'gram-add-story': {
      captureDraftFromDom();
      ctx.send({ type: 'gramStory', caption: gramUiState.captionDraft.trim().slice(0, 220), filter: gramUiState.filter, seed: ensureDraftSeed() });
      gramUiState.draftSeed = '';
      gramUiState.captionDraft = '';
      gramUiState.tab = 'feed';
      ctx.toast('Story shared');
      ctx.rerender();
      return true;
    }
    default:
      return false;
  }
}

/* ---------- submits ---------- */
export function handleGramSubmit(form: HTMLFormElement, ctx: GramCtx): boolean {
  const kind = form.dataset.form || '';
  if (!kind.startsWith('gram-')) return false;
  loadSaved(ctx.player.id);
  const data = new FormData(form);
  if (kind === 'gram-search') {
    gramUiState.searchQuery = String(data.get('query') ?? '').trim().slice(0, 60);
    gramUiState.tab = 'explore';
    ctx.rerender();
    return true;
  }
  if (kind === 'gram-dm-search') {
    gramUiState.dmSearchQuery = String(data.get('query') ?? '').trim().slice(0, 60);
    gramUiState.view = 'dm_inbox';
    ctx.rerender();
    return true;
  }
  if (kind === 'gram-dm') {
    const toId = form.dataset.recipient || gramUiState.dmPartnerId;
    const text = String(data.get('text') ?? '').trim().slice(0, 500);
    if (toId && text) {
      ctx.send({ type: 'gramDm', toId, text });
      delete gramUiState.dmDrafts[toId];
    }
    form.reset(); const inp=form.querySelector<HTMLInputElement>('input[name=text]'); if(inp)inp.value='';
    ctx.rerender();
    return true;
  }
  if (kind === 'gram-story-reply') {
    const toId = form.dataset.recipient || '';
    const text = String(data.get('text') ?? '').trim().slice(0, 500);
    if (toId && text) {
      ctx.send({ type: 'gramDm', toId, text, storyReplyText: form.dataset.storyText || '' });
      gramUiState.storyReplyDraft = '';
      gramUiState.storyId = '';
      gramUiState.dmPartnerId = toId;
      gramUiState.view = 'dm_thread';
    }
    form.reset(); const inp2=form.querySelector<HTMLInputElement>('input[name=text]'); if(inp2)inp2.value='';
    ctx.rerender();
    return true;
  }
  if (kind === 'gram-comment') {
    const postId = form.dataset.postId || '';
    const text = String(data.get('text') ?? '').trim().slice(0, 140);
    if (postId && text) {
      ctx.send({ type: 'gramComment', postId, text });
      gramUiState.openComments.add(postId);
      delete gramUiState.commentDrafts[postId];
    }
    form.reset(); const inp3=form.querySelector<HTMLInputElement>('input[name=text]'); if(inp3)inp3.value='';
    ctx.rerender();
    return true;
  }
  if (kind === 'gram-post' || kind === 'gram-story') {
    const caption = String(data.get('caption') ?? '').trim().slice(0, 220);
    const toStory = kind === 'gram-story' || gramUiState.postTarget === 'story';
    ctx.send({ type: toStory ? 'gramStory' : 'gramPost', caption, filter: gramUiState.filter, seed: ensureDraftSeed() });
    gramUiState.draftSeed = '';
    gramUiState.captionDraft = '';
    gramUiState.tab = 'feed';
    ctx.toast(toStory ? 'Story shared' : 'Posted to IndoreGram');
    ctx.rerender();
    return true;
  }
  return false;
}
