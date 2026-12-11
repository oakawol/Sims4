import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { filterInbox, smartReplies } from '../client/messages-ui';

const ui = readFileSync(new URL('../client/ui.ts', import.meta.url), 'utf8');
const bagCss = readFileSync(new URL('../client/bag-panel.css', import.meta.url), 'utf8');

describe('bag drawer redesign', () => {
  it('renders high-contrast actions with hooks intact', () => {
    expect(ui).toContain('bag-action-btn');
    expect(ui).toContain('bag-order-btn');
    expect(ui).toContain('bag-find-btn');
    expect(ui).toContain("data-app=\"food\"");
    expect(ui).toContain("data-id=\"grocer\"");
    expect(bagCss).toContain('#10b981');
    expect(bagCss).toContain('linear-gradient(135deg,#f97316,#ea580c)');
    expect(bagCss).toContain('rgba(15,22,34,.90)');
    expect(bagCss).toContain('padding:14px 16px 18px');
  });
  it('has filter pills, needs strip, qty pills, stat tags, compact empty states', () => {
    for (const t of ['bag-filter-chip','bag-needs-strip','bag-qty-pill','bag-stat-tags','bag-empty-pill','No outfits yet','Food & Drinks','Supplies & Gear']) expect(ui).toContain(t);
  });
});

describe('messages RCS redesign', () => {
  const entries = [
    { id:'1', name:'Meera Chauhan', preview:'Kal milte hain', unread:true, friend:true },
    { id:'2', name:'Ravi Yadav', preview:'Rent bhej diya', unread:false, friend:false },
  ];
  it('filters inbox by search, unread and friends', () => {
    expect(filterInbox(entries,'meera','all').map(e=>e.id)).toEqual(['1']);
    expect(filterInbox(entries,'rent','all').map(e=>e.id)).toEqual(['2']);
    expect(filterInbox(entries,'','unread').map(e=>e.id)).toEqual(['1']);
    expect(filterInbox(entries,'','friends').map(e=>e.id)).toEqual(['1']);
    expect(filterInbox(entries,'zzz','all')).toEqual([]);
  });
  it('smart replies are contextual and hidden after own message', () => {
    expect(smartReplies('Kal coffee pe milte hain?', false).length).toBeGreaterThan(0);
    expect(smartReplies('Kitne baje aaoge?', false)[0]).toContain('Haan');
    expect(smartReplies('hello', true)).toEqual([]);
    expect(smartReplies(undefined, false)).toEqual([]);
  });
  it('preserves draft and typing hooks', () => {
    expect(ui).toContain("this.drafts.set(`chat:${chatForm.dataset.recipient}`");
    expect(ui).toContain("this.drafts.get('chat:'+a.id)");
    expect(ui).toContain('rcs-smart-replies');
    expect(ui).toContain('messages-search');
  });
});
