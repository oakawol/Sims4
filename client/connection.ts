import type { AcknowledgedCommand, ClientApi, Command, CommandResult, WorldSnapshot, WorldState } from '../shared/types';
import { applyMovementPacket, isMovementPacket, type MovementPacket } from '../shared/movement-sync';
import { expandFurniturePropDelta } from '../shared/furniture-delta';

export const CHAT_REPLY_TIMEOUT_MS = 40000;
export const COMMAND_REPLY_TIMEOUT_MS = 40000;
/** randomUUID is restricted to secure contexts; ordinary Wi-Fi HTTP still has Web Crypto. */
export function requestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
interface PendingCommand {
  command: AcknowledgedCommand; key: string;
  resolve: (result: CommandResult) => void; reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>; socket?: WebSocket;
}
interface PendingChat {
  npcId:string; text:string; channel:'nearby'|'phone'; resolve:()=>void; reject:(error:Error)=>void;
  timer:ReturnType<typeof setTimeout>;
  socket?:WebSocket;
}

/** One live socket owns its requests; durable, correlated replies also acknowledge delivery. */
export class Connection implements ClientApi {
  state?: WorldState;
  playerId = '';
  socket?: WebSocket;
  status = 'connecting';
  listeners: ((snapshot: WorldSnapshot) => void)[] = [];
  movementListeners: ((packet: MovementPacket, structural: boolean) => void)[] = [];
  private lastMovementSeq = 0;
  notices: ((text: string) => void)[] = [];
  pending = new Map<string, PendingChat>();
  readonly pendingCommands = new Map<string, PendingCommand>();
  private readonly retryCommandIds = new Map<string, string>();
  reconnectTimer?: ReturnType<typeof setTimeout>;
  private readonly queuedCommands: Command[] = [];
  private readonly maxQueuedCommands = 32;
  private queuedNoticeShown = false;
  private destroyed = false;
  constructor(public session: { token:string; roomId:string; playerId:string; code:string }) {
    this.playerId = session.playerId; this.open();
  }
  private finishChat(requestId:string,error?:string) {
    const request=this.pending.get(requestId); if (!request) return;
    this.pending.delete(requestId); clearTimeout(request.timer);
    if (error) request.reject(new Error(error)); else request.resolve();
  }
  private sendChat(requestId:string,request:PendingChat) {
    const socket=this.socket;
    if (socket?.readyState!==WebSocket.OPEN || request.socket===socket) return;
    request.socket=socket;
    try { socket.send(JSON.stringify({type:'chat',npcId:request.npcId,text:request.text,channel:request.channel,requestId})); }
    catch { this.finishChat(requestId,'The message could not be sent. Reconnect and try again.'); }
  }
  private notifyConnection() {
    if (this.state) for (const listener of this.listeners) listener({state:this.state,playerId:this.playerId});
  }
  private notify(text:string) { for (const listener of this.notices) listener(text); }
  private terminal() { return this.destroyed || ['open in another tab','session expired'].includes(this.status); }
  private finishCommand(id:string,result?:CommandResult,error?:string) {
    const pending=this.pendingCommands.get(id);if(!pending)return;
    this.pendingCommands.delete(id);clearTimeout(pending.timer);
    if(result){this.retryCommandIds.delete(pending.key);pending.resolve(result);}
    else pending.reject(new Error(error || 'The action was not confirmed. Check your orders or inbox before retrying.'));
  }
  private sendRequest(id:string,pending:PendingCommand) {
    const socket=this.socket;
    if(socket?.readyState!==WebSocket.OPEN||pending.socket===socket)return;
    try { socket.send(JSON.stringify({type:'command',command:pending.command,requestId:id}));pending.socket=socket; }
    catch { this.finishCommand(id,undefined,'The action could not be sent. Your selection is saved; reconnect and try again.'); }
  }
  private queueCommand(command:Command) {
    // Movement is ephemeral: retain only its newest input while reconnecting.
    // Actions stay ordered and survive a short network interruption.
    if (command.type === 'move') {
      const index = this.queuedCommands.findIndex(item => item.type === 'move');
      if (index >= 0) { this.queuedCommands[index] = command; return; }
    }
    if (this.queuedCommands.length >= this.maxQueuedCommands) {
      const move = this.queuedCommands.findIndex(item => item.type === 'move');
      if (move >= 0) this.queuedCommands.splice(move, 1);
      else {
        this.queuedCommands.shift();
        this.notify('The connection is busy; the oldest queued action was dropped.');
      }
    }
    this.queuedCommands.push(command);
    if (command.type !== 'move' && !this.queuedNoticeShown) {
      this.queuedNoticeShown = true;
      this.notify('Action queued until the connection returns.');
    }
  }
  private sendCommand(command:Command, socket:WebSocket):boolean {
    try { socket.send(JSON.stringify({type:'command',command,requestId:requestId()})); return true; }
    catch { return false; }
  }
  private flushCommands(socket:WebSocket) {
    while (this.queuedCommands.length && this.socket === socket && socket.readyState === WebSocket.OPEN) {
      const command = this.queuedCommands.shift()!;
      if (!this.sendCommand(command,socket)) { this.queuedCommands.unshift(command); break; }
    }
    if (!this.queuedCommands.length) this.queuedNoticeShown = false;
  }
  open() {
    if (this.destroyed) return;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer=undefined; }
    this.status='connecting';
    const socket=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/ws`);
    this.socket=socket;
    socket.onopen=()=>{ if (this.socket===socket) { this.status='connected'; this.queuedNoticeShown=false; this.notifyConnection(); this.flushCommands(socket); } };
    socket.onmessage=event=>{
      if (this.socket!==socket) return;
      try {
        const data=JSON.parse(event.data);
        if (data.type==='snapshot') {
          this.state=data.state; if(this.state)this.state.furniture=expandFurniturePropDelta(this.state.furniture); this.playerId=data.playerId || this.playerId; this.lastMovementSeq = 0;
          for (const message of this.state?.messages || []) {
            if (!message.requestId) continue;
            const request=this.pending.get(message.requestId);
            if (!request || request.channel!==message.channel) continue;
            const reply=message.from===request.npcId && message.to===this.playerId;
            const playerDelivery=!!this.state?.players[request.npcId] && message.from===this.playerId && message.to===request.npcId;
            if (reply || playerDelivery) this.finishChat(message.requestId);
          }
          // A reconnect snapshot may already contain the completed response.
          // Resume only unfinished requests, with their original IDs and deadlines.
          for (const [id,request] of this.pending) this.sendChat(id,request);
          for (const [id,request] of this.pendingCommands) this.sendRequest(id,request);
          for (const listener of this.listeners) listener(data);
        }
        if (isMovementPacket(data)) {
          // 20 Hz position channel: patch poses in place and notify only the
          // renderer. Snapshot listeners (phone/HUD DOM) are not woken, so a
          // driving player no longer hitches on a full-world re-render.
          if (this.state && data.seq > this.lastMovementSeq) {
            this.lastMovementSeq = data.seq;
            const structural = applyMovementPacket(this.state, data);
            for (const listener of this.movementListeners) listener(data, structural);
          }
          return;
        }
        if (data.type==='notice') for (const listener of this.notices) listener(String(data.text));
        if (data.type==='chatComplete') this.finishChat(data.requestId,data.error);
        if (data.type==='commandResult' && typeof data.requestId==='string' && typeof data.ok==='boolean') this.finishCommand(data.requestId,data);
      } catch (error) { console.warn('Could not read server message',error); }
    };
    socket.onclose=event=>{
      if (this.socket!==socket) return;
      this.status='reconnecting';
      if (event.code===4001 || event.code===4002 || event.code===4003) {
        for (const id of this.pending.keys()) this.finishChat(id,'Connection interrupted. Reconnect before sending again.');
        for (const id of this.pendingCommands.keys()) this.finishCommand(id,undefined,'Connection interrupted. Your selection is saved; reload to take over and check your orders or inbox.');
        this.queuedCommands.length = 0;
        this.queuedNoticeShown = false;
        this.status=event.code===4002?'open in another tab':'session expired';
        this.notify(event.code===4002?'This life is open in another tab. Reload here to take over.':'Session expired. Reload and join your town again.');
        this.notifyConnection(); return;
      }
      this.notifyConnection();
      this.reconnectTimer=setTimeout(()=>this.open(),700);
    };
  }
  getState() { return this.state; }
  getPlayerId() { return this.playerId; }
  getConnection() { return this.status; }
  send(command:Command) {
    if (this.destroyed) return;
    if(this.terminal()){if(command.type!=='move')this.notify('Reconnect before taking this action.');return;}
    const socket=this.socket;
    if (socket?.readyState===WebSocket.OPEN && this.sendCommand(command,socket)) return;
    this.queueCommand(command);
  }
  request(command:AcknowledgedCommand):Promise<CommandResult> {
    if(this.terminal()||this.socket?.readyState!==WebSocket.OPEN)return Promise.reject(new Error('Reconnect before taking this action. Your selection is saved.'));
    const key=JSON.stringify(command);
    if([...this.pendingCommands.values()].some(pending=>pending.key===key))return Promise.reject(new Error('This action is still waiting for confirmation.'));
    const id=this.retryCommandIds.get(key)||requestId();
    this.retryCommandIds.set(key,id);
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.finishCommand(id,undefined,'The action was not confirmed. Your selection is saved; check your orders or inbox before retrying.'),COMMAND_REPLY_TIMEOUT_MS);
      const pending={command:structuredClone(command),key,resolve,reject,timer};
      this.pendingCommands.set(id,pending);this.sendRequest(id,pending);
    });
  }
  onSnapshot(listener:(snapshot:WorldSnapshot)=>void) {
    if (this.destroyed) return;
    this.listeners.push(listener); if (this.state) listener({state:this.state,playerId:this.playerId});
  }
  onMovement(listener:(packet:MovementPacket,structural:boolean)=>void) { if (!this.destroyed) this.movementListeners.push(listener); }
  offMovement(listener:(packet:MovementPacket,structural:boolean)=>void) {
    const index=this.movementListeners.indexOf(listener);if(index>=0)this.movementListeners.splice(index,1);
  }
  onNotice(listener:(text:string)=>void) { if (!this.destroyed) this.notices.push(listener); }
  offSnapshot(listener:(snapshot:WorldSnapshot)=>void) {
    const index=this.listeners.indexOf(listener);if(index>=0)this.listeners.splice(index,1);
  }
  offNotice(listener:(text:string)=>void) {
    const index=this.notices.indexOf(listener);if(index>=0)this.notices.splice(index,1);
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed=true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer=undefined;
    for (const id of this.pending.keys()) this.finishChat(id,'Connection closed.');
    for (const id of this.pendingCommands.keys()) this.finishCommand(id,undefined,'Connection closed.');
    this.retryCommandIds.clear();
    this.queuedCommands.length=0;
    const socket=this.socket; this.socket=undefined;
    if (socket) { socket.onopen=null; socket.onmessage=null; socket.onclose=null; socket.onerror=null; try { socket.close(); } catch {} }
    this.listeners.length=0; this.notices.length=0; this.movementListeners.length=0;
  }
  chat(npcId:string,text:string,channel:'nearby'|'phone') {
    return new Promise<void>((resolve,reject)=>{
      const socket=this.socket;
      if (socket?.readyState!==WebSocket.OPEN) { reject(new Error('Reconnect to send a message.')); return; }
      const id=requestId();
      const timer=setTimeout(()=>this.finishChat(id,'The reply did not arrive. Please try again.'),CHAT_REPLY_TIMEOUT_MS);
      const request={npcId,text,channel,resolve,reject,timer};
      this.pending.set(id,request);
      this.sendChat(id,request);
    });
  }
}
