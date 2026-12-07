// Board data for Ship It. Shared by the Netlify Server and the browser.

export const GAME_NAME = 'Ship It';

/** Hosts Netlify serves project screenshots from. The server only proxies images from these. */
export const SHOT_HOSTS = ['d33wubrfki0l68.cloudfront.net'];

/** Hosts a signed-in player's Netlify profile picture may come from. Anything else is dropped. */
export const AVATAR_HOSTS = [
  'avatars.githubusercontent.com',
  'avatars0.githubusercontent.com',
  'avatars1.githubusercontent.com',
  'avatars2.githubusercontent.com',
  'avatars3.githubusercontent.com',
  'secure.gravatar.com',
  'www.gravatar.com',
  'gravatar.com',
  'avatars.netlify.com',
  'd33wubrfki0l68.cloudfront.net',
];

export type TileKind = 'start' | 'domain' | 'gift' | 'edge' | 'santa' | 'bill' | 'cocoa' | 'snow';

export interface Group {
  tld: string;
  color: string; // band colour
  to: string; // gradient partner for site blocks
  ink: string; // text colour on the band
  build: number; // credits per site level
}

export interface Tile {
  kind: TileKind;
  name: string;
  group?: number;
  price?: number;
  blurb?: string;
}

export const GROUPS: Group[] = [
  { tld: '.xyz', color: '#bbee3c', to: '#10ddc4', ink: '#151f00', build: 40 },
  { tld: '.blog', color: '#fdcb65', to: '#ff7542', ink: '#251800', build: 50 },
  { tld: '.shop', color: '#ff7542', to: '#ff3d9c', ink: '#340b00', build: 70 },
  { tld: '.gift', color: '#f84747', to: '#fdcb65', ink: '#ffffff', build: 90 },
  { tld: '.dev', color: '#ff3d9c', to: '#4e49ff', ink: '#37001c', build: 110 },
  { tld: '.app', color: '#4e49ff', to: '#01d4e5', ink: '#ffffff', build: 130 },
  { tld: '.ai', color: '#01d4e5', to: '#c1b5ff', ink: '#001f23', build: 150 },
];

const d = (name: string, group: number, price: number): Tile => ({ kind: 'domain', name, group, price });
const gift: Tile = { kind: 'gift', name: 'Unwrap', blurb: 'Open a gift. It could be anything.' };
const edge: Tile = { kind: 'edge', name: 'Edge node', blurb: 'Jump straight across the board to the other edge node.' };

// 32 tiles. The two edge nodes sit exactly opposite each other.
export const TILES: Tile[] = [
  { kind: 'start', name: 'Launch', blurb: 'Collect 200 credits every time you pass.' },
  d('fruitcake', 0, 60),
  gift,
  d('uglysweater', 0, 60),
  d('regift', 0, 80),
  edge,
  d('cocoa', 1, 100),
  d('mittens', 1, 100),
  { kind: 'santa', name: 'Secret Santa', blurb: 'Every other player gives you 25 credits.' },
  d('fireside', 1, 120),
  d('wishlist', 2, 140),
  { kind: 'bill', name: 'Bandwidth bill', blurb: 'Pay 10% of your credits (50 to 200).' },
  d('stocking', 2, 140),
  d('tinsel', 2, 160),
  gift,
  d('socks', 3, 180),
  { kind: 'cocoa', name: 'Cocoa break', blurb: 'Warm up and collect 40 credits.' },
  d('surprise', 3, 180),
  d('lastminute', 3, 200),
  d('elves', 4, 220),
  gift,
  edge,
  d('sleigh', 4, 220),
  d('workshop', 4, 240),
  { kind: 'snow', name: 'Snowed in', blurb: 'You are stuck in the snow. Miss your next turn.' },
  d('snowball', 5, 260),
  d('countdown', 5, 260),
  d('carols', 5, 280),
  gift,
  d('northpole', 6, 320),
  d('reindeer', 6, 340),
  d('santa', 6, 400),
];

export const N = TILES.length;
/** Every game is this long, unless a player runs out of credits first. */
export const ROUNDS = 8;
export const START_CREDITS = 1500;
export const LAP_BONUS = 200;
export const MAX_LEVEL = 4;
export const MAX_PLAYERS = 6;
export const SANTA_GIFT = 25;
export const COCOA_BONUS = 40;

export const LEVEL_NAMES = ['Empty domain', 'Landing page', 'Online shop', 'Web app', 'Global platform'];
const RENT_MULT = [0.1, 0.3, 0.65, 1.15, 1.75];

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

