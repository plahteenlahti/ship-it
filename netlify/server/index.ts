// Ship It game server. Runs as a Netlify Server: one long-lived Node
// process that keeps every room in memory and holds a WebSocket per player.
// Netlify Blobs keeps a copy of each room so games survive a redeploy or restart.
// Netlify Database keeps every finished game's score for the world ranking.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { getStore } from '@netlify/blobs';
import { getDatabase } from '@netlify/database';
import { onHealthCheck, onShutdown, type Config } from '@netlify/server';
import { WebSocketServer, type WebSocket } from 'ws';
import { AVATAR_HOSTS, MAX_PLAYERS, ROUNDS, SHOT_HOSTS } from '../../src/game/board';
import {
  GameError,
  act,
  addPlayer,
  animationTime,
  botAction,
  byId,
  cleanAvatar,
  current,
  freePiece,
  idleAction,
  newGame,
  removePlayer,
  setPiece,
  startGame,
} from '../../src/game/engine';
import { tagOf } from '../../src/game/ranking';
import type { Action, Boards, ClientMsg, Ev, GameState, RankNote, ScoreRow, ServerMsg, Standing } from '../../src/game/types';

export const config: Config = {
  path: '/api/*',
  // Rooms live in this instance's memory, so every player must reach the same one.
  scale: { max: 1 },
};

const TURN_MS = 60_000;
const AWAY_MS = 3_500;
const BOT_MS = 700;
const ROUND_OPTIONS = [ROUNDS];
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const MAX_ROOMS = 400;
const STARTED = Date.now();
const INSTANCE = randomBytes(3).toString('hex');

interface Room {
  s: GameState;
  tokens: Record<string, string>; // player id -> secret that lets a browser reclaim its seat
  socks: Map<WebSocket, string | null>; // socket -> player id, null for spectators
  timer: ReturnType<typeof setTimeout> | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  busyUntil: number; // when browsers finish animating the last batch of events
  touched: number;
  nextId: number;
  idle: Record<string, number>; // consecutive timeouts per player
  pids: Record<string, string>; // player id -> hash of the browser's id, for the world ranking
  moves: Record<string, { own: number; auto: number }>; // this game: moves a seat made itself, and moves the server made for it
  ranks: Record<string, RankNote>; // this game's ranking result per player, sent again when they reconnect
}

const rooms = new Map<string, Room>();
const where = new WeakMap<WebSocket, Room>();

// ---------- persistence (Netlify Blobs) ----------

let blobsDisabled = false;
function store() {
  if (blobsDisabled) return null;
  try {
    return getStore({ name: 'rooms', consistency: 'strong' });
  } catch {
    blobsDisabled = true;
    console.log('[shipit] Netlify Blobs is not available here, rooms are kept in memory only.');
    return null;
  }
}

async function saveRoom(room: Room) {
  const st = store();
  if (!st) return;
  try {
    await st.setJSON(room.s.room, {
      s: room.s,
      tokens: room.tokens,
      nextId: room.nextId,
      pids: room.pids,
      moves: room.moves,
      saved: Date.now(),
    });
  } catch (err) {
    console.warn('[shipit] could not save room', room.s.room, String(err));
  }
}

function markDirty(room: Room) {
  room.touched = Date.now();
  if (room.saveTimer) return;
  room.saveTimer = setTimeout(() => {
    room.saveTimer = null;
    void saveRoom(room);
  }, 1000);
}

async function loadRoom(code: string): Promise<Room | null> {
  const st = store();
  if (!st) return null;
  try {
    const data = (await st.get(code, { type: 'json' })) as {
      s: GameState;
      tokens: Record<string, string>;
      nextId: number;
      pids?: Room['pids'];
      moves?: Room['moves'];
    } | null;
    if (!data?.s) return null;
    const existing = rooms.get(code);
    if (existing) return existing;
    data.s.players.forEach((p) => (p.connected = p.bot));
    data.s.deadline = 0;
    // Rooms saved by an older version: no hand-moved pieces, one game length, and everyone needs a piece.
    if ((data.s.step as string) === 'move') data.s.step = 'roll';
    data.s.maxRounds = ROUNDS;
    for (const p of data.s.players) {
      if (!Number.isInteger(p.piece)) p.piece = freePiece(data.s, undefined, p.id);
      p.avatar = cleanAvatar(p.avatar);
    }
    const room: Room = {
      s: data.s,
      tokens: data.tokens ?? {},
      socks: new Map(),
      timer: null,
      saveTimer: null,
      busyUntil: 0,
      touched: Date.now(),
      nextId: data.nextId ?? data.s.players.length + 1,
      idle: {},
      pids: data.pids ?? {},
      moves: data.moves ?? {},
      ranks: {},
    };
    rooms.set(code, room);
    return room;
  } catch {
    return null;
  }
}

