// Canvas-drawn textures: tile labels, dice faces, site blocks and the dice arena.
import * as THREE from 'three';
import { GROUPS, TILES, type TileKind } from '../game/board';
import type { SiteRef } from '../game/types';
import { stretchAt } from './layout';

export type { SiteRef };

export interface Fonts {
  sans: string;
  mono: string;
}

export const INK = '#131619';
export const DEEP = '#0c2a2a';
export const TEAL = '#32e6e2';
export const PAPER = '#fbfaf7';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function finish(c: HTMLCanvasElement, aniso = 8): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function gem(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.82, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.82, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, max: number, maxWidth: number) {
  let size = max;
  do {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  } while (size > 16);
  return size;
}

const TINT: Record<TileKind, string> = {
  start: '#a9f0f5',
  domain: PAPER,
  gift: '#eceaff',
  edge: '#ccf7ee',
  santa: '#ffd9d5',
  bill: '#feeed1',
  cocoa: '#ffe0cb',
  snow: '#e8fbfd',
};

const TAG: Record<TileKind, string> = {
  start: '+200',
  domain: '',
  gift: 'Open a gift',
  edge: 'Hop across',
  santa: '+25 each',
  bill: 'Pay 10%',
  cocoa: '+40',
  snow: 'Skip a turn',
};

export interface TileInfo {
  owner: { color: string; ink: string } | null;
  level: number;
  rent: number;
  /** Text is turned to face the camera when the tile is on the far side of the board. */
  flip: boolean;
  /** A real Netlify project the owner deployed here. */
  site: SiteRef | null;
}

export const LABEL_W = 384;
export const LABEL_H = 704;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Draws the top of a tile. The canvas is wrapped onto the wedge: top = towards the centre. */
export function drawTileLabel(c: HTMLCanvasElement, index: number, info: TileInfo, fonts: Fonts) {
  const ctx = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  const k = W / LABEL_W;
  const tile = TILES[index];
  const bandY = H * 0.745;
  const bandMid = bandY + (H - bandY) * 0.5;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = TINT[tile.kind];
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Everything written on a tile goes through here: centred on (W/2, y), kept in
  // proportion on the wedge, and turned around when the tile is across the board.
  const write = (y: number, draw: (maxWidth: number) => void) => {
    const sx = stretchAt(y / H, W, H);
    ctx.save();
    ctx.translate(W / 2, y);
    if (info.flip) ctx.rotate(Math.PI);
    ctx.scale(sx, 1);
    draw((W * 0.86) / sx);
    ctx.restore();
  };
  const amount = (y: number, value: number, font: string, color: string, gemColor: string) =>
    write(y, () => {
      ctx.font = font;
      const text = String(value);
      const tw = ctx.measureText(text).width;
      gem(ctx, -tw / 2 - 12 * k, 0, 17 * k, gemColor);
      ctx.fillStyle = color;
      ctx.fillText(text, 16 * k, 2 * k);
    });

  if (tile.kind === 'domain') {
    const g = GROUPS[tile.group!];
    if (info.level === 0) {
      ctx.strokeStyle = '#d5d1c7';
      ctx.lineWidth = 5 * k;
      ctx.setLineDash([14 * k, 12 * k]);
      rr(ctx, W * 0.2, H * 0.085, W * 0.6, H * 0.27, 22 * k);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const name = info.site ? clip(info.site.name, 20) : tile.name;
    write(H * 0.515, (max) => {
      ctx.fillStyle = INK;
      fitText(ctx, name, 700, fonts.sans, 70 * k, max);
      ctx.fillText(name, 0, 0);
    });

    const lineY = H * 0.648;
    if (info.owner) {
      ctx.fillStyle = info.owner.color;
      rr(ctx, W * 0.14, lineY - 36 * k, W * 0.72, 72 * k, 36 * k);
      ctx.fill();
      amount(lineY, info.rent, `700 ${38 * k}px ${fonts.mono}`, info.owner.ink, info.owner.ink);
    } else {
      amount(lineY, tile.price ?? 0, `600 ${40 * k}px ${fonts.mono}`, '#52646a', '#7a898f');
    }

    ctx.fillStyle = g.color;
    ctx.fillRect(0, bandY, W, H - bandY);
    write(bandMid, () => {
      ctx.fillStyle = g.ink;
      ctx.font = `700 ${76 * k}px ${fonts.mono}`;
      ctx.fillText(g.tld, 0, 0);
    });
  } else {
    ctx.fillStyle = 'rgba(12,42,42,0.07)';
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.24, W * 0.3, W * 0.3 * stretchAt(0.24, W, H), 0, 0, Math.PI * 2);
    ctx.fill();
    write(H * 0.6, (max) => {
      ctx.fillStyle = DEEP;
      fitText(ctx, TAG[tile.kind], 600, fonts.sans, 50 * k, max);
      ctx.fillText(TAG[tile.kind], 0, 0);
    });
    ctx.fillStyle = DEEP;
    ctx.fillRect(0, bandY, W, H - bandY);
    write(bandMid, (max) => {
      ctx.fillStyle = '#ffffff';
      fitText(ctx, tile.name, 700, fonts.sans, 58 * k, max);
      ctx.fillText(tile.name, 0, 0);
    });
  }
}

