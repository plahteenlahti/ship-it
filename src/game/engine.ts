// Rules for Ship It. Pure functions over a mutable GameState so the
// same code can run on the Netlify Server and in tests.
import {
  AVATAR_HOSTS,
  BOT_NAMES,
  CARDS,
  COCOA_BONUS,
  GROUP_TILES,
  LAP_BONUS,
  MAX_LEVEL,
  MAX_PLAYERS,
  N,
  PLAYER_STYLES,
  ROUNDS,
  SANTA_GIFT,
  SHOT_HOSTS,
  START_CREDITS,
  TILES,
  baseRent,
  buildCost,
} from './board';
import { PIECES } from './pieces';
import type { Action, Ev, GameState, Player, SiteRef, Standing } from './types';

export type Rng = () => number;

/** How many times the worst possible bill a bot keeps in hand. */
const BOT_CAUTION = 1.5;

export class GameError extends Error {}

const fail = (msg: string): never => {
  throw new GameError(msg);
};

export function newGame(room: string): GameState {
  return {
    room,
    phase: 'lobby',
    host: '',
    players: [],
    turn: 0,
    step: 'roll',
    round: 1,
    game: 0,
    maxRounds: ROUNDS,
    owners: TILES.map(() => null),
    levels: TILES.map(() => 0),
    sites: TILES.map(() => null),
    tower: [],
    dice: [1, 1],
    doubles: 0,
    again: false,
    built: 0,
    deck: [],
    winner: null,
    deadline: 0,
    v: 0,
  };
}

/** The piece a player gets: the one they asked for if nobody has it, otherwise the first one left. */
export function freePiece(s: GameState, want?: number, except?: string): number {
  const used = new Set(s.players.filter((p) => p.id !== except).map((p) => p.piece));
  if (want !== undefined && Number.isInteger(want) && want >= 0 && want < PIECES.length && !used.has(want)) return want;
  for (let i = 0; i < PIECES.length; i++) if (!used.has(i)) return i;
  return 0;
}

/** Change a player's piece. A bot that has it steps aside; another person does not. */
export function setPiece(s: GameState, pid: string, n: number) {
  const p = byId(s, pid);
  if (!p) fail('You are not at this table.');
  if (!Number.isInteger(n) || n < 0 || n >= PIECES.length) fail('Unknown piece.');
  const holder = s.players.find((q) => q.piece === n && q.id !== pid);
  if (holder && !holder.bot) fail(`${holder.name} already has that piece.`);
  const old = p!.piece;
  p!.piece = n;
  if (holder) holder.piece = freePiece(s, old, holder.id);
}

/** Accept only an https picture from a host Netlify profile pictures are known to live on. */
export function cleanAvatar(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !AVATAR_HOSTS.includes(u.hostname)) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function addPlayer(s: GameState, id: string, name: string, bot: boolean, piece?: number): Player {
  if (s.players.length >= MAX_PLAYERS) fail('This game is full.');
  const used = new Set(s.players.map((p) => p.style));
  let style = 0;
  while (used.has(style)) style++;
  let finalName = name;
  if (bot) {
    const taken = new Set(s.players.map((p) => p.name));
    finalName = BOT_NAMES.find((n) => !taken.has(n)) ?? `Bot ${s.players.length + 1}`;
  }
  const p: Player = {
    id,
    name: finalName,
    style: style % PLAYER_STYLES.length,
    piece: freePiece(s, piece),
    avatar: null,
    bot,
    credits: START_CREDITS,
    pos: 0,
    skip: false,
    out: false,
    connected: true,
    away: false,
  };
  s.players.push(p);
  if (!s.host && !bot) s.host = id;
  return p;
}

export function removePlayer(s: GameState, id: string) {
  s.players = s.players.filter((p) => p.id !== id);
  if (s.host === id) s.host = s.players.find((p) => !p.bot)?.id ?? '';
}

export const current = (s: GameState): Player => s.players[s.turn];
export const byId = (s: GameState, id: string): Player | undefined => s.players.find((p) => p.id === id);
const active = (s: GameState) => s.players.filter((p) => !p.out);

