import Phaser from 'phaser';
import './fonts.css';
import './style.css';
import './game.css';
import './tokens.css';
import { GameUI } from './ui';
import './hud-drag';
import { mountStartup } from './startup';
import { readSavedSession } from './session';
import { TownScene } from './scene';
import { gameAudio } from './audio';
import { Connection } from './connection';

let game: Phaser.Game | undefined;
let gameUI: GameUI | undefined;
let connection: Connection | undefined;
async function connect(mode: 'create' | 'join' | 'resume', data: Record<string, string>) {
  gameAudio.unlock();
  const saved = readSavedSession();
  if (mode === 'resume' && !saved?.token) throw new Error('No saved town yet. Create or join one.');
  const response = await fetch(mode === 'resume' ? '/api/session' : mode === 'join' ? '/api/rooms/join' : '/api/rooms', {
    method: mode === 'resume' ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(mode === 'resume' ? { Authorization: `Bearer ${saved!.token}` } : {}) },
    ...(mode !== 'resume' ? { body: JSON.stringify({ ...data, playerName: data.playerName || data.name || 'Aviral', name: data.townName || 'Apna Indore', gender: data.gender || 'male', color: data.color ? Number(data.color) : 0x397e82, code: data.code?.trim().toUpperCase() }) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not connect to the town.');
  const session = { ...saved, ...result };
  // Storage may be disabled or full. A successful server session should still
  // enter the game even when it cannot be persisted for the next visit.
  try { localStorage.setItem('indore-session', JSON.stringify(session)); } catch { /* Continue this session without resume support. */ }
  gameUI?.destroy();
  game?.destroy(true);
  connection?.destroy();
  const api = new Connection(session);
  connection=api;
  const lo=document.createElement('div');lo.id='town-loading';lo.textContent='Connecting to Indore Life...';lo.style.cssText='position:fixed;inset:0;display:grid;place-items:center;background:#17251b;color:#fff;font:600 20px system-ui;z-index:9999';document.body.append(lo);const lt=setInterval(()=>{if((api as any).state){lo.remove();clearInterval(lt);}},200);setTimeout(()=>{lo.remove();clearInterval(lt)},10000);
  gameUI = new GameUI(api);
  game = new Phaser.Game({
    type: Phaser.WEBGL, parent: 'game', backgroundColor: '#607f54', pixelArt: true, antialias: false,
    roundPixels: true, scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: false, pixelArt: true, roundPixels: true },
    input: { activePointers: 4 }, scene: [new TownScene(api)], fps: { target: 60, smoothStep: true },
    audio: { noAudio: true },
  });
  (window as any).__INDORE__ = { api, game, audio: gameAudio };
}

mountStartup(connect);
window.addEventListener('beforeunload', () => { gameUI?.destroy(); connection?.destroy(); gameAudio.destroy(); game?.destroy(true); });

document.addEventListener('click',e=>{const b=(e.target as HTMLElement).closest('[data-aid-apply]');if(b){localStorage.setItem('aidApplied','1');b.textContent='Applied - support active'}});
