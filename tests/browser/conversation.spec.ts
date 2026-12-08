import { openNewSave } from './startup';
import { expect, test, type Page } from '@playwright/test';

async function mountConversation(page: Page, realTransport = false) {
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:5173\/\?token=[^&]+$/, () => {});
  await page.goto('/'); await openNewSave(page);
  await page.evaluate(async (realTransport) => {
    const load = new Function('path', 'return import(path)');
    const [{ GameUI }, { Simulation }, { Connection }] = await Promise.all([load('/client/ui.ts'), load('/shared/sim.ts'), load('/client/connection.ts')]);
    const simulation = new Simulation(); simulation.addPlayer('ui-tester', 'Aviral', 'male');
    const state = simulation.state, player = state.players['ui-tester'], npc = state.npcs.rahul;
    npc.zone = player.zone; npc.x = player.x + 1; npc.y = player.y; state.speed = 0;
    const listeners: Function[] = [], commands: unknown[] = [];
    let pending: { resolve: () => void; reject: (error: Error) => void } | undefined;
    const control: any = {
      state, npc, player, commands, ai: { enabled: true, queued: 0, models: [], status: 'unverified' },
      emit: () => listeners.forEach(fn => fn({ state, playerId: player.id, ai: control.ai })),
      resolve: () => {
        state.messages.push({ id: crypto.randomUUID(), requestId:control.pendingPacket?.requestId, from: npc.id, to: player.id, text: 'Good to see you! I have been working at the office.', channel: 'nearby', source: 'ai', at: state.minutes });
        control.emit(); pending?.resolve(); pending = undefined;
      },
      reject: () => { pending?.reject(new Error('Connection interrupted. Please reconnect.')); pending = undefined; },
    };
    let api:any = {
      getState: () => state, getPlayerId: () => player.id, getConnection: () => 'connected',
      onSnapshot: (fn: Function) => listeners.push(fn), onNotice: () => {}, send: (command: unknown) => commands.push(command),
      chat: (id: string, text: string, channel: string) => {
        state.messages.push({ id: crypto.randomUUID(), from: player.id, to: id, text, channel, at: state.minutes }); control.emit();
        return new Promise<void>((resolve, reject) => { pending = { resolve, reject }; });
      },
    };
    if (realTransport) {
      control.transportSockets=[];
      class TranscriptSocket {
        static OPEN=1;
        readyState=0;
        onopen?:()=>void;
        onmessage?:(event:{data:string})=>void;
        onclose?:(event:{code:number})=>void;
        constructor(){control.transportSockets.push(this);}
        connect(){this.readyState=1;this.onopen?.();}
        close(){this.readyState=3;this.onclose?.({code:1006});}
        send(raw:string){
          const packet=JSON.parse(raw);
          if(packet.type==='command')commands.push(packet.command);
          if(packet.type==='chat'){
            control.pendingPacket=packet;
            if(!state.messages.some((message:any)=>message.requestId===packet.requestId&&message.from===player.id))
              state.messages.push({id:crypto.randomUUID(),requestId:packet.requestId,from:player.id,to:packet.npcId,text:packet.text,channel:packet.channel,at:state.minutes});
            control.emit();
          }
        }
      }
      (window as any).WebSocket=TranscriptSocket;
      api=new Connection({token:'fixture',roomId:state.roomId,playerId:player.id,code:state.roomId});
      control.emit=()=>control.transportSockets.at(-1).onmessage?.({data:JSON.stringify({type:'snapshot',state,playerId:player.id,ai:control.ai})});
      control.transportSockets.at(-1).connect();
      control.api=api;
    }
    new GameUI(api); (window as any).__CHAT_TEST__ = control; control.emit();
    window.dispatchEvent(new CustomEvent('select-npc', { detail: npc.id }));
  },realTransport);
}

