import { mountLobby } from './ui';
import { readSavedSession } from './session';
import './startup.css';

type Connect = (mode: 'create' | 'join' | 'resume', data: Record<string, string>) => Promise<void>;

export function mountStartup(connect: Connect): void {
  const root = document.querySelector<HTMLElement>('#ui')!;

  const showTitle = () => {
    root.innerHTML = `<main class="startup-screen title-screen" aria-labelledby="game-title">
      <div class="title-halo" aria-hidden="true"></div>
      <header class="title-brand">OAKAWOL STUDIOS</header>
      <section class="title-content">
        <p class="title-kicker">A LIFE OF YOUR OWN</p>
        <h1 class="life-title" id="game-title">Life <span>Sim</span><span class="title-depth" aria-hidden="true">Life Sim</span></h1>
        <div class="title-rule" aria-hidden="true"></div>
        <nav class="title-menu" aria-label="Main menu">
          <button type="button" id="continue-game"${readSavedSession() ? '' : ' disabled'}><span>Continue</span><span class="menu-arrow" aria-hidden="true">↗</span></button>
          <button type="button" id="new-save"><span>New Save</span><span class="menu-arrow" aria-hidden="true">↗</span></button>
          <button type="button" id="quit-game"><span>Quit</span><span class="menu-arrow" aria-hidden="true">↗</span></button>
        </nav>
        <p class="startup-error" id="startup-error" role="alert"></p>
        <p class="startup-status" role="status" aria-live="polite" hidden>Opening your saved life…</p>
      </section>
      <footer class="title-footer"><span>INDORE, INDIA</span><span>YOUR CITY. YOUR STORY.</span></footer>
    </main>`;

    root.querySelector<HTMLButtonElement>('#continue-game')!.addEventListener('click', async () => {
      const buttons = root.querySelectorAll<HTMLButtonElement>('.title-menu button');
      const error = root.querySelector<HTMLElement>('#startup-error')!;
      const status = root.querySelector<HTMLElement>('.startup-status')!;
      buttons.forEach(button => button.disabled = true);
      error.textContent = '';
      status.hidden = false;
      try { await connect('resume', {}); }
      catch (reason) {
        error.textContent = reason instanceof Error ? reason.message : 'Could not open your save. Please try again.';
        status.hidden = true;
        buttons.forEach(button => button.disabled = button.id === 'continue-game' && !readSavedSession());
      }
    });
    root.querySelector('#new-save')!.addEventListener('click', () => {
      mountLobby(connect);
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'lobby-back';
      back.setAttribute('aria-label', 'Back to title');
      back.textContent = '← Back to title';
      back.addEventListener('click', showTitle);
      root.querySelector('.lobby-card')!.prepend(back);
    });
    root.querySelector('#quit-game')!.addEventListener('click', () => {
      root.innerHTML = `<main class="startup-screen quit-screen"><p class="title-kicker">OAKAWOL STUDIOS</p><h1>Thanks for playing.</h1><p>You can close this tab.</p><button type="button" class="return-title">Return to title</button></main>`;
      root.querySelector('.return-title')!.addEventListener('click', showTitle);
      window.close();
    });
  };

  root.innerHTML = `<main class="startup-screen studio-intro" aria-label="Oakawol Studios intro">
    <div class="studio-scene">
      <div class="studio-monogram" aria-hidden="true"><span>O</span><i></i></div>
      <h1 class="studio-name">Oakawol<span> Studios</span></h1>
      <div class="studio-line" aria-hidden="true"></div>
    </div>
    <button type="button" class="skip-intro">Skip intro <span aria-hidden="true">↗</span></button>
  </main>`;
  const intro = root.querySelector<HTMLElement>('.studio-intro')!;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    window.removeEventListener('keydown', skipKey);
    showTitle();
  };
  const skipKey = (event: KeyboardEvent) => {
    if (['Enter', ' ', 'Escape'].includes(event.key)) { event.preventDefault(); finish(); }
  };
  const timer = window.setTimeout(finish, 2600);
  intro.addEventListener('click', finish, { once: true });
  window.addEventListener('keydown', skipKey);
}
