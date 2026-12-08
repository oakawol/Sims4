import Phaser from 'phaser';
import { TOWN } from '../shared/world';
import { SECRET_ENTRANCE } from '../shared/underworld';

/** Map text keeps its screen size as the camera zooms out. */
export function layoutMapLabels(labels: Phaser.GameObjects.Text[], zoom: number, mobile: boolean) {
  for (const label of labels) {
    const building = TOWN.buildings.find(b => b.id === label.getData('buildingId'));
    if (!building) continue;
    const fontSize = mobile ? 12 : 13;
    label.setFontSize(fontSize);
    const longestWord = Math.max(...building.name.split(/\s+/).map(word => word.length)) * fontSize * .62;
    label.setWordWrapWidth(Math.max(54, longestWord + 2, building.w * 16 * zoom - 12), true);
    label.setScale(1 / zoom);
    label.setPosition((building.x + building.w / 2) * 16, (building.y + building.h * .45) * 16);
    // Reserve the existing gate badge's screen area so it cannot obscure a
    // neighbouring address when the map is enlarged or fitted to the window.
    const badge = { x: SECRET_ENTRANCE.x * 16 * zoom, y: SECRET_ENTRANCE.y * 16 * zoom };
    const x = label.x * zoom, y = label.y * zoom;
    if (Math.abs(x - badge.x) < label.width / 2 + 17 && Math.abs(y - badge.y) < label.height / 2 + 18) {
      label.x += (badge.x + 21 + label.width / 2 - x) / zoom;
    }
  }
}

export function createMapControls(zoom: (factor: number) => void, reset: () => void, fit: () => void) {
  const element = document.createElement('nav');
  element.className = 'town-map-tools'; element.hidden = true;
  element.setAttribute('aria-label', 'Town map controls');
  element.innerHTML = '<div><strong>INDORE · TOWN MAP</strong><span>Tap to place a pin · Drag to explore</span></div><div class="map-zoom-buttons"><button type="button" aria-label="Zoom out">−</button><button type="button" class="map-fit" aria-label="Fit whole town">Fit town</button><button type="button" class="map-reset" aria-label="Reset map view">Reset</button><button type="button" aria-label="Zoom in">+</button></div>';
  element.querySelector('[aria-label="Zoom out"]')!.addEventListener('click', () => zoom(1 / 1.3));
  element.querySelector('[aria-label="Zoom in"]')!.addEventListener('click', () => zoom(1.3));
  element.querySelector('[aria-label="Reset map view"]')!.addEventListener('click', reset);
  element.querySelector('[aria-label="Fit whole town"]')!.addEventListener('click', fit);
  document.querySelector('#ui .game-ui')?.append(element);
  return element;
}