test('in-person conversations show actual character art, messages and replies before sharing numbers', async ({ page }) => {
  await mountConversation(page);
  const panel = page.locator('#person-panel'), input = panel.getByRole('textbox', { name: 'Talk to Rahul Mehta' });
  const image = panel.locator('.person-profile img');
  await expect(image).toBeVisible();
  expect(await image.evaluate((el: HTMLImageElement) => ({ width: el.naturalWidth, height: el.naturalHeight }))).toEqual({ width: 16, height: 32 });
  expect(await panel.locator('.sprite-avatar').evaluate(el => getComputedStyle(el, '::before').content)).toBe('none');
  await expect(panel.getByRole('button', { name: 'Ask for number' })).toBeDisabled();
  await expect(panel.locator('.contact-hint')).toContainText('friendly conversations over time');
  await expect(panel.locator('.conversation-mode')).toContainText('connection checked');
  await page.getByRole('button', { name: 'Say hello', exact: true }).click();
  await expect(panel.locator('.message-out')).toContainText("Hi, I'm Aviral");
  await expect(panel.getByRole('status', { name: 'Waiting for a reply' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Speak', exact: true })).toBeDisabled();
  await input.fill('What do you enjoy about living here?');
  await page.evaluate(() => (window as any).__CHAT_TEST__.resolve());
  await expect(panel.locator('.message-in')).toContainText('Good to see you!');
  await expect(panel.locator('.message-in small')).toContainText('AI');
  await expect(input).toHaveValue('What do you enjoy about living here?');
  await expect(input).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Speak', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__CHAT_TEST__.commands)).toEqual([{ type: 'conversation', npcId: 'rahul', active: true }]);
  await page.screenshot({ path: `test-results/conversation-${test.info().project.name}.png` });
  await panel.getByRole('button', { name: 'Close person' }).click();
  expect(await page.evaluate(() => (window as any).__CHAT_TEST__.commands.at(-1))).toEqual({ type: 'conversation', npcId: 'rahul', active: false });
});

test('chat failures stay visible, preserve the message and phone drafts survive navigation', async ({ page }) => {
  await mountConversation(page);
  const panel = page.locator('#person-panel'), input = panel.getByRole('textbox', { name: 'Talk to Rahul Mehta' });
  await input.fill('Can we talk about the neighbourhood?');
  await input.press('Enter');
  await page.evaluate(() => {
    const test = (window as any).__CHAT_TEST__;
    test.ai = { ...test.ai, status: 'fallback', reason: 'Google AI temporarily unavailable (high demand).' }; test.emit(); test.reject();
  });
  await expect(panel.getByRole('alert')).toContainText('Connection interrupted');
  await expect(panel.locator('.conversation-mode')).toContainText('Google AI temporarily unavailable (high demand)');
  await expect(input).toHaveValue('Can we talk about the neighbourhood?');
  await expect(panel.getByRole('button', { name: 'Speak', exact: true })).toBeEnabled();
  await page.evaluate(() => {
    const test = (window as any).__CHAT_TEST__; test.player.contacts.push(test.npc.id); test.emit();
  });
  await page.getByRole('button', { name: 'Open phone', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__CHAT_TEST__.commands.at(-1))).toEqual({ type: 'conversation', npcId: 'rahul', active: false });
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await page.locator('.contact-row[data-id="rahul"]').click();
  const compose = page.getByRole('textbox', { name: 'Message to Rahul Mehta' });
  await compose.fill('Saving this message for later.');
  await page.getByRole('button', { name: 'Back to conversations' }).click();
  await page.locator('.contact-row[data-id="rahul"]').click();
  await expect(compose).toHaveValue('Saving this message for later.');
});

test('a reconnect resumes the same chat and its reply clears typing without a completion packet',async({page})=>{
  await mountConversation(page,true);
  const panel=page.locator('#person-panel'),input=panel.getByRole('textbox',{name:'Talk to Rahul Mehta'});
  await input.fill('How are you today?');await input.press('Enter');
  const waiting=panel.getByRole('status',{name:'Waiting for a reply'});
  await expect(waiting).toContainText('Replying');
  await input.fill('I am glad you replied.');
  await page.evaluate(()=>{
    const t=(window as any).__CHAT_TEST__;
    t.state.messages.push({id:'old-reply',requestId:'older-request',from:t.npc.id,to:t.player.id,text:'An earlier conversation.',at:t.state.minutes,channel:'nearby',source:'ai'});t.emit();
    t.originalRequest=t.pendingPacket.requestId;
    t.transportSockets.at(-1).close();
  });
  await expect(waiting).toContainText('Reconnecting');
  await expect.poll(()=>page.evaluate(()=>(window as any).__CHAT_TEST__.transportSockets.length)).toBe(2);
  await page.evaluate(()=>{const t=(window as any).__CHAT_TEST__;t.transportSockets.at(-1).connect();t.emit();});
  await expect(waiting).toContainText('Replying');
  expect(await page.evaluate(()=>{const t=(window as any).__CHAT_TEST__;return {same:t.originalRequest===t.pendingPacket.requestId,copies:t.state.messages.filter((m:any)=>m.requestId===t.originalRequest&&m.from===t.player.id).length};})).toEqual({same:true,copies:1});
  await page.evaluate(()=>(window as any).__CHAT_TEST__.resolve());
  await expect(panel.locator('.message-in').last()).toContainText('Good to see you');
  await expect(waiting).toBeHidden();
  await expect(panel.getByRole('button',{name:'Speak',exact:true})).toBeEnabled();
  await expect(input).toHaveValue('I am glad you replied.');
  expect(await page.evaluate(()=>(window as any).__CHAT_TEST__.api.pending.size)).toBe(0);
  await page.locator('#person-panel').screenshot({path:`artifacts/chat-delivery-${test.info().project.name}.png`,animations:'disabled'});
});

test('profile portrait pixels match the front-facing sprite used in the world', async ({ page }) => {
  await page.goto('/'); await openNewSave(page);
  await page.getByRole('button', { name: 'Start a new life' }).click();
  await page.waitForFunction(() => {
    const app = (window as any).__INDORE__;
    return app?.game.scene.getScene('town')?.actors?.has(app.api.getPlayerId());
  });
  const image = page.locator('#player-avatar img'); await expect(image).toBeVisible();
  const matches = await image.evaluate((portrait: HTMLImageElement) => {
    const app = (window as any).__INDORE__, actor = app.api.getState().players[app.api.getPlayerId()];
    const texture = app.game.scene.getScene('town').textures.get(`lime-run-${actor.id}-${actor.color}`);
    const world = document.createElement('canvas'); world.width = 16; world.height = 32;
    const ctx = world.getContext('2d')!; ctx.drawImage(texture.getSourceImage(), 18 * 16, 0, 16, 32, 0, 0, 16, 32);
    const expected = ctx.getImageData(0, 0, 16, 32).data;
    ctx.clearRect(0, 0, 16, 32); ctx.drawImage(portrait, 0, 0);
    const actual = ctx.getImageData(0, 0, 16, 32).data;
    return actual.every((value, i) => value === expected[i]);
  });
  expect(matches).toBe(true);
});
