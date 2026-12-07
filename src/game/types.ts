export interface Player {
  id: string;
  name: string;
  style: number; // index into PLAYER_STYLES
  piece: number; // index into PIECES
  avatar: string | null; // Netlify profile picture of a signed-in player
  bot: boolean;
  credits: number;
  pos: number;
  skip: boolean; // snowed in: misses the next turn
  out: boolean; // ran out of credits, which also ended the game
  connected: boolean;
  away: boolean; // idle for two decisions in a row: the server plays for them until they return
}

/** roll the dice (the piece moves by itself), then maybe buy, then build or end the turn. */
export type Step = 'roll' | 'buy' | 'manage';

/** A real Netlify project a signed-in player deployed on one of their domains. */
export interface SiteRef {
  name: string;
  url: string;
  shot: string | null; // screenshot on Netlify's CDN
}

export interface GameState {
  room: string;
  phase: 'lobby' | 'playing' | 'ended';
  host: string;
  players: Player[];
  turn: number; // index into players
  step: Step;
  round: number;
  game: number; // how many games this table has started, so a finished one is counted once
  maxRounds: number; // the game ends after this many rounds
  owners: (string | null)[];
  levels: number[];
  sites: (SiteRef | null)[];
  tower: number[]; // every site level built this game, as tile numbers in order
  dice: [number, number];
  doubles: number;
  again: boolean; // another roll is owed once the current landing resolves
  built: number; // site levels added this turn
  deck: number[];
  winner: string | null;
  deadline: number; // epoch ms when the server acts for an idle player, 0 = none
  v: number;
}

export interface Standing {
  id: string;
  worth: number;
  credits: number;
  out: boolean;
}

/** Things that happened, in order. The browser animates them one by one. */
export type Ev =
  | { k: 'turn'; p: string; round: number }
  | { k: 'roll'; p: string; d: [number, number] }
  | { k: 'move'; p: string; from: number; to: number; steps: number }
  | { k: 'hop'; p: string; from: number; to: number }
  | { k: 'cash'; p: string; amt: number; why: string }
  | { k: 'pay'; from: string; to: string | null; amt: number; why: string; tile?: number }
  | { k: 'offer'; p: string; tile: number }
  | { k: 'buy'; p: string; tile: number; price: number }
  | { k: 'pass'; p: string; tile: number }
  | { k: 'broke'; p: string; tile: number }
  | { k: 'build'; p: string; tile: number; level: number; cost: number }
  | { k: 'site'; p: string; tile: number; site: SiteRef | null }
  | { k: 'card'; p: string; card: number; tile: number }
  | { k: 'snow'; p: string }
  | { k: 'skipped'; p: string }
  | { k: 'again'; p: string }
  | { k: 'bankrupt'; p: string }
  | { k: 'win'; p: string; standings: Standing[] };

export type Action =
  | { t: 'roll' }
  | { t: 'buy' }
  | { t: 'pass' }
  | { t: 'build'; tile: number; site?: SiteRef }
  | { t: 'site'; tile: number; site: SiteRef | null }
  | { t: 'end' };

/** One line of the world ranking: a player's best finished game for one game length. */
export interface ScoreRow {
  name: string;
  tag: string; // three characters that tell apart players who share a name
  worth: number;
  humans: number; // who sat at that table
  bots: number;
  at: number; // epoch ms when the game ended
  avatar?: string | null; // Netlify profile picture, when the player was signed in
}

/** Best scores, keyed by the number of rounds (always "8" now), best first. */
export type Boards = Record<string, ScoreRow[]>;

/** Where one finished game put a player in the world ranking. */
export interface RankNote {
  rounds: number;
  worth: number; // what this game was worth
  best: number; // their best on this board, this game included
  rank: number | null; // place of their best, null when it is outside the list
  floor: number | null; // the lowest score on a full list
  skip?: 'idle' | 'twice'; // why this game was left out
}

export type ClientMsg =
  // pid: a random id the browser keeps, so the world ranking can tell players apart without accounts
  // piece: the playing piece they would like. avatar: their Netlify picture when signed in.
  | { t: 'create'; name: string; bots?: number; pid?: string; piece?: number; avatar?: string | null }
  | { t: 'join'; room: string; name: string; token?: string; pid?: string; piece?: number; avatar?: string | null }
  | { t: 'addBot' }
  | { t: 'kick'; id: string }
  | { t: 'piece'; n: number }
  | { t: 'avatar'; url: string | null }
  | { t: 'start' }
  | { t: 'again' }
  | { t: 'leave' }
  | { t: 'here' }
  | Action;

export interface ServerStats {
  instance: string;
  upSeconds: number;
  playing: number;
  players: number;
}

export type ServerMsg =
  | ({ t: 'hello' } & ServerStats)
  | { t: 'joined'; room: string; you: string | null; token: string | null }
  | { t: 'state'; s: GameState; ev: Ev[] }
  | { t: 'board'; boards: Boards }
  | ({ t: 'rank' } & RankNote)
  | { t: 'error'; msg: string; fatal?: boolean };
