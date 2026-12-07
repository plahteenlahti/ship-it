import { expect, test } from 'bun:test';
import { N, ROUNDS, START_CREDITS, TILES } from './board';
import { act, addPlayer, botAction, cleanAvatar, current, netWorth, newGame, setPiece, standings, startGame } from './engine';
import { PIECES } from './pieces';
import type { GameState } from './types';

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function check(s: GameState) {
  // Zero credits ends the game at once, so nobody sits at zero while it runs.
  if (s.phase === 'playing') for (const p of s.players) expect(p.credits).toBeGreaterThan(0);
  expect(s.players.filter((p) => p.out).length).toBeLessThanOrEqual(1);
  for (const p of s.players) {
    expect(p.credits).toBeGreaterThanOrEqual(0);
    expect(p.pos).toBeGreaterThanOrEqual(0);
    expect(p.pos).toBeLessThan(N);
  }
  s.owners.forEach((o, t) => {
    if (o) {
      expect(TILES[t].kind).toBe('domain');
      expect(s.players.some((p) => p.id === o)).toBe(true);
    } else expect(s.levels[t]).toBe(0);
  });
}

function play(seed: number, players: number) {
  const rng = seeded(seed);
  const s = newGame('TEST');
  for (let i = 0; i < players; i++) addPlayer(s, `p${i}`, `P${i}`, true);
  startGame(s, rng);
  let actions = 0;
  while (s.phase === 'playing') {
    act(s, current(s).id, botAction(s), rng);
    check(s);
    if (++actions > 20000) throw new Error(`game ${seed} did not finish`);
  }
  return { s, actions };
}

test('bot games finish with a winner and sane state', () => {
  let early = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { s } = play(seed, 2 + (seed % 5));
    expect(s.phase).toBe('ended');
    expect(s.maxRounds).toBe(ROUNDS);
    expect(s.round).toBeLessThanOrEqual(ROUNDS);
    expect(s.winner).toBeTruthy();
    const winner = s.players.find((p) => p.id === s.winner)!;
    expect(winner.out).toBe(false);
    for (const p of s.players) expect(netWorth(s, winner.id)).toBeGreaterThanOrEqual(netWorth(s, p.id));
    if (s.players.some((p) => p.out)) early++;
  }
  // Bots keep a reserve, so most of their games run the full eight rounds.
  expect(early).toBeLessThan(45);
});

test('games stop on time', () => {
  const { s, actions } = play(42, 4);
  expect(s.round).toBeLessThanOrEqual(ROUNDS);
  expect(actions).toBeLessThan(400);
});

test('rolling moves the piece straight away', () => {
  const s = newGame('TEST');
  addPlayer(s, 'a', 'A', false);
  addPlayer(s, 'b', 'B', false);
  startGame(s, seeded(3));
  const p = current(s);
  const ev = act(s, p.id, { t: 'roll' }, seeded(5));
  expect(ev[0].k).toBe('roll');
  expect(ev[1].k).toBe('move');
  expect(p.pos).toBe(s.dice[0] + s.dice[1]);
  expect(s.step).not.toBe('roll' as never);
});

test('the game ends the moment a player runs out of credits', () => {
  const s = newGame('TEST');
  addPlayer(s, 'a', 'A', false);
  addPlayer(s, 'b', 'B', false);
  addPlayer(s, 'c', 'C', false);
  startGame(s, seeded(9));
  const p = current(s);
  const owner = s.players.find((q) => q.id !== p.id)!;
  // Every domain belongs to someone else and costs a visitor more than this player has.
  TILES.forEach((t, i) => {
    if (t.kind === 'domain') {
      s.owners[i] = owner.id;
      s.levels[i] = 4;
    }
  });
  p.credits = 5;
  const rng = seeded(11);
  let ev = act(s, p.id, { t: 'roll' }, rng);
  // Keep going until this player lands on a domain (gifts and corners may come first).
  let guard = 0;
  while (s.phase === 'playing' && guard++ < 200) {
    const cur = current(s);
    if (cur.id !== p.id) cur.credits = 100000; // the others are never the one in trouble
    ev = act(s, cur.id, botAction(s), rng);
  }
  expect(s.phase).toBe('ended');
  expect(p.out).toBe(true);
  expect(p.credits).toBe(0);
  expect(ev.some((e) => e.k === 'bankrupt')).toBe(true);
  expect(ev[ev.length - 1].k).toBe('win');
  expect(s.winner).not.toBe(p.id);
  const table = standings(s);
  expect(table[table.length - 1].id).toBe(p.id);
  // Nothing was sold off: the board is left as it was.
  expect(s.owners.filter((o) => o === owner.id).length).toBeGreaterThan(10);
  expect(() => act(s, current(s).id, { t: 'roll' }, rng)).toThrow();
});

test('the last credit cannot be spent', () => {
  const s = newGame('TEST');
  addPlayer(s, 'a', 'A', false);
  addPlayer(s, 'b', 'B', false);
  startGame(s, seeded(2));
  const p = current(s);
  p.pos = 0;
  p.credits = 60; // fruitcake.xyz costs exactly 60
  s.dice = [1, 1];
  const ev = act(s, p.id, { t: 'roll' }, () => 0); // rolls 1 + 1, lands on a gift tile or a domain
  if (TILES[p.pos].kind === 'domain' && TILES[p.pos].price === p.credits) expect(ev.some((e) => e.k === 'broke')).toBe(true);
  expect(p.credits).toBeGreaterThan(0);
});

test('pieces: each player has their own, and a bot steps aside for a person', () => {
  const s = newGame('TEST');
  const a = addPlayer(s, 'a', 'A', false, 4);
  const bot = addPlayer(s, 'b', '', true);
  const c = addPlayer(s, 'c', 'C', false, 4); // already taken
  expect(a.piece).toBe(4);
  expect(new Set(s.players.map((p) => p.piece)).size).toBe(3);
  setPiece(s, 'c', bot.piece);
  expect(new Set(s.players.map((p) => p.piece)).size).toBe(3);
  expect(() => setPiece(s, 'c', a.piece)).toThrow();
  expect(() => setPiece(s, 'c', PIECES.length)).toThrow();
  expect(c.piece).not.toBe(a.piece);
});

test('avatars: only https pictures from known hosts get through', () => {
  expect(cleanAvatar('https://avatars.githubusercontent.com/u/1?v=4')).toBe('https://avatars.githubusercontent.com/u/1?v=4');
  expect(cleanAvatar('http://avatars.githubusercontent.com/u/1')).toBeNull();
  expect(cleanAvatar('https://evil.example/avatars.githubusercontent.com/u/1')).toBeNull();
  expect(cleanAvatar('https://user:pw@avatars.githubusercontent.com/u/1')).toBeNull();
  expect(cleanAvatar('javascript:alert(1)')).toBeNull();
  expect(cleanAvatar(null)).toBeNull();
});

test('only the current player can act', () => {
  const s = newGame('TEST');
  addPlayer(s, 'a', 'A', false);
  addPlayer(s, 'b', 'B', false);
  startGame(s, seeded(7));
  const other = s.players.find((p) => p.id !== current(s).id)!;
  expect(() => act(s, other.id, { t: 'roll' }, seeded(1))).toThrow();
  expect(s.players.every((p) => p.credits === START_CREDITS)).toBe(true);
});