function dropRoom(room: Room) {
  if (room.timer) clearTimeout(room.timer);
  if (room.saveTimer) clearTimeout(room.saveTimer);
  rooms.delete(room.s.room);
  void store()?.delete(room.s.room).catch(() => {});
}

// ---------- world ranking (Netlify Database) ----------
//
// Every human who finishes a game gets a row in the "scores" table. The ranking
// shows each player's best game per game length. The lists live in this
// process's memory: they are read from the database once at boot and updated as
// games end, so showing them never costs a query.

const BOARD_SIZE = 100; // players kept per game length
const SOCKET_ROWS = 10; // how many of them every browser is sent

type Best = ScoreRow & { player: string };

const boards = new Map<number, Best[]>(ROUND_OPTIONS.map((n) => [n, []]));
const pendingWrites = new Set<Promise<void>>();
let boardsLoaded = false;
let hasAvatars = false; // the "avatar" column exists (it arrives with a later migration than the table)
let writable: boolean | null = null; // null until the write check has run
let health: { at: number; report: Record<string, unknown> } | null = null;
let lastPush = '';

let database: ReturnType<typeof getDatabase> | null | undefined;
function db() {
  if (database !== undefined) return database;
  try {
    database = getDatabase();
    // An idle connection that drops must not take the whole server down.
    database.pool.on('error', (err: unknown) => console.warn('[shipit] database connection dropped', String(err)));
  } catch {
    database = null;
    console.log('[shipit] Netlify Database is not available here, scores are kept in memory only.');
  }
  return database;
}

/** Run a query. The database sleeps when idle, so one slow or dropped first try gets a second go. */
async function query<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const d = db();
  if (!d) return [];
  try {
    return (await d.pool.query(text, params)).rows as T[];
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    return (await d.pool.query(text, params)).rows as T[];
  }
}

