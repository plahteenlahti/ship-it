import { TILES } from './board';
import { addPlayer, newGame } from './engine';
import type { GameState } from './types';

/** A lived-in board to show behind the start screen. */
export function demoState(): GameState {
  const s = newGame('DEMO');
  ['Ada', 'Tinsel', 'Grace', 'Blitzen'].forEach((n, i) => addPlayer(s, `d${i}`, n, false));
  [3, 10, 19, 27].forEach((pos, i) => (s.players[i].pos = pos));
  const claim: [number, number, number][] = [
    [1, 0, 2], [3, 0, 1], [4, 0, 3], [6, 1, 1], [9, 1, 2], [10, 2, 4], [12, 2, 2], [13, 2, 1],
    [15, 3, 3], [17, 3, 1], [19, 3, 2], [22, 0, 2], [25, 1, 4], [26, 2, 1], [29, 3, 3], [31, 3, 2],
  ];
  for (const [tile, player, level] of claim) {
    if (TILES[tile].kind !== 'domain') continue;
    s.owners[tile] = `d${player}`;
    s.levels[tile] = level;
    for (let l = 0; l < level; l++) s.tower.push(tile);
  }
  s.dice = [5, 3];
  return s;
}