export function ownsGroup(s: Pick<GameState, 'owners'>, pid: string, group: number): boolean {
  return GROUP_TILES[group].every((t) => s.owners[t] === pid);
}

/** What a visitor pays on this domain right now. */
export function rentOf(s: Pick<GameState, 'owners' | 'levels'>, tile: number): number {
  const owner = s.owners[tile];
  const group = TILES[tile].group;
  if (!owner || group === undefined) return 0;
  const rent = baseRent(tile, s.levels[tile]);
  return ownsGroup(s, owner, group) ? rent * 2 : rent;
}

export function netWorth(s: GameState, pid: string): number {
  const p = byId(s, pid);
  if (!p || p.out) return 0;
  let worth = p.credits;
  s.owners.forEach((o, t) => {
    if (o === pid) worth += (TILES[t].price ?? 0) + s.levels[t] * buildCost(t);
  });
  return worth;
}

export function canBuild(s: GameState, pid: string, tile: number): boolean {
  const p = byId(s, pid);
  return (
    !!p && s.phase === 'playing' && current(s).id === pid && s.owners[tile] === pid &&
    // The last credit cannot be spent: at zero the game is over.
    s.levels[tile] < MAX_LEVEL && p.credits > buildCost(tile)
  );
}

export function buildable(s: GameState, pid: string): number[] {
  return s.owners.map((o, t) => (o === pid && canBuild(s, pid, t) ? t : -1)).filter((t) => t >= 0);
}

