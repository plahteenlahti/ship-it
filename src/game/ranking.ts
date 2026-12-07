// World ranking helpers shared by the server and the browser.
import type { ScoreRow } from './types';

export const RANKED_ROUNDS = [8, 12, 20];

const TAG_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';

/**
 * Three characters from a player's hashed id, shown after the name: "Ada #K7Q".
 * They tell apart players who share a name. No vowels, so a tag never spells a word.
 */
export function tagOf(hashHex: string): string {
  let tag = '';
  for (let i = 0; i < 3; i++) tag += TAG_ALPHABET[parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) % TAG_ALPHABET.length];
  return tag === 'KKK' ? 'KK2' : tag;
}

/** Who sat at the table of a ranked game: "vs 2 bots", "4 players", "2 players, 1 bot". */
export function tableLabel(row: Pick<ScoreRow, 'humans' | 'bots'>): string {
  const bots = `${row.bots} ${row.bots === 1 ? 'bot' : 'bots'}`;
  if (row.humans <= 1) return row.bots ? `vs ${bots}` : 'alone';
  return row.bots ? `${row.humans} players, ${bots}` : `${row.humans} players`;
}