export function makeTileLabel(index: number, fonts: Fonts, small: boolean) {
  const scale = small ? 0.6 : 1;
  const { c } = canvas(Math.round(LABEL_W * scale), Math.round(LABEL_H * scale));
  drawTileLabel(c, index, { owner: null, level: 0, rent: 0, flip: false, site: null }, fonts);
  return { canvas: c, texture: finish(c, 16) };
}

export function diceTextures(): THREE.CanvasTexture[] {
  const layouts: Record<number, [number, number][]> = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
    6: [[0.29, 0.25], [0.71, 0.25], [0.29, 0.5], [0.71, 0.5], [0.29, 0.75], [0.71, 0.75]],
  };
  return [1, 2, 3, 4, 5, 6].map((n) => {
    const { c, ctx } = canvas(192, 192);
    ctx.fillStyle = '#fdfdfd';
    ctx.fillRect(0, 0, 192, 192);
    for (const [x, y] of layouts[n]) {
      if (n === 1) gem(ctx, x * 192, y * 192, 40, '#ff3d9c');
      else {
        ctx.fillStyle = DEEP;
        ctx.beginPath();
        ctx.arc(x * 192, y * 192, 19, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return finish(c, 4);
  });
}

const gradientCache = new Map<string, THREE.CanvasTexture>();
export function gradientTexture(a: string, b: string): THREE.CanvasTexture {
  const key = `${a}${b}`;
  let tex = gradientCache.get(key);
  if (!tex) {
    const { c, ctx } = canvas(64, 64);
    const g = ctx.createLinearGradient(0, 64, 64, 0);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex = finish(c, 1);
    gradientCache.set(key, tex);
  }
  return tex;
}

const siteCache = new Map<string, THREE.CanvasTexture>();
/** The face of a site block: a tiny browser window whose content grows with the level. */
export function siteTexture(group: number, level: number): THREE.CanvasTexture {
  const key = `${group}-${level}`;
  let tex = siteCache.get(key);
  if (tex) return tex;
  const W = 256;
  const H = 128;
  const { c, ctx } = canvas(W, H);
  const g = GROUPS[group];
  const grad = ctx.createLinearGradient(0, H, W, 0);
  grad.addColorStop(0, g.color);
  grad.addColorStop(1, g.to);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(18 + i * 16, 13, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const white = 'rgba(255,255,255,0.92)';
  const soft = 'rgba(255,255,255,0.5)';
  ctx.fillStyle = white;
  if (level === 1) {
    rr(ctx, 30, 46, 150, 20, 6); ctx.fill();
    ctx.fillStyle = soft;
    rr(ctx, 30, 74, 110, 10, 5); ctx.fill();
    ctx.fillStyle = white;
    rr(ctx, 30, 94, 62, 18, 9); ctx.fill();
  } else if (level === 2) {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = white;
      rr(ctx, 24 + i * 72, 42, 62, 48, 8); ctx.fill();
      ctx.fillStyle = soft;
      rr(ctx, 24 + i * 72, 98, 62, 10, 5); ctx.fill();
    }
  } else if (level === 3) {
    ctx.fillStyle = soft;
    rr(ctx, 20, 40, 50, 74, 8); ctx.fill();
    ctx.fillStyle = white;
    [34, 58, 44, 70, 52].forEach((h, i) => {
      rr(ctx, 86 + i * 31, 114 - h, 22, h, 5);
      ctx.fill();
    });
  } else {
    ctx.strokeStyle = white;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(128, 78, 36, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(128, 78, 15, 36, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(92, 78); ctx.lineTo(164, 78); ctx.stroke();
    gem(ctx, 44, 60, 14, white);
    gem(ctx, 212, 96, 11, white);
    gem(ctx, 208, 50, 7, soft);
  }
  tex = finish(c, 4);
  siteCache.set(key, tex);
  return tex;
}

/** The dice arena floor in the middle of the board. */
export function arenaTexture(): THREE.CanvasTexture {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2);
  grad.addColorStop(0, '#74efec');
  grad.addColorStop(0.55, TEAL);
  grad.addColorStop(1, '#17cfc9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.455, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([4, 22]);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.3, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // An eight-point spark behind the dice.
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    const len = i % 2 ? 150 : 236;
    ctx.beginPath();
    ctx.moveTo(0, -46);
    ctx.lineTo(17, -len * 0.5);
    ctx.lineTo(0, -len);
    ctx.lineTo(-17, -len * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return finish(c, 16);
}

export function dotTexture(): THREE.CanvasTexture {
  const { c, ctx } = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return finish(c, 1);
}

/** The face of a block that carries a real site: browser chrome over its screenshot. */
export function siteFace(site: SiteRef, group: number, fonts: Fonts, shotUrl: string | null): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const { c, ctx } = canvas(W, H);
  const tex = finish(c, 8);
  const g = GROUPS[group];
  const host = site.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const paint = (img?: HTMLImageElement) => {
    const grad = ctx.createLinearGradient(0, H, W, 0);
    grad.addColorStop(0, g.color);
    grad.addColorStop(1, g.to);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    if (img) {
      // Cover the area below the bar, anchored to the top of the page.
      const top = 44;
      const scale = Math.max(W / img.width, (H - top) / img.height);
      ctx.drawImage(img, (W - img.width * scale) / 2, top, img.width * scale, img.height * scale);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      fitText(ctx, clip(site.name, 24), 700, fonts.sans, 54, W * 0.86);
      ctx.fillText(clip(site.name, 24), W / 2, 150);
    }
    ctx.fillStyle = '#f3f1ea';
    ctx.fillRect(0, 0, W, 44);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#ff7542', '#fdcb65', '#3fb66b'][i];
      ctx.beginPath();
      ctx.arc(24 + i * 22, 22, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    rr(ctx, 96, 8, W - 112, 28, 14);
    ctx.fill();
    ctx.fillStyle = '#52646a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `500 17px ${fonts.mono}`;
    ctx.fillText(clip(host, 34), 110, 23);
    tex.needsUpdate = true;
  };
  paint();
  if (shotUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => paint(img);
    img.src = shotUrl;
  }
  return tex;
}

/** A small floating sign with a real site's name. Returns the texture and its width/height ratio. */
export function nameTag(text: string, color: string, fonts: Fonts): { texture: THREE.CanvasTexture; aspect: number } {
  const label = clip(text, 24);
  const probe = canvas(8, 8).ctx;
  probe.font = `600 34px ${fonts.mono}`;
  const W = Math.ceil(probe.measureText(label).width) + 92;
  const H = 64;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#ffffff';
  rr(ctx, 2, 2, W - 4, H - 4, 30);
  ctx.fill();
  ctx.strokeStyle = 'rgba(12,42,42,0.18)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(34, H / 2, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = `600 34px ${fonts.mono}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 56, H / 2 + 2);
  return { texture: finish(c, 4), aspect: W / H };
}

/** A soft dark pool under the board so it sits on the page instead of hovering. */
export function groundShadow(): THREE.CanvasTexture {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(12,42,42,0.3)');
  g.addColorStop(0.42, 'rgba(12,42,42,0.24)');
  g.addColorStop(0.62, 'rgba(12,42,42,0.09)');
  g.addColorStop(0.82, 'rgba(12,42,42,0.02)');
  g.addColorStop(1, 'rgba(12,42,42,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, 1);
}

/**
 * The pin that floats above a piece: a disc in the player's colour with their
 * first letter, or their profile picture when they are signed in.
 */
export function pinTexture(color: string, ink: string, letter: string, fonts: Fonts, avatarUrl: string | null): THREE.CanvasTexture {
  const W = 128;
  const H = 160;
  const { c, ctx } = canvas(W, H);
  const tex = finish(c, 4);
  const cx = W / 2;
  const cy = 62;
  const r = 54;
  const paint = (img?: HTMLImageElement) => {
    ctx.clearRect(0, 0, W, H);
    // The point at the bottom, then the disc over it.
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy + 42);
    ctx.lineTo(cx, H - 6);
    ctx.lineTo(cx + 26, cy + 42);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r - 9, 0, Math.PI * 2);
      ctx.clip();
      const scale = Math.max(((r - 9) * 2) / img.width, ((r - 9) * 2) / img.height);
      ctx.drawImage(img, cx - (img.width * scale) / 2, cy - (img.height * scale) / 2, img.width * scale, img.height * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 66px ${fonts.sans}`;
      ctx.fillText(letter, cx, cy + 5);
    }
    tex.needsUpdate = true;
  };
  paint();
  if (avatarUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => paint(img);
    img.src = avatarUrl;
  }
  return tex;
}