export function standings(s: GameState): Standing[] {
  return s.players
    .map((p) => ({ id: p.id, worth: netWorth(s, p.id), credits: p.credits, out: p.out }))
    .sort((a, b) => Number(a.out) - Number(b.out) || b.worth - a.worth || b.credits - a.credits);
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function startGame(s: GameState, rng: Rng): Ev[] {
  if (s.players.length < 2) fail('Add at least one more player or a bot.');
  s.phase = 'playing';
  s.game = (s.game ?? 0) + 1;
  s.maxRounds = ROUNDS;
  s.owners = TILES.map(() => null);
  s.levels = TILES.map(() => 0);
  s.sites = TILES.map(() => null);
  s.tower = [];
  s.players.forEach((p) => {
    p.credits = START_CREDITS;
    p.pos = 0;
    p.skip = false;
    p.out = false;
    p.away = false;
  });
  // A random player starts. Rotate the table so a round always ends at the last seat.
  const first = Math.floor(rng() * s.players.length);
  s.players = [...s.players.slice(first), ...s.players.slice(0, first)];
  s.turn = 0;
  s.step = 'roll';
  s.round = 1;
  s.doubles = 0;
  s.again = false;
  s.built = 0;
  s.winner = null;
  s.dice = [1, 1];
  s.deck = shuffle(CARDS.map((_, i) => i), rng);
  return [{ k: 'turn', p: current(s).id, round: 1 }];
}

function endGame(s: GameState, ev: Ev[]) {
  if (s.phase === 'ended') return;
  s.phase = 'ended';
  s.deadline = 0;
  const table = standings(s);
  s.winner = table[0].id;
  ev.push({ k: 'win', p: table[0].id, standings: table });
}

/** A player has no credits left. That ends the game for everyone, and they finish last. */
function bust(s: GameState, p: Player, ev: Ev[]) {
  p.out = true;
  p.credits = 0;
  ev.push({ k: 'bankrupt', p: p.id });
  endGame(s, ev);
}

function pay(s: GameState, from: Player, to: Player | null, amt: number, why: string, ev: Ev[], tile?: number) {
  if (amt <= 0 || from.out || s.phase !== 'playing') return;
  const paid = Math.min(from.credits, amt);
  from.credits -= paid;
  if (to) to.credits += paid;
  ev.push({ k: 'pay', from: from.id, to: to?.id ?? null, amt: paid, why, tile });
  if (from.credits <= 0) bust(s, from, ev);
}

function gain(p: Player, amt: number, why: string, ev: Ev[]) {
  p.credits += amt;
  ev.push({ k: 'cash', p: p.id, amt, why });
}

function moveBy(s: GameState, p: Player, steps: number, ev: Ev[]) {
  const from = p.pos;
  const to = (((from + steps) % N) + N) % N;
  p.pos = to;
  ev.push({ k: 'move', p: p.id, from, to, steps });
  if (steps > 0 && from + steps >= N) gain(p, LAP_BONUS, 'lap', ev);
}

function applyCard(s: GameState, p: Player, cardIdx: number, ev: Ev[], depth: number) {
  if (s.phase !== 'playing') return;
  const fx = CARDS[cardIdx].fx;
  const others = active(s).filter((o) => o.id !== p.id);
  switch (fx.k) {
    case 'cash':
      if (fx.amt >= 0) gain(p, fx.amt, 'gift', ev);
      else pay(s, p, null, -fx.amt, 'gift', ev);
      break;
    case 'perSite': {
      const sites = s.owners.filter((o, t) => o === p.id && s.levels[t] > 0).length;
      gain(p, fx.amt * Math.max(1, sites), 'gift', ev);
      break;
    }
    case 'perLevel': {
      const levels = s.owners.reduce((sum, o, t) => sum + (o === p.id ? s.levels[t] : 0), 0);
      pay(s, p, null, -fx.amt * Math.max(1, levels), 'gift', ev);
      break;
    }
    case 'collectEach':
      others.forEach((o) => pay(s, o, p, fx.amt, 'gift', ev));
      break;
    case 'payEach':
      for (const o of others) pay(s, p, o, fx.amt, 'gift', ev);
      break;
    case 'back':
      moveBy(s, p, -fx.n, ev);
      land(s, p, ev, depth + 1);
      break;
    case 'goStart':
      moveBy(s, p, N - p.pos, ev);
      break;
    case 'nextFree': {
      let steps = 0;
      for (let i = 1; i < N; i++) {
        const t = (p.pos + i) % N;
        if (TILES[t].kind === 'domain' && !s.owners[t]) {
          steps = i;
          break;
        }
      }
      if (steps) {
        moveBy(s, p, steps, ev);
        land(s, p, ev, depth + 1);
      } else gain(p, 50, 'gift', ev);
      break;
    }
    case 'reroll':
      s.again = true;
      break;
    case 'pct':
      gain(p, Math.min(fx.max, Math.max(10, Math.round((p.credits * fx.pct) / 5) * 5)), 'gift', ev);
      break;
    case 'none':
      break;
  }
}

function land(s: GameState, p: Player, ev: Ev[], depth = 0) {
  if (s.phase !== 'playing') return;
  const tile = TILES[p.pos];
  switch (tile.kind) {
    case 'domain': {
      const ownerId = s.owners[p.pos];
      if (!ownerId) {
        if (p.credits > (tile.price ?? 0)) {
          s.step = 'buy';
          ev.push({ k: 'offer', p: p.id, tile: p.pos });
        } else ev.push({ k: 'broke', p: p.id, tile: p.pos });
      } else if (ownerId !== p.id) {
        const owner = byId(s, ownerId);
        if (owner && !owner.out) pay(s, p, owner, rentOf(s, p.pos), 'rent', ev, p.pos);
      }
      break;
    }
    case 'gift': {
      if (depth >= 2) break;
      if (!s.deck.length) s.deck = CARDS.map((_, i) => i).sort(() => Math.random() - 0.5);
      const card = s.deck.pop()!;
      ev.push({ k: 'card', p: p.id, card, tile: p.pos });
      applyCard(s, p, card, ev, depth);
      break;
    }
    case 'edge': {
      const from = p.pos;
      const to = (from + N / 2) % N;
      p.pos = to;
      ev.push({ k: 'hop', p: p.id, from, to });
      if (to < from) gain(p, LAP_BONUS, 'lap', ev);
      break;
    }
    case 'santa':
      active(s)
        .filter((o) => o.id !== p.id)
        .forEach((o) => pay(s, o, p, SANTA_GIFT, 'santa', ev));
      break;
    case 'bill': {
      const amt = Math.min(200, Math.max(50, Math.round((p.credits * 0.1) / 5) * 5));
      pay(s, p, null, amt, 'bill', ev);
      break;
    }
    case 'cocoa':
      gain(p, COCOA_BONUS, 'cocoa', ev);
      break;
    case 'snow':
      p.skip = true;
      ev.push({ k: 'snow', p: p.id });
      break;
    case 'start':
      break;
  }
}

function nextTurn(s: GameState, ev: Ev[]) {
  if (s.phase !== 'playing') return;
  for (let guard = 0; guard < s.players.length * 3; guard++) {
    s.turn = (s.turn + 1) % s.players.length;
    if (s.turn === 0) {
      s.round++;
      if (s.maxRounds && s.round > s.maxRounds) {
        s.round = s.maxRounds;
        return endGame(s, ev);
      }
    }
    const p = current(s);
    if (p.out) continue;
    if (p.skip) {
      p.skip = false;
      ev.push({ k: 'skipped', p: p.id });
      continue;
    }
    break;
  }
  s.step = 'roll';
  s.doubles = 0;
  s.again = false;
  s.built = 0;
  ev.push({ k: 'turn', p: current(s).id, round: s.round });
}

/** Called once a landing (and any buy decision) is fully resolved. */
function settle(s: GameState, ev: Ev[]) {
  if (s.phase !== 'playing') return;
  const p = current(s);
  if (p.out) return nextTurn(s, ev);
  if (s.step === 'buy') return; // waiting for the player to decide
  if (s.again && !p.skip) {
    s.again = false;
    s.step = 'roll';
    ev.push({ k: 'again', p: p.id });
    return;
  }
  s.again = false;
  if (buildable(s, p.id).length) s.step = 'manage';
  else nextTurn(s, ev);
}

/** Accept only a tidy name, an https link, and a screenshot from Netlify's own CDN. */
export function cleanSite(raw: unknown): SiteRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const { name, url, shot } = raw as Record<string, unknown>;
  const cleanName = String(name ?? '').replace(/[^\w .-]/g, '').trim().slice(0, 40);
  if (!cleanName) return null;
  const parse = (value: unknown) => {
    try {
      const u = new URL(String(value));
      return u.protocol === 'https:' && !u.username && !u.password && u.hostname.length <= 100 ? u : null;
    } catch {
      return null;
    }
  };
  const link = parse(url);
  if (!link) return null;
  const image = parse(shot);
  return {
    name: cleanName,
    url: link.origin,
    shot: image && SHOT_HOSTS.includes(image.hostname) ? image.href.slice(0, 400) : null,
  };
}