/** Once per boot: prove that a score can be written, without leaving one behind. */
async function checkWrites() {
  const d = db();
  if (!d) return;
  try {
    const client = await d.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO scores (player, name, tag, rounds, worth, credits, place, humans, bots, room)
         VALUES ('write-check', 'check', 'XXX', 8, 0, 0, 1, 1, 0, 'TEST')`,
      );
      writable = true;
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  } catch (err) {
    writable = false;
    console.warn('[shipit] the scores table cannot be written', String(err));
  }
}

/** For /api/health. Asked at most twice a minute, so a busy health page cannot keep the database working. */
async function dbHealth() {
  if (!db()) return { state: 'off' };
  if (health && Date.now() - health.at < 30_000) return health.report;
  const t0 = Date.now();
  let report: Record<string, unknown>;
  try {
    const rows = await query<{ n: number }>('SELECT count(*)::int AS n FROM scores');
    report = { state: 'ok', loaded: boardsLoaded, writable, avatars: hasAvatars, rows: rows[0]?.n ?? 0, ms: Date.now() - t0 };
  } catch (err) {
    report = { state: 'error', loaded: boardsLoaded, writable, error: String(err).slice(0, 200), ms: Date.now() - t0 };
  }
  health = { at: Date.now(), report };
  return report;
}

/** The browser's random id, hashed. Only the hash is kept, in memory and in the database. */
function hashPid(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(raw)) return null;
  return createHash('sha256').update(raw).digest('hex');
}

/** Put a score on its list if it beats that player's best. Ties keep the earlier game. */
function place(rounds: number, row: Best): boolean {
  const list = boards.get(rounds);
  if (!list) return false;
  const i = list.findIndex((r) => r.player === row.player);
  if (i >= 0) {
    if (list[i].worth >= row.worth) return false;
    list.splice(i, 1);
  }
  list.push(row);
  list.sort((a, b) => b.worth - a.worth || a.at - b.at);
  if (list.length > BOARD_SIZE) list.length = BOARD_SIZE;
  return list.includes(row);
}

function publicBoards(limit: number): Boards {
  const out: Boards = {};
  for (const [rounds, list] of boards) {
    out[rounds] = list.slice(0, limit).map(({ name, tag, worth, humans, bots, at, avatar }) => ({ name, tag, worth, humans, bots, at, avatar: avatar ?? null }));
  }
  return out;
}

/** Tell every open browser when the visible part of a list changed. */
function pushBoards() {
  const payload = JSON.stringify({ t: 'board', boards: publicBoards(SOCKET_ROWS) } satisfies ServerMsg);
  if (payload === lastPush) return;
  lastPush = payload;
  for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(payload);
}

/** Read each list from the database into memory. Safe to repeat: a player's better score always stays. */
async function readBoards() {
  const cols = await query<{ n: number }>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'scores' AND column_name = 'avatar'`);
  hasAvatars = (cols[0]?.n ?? 0) > 0;
  const avatar = hasAvatars ? 'avatar' : 'NULL::text AS avatar';
  for (const rounds of ROUND_OPTIONS) {
    const rows = await query<{ player: string; name: string; tag: string; worth: number; humans: number; bots: number; ended_at: Date; avatar: string | null }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (player) player, name, tag, worth, humans, bots, ended_at, ${avatar}
         FROM scores WHERE rounds = $1
         ORDER BY player, worth DESC, ended_at ASC
       ) best
       ORDER BY worth DESC, ended_at ASC
       LIMIT ${BOARD_SIZE}`,
      [rounds],
    );
    for (const r of rows) {
      place(rounds, { player: r.player, name: r.name, tag: r.tag, worth: r.worth, humans: r.humans, bots: r.bots, at: new Date(r.ended_at).getTime(), avatar: cleanAvatar(r.avatar) });
    }
  }
}

async function loadBoards(attempt = 0) {
  if (!db()) return;
  try {
    await readBoards();
    boardsLoaded = true;
    pushBoards();
    void checkWrites();
  } catch (err) {
    console.warn('[shipit] could not load the ranking', String(err));
    if (attempt < 6) setTimeout(() => void loadBoards(attempt + 1), 4000 * (attempt + 1)).unref();
  }
}

function saveScore(row: Best, rounds: number, credits: number, rank: number, room: string) {
  if (!db()) return;
  const values: unknown[] = [row.player, row.name, row.tag, rounds, row.worth, credits, rank, row.humans, row.bots, room, new Date(row.at)];
  if (hasAvatars) values.push(row.avatar ?? null);
  const job = query(
    `INSERT INTO scores (player, name, tag, rounds, worth, credits, place, humans, bots, room, ended_at${hasAvatars ? ', avatar' : ''})
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11${hasAvatars ? ', $12' : ''})`,
    values,
  ).then(
    () => {},
    (err) => console.warn('[shipit] could not save a score', room, String(err)),
  );
  pendingWrites.add(job);
  void job.finally(() => pendingWrites.delete(job));
}

function rankNote(rounds: number, player: string, worth: number): RankNote {
  const list = boards.get(rounds) ?? [];
  const i = list.findIndex((r) => r.player === player);
  return {
    rounds,
    worth,
    best: i >= 0 ? list[i].worth : worth,
    rank: i >= 0 ? i + 1 : null,
    floor: list.length >= BOARD_SIZE ? list[list.length - 1].worth : null,
  };
}

/**
 * A game just ended: score every human who really played it.
 * - bots and players who went broke get no score
 * - a seat the server played for more than 1 move in 4 (idle or gone) gets none
 * - one browser scores once per game, with the seat it took first
 */
function recordGame(room: Room, standings: Standing[]) {
  const s = room.s;
  const rounds = s.maxRounds;
  if (!boards.has(rounds)) return;
  const humans = s.players.filter((p) => !p.bot).length;
  const bots = s.players.length - humans;
  const seatNo = (id: string) => Number(id.slice(1)) || 0;
  const seats = s.players.filter((p) => !p.bot).sort((a, b) => seatNo(a.id) - seatNo(b.id));
  const scored = new Set<string>();
  const at = Date.now();
  room.ranks = {};
  for (const p of seats) {
    const player = room.pids[p.id];
    const rank = standings.findIndex((x) => x.id === p.id);
    if (!player || p.out || rank < 0) continue;
    const worth = standings[rank].worth;
    const m = room.moves[p.id] ?? { own: 0, auto: 0 };
    const twice = scored.has(player);
    scored.add(player);
    if (twice || m.own === 0 || m.auto * 3 > m.own) {
      room.ranks[p.id] = { ...rankNote(rounds, player, worth), skip: twice ? 'twice' : 'idle' };
      continue;
    }
    const row: Best = { player, name: p.name, tag: tagOf(player), worth, humans, bots, at, avatar: p.avatar };
    saveScore(row, rounds, standings[rank].credits, rank + 1, s.room);
    place(rounds, row);
  }
  // Ranks are read once every score of this game is on the list.
  for (const p of seats) {
    const player = room.pids[p.id];
    const rank = standings.findIndex((x) => x.id === p.id);
    if (player && !p.out && rank >= 0 && !room.ranks[p.id]) room.ranks[p.id] = rankNote(rounds, player, standings[rank].worth);
  }
  for (const [ws, pid] of room.socks) if (pid && room.ranks[pid]) send(ws, { t: 'rank', ...room.ranks[pid] });
  pushBoards();
}

/** Remove a player's scores. For the site owner: POST /api/admin/remove?tag=K7Q (&name=...) with the admin secret. */
async function removeScores(tag: string, name: string): Promise<number> {
  let removed = 0;
  const hit = (r: Best) => r.tag === tag && (!name || r.name === name);
  if (db()) {
    const rows = await query<{ id: string }>(`DELETE FROM scores WHERE tag = $1 AND ($2 = '' OR name = $2) RETURNING id`, [tag, name]);
    removed = rows.length;
  } else {
    for (const list of boards.values()) removed += list.filter(hit).length;
  }
  for (const [rounds, list] of boards) boards.set(rounds, list.filter((r) => !hit(r)));
  // Players below the old cut-off move up into the freed places.
  if (db()) await readBoards().catch((err) => console.warn('[shipit] could not refill the ranking', String(err)));
  pushBoards();
  return removed;
}

function isAdmin(header: string | undefined): boolean {
  const secret = process.env.ADMIN_SECRET;
  if (!secret || !header?.startsWith('Bearer ')) return false;
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(header.slice(7)), digest(secret));
}

// ---------- rooms ----------

function makeCode(): string {
  for (;;) {
    const bytes = randomBytes(4);
    const code = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!rooms.has(code)) return code;
  }
}

function makeRoom(): Room {
  const room: Room = {
    s: newGame(makeCode()),
    tokens: {},
    socks: new Map(),
    timer: null,
    saveTimer: null,
    busyUntil: 0,
    touched: Date.now(),
    nextId: 1,
    idle: {},
    pids: {},
    moves: {},
    ranks: {},
  };
  rooms.set(room.s.room, room);
  return room;
}

function cleanName(raw: unknown): string {
  const name = String(raw ?? '')
    .replace(/[^\p{L}\p{N} _.\-'!]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 14);
  return name || 'Player';
}

function send(ws: WebSocket, msg: ServerMsg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function syncPresence(room: Room) {
  const online = new Set(room.socks.values());
  for (const p of room.s.players) p.connected = p.bot || online.has(p.id);
  const host = byId(room.s, room.s.host);
  if (!host || !host.connected) {
    const next = room.s.players.find((p) => !p.bot && p.connected);
    if (next) room.s.host = next.id;
  }
}

function broadcast(room: Room, ev: Ev[] = []) {
  const payload = JSON.stringify({ t: 'state', s: room.s, ev } satisfies ServerMsg);
  for (const ws of room.socks.keys()) if (ws.readyState === ws.OPEN) ws.send(payload);
}

/** Decide who acts next and when: bots and absent players are played by the server. */
function schedule(room: Room) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
  const s = room.s;
  s.deadline = 0;
  if (s.phase !== 'playing' || room.socks.size === 0) return; // nobody is watching: pause
  const p = current(s);
  const now = Date.now();
  const wait = Math.max(0, room.busyUntil - now);
  const auto = p.bot || !p.connected || p.away;
  if (auto) {
    const pause = p.bot ? BOT_MS : AWAY_MS;
    room.timer = setTimeout(() => serverStep(room, p.id, () => botAction(s)), wait + pause);
  } else {
    s.deadline = now + wait + TURN_MS;
    room.timer = setTimeout(() => {
      room.idle[p.id] = (room.idle[p.id] ?? 0) + 1;
      if (room.idle[p.id] >= 2) p.away = true;
      serverStep(room, p.id, () => idleAction(s));
    }, wait + TURN_MS);
  }
}

/** A timer-driven move. It must never throw: this process serves every room. */
function serverStep(room: Room, pid: string, pick: () => Action) {
  try {
    if (room.s.phase !== 'playing' || current(room.s).id !== pid) return schedule(room);
    step(room, pid, pick(), true);
  } catch (err) {
    console.error('[shipit] server move failed', room.s.room, err);
  }
}

function step(room: Room, pid: string, action: Action, byServer = false) {
  const s = room.s;
  if (!byServer) back(room, pid);
  const ev = act(s, pid, action, Math.random);
  // Showing a site is not a move in the game; everything else counts for the ranking's 1-in-4 rule.
  if (action.t !== 'site') {
    const m = (room.moves[pid] ??= { own: 0, auto: 0 });
    if (byServer) m.auto++;
    else m.own++;
  }
  room.busyUntil = Math.max(Date.now(), room.busyUntil) + animationTime(ev);
  schedule(room);
  broadcast(room, ev);
  const win = ev.find((e) => e.k === 'win');
  if (win?.k === 'win') {
    try {
      recordGame(room, win.standings);
    } catch (err) {
      console.error('[shipit] could not record a finished game', s.room, err);
    }
  }
  markDirty(room);
}

function back(room: Room, pid: string) {
  room.idle[pid] = 0;
  const p = byId(room.s, pid);
  if (p) p.away = false;
}

function begin(room: Room) {
  const ev = startGame(room.s, Math.random);
  room.s.v++;
  room.idle = {};
  room.moves = {};
  room.ranks = {};
  room.busyUntil = Date.now() + 2600; // the board's opening camera move
  schedule(room);
  broadcast(room, ev);
  markDirty(room);
}

function seat(room: Room, ws: WebSocket, name: string, bot = false, player: string | null = null, look: { piece?: unknown; avatar?: unknown } = {}): string {
  const id = `p${room.nextId++}`;
  const p = addPlayer(room.s, id, name, bot, bot ? undefined : Number(look.piece));
  if (!bot) {
    p.avatar = cleanAvatar(look.avatar);
    room.tokens[id] = randomBytes(12).toString('hex');
    if (player) room.pids[id] = player;
    attach(room, ws, id);
  }
  return id;
}

function unseat(room: Room, pid: string) {
  removePlayer(room.s, pid);
  delete room.tokens[pid];
  delete room.pids[pid];
}

function attach(room: Room, ws: WebSocket, pid: string | null) {
  detach(ws);
  room.socks.set(ws, pid);
  where.set(ws, room);
  syncPresence(room);
}

function detach(ws: WebSocket) {
  const room = where.get(ws);
  if (!room) return;
  where.delete(ws);
  const pid = room.socks.get(ws);
  room.socks.delete(ws);
  syncPresence(room);
  if (room.s.phase === 'lobby' && pid && !byId(room.s, pid)?.connected) {
    // Give a refreshing browser a moment to reclaim the seat before freeing it.
    setTimeout(() => {
      const p = byId(room.s, pid);
      if (room.s.phase !== 'lobby' || !p || p.connected) return;
      unseat(room, pid);
      syncPresence(room);
      broadcast(room);
      markDirty(room);
    }, 20_000);
  }
  schedule(room);
  broadcast(room);
  markDirty(room);
}

async function handle(ws: WebSocket, m: ClientMsg) {
  if (m.t === 'create') {
    if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: 'The server is full right now. Try again in a minute.' });
    const room = makeRoom();
    const id = seat(room, ws, cleanName(m.name), false, hashPid(m.pid), m);
    send(ws, { t: 'joined', room: room.s.room, you: id, token: room.tokens[id] });
    const bots = Math.min(MAX_PLAYERS - 1, Math.max(0, Math.floor(Number(m.bots) || 0)));
    if (bots > 0) {
      for (let i = 0; i < bots; i++) seat(room, ws, '', true);
      return begin(room);
    }
    broadcast(room);
    return markDirty(room);
  }

  if (m.t === 'join') {
    const code = String(m.room ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const room = rooms.get(code) ?? (await loadRoom(code));
    if (!room) return send(ws, { t: 'error', msg: `No game found with the code ${code || '????'}.`, fatal: true });
    const known = m.token ? Object.keys(room.tokens).find((id) => room.tokens[id] === m.token && byId(room.s, id)) : undefined;
    if (known) {
      attach(room, ws, known);
      back(room, known);
      // Signed in (or out) since they were last here: the picture follows. A plain reconnect leaves it alone.
      if ('avatar' in m) byId(room.s, known)!.avatar = cleanAvatar(m.avatar);
      send(ws, { t: 'joined', room: code, you: known, token: room.tokens[known] });
      if (room.s.phase === 'ended' && room.ranks[known]) send(ws, { t: 'rank', ...room.ranks[known] });
    } else if (room.s.phase === 'lobby' && room.s.players.length < MAX_PLAYERS) {
      const id = seat(room, ws, cleanName(m.name), false, hashPid(m.pid), m);
      send(ws, { t: 'joined', room: code, you: id, token: room.tokens[id] });
    } else {
      attach(room, ws, null);
      send(ws, { t: 'joined', room: code, you: null, token: null });
    }
    schedule(room);
    broadcast(room);
    return markDirty(room);
  }

  const room = where.get(ws);
  if (!room) return send(ws, { t: 'error', msg: 'Join a game first.' });
  const pid = room.socks.get(ws) ?? null;
  const s = room.s;
  const isHost = !!pid && s.host === pid;

  switch (m.t) {
    case 'here':
      if (!pid) return;
      back(room, pid);
      schedule(room);
      break;
    case 'leave':
      if (s.phase === 'lobby' && pid) unseat(room, pid);
      return detach(ws);
    case 'addBot':
      if (!isHost || s.phase !== 'lobby') return;
      if (s.players.length >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'The table is full.' });
      seat(room, ws, '', true);
      break;
    case 'kick': {
      if (!isHost || s.phase !== 'lobby' || m.id === pid) return;
      for (const [sock, id] of room.socks) {
        if (id === m.id) {
          send(sock, { t: 'error', msg: 'The host removed you from this game.', fatal: true });
          room.socks.delete(sock);
          where.delete(sock);
        }
      }
      unseat(room, String(m.id));
      syncPresence(room);
      break;
    }
    case 'piece':
      // Pieces are chosen at the table, before a game or between two games.
      if (!pid || s.phase === 'playing') return;
      setPiece(s, pid, Number(m.n));
      break;
    case 'avatar': {
      // A player's Netlify picture arrived after they sat down (the page was reloaded mid-game).
      const p = pid ? byId(s, pid) : undefined;
      const next = cleanAvatar(m.url);
      if (!p || p.avatar === next) return;
      p.avatar = next;
      break;
    }
    case 'start':
      if (!isHost || s.phase !== 'lobby') return;
      return begin(room);
    case 'again':
      if (!isHost || s.phase !== 'ended') return;
      return begin(room);
    case 'roll':
    case 'buy':
    case 'pass':
    case 'build':
    case 'site':
    case 'end':
      if (!pid) return send(ws, { t: 'error', msg: 'You are watching this game.' });
      return step(room, pid, m);
    default:
      return;
  }
  s.v++;
  broadcast(room);
  markDirty(room);
}

// ---------- HTTP + WebSocket ----------

function stats() {
  let playing = 0;
  let players = 0;
  for (const room of rooms.values()) {
    if (room.s.phase === 'playing' && room.socks.size) playing++;
    players += room.socks.size;
  }
  return { instance: INSTANCE, upSeconds: Math.round((Date.now() - STARTED) / 1000), playing, players };
}

/**
 * Fetch a project screenshot from Netlify's CDN and hand it back from our own
 * origin, so the browser may draw it onto the 3D board. Only that CDN is allowed.
 */
async function proxyShot(target: string | null, res: import('node:http').ServerResponse) {
  let src: URL | null = null;
  try {
    src = new URL(String(target));
  } catch {}
  if (!src || src.protocol !== 'https:' || !(SHOT_HOSTS.includes(src.hostname) || AVATAR_HOSTS.includes(src.hostname))) {
    res.statusCode = 400;
    return res.end('Not a Netlify screenshot or profile picture');
  }
  try {
    // Profile pictures may answer with a redirect to their image host; screenshots never do.
    const upstream = await fetch(src, { signal: AbortSignal.timeout(8000), redirect: SHOT_HOSTS.includes(src.hostname) ? 'error' : 'follow' });
    const type = upstream.headers.get('content-type') ?? '';
    const body = Buffer.from(await upstream.arrayBuffer());
    if (!upstream.ok || !type.startsWith('image/') || body.length > 6_000_000) throw new Error('bad image');
    res.setHeader('content-type', type);
    res.setHeader('cache-control', 'public, max-age=86400');
    res.setHeader('netlify-cdn-cache-control', 'public, max-age=604800, durable');
    res.end(body);
  } catch {
    res.statusCode = 502;
    res.end('Could not load the screenshot');
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('cache-control', 'no-store');
  if (url.pathname === '/api/shot') return void proxyShot(url.searchParams.get('u'), res);
  if (url.pathname === '/api/leaderboard') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, boards: publicBoards(BOARD_SIZE) }));
    return;
  }
  // Moderation without a deploy. The route does not exist until ADMIN_SECRET is set.
  if (url.pathname === '/api/admin/remove' && process.env.ADMIN_SECRET) {
    res.setHeader('content-type', 'application/json');
    const tag = (url.searchParams.get('tag') ?? '').toUpperCase();
    const name = url.searchParams.get('name') ?? '';
    if (req.method !== 'POST' || !isAdmin(req.headers.authorization) || !/^[A-Z0-9]{3}$/.test(tag)) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, error: 'POST with the admin secret and ?tag=XXX' }));
      return;
    }
    removeScores(tag, name).then(
      (removed) => res.end(JSON.stringify({ ok: true, removed })),
      (err) => {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, error: String(err).slice(0, 200) }));
      },
    );
    return;
  }
  if (url.pathname === '/api/health') {
    res.setHeader('content-type', 'application/json');
    void dbHealth().then((database) => res.end(JSON.stringify({ ok: true, ...stats(), rooms: rooms.size, node: process.version, database })));
    return;
  }
  res.statusCode = 404;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

const wss = new WebSocketServer({ server, maxPayload: 2048 });
const alive = new WeakSet<WebSocket>();

wss.on('connection', (ws) => {
  alive.add(ws);
  send(ws, { t: 'hello', ...stats() });
  send(ws, { t: 'board', boards: publicBoards(SOCKET_ROWS) });
  let budget = 40;
  const refill = setInterval(() => (budget = 40), 5000);
  ws.on('pong', () => alive.add(ws));
  ws.on('message', (data, isBinary) => {
    if (isBinary || --budget < 0) return ws.close(1008, 'Too many messages');
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    handle(ws, msg).catch((err) => {
      if (err instanceof GameError) send(ws, { t: 'error', msg: err.message });
      else {
        console.error('[shipit] unexpected error', err);
        send(ws, { t: 'error', msg: 'Something went wrong on the server. Try that again.' });
      }
    });
  });
  ws.on('close', () => {
    clearInterval(refill);
    detach(ws);
  });
  ws.on('error', () => {});
});

// Keep connections warm through proxies and drop the ones that went away silently.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, 25_000).unref();

// Forget rooms nobody has touched for a while.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const idleFor = now - room.touched;
    if (room.socks.size === 0 && idleFor > (room.s.phase === 'playing' ? 3 * 3600_000 : 30 * 60_000)) dropRoom(room);
  }
}, 60_000).unref();

onHealthCheck(() => ({
  namedMetrics: { rooms: rooms.size, sockets: wss.clients.size },
  utilization: { rooms: rooms.size / MAX_ROOMS },
}));

// On redeploy or scale-down: save every room, then tell browsers to reconnect.
// The next instance restores each room from Netlify Blobs when its players return.
onShutdown(async () => {
  await Promise.all([...rooms.values()].map((room) => saveRoom(room)));
  await Promise.all(pendingWrites); // scores of games that ended a moment ago
  for (const ws of wss.clients) ws.close(1012, 'Server restarting');
});

const port = Number(process.env.PORT) || 8787;
server.listen(port, () => console.log(`[shipit] game server ${INSTANCE} listening on :${port}`));
void loadBoards();
