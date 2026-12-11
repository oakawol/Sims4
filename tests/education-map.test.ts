import {describe,it,expect} from 'vitest';
import {TOWN,building} from '../shared/world';
describe('education district map',()=>{
 it('240x180 masterplan with education campus in West Residential',()=>{expect(TOWN.width).toBe(240);expect(TOWN.height).toBe(180);expect(building('school')!.x).toBeLessThan(80);expect(building('college')!.x).toBeLessThan(80);expect(building('mayor_house')!.y).toBeLessThan(48);});
 it('has multiplex school college interiors classrooms',()=>{for(const id of ['multiplex','school','college']){const b=building(id)!;expect(b.interior.width).toBe(id==='multiplex'?32:48);expect(b.interior.props.length).toBeGreaterThan(20);}expect(building('multiplex')!.interior.props.some(p=>/Cinema screen/.test(p.name))).toBe(true);expect(building('school')!.interior.props.filter(p=>/Student desk/.test(p.name)).length).toBe(50);expect(building('college')!.interior.props.some(p=>/whiteboard/.test(p.name))).toBe(true);});
 it('bus stops residential and campus',()=>{expect(TOWN.busStops.length).toBeGreaterThanOrEqual(8);expect(TOWN.busStops.some(s=>s.buildingId==='school')).toBe(true);expect(TOWN.busStops.some(s=>s.buildingId==='playerhome')).toBe(true);for(const s of TOWN.busStops){expect(s.x).toBeLessThan(TOWN.width);expect(s.y).toBeLessThan(TOWN.height);}});
 it('roads reach district',()=>{expect(TOWN.roads.some(r=>r.points.some(p=>p.x>=230))).toBe(true);});
});