export function act(s: GameState, pid: string, a: Action, rng: Rng): Ev[] {
  if (s.phase !== 'playing') fail('The game is not running.');
  if (a.t === 'site') {
    // Owners can change what runs on their domain at any time, not only on their turn.
    const t = a.tile;
    if (!Number.isInteger(t) || s.owners[t] !== pid) fail('You do not own this domain.');
    s.sites[t] = a.site ? cleanSite(a.site) : null;
    s.v++;
    return [{ k: 'site', p: pid, tile: t, site: s.sites[t] }];
  }
  const p = current(s);
  if (p.id !== pid) fail('It is not your turn.');
  const ev: Ev[] = [];
  switch (a.t) {
    case 'roll': {
      if (s.step !== 'roll') fail('You have already rolled.');
      const d: [number, number] = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
      s.dice = d;
      ev.push({ k: 'roll', p: pid, d });
      s.doubles = d[0] === d[1] ? s.doubles + 1 : 0;
      s.again = d[0] === d[1] && s.doubles < 3;
      // The piece moves by itself as soon as the dice have landed.
      s.step = 'manage';
      moveBy(s, p, d[0] + d[1], ev);
      land(s, p, ev);
      settle(s, ev);
      break;
    }
    case 'buy': {
      if (s.step !== 'buy') fail('Nothing to buy right now.');
      const price = TILES[p.pos].price ?? 0;
      if (s.owners[p.pos] || p.credits <= price) fail('You cannot buy this domain.');
      p.credits -= price;
      s.owners[p.pos] = pid;
      ev.push({ k: 'buy', p: pid, tile: p.pos, price });
      s.step = 'manage';
      settle(s, ev);
      break;
    }
    case 'pass': {
      if (s.step !== 'buy') fail('Nothing to pass on.');
      ev.push({ k: 'pass', p: pid, tile: p.pos });
      s.step = 'manage';
      settle(s, ev);
      break;
    }
    case 'build': {
      if (s.step === 'buy') fail('Decide on this domain first.');
      const t = a.tile;
      if (!Number.isInteger(t) || t < 0 || t >= N) fail('Unknown tile.');
      if (s.owners[t] !== pid) fail('You do not own this domain.');
      if (s.levels[t] >= MAX_LEVEL) fail('This site is fully built.');
      const cost = buildCost(t);
      if (p.credits <= cost) fail('Not enough credits.');
      p.credits -= cost;
      s.levels[t]++;
      s.built++;
      if (s.tower.length < 200) s.tower.push(t);
      ev.push({ k: 'build', p: pid, tile: t, level: s.levels[t], cost });
      if (!s.sites[t] && a.site) {
        const site = cleanSite(a.site);
        if (site) {
          s.sites[t] = site;
          ev.push({ k: 'site', p: pid, tile: t, site });
        }
      }
      break;
    }
    case 'end': {
      if (s.step !== 'manage') fail(s.step === 'roll' ? 'Roll the dice first.' : 'Decide on this domain first.');
      nextTurn(s, ev);
      break;
    }
  }
  s.v++;
  return ev;
}

