import {describe,expect,it} from 'vitest';
import {flatForHousehold,liftTravel,buildingSprite,deltaSnapshot} from '../shared/apartments';
describe('apartments',()=>it('flats lift sprites delta',()=>{expect(flatForHousehold('aangan',5).floor).toBe(1);expect(liftTravel(0,3,true,2).mode).toBe('lift');expect(liftTravel(0,3,false,2).mode).toBe('stairs');expect(buildingSprite('mandir','m1')).not.toBe(buildingSprite('masjid','m1'));expect(deltaSnapshot({a:1,b:2},{a:1,b:3})).toEqual({b:3})}))
