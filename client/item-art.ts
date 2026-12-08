// Restaurant dishes use original vector illustrations; other supplies use Kenney CC0 items.
import { FOOD_ART_PATHS } from './food-art';
import './item-art.css';
const food = new Set(Object.keys(FOOD_ART_PATHS));
const supplies: Record<string, string> = { medicine: '089', groceries: '143', petfood: '128' };
export function productArt(item: string, fallback: string): string {
  const src = FOOD_ART_PATHS[item]
    || (supplies[item] ? '/assets/additional/newpack/generic-items/PNG/Colored/genericItem_color_' + supplies[item] + '.png' : undefined);
  return src ? '<img class="product-sprite' + (food.has(item) ? ' food-sprite' : '') + '" data-art-item="' + item + '" src="' + src + '" width="64" height="64" alt="" decoding="async">' : fallback;
}
