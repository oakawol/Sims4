import Phaser from 'phaser';
import type { WorldState } from '../shared/types';
import { RESTAURANT_ID } from '../shared/restaurant';
import { FOOD_ART_PATHS, foodTextureKey } from './food-art';
import type { RenderState } from './render-state';

/** Meals are physical order state, so an empty table never shows a baked-in dish. */
export function drawDiningService(
  scene: Phaser.Scene,
  state: WorldState,
  zone: string,
  actors: Map<string, Phaser.GameObjects.Sprite>,
  plates: Map<string, Phaser.GameObjects.Container>,
  renderState?: RenderState,
): void {
  const present = new Set<string>();
  if (zone === RESTAURANT_ID) for (const order of renderState?.meals || state.dineInOrders || []) {
    const carried = order.status === 'serving';
    if (!carried && (!['served','eating'].includes(order.status) || order.servedAt === undefined)) continue;
    const items = order.items?.length ? order.items : [{item:order.item,quantity:1}];
    const artPath = FOOD_ART_PATHS[items[0]?.item || order.item];
    if (!artPath || items.some(line => !FOOD_ART_PATHS[line.item] || !scene.textures.exists(foodTextureKey(line.item)))) continue;
    const props = state.furniture[RESTAURANT_ID] || [];
    const indexedProps = renderState?.props.get(RESTAURANT_ID);
    const table = indexedProps ? indexedProps.get(order.tableId) : props.find(p => p.id === order.tableId);
    const seat = indexedProps ? indexedProps.get(order.seatId) : props.find(p => p.id === order.seatId);
    const waiter = carried && order.waiterId ? actors.get(order.waiterId) : undefined;
    if (carried ? !waiter : !table || !seat) continue;
    present.add(order.id);
    let plate = plates.get(order.id);
    if (!plate) {
      const shadow = scene.add.ellipse(0, 2, 10, 4, 0x3d3e2a, .24);
      plate = scene.add.container(0, 0, [shadow]);
      plate.setData('orderId', order.id); plates.set(order.id, plate);
    }
    const artSignature = JSON.stringify(items);
    if (plate.getData('artSignature') !== artSignature) {
      for (const child of plate.list.filter(object => object.name === 'meal' || object.name.startsWith('meal-'))) child.destroy();
      const size = items.length === 1 ? 20 : 12, spacing = Math.min(11, size - 1);
      items.forEach((line,index) => {
        const x = items.length === 1 ? 0 : (index - (items.length - 1) / 2) * spacing;
        const y = items.length > 3 ? (index % 2 ? -2 : 1) : -3;
        plate!.add(scene.add.image(x,y,foodTextureKey(line.item)).setName(index === 0 ? 'meal' : `meal-${line.item}-${index}`).setDisplaySize(size,size));
        if (line.quantity > 1) plate!.add(scene.add.text(x + size*.32,y + size*.18,String(line.quantity),{
          fontFamily:'Arial, sans-serif',fontSize:'7px',fontStyle:'bold',color:'#fff6dc',
          backgroundColor:'#263b35',padding:{left:2,right:2,top:1,bottom:1},
        }).setName(`meal-count-${index}`).setOrigin(.5).setDepth(1));
      });
      plate.setData('item', order.item).setData('items', items).setData('artSignature',artSignature).setData('artPath', artPath);
    }
    let water = plate.getByName('water') as Phaser.GameObjects.Image | null;
    if ((order.waterQuantity || 0) > 0 && scene.textures.exists(foodTextureKey('water'))) {
      if (!water) {
        water = scene.add.image(11, -5, foodTextureKey('water')).setName('water').setDisplaySize(11, 15);
        plate.add(water);
      }
      water.setVisible(true);
    } else water?.setVisible(false);
    plate.setData('waterQuantity', order.waterQuantity || 0);
    plate.setData('serviceState', carried ? 'carried' : 'table');
    if (waiter) {
      const facing = state.npcs[order.waiterId!]?.facing;
      plate.setVisible(waiter.visible).setPosition(waiter.x + (facing === 'left' ? -9 : facing === 'right' ? 9 : 6), waiter.y - 10).setDepth(waiter.y + 11);
    } else if (table && seat) {
      plate.setVisible(true);
      const cx = table.x + (table.w || 1) / 2, cy = table.y + (table.h || 1) / 2;
      const sx = seat.x + (seat.w || 1) / 2, sy = seat.y + (seat.h || 1) / 2;
      const horizontal = Math.abs(sx - cx) > Math.abs(sy - cy);
      const x = cx * 16 + (horizontal ? Math.sign(sx - cx) * 8 : 0);
      const y = cy * 16 - 9 + (horizontal ? 0 : Math.sign(sy - cy) * 7);
      plate.setPosition(x, y).setDepth((table.y + (table.h || 1)) * 16 + 1);
    }
  }
  for (const [id, plate] of plates) if (!present.has(id)) { plate.destroy(); plates.delete(id); }
}
