import { describe, expect, it, beforeEach } from 'vitest';
import { aidAppHtml, aidUiState, filterLedger, handleAidAction, ledgerDirection } from '../client/aid-app';

const beds = Array.from({length:36},(_,i)=>({id:`bed${i+1}`,kind:'bed',name:`Dorm bed ${i+1}`}));
const npcs = Object.fromEntries(Array.from({length:9},(_,i)=>[`n${i}`,{id:`n${i}`,home:'community_aid'}]));
const state:any = {
  communityAid:{balance:47176,debt:0,salaryTaxRate:.04,businessTaxRate:.25,
    ledger:[
      {day:0,source:'cafe',destination:'community-aid',amount:37,reason:'Salary tax retained'},
      {day:0,source:'community-aid',destination:'civic_pujari',amount:1000,reason:'Poojari Daily Stipend — Mandir'},
      {day:1,source:'community-aid',destination:'p1',amount:400,reason:'Unemployed support'},
      {day:1,source:'grocer',destination:'community-aid',amount:900,reason:'Business revenue tax'},
    ],
    reviews:[{day:0,source:'kilo-auto',newSalaryTax:.04,newBusinessTax:.25,reason:'Taxes stable'}]},
  election:{mayorParty:'bjp',mayorId:'civic_mayor',candidates:{bjp:{name:'Rakesh Malviya'}}},
  furniture:{community_aid:beds}, npcs, players:{p1:{id:'p1',home:'community_aid'}},
  townLife:{roadworks:{cleanliness:100,potholes:[{},{}],repairedTotal:2,safaiRounds:1},
    decisions:{venueEvent:{title:'Asif Raza ke parivaar ki shaadi',day:2,buildingId:'sarafa',decoration:'marigold mandap, gulab arch aur fairy lights',phase:'announced'}}},
};
const player:any={id:'p1',job:'Unemployed',cash:2253,bank:1900,aidEnrolled:true,sleepBedId:'bed10'};

describe('community aid dashboard',()=>{
  beforeEach(()=>{aidUiState.tab='all';aidUiState.ledgerFilter='all';});
  it('renders treasury, active aid, dorm occupancy and KPIs with actions preserved',()=>{
    const html=aidAppHtml(state,player);
    expect(html).toContain('INDORE CIVIC TREASURY');
    expect(html).toContain('₹47,176');
    expect(html).toContain('Salary Tax 4%');
    expect(html).toContain('✓ ₹400/day Support Active');
    expect(html).toContain('10 / 36 beds occupied');
    expect(html).toContain('Your Bed: #10');
    expect(html).toContain('Cleanliness');
    expect(html).toContain('Open Potholes');
    expect(html).toContain('data-action="aid-bed"');
    expect(html).toContain('data-action="aid-job-help"');
    expect(html).toContain('data-action="waypoint" data-id="sarafa"');
    expect(html).toContain('Asif Raza ke parivaar ki shaadi');
  });
  it('ledger filters split inflow and outflow',()=>{
    const entries=state.communityAid.ledger;
    expect(ledgerDirection(entries[0])).toBe('inflow');
    expect(ledgerDirection(entries[1])).toBe('outflow');
    expect(filterLedger(entries,'inflow')).toHaveLength(2);
    expect(filterLedger(entries,'outflow')).toHaveLength(2);
    handleAidAction('aid-ledger-filter',{filter:'inflow'});
    const html=aidAppHtml(state,player);
    expect(html).toContain('+₹37');
    expect(html).not.toContain('-₹1,000');
    handleAidAction('aid-ledger-filter',{filter:'outflow'});
    expect(aidAppHtml(state,player)).toContain('-₹1,000');
  });
  it('tabs switch sections and state persists',()=>{
    handleAidAction('aid-tab',{tab:'welfare'});
    let html=aidAppHtml(state,player);
    expect(html).toContain('Mohalla Dormitory');
    expect(html).not.toContain('Recent Ledger');
    handleAidAction('aid-tab',{tab:'civic'});
    html=aidAppHtml(state,player);
    expect(html).toContain('Recent Ledger');
    expect(html).not.toContain('Mohalla Dormitory');
  });
  it('eligible unapplied player gets high-contrast CTA',()=>{
    const html=aidAppHtml(state,{...player,aidEnrolled:false});
    expect(html).toContain('data-action="aid"');
    expect(html).toContain('Apply for ₹400/day Aid');
  });
});