/** What the server does for a player who ran out of time. */
export function idleAction(s: GameState): Action {
  return s.step === 'roll' ? { t: 'roll' } : s.step === 'buy' ? { t: 'pass' } : { t: 'end' };
}

/** The most one landing could cost this player right now: the dearest visit, or the bandwidth bill. */
function worstBill(s: GameState, pid: string): number {
  let worst = 200;
  s.owners.forEach((o, t) => {
    if (o && o !== pid) worst = Math.max(worst, rentOf(s, t));
  });
  return worst;
}

/**
 * A simple, careful bot. Running out of credits ends the game for the whole
 * table, so it always keeps enough to survive the worst tile on the board.
 */
export function botAction(s: GameState): Action {
  const p = current(s);
  if (s.step === 'roll') return { t: 'roll' };
  const floor = Math.round(worstBill(s, p.id) * BOT_CAUTION) + 60;
  if (s.step === 'buy') {
    const tile = TILES[p.pos];
    const price = tile.price ?? 0;
    const group = tile.group!;
    const completes = GROUP_TILES[group].every((t) => t === p.pos || s.owners[t] === p.id);
    const reserve = Math.max(floor, completes ? 40 : 120 + s.round * 8);
    return p.credits - price >= reserve ? { t: 'buy' } : { t: 'pass' };
  }
  if (s.built >= 2) return { t: 'end' };
  const options = buildable(s, p.id)
    .filter((t) => p.credits - buildCost(t) >= Math.max(floor, 260))
    .map((t) => {
      const group = TILES[t].group!;
      const mult = ownsGroup(s, p.id, group) ? 2 : 1;
      const gainPerVisit = (baseRent(t, s.levels[t] + 1) - baseRent(t, s.levels[t])) * mult;
      return { t, score: gainPerVisit / buildCost(t) };
    })
    .sort((a, b) => b.score - a.score);
  return options.length ? { t: 'build', tile: options[0].t } : { t: 'end' };
}

/** Rough time the browser needs to animate a batch of events, in ms. */
export function animationTime(ev: Ev[]): number {
  let ms = 0;
  for (const e of ev) {
    switch (e.k) {
      case 'roll': ms += 1700; break;
      case 'move': ms += Math.abs(e.steps) * 190 + 250; break;
      case 'hop': ms += 1400; break;
      case 'card': ms += 3200; break;
      case 'pay': ms += 750; break;
      case 'cash': ms += 600; break;
      case 'buy': ms += 900; break;
      case 'build': ms += 850; break;
      case 'site': ms += e.site ? 700 : 150; break;
      case 'bankrupt': ms += 1400; break;
      case 'turn': ms += 800; break;
      case 'win': ms += 1500; break;
      default: ms += 500;
    }
  }
  return ms;
}
