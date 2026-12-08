import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_REPLY_TIMEOUT_MS, COMMAND_REPLY_TIMEOUT_MS, Connection } from '../client/connection';
import type { AcknowledgedCommand, Actor, Message, WorldState } from '../shared/types';

class Socket {
  static OPEN=1;
  static instances:Socket[]=[];
  readyState=0;
  onopen?:()=>void;
  onmessage?:(event:{data:string})=>void;
  onclose?:(event:{code:number})=>void;
  sent:any[]=[];
  fails=false;
  constructor(public url:string){Socket.instances.push(this);}
  connect(){this.readyState=1;this.onopen?.();}
  receive(packet:unknown){this.onmessage?.({data:JSON.stringify(packet)});}
  close(code=1006){this.readyState=3;this.onclose?.({code});}
  send(raw:string){if(this.fails)throw new Error('WebSocket send failed');this.sent.push(JSON.parse(raw));}
}
const transcript=(messages:Message[]=[],players:string[]=[]):WorldState=>({
  roomId:'TOWN22',name:'Town',hostId:'player',minutes:500,speed:0,revision:0,
  messages,players:Object.fromEntries(['player',...players].map(id=>[id,{id} as Actor])),npcs:{rahul:{id:'rahul'} as Actor},
  vehicles:[],animals:[],appointments:[],news:[],incidents:[],furniture:{},stock:{},ledger:[],eventsEnabled:false,lastEventDay:0,pvp:false,
});

describe('acknowledged gameplay commands through the browser connection',()=>{
  it('resends unfinished food and email requests with their original IDs and resolves each acknowledgment once',async()=>{
    const commands:AcknowledgedCommand[]=[{type:'foodOrder',item:'pizza',quantity:1},{type:'workEmailReply',emailId:'contract',text:'I will report for duty.'}];
    for(const command of commands){
      const {connection,socket}=fixture(),result=connection.request(command),original=socket.sent.at(-1);
      await expect(connection.request(command)).rejects.toThrow('still waiting');
      socket.close();await vi.advanceTimersByTimeAsync(1800);
      const replacement=Socket.instances.at(-1)!;replacement.connect();
      expect(replacement.sent).toHaveLength(0);
      replacement.receive({type:'snapshot',state:transcript(),playerId:'player'});
      expect(replacement.sent).toEqual([original]);
      socket.receive({type:'commandResult',requestId:original.requestId,ok:false,text:'Old socket'});
      expect(connection.pendingCommands.size).toBe(1);
      const acknowledgment={type:'commandResult',requestId:original.requestId,ok:true,text:'Confirmed'};
      replacement.receive(acknowledgment);await expect(result).resolves.toEqual(acknowledgment);
      replacement.receive({...acknowledgment,ok:false});
      expect(connection.pendingCommands.size).toBe(0);expect(vi.getTimerCount()).toBe(0);connection.destroy();
    }
  });
  it('reuses timed-out request IDs for manual retry and rejects pending work on terminal close or destruction',async()=>{
    const {connection,socket}=fixture(),command:AcknowledgedCommand={type:'foodOrder',item:'pizza',quantity:1};
    const waiting=connection.request(command),timedOut=expect(waiting).rejects.toThrow('not confirmed'),original=socket.sent.at(-1);
    await vi.advanceTimersByTimeAsync(COMMAND_REPLY_TIMEOUT_MS);await timedOut;
    const retry=connection.request(command);expect(socket.sent.at(-1)).toEqual(original);
    const declined=expect(retry).rejects.toThrow('Connection interrupted');socket.close(4002);await declined;
    await expect(connection.request(command)).rejects.toThrow('Reconnect');
    const sent=socket.sent.length;connection.send({type:'work'});expect(socket.sent).toHaveLength(sent);
    expect(connection.pendingCommands.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
    const fresh=fixture(),pending=fresh.connection.request({type:'workEmailReply',emailId:'contract',text:'Draft'});
    const cancelled=expect(pending).rejects.toThrow('Connection closed');fresh.connection.destroy();await cancelled;
    expect(fresh.connection.pendingCommands.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
    fresh.connection.open();expect(Socket.instances).toHaveLength(2);
  });
});
const entry=(requestId:string,changes:Partial<Message>={}):Message=>({id:'reply-'+requestId,requestId,from:'rahul',to:'player',text:'Hello!',at:500,channel:'nearby',source:'ai',...changes});
function fixture(){
  const connection=new Connection({token:'session',roomId:'TOWN22',playerId:'player',code:'TOWN22'});
  const socket=Socket.instances.at(-1)!;socket.connect();
  socket.receive({type:'snapshot',state:transcript(),playerId:'player'});
  return {connection,socket};
}
beforeEach(()=>{vi.useFakeTimers();Socket.instances=[];vi.stubGlobal('WebSocket',Socket);vi.stubGlobal('location',{protocol:'http:',host:'town.test'});});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});

