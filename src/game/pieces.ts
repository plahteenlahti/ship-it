// The playing pieces. Shared by the Netlify Server and the browser.

/** How a piece is earned. Pieces without one are there from the start. */
export type Unlock = 'finish' | 'win' | 'top10';

export interface Piece {
  id: string;
  name: string;
  unlock?: Unlock;
}

// The first six need no unlock, so a full table of new players always has a piece each.
export const PIECES: Piece[] = [
  { id: 'pointer', name: 'Pointer' },
  { id: 'terminal', name: 'Terminal' },
  { id: 'rocket', name: 'Rocket' },
  { id: 'cloud', name: 'Cloud' },
  { id: 'robot', name: 'Robot' },
  { id: 'gift', name: 'Gift' },
  { id: 'snowman', name: 'Snowman', unlock: 'finish' },
  { id: 'plug', name: 'Plug', unlock: 'finish' },
  { id: 'brackets', name: 'Brackets', unlock: 'finish' },
  { id: 'bolt', name: 'Lightning', unlock: 'win' },
  { id: 'bug', name: 'Bug', unlock: 'win' },
  { id: 'star', name: 'Star', unlock: 'top10' },
];

export const UNLOCK_TEXT: Record<Unlock, string> = {
  finish: 'Finish a game',
  win: 'Win a game',
  top10: 'Reach the top 10',
};

/** What this browser has done so far. Kept in the browser only. */
export interface Progress {
  finished: number;
  won: number;
  top10: boolean;
}

export const NO_PROGRESS: Progress = { finished: 0, won: 0, top10: false };

export function isUnlocked(piece: number, pr: Progress): boolean {
  const rule = PIECES[piece]?.unlock;
  if (!rule) return true;
  return rule === 'finish' ? pr.finished > 0 : rule === 'win' ? pr.won > 0 : pr.top10;
}
