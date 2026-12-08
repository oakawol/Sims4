import type { ClientApi, Command, WorldSnapshot, WorldState } from '../shared/types';

export const CHAT_REPLY_TIMEOUT_MS = 40000;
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
  notices: ((text: string) => void)[] = [];
  pending = new Map<string, PendingChat>();
  reconnectTimer?: ReturnType<typeof setTimeout>;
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
  open() {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer=undefined; }
    this.status='connecting';
    const socket=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/ws?token=${encodeURIComponent(this.session.token)}`);
    this.socket=socket;
    socket.onopen=()=>{ if (this.socket===socket) { this.status='connected'; this.notifyConnection(); } };
    socket.onmessage=event=>{
      if (this.socket!==socket) return;
      try {
        const data=JSON.parse(event.data);
        if (data.type==='snapshot') {
          this.state=data.state; this.playerId=data.playerId || this.playerId;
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
          for (const listener of this.listeners) listener(data);
        }
        if (data.type==='notice') for (const listener of this.notices) listener(String(data.text));
        if (data.type==='chatComplete') this.finishChat(data.requestId,data.error);
      } catch (error) { console.warn('Could not read server message',error); }
    };
    socket.onclose=event=>{
      if (this.socket!==socket) return;
      this.status='reconnecting';
      if (event.code===4001 || event.code===4002 || event.code===4003) {
        for (const id of this.pending.keys()) this.finishChat(id,'Connection interrupted. Reconnect before sending again.');
        this.status=event.code===4002?'open in another tab':'session expired';
        for (const listener of this.notices) listener(event.code===4002?'This life is open in another tab. Reload here to take over.':'Session expired. Reload and join your town again.');
        this.notifyConnection(); return;
      }
      this.notifyConnection();
      this.reconnectTimer=setTimeout(()=>this.open(),1800);
    };
  }
  getState() { return this.state; }
  getPlayerId() { return this.playerId; }
  getConnection() { return this.status; }
  send(command:Command) {
    if (this.socket?.readyState===WebSocket.OPEN) this.socket.send(JSON.stringify({type:'command',command,requestId:crypto.randomUUID()}));
  }
  onSnapshot(listener:(snapshot:WorldSnapshot)=>void) { this.listeners.push(listener); if (this.state) listener({state:this.state,playerId:this.playerId}); }
  onNotice(listener:(text:string)=>void) { this.notices.push(listener); }
  chat(npcId:string,text:string,channel:'nearby'|'phone') {
    return new Promise<void>((resolve,reject)=>{
      const socket=this.socket;
      if (socket?.readyState!==WebSocket.OPEN) { reject(new Error('Reconnect to send a message.')); return; }
      const requestId=crypto.randomUUID();
      const timer=setTimeout(()=>this.finishChat(requestId,'The reply did not arrive. Please try again.'),CHAT_REPLY_TIMEOUT_MS);
      const request={npcId,text,channel,resolve,reject,timer};
      this.pending.set(requestId,request);
      this.sendChat(requestId,request);
    });
  }
}