/** Visit fee for a domain at a site level, before the full-TLD bonus. */
export function baseRent(tile: number, level: number): number {
  const price = TILES[tile].price ?? 0;
  return level === 0 ? Math.round(price * RENT_MULT[0]) : round5(price * RENT_MULT[level]);
}

export function buildCost(tile: number): number {
  const g = TILES[tile].group;
  return g === undefined ? 0 : GROUPS[g].build;
}

export function domainLabel(tile: number): string {
  const t = TILES[tile];
  return t.group === undefined ? t.name : `${t.name}${GROUPS[t.group].tld}`;
}

export const GROUP_TILES: number[][] = GROUPS.map((_, g) =>
  TILES.map((t, i) => (t.group === g ? i : -1)).filter((i) => i >= 0),
);

export type CardFx =
  | { k: 'cash'; amt: number }
  | { k: 'perSite'; amt: number }
  | { k: 'perLevel'; amt: number }
  | { k: 'collectEach'; amt: number }
  | { k: 'payEach'; amt: number }
  | { k: 'back'; n: number }
  | { k: 'goStart' }
  | { k: 'nextFree' }
  | { k: 'reroll' }
  | { k: 'pct'; pct: number; max: number }
  | { k: 'none' };

export interface Card {
  title: string;
  text: string;
  fx: CardFx;
  tone: 'good' | 'bad' | 'neutral';
}

export const CARDS: Card[] = [
  { title: 'Front page', text: 'Your launch post hit the front page. Collect 150 credits.', fx: { k: 'cash', amt: 150 }, tone: 'good' },
  { title: 'Sponsor', text: 'A stranger sponsored your open-source repo. Collect 100 credits.', fx: { k: 'cash', amt: 100 }, tone: 'good' },
  { title: 'Expired cert', text: 'You forgot to renew a certificate. Pay 60 credits.', fx: { k: 'cash', amt: -60 }, tone: 'bad' },
  { title: 'Holiday sale', text: 'Shoppers flood in. Collect 30 credits for every site you run.', fx: { k: 'perSite', amt: 30 }, tone: 'good' },
  { title: 'Bot swarm', text: 'Scrapers hammer your sites. Pay 15 credits per site level.', fx: { k: 'perLevel', amt: -15 }, tone: 'bad' },
  { title: 'Gift exchange', text: 'Every other player gifts you 30 credits.', fx: { k: 'collectEach', amt: 30 }, tone: 'good' },
  { title: 'Cocoa round', text: 'You buy cocoa for the table. Give every other player 20 credits.', fx: { k: 'payEach', amt: 20 }, tone: 'bad' },
  { title: 'Rollback', text: 'Instant rollback. Move back 3 tiles.', fx: { k: 'back', n: 3 }, tone: 'neutral' },
  { title: 'Atomic deploy', text: 'Shipped in one go. Advance to Launch and collect your lap credits.', fx: { k: 'goStart' }, tone: 'good' },
  { title: 'Domain coupon', text: 'Jump ahead to the next unclaimed domain.', fx: { k: 'nextFree' }, tone: 'good' },
  { title: 'Card from grandma', text: 'There are 80 credits tucked inside.', fx: { k: 'cash', amt: 80 }, tone: 'good' },
  { title: 'Staging left on', text: 'A staging server ran all December. Pay 100 credits.', fx: { k: 'cash', amt: -100 }, tone: 'bad' },
  { title: 'Cache hit', text: 'Served straight from the edge. Roll again.', fx: { k: 'reroll' }, tone: 'good' },
  { title: 'Regifted fruitcake', text: 'It is the same fruitcake as last year. Nothing happens.', fx: { k: 'none' }, tone: 'neutral' },
  { title: 'Year-end bonus', text: 'Collect 10% of your credits, up to 200.', fx: { k: 'pct', pct: 0.1, max: 200 }, tone: 'good' },
];

export interface PlayerStyle {
  name: string;
  color: string;
  ink: string;
}

export const PLAYER_STYLES: PlayerStyle[] = [
  { name: 'Pink', color: '#ff3d9c', ink: '#ffffff' },
  { name: 'Cobalt', color: '#065eff', ink: '#ffffff' },
  { name: 'Gold', color: '#fbb13d', ink: '#251800' },
  { name: 'Turquoise', color: '#10ddc4', ink: '#00201b' },
  { name: 'Orange', color: '#ff7542', ink: '#340b00' },
  { name: 'Lilac', color: '#9389c7', ink: '#ffffff' },
];

export const BOT_NAMES = ['Tinsel', 'Blitzen', 'Jingle', 'Frost', 'Nutmeg', 'Comet'];
