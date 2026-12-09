import {describe,it,expect} from 'vitest';
import {building} from '../shared/world';
describe('civic buildings',()=>{it('exist',()=>{expect(building('community_aid')?.name).toContain('Community Aid');expect(building('road_depot')?.name).toContain('Road');expect(building('utility')?.name).toContain('Electric');expect(building('cleaner')?.name).toContain('Swachh');});});
