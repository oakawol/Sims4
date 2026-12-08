import { socialEligibility } from '../shared/relationships';
import type { Actor, InvitationKind, WorldState } from '../shared/types';
import { building } from '../shared/world';
import './social-ui.css';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const name=(s:WorldState,id:string)=>s.players[id]?.name||s.npcs[id]?.name||'Partner';
const labels:Record<string,string>={dating:'Become exclusive partners',casual:'Casual intimacy (no relationship change)',kiss:'Kiss',makeout:'Make out',private:'Private time · fade to black',date:'Go on a date',cohabit:'Move in together',shareFinances:'Pool future wages'};
export function renderSocialActivity(s:WorldState,p:Actor):string {
 const invites=(s.invitations||[]).filter(i=>(i.toId===p.id||i.fromId===p.id)&&i.status==='pending'&&i.expiresAt>s.minutes);
 const dates=(s.dates||[]).filter(d=>d.participantIds.includes(p.id));
 return `<section class="social-status" aria-label="Invitations and dates">${invites.map(i=>`<article class="social-card" data-invitation-id="${esc(i.id)}"><strong>${esc(labels[i.kind]||i.kind)}</strong><p>${esc(name(s,i.fromId===p.id?i.toId:i.fromId))} · ${i.toId===p.id?'invites you':'awaiting their answer'} · ${Math.ceil(i.expiresAt-s.minutes)} game minutes left</p>${i.toId===p.id?`<div class="button-pair"><button class="btn btn-primary" data-action="social-respond" data-id="${esc(i.id)}" data-accept="true">Accept</button><button class="btn" data-action="social-respond" data-id="${esc(i.id)}" data-accept="false">Decline</button></div>`:''}</article>`).join('')}${dates.slice(-3).map(d=>`<article class="social-card" data-date-id="${esc(d.id)}"><strong>Date · ${esc(d.phase)}</strong><p>${esc(building(d.buildingId)?.name||d.buildingId)} · ${esc(name(s,d.participantIds.find(id=>id!==p.id)!))}</p><p>${esc(d.reason|| (d.encounterKind?(d.phase==='travel'?'Travel to the private home when you are ready. This does not change your relationship status.':d.phase==='meet'?'Meet in private. Both people must still be sober, available and consenting before anything starts.':d.phase==='socialize'?'Spending private time together � fade to black.':d.phase==='finished'?'Private time has finished. Your relationship status is unchanged.':''):(d.phase==='travel'?'Travel to the meeting place when you are ready. Your movement stays yours.':d.phase==='meet'?'Meet your partner at the venue.':d.phase==='socialize'?'Spend time together. Work and needs still matter.':'')))}</p>${!['finished','cancelled'].includes(d.phase)?`<button class="btn" data-action="waypoint" data-id="${esc(d.buildingId)}">Find destination</button><button class="btn" data-action="social-date-cancel" data-id="${esc(d.id)}">${d.encounterKind?'Cancel private time':'Cancel date'}</button>`:''}</article>`).join('')}</section>`;
}
export function renderHousehold(s:WorldState,p:Actor):string {
 const h=p.householdId&&s.households?.[p.householdId];
 return `<section class="social-card" aria-label="Household"><h3>Your household</h3>${h?`<p>${esc(building(h.homeId)?.name||h.homeId)} · ${h.memberIds.map(id=>esc(name(s,id))).join(', ')}</p><p>Sharing a home does not share your money. Pooling future wages requires a separate agreement in Paisa.</p><button class="btn" data-action="social-move-out">Move out</button>`:'<p>Ask your partner to move in through their person panel. Both must agree, and the home needs a free eligible bed.</p>'}</section>`;
}
export function renderJointBank(s:WorldState,p:Actor):string {
 const account=p.jointAccountId&&s.jointAccounts?.[p.jointAccountId];
 const h=p.householdId&&s.households?.[p.householdId];
 const partner=h&&h.memberIds.find(id=>id!==p.id);
 if(!account||!account.active)return `<section class="social-card" aria-label="Joint banking"><h3>Joint banking</h3><p>After moving in, separately agree to pool future employment wages. Existing cash and savings stay personal.</p>${partner?`<button class="btn" data-action="social-share" data-id="${esc(partner)}">Propose pooling wages</button>`:''}</section>`;
 return `<section class="social-card" aria-label="Joint banking"><h3>Joint account · ₹${account.balance.toLocaleString('en-IN')}</h3><p>Both partners have equal access. Future employment wages go here; personal savings stay personal.</p><form data-form="joint-transfer" data-account-id="${esc(account.id)}"><label>Amount<input name="amount" type="number" min="1" step="1" required aria-label="Joint transfer amount"></label><div class="social-actions">${['deposit','withdraw','spend'].map(op=>`<button class="btn" type="submit" value="${op}">${op[0].toUpperCase()+op.slice(1)}</button>`).join('')}</div></form><button class="btn" data-action="social-sharing-end">End wage sharing and split balance equally</button><p>Any rounding remainder is assigned consistently by the bank.</p>${account.transactions.slice(-12).reverse().map(t=>`<div class="ledger-row"><span>${esc(name(s,t.actorId))} · ${esc(t.reason)}</span><b>₹${t.amount}</b></div>`).join('')}</section>`;
}
export function renderRelationshipControls(s:WorldState,p:Actor,n:Actor):string {
 const eligibility=socialEligibility(s,p,n,'dating');
 const actions: (InvitationKind|'breakup')[]=['dating','date','kiss','makeout','private','casual','cohabit','breakup'];
 return `<section class="social-card"><h3>Build a connection</h3><p class="consent-note">${esc(eligibility.reason)} Dating is exclusive; casual intimacy leaves your status unchanged. Both must be sober for intimacy.</p><div class="social-actions">${actions.map(action=>{
 const readiness=action==='breakup'?{ready:true,reason:'End this relationship.'}:socialEligibility(s,p,n,action);
 return `<button class="social-button" data-action="relationship" data-social="${action}" title="${esc(readiness.reason)}" ${readiness.ready?'':'disabled'}>${esc(labels[action]||'Break up')}</button>`;
 }).join('')}</div>${!socialEligibility(s,p,n,'kiss').ready?`<p class="consent-note">${esc(socialEligibility(s,p,n,'kiss').reason)}</p>`:''}</section>`;
}
