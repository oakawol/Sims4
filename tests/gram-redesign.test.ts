import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createGramPost, createGramStory } from '../shared/indoregram';
import { gramUiState, handleGramAction, indoreGramHtml } from '../client/indoregram-ui';

function resetUi() {
  Object.assign(gramUiState, {
    tab: 'feed', view: 'tab', exploreChip: 'all', storyId: '', profileActorId: '',
    searchQuery: '', dmPartnerId: '', dmDrafts: {}, selectedPostId: '', storyReplyDraft: '',
    commentDrafts: {}, dmSearchQuery: '', captionDraft: '', filter: 'normal', postTarget: 'feed',
  });
  gramUiState.openComments.clear();
  gramUiState.saved.clear();
}
beforeEach(resetUi);

function setup() {
  const sim = new Simulation();
  const player = sim.addPlayer('p', 'Aviral', 'male');
  const adults = Object.values(sim.state.npcs).filter(n => (n.age ?? 30) >= 18);
  const gram = sim.state.indoreGram!;
  gram.posts = []; gram.stories = []; gram.dms = []; gram.activityLog = [];
  const ctx = {
    state: sim.state, player, send: () => {}, toast: () => {}, rerender: () => {}, waypoint: () => {},
  };
  return { sim, player, adults, gram, ctx };
}
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('IndoreGram flagship dark redesign', () => {
  it('feed: unseen ring before seen, one ring per author, all hooks, esc + drafts survive rerenders', () => {
    const { sim, player, adults, ctx } = setup();
    const [a, b] = adults;
    createGramStory(sim.state, a, { caption: 'unseen wali' });
    createGramStory(sim.state, a, { caption: 'purani duplicate ring' });
    const seenStory = createGramStory(sim.state, b, { caption: 'seen wali' });
    seenStory.viewedBy.push(player.id);
    const post = createGramPost(sim.state, a, { caption: '<b>hi</b> #Sarafa' });
    post.likes = [b.id];
    post.comments = [1, 2, 3].map(i => ({
      id: `c${i}`, authorId: b.id, authorName: b.name, text: `comment ${i}`, at: sim.state.minutes,
    }));
    gramUiState.commentDrafts[post.id] = 'draft <x>';

    const html = indoreGramHtml(sim.state, player);
    // Own "Your story" + one deduped ring each for a (unseen) and b (seen).
    expect(count(html, 'gram-story-handle')).toBe(3);
    expect(html.indexOf('gram-story-unseen')).toBeLessThan(html.indexOf('gram-story-seen'));
    expect(html).toContain('gram-ring-seen');
    expect(html).toContain('gram-avatar-story'); // feed avatar ring for unseen story
    expect(html).toContain('data-hscroll="gram-stories"');
    for (const hook of [
      'data-action="gram-notifications"', 'data-action="gram-dm-inbox"', 'data-action="gram-story"',
      'data-action="gram-profile"', 'data-action="gram-waypoint"', 'data-action="gram-photo"',
      'data-action="gram-like"', 'data-action="gram-comments"', 'data-action="gram-share-post"',
      'data-action="gram-save"', 'data-action="gram-tab"', 'data-form="gram-comment"',
      'data-input="gram-comment-draft"', `data-recipient="${post.id}"`,
    ]) expect(html).toContain(hook);
    expect(html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    expect(html).toContain('<span class="gram-tag">#Sarafa</span>');
    expect(html).toContain('value="draft &lt;x&gt;"');
    expect(html).toContain('View all 3 comments');
    expect(html).toContain('gram-nav-avatar');
    // 900ms rerender: draft + tray order are state-driven, so identical.
    expect(indoreGramHtml(sim.state, player)).toContain('value="draft &lt;x&gt;"');

    expect(handleGramAction('gram-comments', { id: post.id } as DOMStringMap, ctx)).toBe(true);
    const opened = indoreGramHtml(sim.state, player);
    expect(opened).toContain('comment 1');
    expect(opened).toContain('Hide comments');
    expect(indoreGramHtml(sim.state, player)).toContain('comment 1'); // stays open
  });

  it('explore mosaic + suggestions, camera AI photo, profile and notifications keep hooks', () => {
    const { sim, player, adults, gram, ctx } = setup();
    for (let i = 0; i < 12; i++) createGramPost(sim.state, adults[i % adults.length], { caption: `post ${i}` });

    gramUiState.tab = 'explore';
    let html = indoreGramHtml(sim.state, player);
    expect(html).toContain('gram-grid-explore');
    expect(html).toContain('gram-thumb-large');
    expect(html).toContain('Suggested for you');
    expect(html).toContain('data-action="gram-follow"');
    expect(html).toContain('data-action="gram-open"');
    expect(html).toContain('data-form="gram-search"');
    expect(html).toContain('data-input="gram-search"');
    for (const chip of ['all', 'trending', 'food', 'crime', 'rajwada'])
      expect(html).toContain(`data-chip="${chip}"`);

    gramUiState.searchQuery = adults[0].name.split(' ')[0];
    html = indoreGramHtml(sim.state, player);
    expect(html).toContain('data-action="gram-search-clear"');
    expect(handleGramAction('gram-search-clear', {} as DOMStringMap, ctx)).toBe(true);
    expect(gramUiState.searchQuery).toBe('');

    gramUiState.tab = 'camera';
    gramUiState.captionDraft = 'mera caption';
    html = indoreGramHtml(sim.state, player);
    expect(html).toContain('AI scene photo');
    expect(html).toContain('data-form="gram-post"');
    expect(html).toContain('data-input="gram-caption-draft"');
    expect(html).toContain('mera caption');
    expect(html).toContain('12 / 220');
    expect(html).toContain('data-action="gram-add-story"');
    expect(html).toContain('data-action="gram-post-target"');
    for (const filter of ['normal', 'warm', 'sarafa_neon', 'retro', 'noir'])
      expect(html).toContain(`data-filter="${filter}"`);
    expect(indoreGramHtml(sim.state, player)).toContain('mera caption');

    gramUiState.tab = 'profile';
    gramUiState.profileActorId = adults[0].id;
    html = indoreGramHtml(sim.state, player);
    expect(html).toContain('Followers');
    expect(html).toContain('data-action="gram-follow"');
    expect(html).toContain('data-action="gram-open-dm"');
    expect(html).toContain('gram-profile-tabs');

    gram.activityLog = [
      { id: 'n1', kind: 'follow', actorId: adults[0].id, actorName: adults[0].name, targetId: player.id, text: `${adults[0].name} started following you`, at: sim.state.minutes, seen: false },
      { id: 'n2', kind: 'like', actorId: adults[1].id, actorName: adults[1].name, targetId: player.id, postId: gram.posts[0].id, text: `${adults[1].name} liked your post`, at: sim.state.minutes, seen: true },
    ];
    gramUiState.view = 'notifications';
    html = indoreGramHtml(sim.state, player);
    expect(html.indexOf('>New<')).toBeLessThan(html.indexOf('>Earlier<'));
    expect(html).toContain('gram-notif-unread');
    expect(html).toContain('data-action="gram-open"');
  });

  it('DM inbox search/notes and thread dedupe, typing, clock time, single Seen', () => {
    const { sim, player, adults, gram, ctx } = setup();
    const [partner, other] = adults;
    sim.state.minutes = 1440 * 2 + 600;
    createGramStory(sim.state, partner, { caption: 'note story' });
    const old = {
      id: 'm1', fromId: partner.id, toId: player.id, text: 'purana message', at: 545, seen: true,
    };
    gram.dms = [
      old, { ...old }, // re-synced duplicate row must render once
      { id: 'm2', fromId: player.id, toId: partner.id, text: 'pehla mera', at: sim.state.minutes - 10, seen: true },
      { id: 'm3', fromId: player.id, toId: partner.id, text: 'dusra mera', at: sim.state.minutes - 5, seen: true },
      { id: 'm4', fromId: other.id, toId: player.id, text: 'dusri chat ka text', at: sim.state.minutes - 2, seen: false },
    ];

    gramUiState.view = 'dm_inbox';
    let html = indoreGramHtml(sim.state, player);
    expect(html).toContain('data-form="gram-dm-search"');
    expect(html).toContain('data-input="gram-dm-search"');
    expect(html).toContain('gram-dm-notes');
    expect(html).toContain('data-action="gram-story"');
    expect(html).toContain('dusri chat ka text');

    gramUiState.dmSearchQuery = partner.name.split(' ')[0];
    html = indoreGramHtml(sim.state, player);
    expect(html).not.toContain('dusri chat ka text');
    expect(html).toContain('data-action="gram-dm-search-clear"');
    expect(handleGramAction('gram-dm-search-clear', {} as DOMStringMap, ctx)).toBe(true);
    expect(gramUiState.dmSearchQuery).toBe('');

    gramUiState.view = 'dm_thread';
    gramUiState.dmPartnerId = partner.id;
    gramUiState.dmDrafts[partner.id] = 'likh raha hoon';
    html = indoreGramHtml(sim.state, player);
    expect(count(html, 'purana message')).toBe(1); // deduped by id
    expect(html).toContain('09:05'); // clock time preserved
    expect(html).toContain('gram-dm-day');
    expect(count(html, '· Seen')).toBe(1); // only on the last own message
    expect(html).toContain('gram-typing'); // partner has not replied yet
    expect(html).toContain('is typing');
    expect(html).toContain('data-form="gram-dm"');
    expect(html).toContain('data-input="gram-dm-draft"');
    expect(html).toContain('value="likh raha hoon"');
    expect(indoreGramHtml(sim.state, player)).toContain('value="likh raha hoon"');

    // Story viewer + reply draft hooks.
    gramUiState.storyId = gram.stories[0].id;
    gramUiState.storyReplyDraft = 'mast story';
    html = indoreGramHtml(sim.state, player);
    expect(html).toContain('gram-story-viewer');
    expect(html).toContain('data-form="gram-story-reply"');
    expect(html).toContain('data-input="gram-story-reply-draft"');
    expect(html).toContain('value="mast story"');
    expect(html).toContain('data-action="gram-story-close"');
  });
});