describe('chat delivery through the browser connection',()=>{
  it('completes a request once and removes its reply timer',async()=>{
    const {connection,socket}=fixture();
    const result=connection.chat('rahul','Hello','nearby'),request=socket.sent.at(-1);
    expect(connection.pending.size).toBe(1);
    socket.receive({type:'chatComplete',requestId:request.requestId});
    await expect(result).resolves.toBeUndefined();expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
    socket.receive({type:'chatComplete',requestId:request.requestId,error:'late error'});
    expect(connection.pending.size).toBe(0);
  });
  it('shows a server decline and lets the next message be sent',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const rejected=expect(result).rejects.toThrow('Walk closer');
    socket.receive({type:'chatComplete',requestId:socket.sent.at(-1).requestId,error:'Walk closer to speak.'});
    await rejected;expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
    const retry=connection.chat('rahul','Hello again','nearby');
    socket.receive({type:'chatComplete',requestId:socket.sent.at(-1).requestId});
    await retry;
  });
  it('clears waiting when the exact durable NPC reply arrives even if chatComplete is missing',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const requestId=socket.sent.at(-1).requestId;
    socket.receive({type:'snapshot',state:transcript([entry(requestId)]),playerId:'player'});
    await expect(result).resolves.toBeUndefined();expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps waiting for a reply after the outgoing NPC message is saved',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const requestId=socket.sent.at(-1).requestId;
    socket.receive({type:'snapshot',state:transcript([entry(requestId,{from:'player',to:'rahul',text:'Hello'})]),playerId:'player'});
    expect(connection.pending.size).toBe(1);
    socket.receive({type:'snapshot',state:transcript([entry(requestId)]),playerId:'player'});
    await result;expect(connection.pending.size).toBe(0);
  });
  it.each([
    {requestId:'older-request'}, {from:'priya'}, {to:'another-player'}, {channel:'phone' as const}, {requestId:undefined},
  ])('does not acknowledge a different reply: %j',async changes=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const requestId=socket.sent.at(-1).requestId;
    socket.receive({type:'snapshot',state:transcript([entry(requestId,changes)]),playerId:'player'});
    expect(connection.pending.size).toBe(1);
    socket.receive({type:'chatComplete',requestId});await result;
  });
  it('acknowledges an actual player message when its outgoing transcript is delivered',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('friend','Hello','phone');
    const requestId=socket.sent.at(-1).requestId;
    socket.receive({type:'snapshot',state:transcript([entry(requestId,{from:'player',to:'friend',channel:'phone'})],['friend']),playerId:'player'});
    await result;expect(connection.pending.size).toBe(0);
  });
  it('bounds missing replies without guessing that a model quota was hit',async()=>{
    const {connection}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const rejected=expect(result).rejects.toThrow('The reply did not arrive. Please try again.');
    await vi.advanceTimersByTimeAsync(CHAT_REPLY_TIMEOUT_MS);
    await rejected;expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
  });
  it('cleans up a synchronous send failure rather than leaving a reply timer behind',async()=>{
    const {connection,socket}=fixture();socket.fails=true;
    await expect(connection.chat('rahul','Hello','nearby')).rejects.toThrow('could not be sent');
    expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
  });
  it('resumes an interrupted request with the same ID and ignores callbacks from its old socket',async()=>{
    const {connection,socket}=fixture(),first=connection.chat('rahul','First','nearby');
    const original=socket.sent.at(-1);socket.close();
    expect(connection.pending.size).toBe(1);expect(connection.getConnection()).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1800);
    const replacement=Socket.instances.at(-1)!;replacement.connect();
    expect(replacement.sent).toHaveLength(0);
    replacement.receive({type:'snapshot',state:transcript(),playerId:'player'});
    expect(replacement.sent).toEqual([original]);
    socket.receive({type:'chatComplete',requestId:original.requestId});socket.close();
    expect(connection.getConnection()).toBe('connected');expect(connection.pending.size).toBe(1);
    replacement.receive({type:'snapshot',state:transcript([entry(original.requestId)]),playerId:'player'});
    await first;expect(connection.pending.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
  });
  it('reconciles completed replies before resending after a reconnect',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby'),requestId=socket.sent.at(-1).requestId;
    socket.close();await vi.advanceTimersByTimeAsync(1800);
    const replacement=Socket.instances.at(-1)!;replacement.connect();
    replacement.receive({type:'snapshot',state:transcript([entry(requestId)]),playerId:'player'});
    await result;expect(replacement.sent).toHaveLength(0);expect(connection.pending.size).toBe(0);
  });
  it('keeps the original overall deadline through reconnects',async()=>{
    const {connection,socket}=fixture(),result=connection.chat('rahul','Hello','nearby');
    const rejected=expect(result).rejects.toThrow('reply did not arrive');
    await vi.advanceTimersByTimeAsync(CHAT_REPLY_TIMEOUT_MS-5000);socket.close();
    await vi.advanceTimersByTimeAsync(1800);
    const replacement=Socket.instances.at(-1)!;replacement.connect();
    replacement.receive({type:'snapshot',state:transcript(),playerId:'player'});
    await vi.advanceTimersByTimeAsync(3200);await rejected;expect(connection.pending.size).toBe(0);
  });
  it('does not schedule a reconnect when the session was replaced by another tab',async()=>{
    const {connection,socket}=fixture();socket.close(4002);
    expect(connection.getConnection()).toBe('open in another tab');
    await expect(connection.chat('rahul','Hello','nearby')).rejects.toThrow('Reconnect');
    expect(vi.getTimerCount()).toBe(0);
  });
});
