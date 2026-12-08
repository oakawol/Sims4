import Database from 'better-sqlite3';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CommandResult, WorldState } from '../shared/types.js';

export interface Session { roomId: string; playerId: string; token?: string }
export class Store {
  readonly db: Database.Database;
  constructor(filename = process.env.DATA_FILE || 'data/indore.sqlite') {
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
    this.db = new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, state TEXT NOT NULL, saved_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), player_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ai_usage (project TEXT NOT NULL, model TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(project,model,day));
      CREATE TABLE IF NOT EXISTS ai_calls (project TEXT NOT NULL, model TEXT NOT NULL, at INTEGER NOT NULL, tokens INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ai_calls_window ON ai_calls(project,model,at);
      CREATE TABLE IF NOT EXISTS action_receipts (id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), created_at INTEGER NOT NULL, resultJSON TEXT);
    `);
    this.db.transaction(() => {
      const columns = this.db.pragma('table_info(action_receipts)') as { name: string }[];
      if (!columns.some(column => column.name === 'resultJSON')) this.db.exec('ALTER TABLE action_receipts ADD COLUMN resultJSON TEXT');
    })();
  }
  save(state: WorldState, receipt?: string, result?: CommandResult) {
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO rooms(id,state,saved_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,saved_at=excluded.saved_at')
        .run(state.roomId, JSON.stringify(state), Date.now());
      if (receipt) this.db.prepare(`INSERT INTO action_receipts(id,room_id,created_at,resultJSON) VALUES(?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET resultJSON=COALESCE(action_receipts.resultJSON,excluded.resultJSON)`)
        .run(receipt, state.roomId, Date.now(), result ? JSON.stringify(result) : null);
    })();
  }
  hasReceipt(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM action_receipts WHERE id=?').get(id);
  }
  receiptResult(id: string): CommandResult | undefined {
    const row = this.db.prepare('SELECT resultJSON FROM action_receipts WHERE id=?').get(id) as { resultJSON: string | null } | undefined;
    if (!row?.resultJSON) return undefined;
    try {
      const parsed: unknown = JSON.parse(row.resultJSON);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
      const result = parsed as Record<string, unknown>;
      if (result.type !== 'commandResult' || typeof result.requestId !== 'string' || typeof result.ok !== 'boolean'
        || result.text !== undefined && typeof result.text !== 'string') return undefined;
      return { type: 'commandResult', requestId: result.requestId, ok: result.ok, ...(result.text === undefined ? {} : { text: result.text }) };
    } catch { return undefined; }
  }
  load(id: string): WorldState | undefined {
    const row = this.db.prepare('SELECT state FROM rooms WHERE id=?').get(id) as { state: string } | undefined;
    if (!row) return undefined;
    const state = JSON.parse(row.state) as WorldState;
    if (!state.players || !state.npcs || !Number.isFinite(state.minutes)) throw new Error('Unsupported or damaged world save');
    return state;
  }
  createSession(roomId: string, playerId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO sessions(token_hash,room_id,player_id,created_at) VALUES(?,?,?,?)')
      .run(this.hash(token), roomId, playerId, Date.now());
    return token;
  }
  session(token: string): Session | undefined {
    if (!/^[\w-]{40,64}$/.test(token)) return undefined;
    return this.db.prepare('SELECT room_id AS roomId, player_id AS playerId FROM sessions WHERE token_hash=?').get(this.hash(token)) as Session | undefined;
  }
  usage(project: string, model: string, day: string): number {
    const row = this.db.prepare('SELECT calls FROM ai_usage WHERE project=? AND model=? AND day=?').get(project, model, day) as { calls: number } | undefined;
    return row?.calls || 0;
  }
  reserve(project: string, model: string, day: string, tokens: number) {
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO ai_usage(project,model,day,calls,tokens) VALUES(?,?,?,1,?) ON CONFLICT(project,model,day) DO UPDATE SET calls=calls+1,tokens=tokens+excluded.tokens')
        .run(project, model, day, tokens);
      this.db.prepare('INSERT INTO ai_calls(project,model,at,tokens) VALUES(?,?,?,?)').run(project, model, Date.now(), tokens);
      this.db.prepare('DELETE FROM ai_calls WHERE at<?').run(Date.now() - 120000);
    })();
  }
  recent(project: string, model: string): { at: number; tokens: number }[] {
    return this.db.prepare('SELECT at,tokens FROM ai_calls WHERE project=? AND model=? AND at>?').all(project, model, Date.now() - 60000) as { at: number; tokens: number }[];
  }
  /** Expire old sessions/legacy receipts; command results survive for the room's lifetime. */
  cleanup(activeRoomIds: Iterable<string> = [], now = Date.now(), retentionMs = 90 * 24 * 60 * 60 * 1000) {
    const active = [...new Set(activeRoomIds)];
    const placeholders = active.map(() => '?').join(',');
    const activeClause = active.length ? `room_id NOT IN (${placeholders})` : '1=1';
    const cutoff = now - Math.max(0, retentionMs);
    this.db.transaction(() => {
      this.db.prepare(`DELETE FROM action_receipts
        WHERE room_id NOT IN (SELECT id FROM rooms)
           OR (created_at < ? AND resultJSON IS NULL AND ${activeClause})`).run(cutoff, ...active);
      this.db.prepare(`DELETE FROM sessions
        WHERE room_id NOT IN (SELECT id FROM rooms)
           OR (created_at < ? AND ${activeClause}
               AND room_id IN (SELECT id FROM rooms WHERE saved_at < ?))`).run(cutoff, ...active, cutoff);
    })();
  }
  close() { this.db.close(); }
  private hash(token: string) { return createHash('sha256').update(token).digest('hex'); }
}
