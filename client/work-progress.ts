import type { Actor, ClientApi, WorldState } from '../shared/types';
import { TOWN } from '../shared/world';
import { propDistance } from '../shared/work';
import './work-progress.css';

export interface WorkProgressView {
  title: string; detail: string; percent: number; remaining: number; paused: boolean; handoff: boolean;
}
/** Display the server's task timer; elapsed wall time never completes a delivery. */
export function workProgressView(state: WorldState, player: Actor, connected: boolean): WorkProgressView | undefined {
  if (!connected || player.online === false || !player.taskUntil || player.taskUntil <= state.minutes) return;
  if (player.taskZone && player.taskZone !== player.zone) return;
  const props = state.furniture[player.zone] || TOWN.buildings.find(b => b.id === player.zone)?.interior.props || [];
  const station = props.find(p => p.id === player.taskStationId);
  if (player.taskStationId && (!station || propDistance(player, station) > 3)) return;
  const started = player.workStarted ?? player.taskUntil - 12;
  const duration = Math.max(.001, player.taskUntil - started);
  const handoff = player.role === 'courier' && !!player.delivery;
  if (handoff && player.zone !== player.delivery) return;
  const location = TOWN.buildings.find(b => b.id === (handoff ? player.delivery : player.zone))?.name;
  return {
    title: handoff ? 'Handing over parcel' : 'Work task in progress',
    detail: handoff ? (location || 'Destination counter') + ' - stay at the counter'
      : 'Stay beside your workstation or field target',
    percent: Math.max(0, Math.min(100, (state.minutes - started) / duration * 100)),
    remaining: Math.max(0, player.taskUntil - state.minutes),
    paused: state.speed <= 0, handoff,
  };
}

/** Keeps the handoff visible even while the phone is closed. */
export class WorkProgressHud {
  private readonly element: HTMLElement;
  private readonly title: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly value: HTMLElement;
  private readonly remaining: HTMLElement;
  private readonly connectionTimer: ReturnType<typeof setInterval>;
  private readonly unload=()=>this.destroy();

  constructor(private readonly api: ClientApi, parent: HTMLElement) {
    this.element = document.createElement('section');
    this.element.id = 'work-progress-hud';
    this.element.className = 'work-progress-hud';
    this.element.hidden = true;
    this.element.setAttribute('aria-label', 'Work task progress');
    this.element.innerHTML = '<div class="work-progress-heading"><strong class="work-progress-title"></strong><span class="work-progress-value"></span></div><div class="work-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="work-progress-detail"></p><span class="work-progress-remaining"></span>';
    this.title = this.element.querySelector('.work-progress-title')!;
    this.detail = this.element.querySelector('.work-progress-detail')!;
    this.bar = this.element.querySelector('.work-progress-bar')!;
    this.fill = this.bar.querySelector('i')!;
    this.value = this.element.querySelector('.work-progress-value')!;
    this.remaining = this.element.querySelector('.work-progress-remaining')!;
    parent.append(this.element);
    // Socket disconnects can arrive without another snapshot; never leave a stale bar on screen.
    this.connectionTimer = setInterval(() => {
      if (this.api.getConnection() !== 'connected') this.element.hidden = true;
    }, 200);
    window.addEventListener('beforeunload',this.unload,{once:true});
  }

  update(state: WorldState, player: Actor, connected: boolean): void {
    const view = workProgressView(state, player, connected);
    this.element.hidden = !view;
    if (!view) return;
    this.element.dataset.operation = view.handoff ? 'handoff' : 'work';
    this.element.classList.toggle('work-progress-paused', view.paused);
    this.title.textContent = view.title;
    this.detail.textContent = view.detail;
    this.bar.setAttribute('aria-label', view.title);
    this.bar.setAttribute('aria-valuenow', String(Math.floor(view.percent)));
    this.bar.setAttribute('aria-valuetext', String(Math.floor(view.percent)) + '% complete');
    this.fill.style.width = view.percent.toFixed(2) + '%';
    this.value.textContent = String(Math.floor(view.percent)) + '%';
    this.remaining.textContent = view.paused ? 'Town paused' : String(Math.ceil(view.remaining)) + ' town min remaining';
  }

  destroy(): void {
    window.removeEventListener('beforeunload',this.unload);
    clearInterval(this.connectionTimer);
    this.element.remove();
  }
}
