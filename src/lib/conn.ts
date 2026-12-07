// WebSocket connection to the Netlify Server, with automatic reconnects.
import type { Boards, ClientMsg, Ev, GameState, RankNote, ServerMsg, ServerStats } from '../game/types';

export type ConnStatus = 'connecting' | 'open' | 'closed';

export interface ConnHandlers {
  status(s: ConnStatus): void;
  hello(stats: ServerStats): void;
  joined(room: string, you: string | null): void;
  state(s: GameState, ev: Ev[]): void;
  board(boards: Boards): void;
  rank(note: RankNote): void;
  error(msg: string, fatal: boolean): void;
}

/** Base URL for plain HTTP calls to the game server ('' when it shares this origin). */
export function httpBase(): string {
  return window.location.port === '3000' ? `http://${window.location.hostname}:8787` : '';
}

function serverUrl(): string {
  const fixed = process.env.NEXT_PUBLIC_WS_URL;
  if (fixed) return fixed;
  const { protocol, hostname, host, port } = window.location;
  // `bun dev` serves the page on :3000 and the game server on :8787.
  if (port === '3000') return `ws://${hostname}:8787/api/ws`;
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/api/ws`;
}

const tokenKey = (room: string) => `shipit:seat:${room}`;

export function savedSeat(room: string): string | null {
  try {
    return sessionStorage.getItem(tokenKey(room));
  } catch {
    return null;
  }
}

let tabId = '';

/**
 * A random id this browser keeps, so the world ranking can tell players apart
 * without accounts. It says nothing about the person. If the browser will not
 * store it, an id for this tab is used instead.
 */
export function browserId(): string {
  const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    let id = localStorage.getItem('shipit:id');
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = fresh();
      localStorage.setItem('shipit:id', id);
    }
    return id;
  } catch {
    return (tabId ||= fresh());
  }
}

export class Conn {
  private ws: WebSocket | null = null;
  private closed = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seat: { room: string; token: string | null; name: string } | null = null;
  private outbox: ClientMsg[] = [];

  constructor(private h: ConnHandlers) {
    this.open();
  }

  private open() {
    if (this.closed) return;
    this.h.status('connecting');
    const ws = new WebSocket(serverUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.h.status('open');
      // After a drop, reclaim the same seat before anything else.
      const hello = this.outbox.splice(0);
      if (hello.length) for (const m of hello) ws.send(JSON.stringify(m));
      else if (this.seat) {
        const again: ClientMsg = { t: 'join', room: this.seat.room, name: this.seat.name, token: this.seat.token ?? undefined, pid: browserId() };
        ws.send(JSON.stringify(again));
      }
    };
    ws.onmessage = (e) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.t === 'hello') this.h.hello(m);
      else if (m.t === 'joined') {
        if (this.seat) this.seat = { ...this.seat, room: m.room, token: m.token };
        else this.seat = { room: m.room, token: m.token, name: '' };
        try {
          if (m.token) sessionStorage.setItem(tokenKey(m.room), m.token);
        } catch {}
        this.h.joined(m.room, m.you);
      } else if (m.t === 'state') this.h.state(m.s, m.ev);
      else if (m.t === 'board') this.h.board(m.boards);
      else if (m.t === 'rank') this.h.rank(m);
      else if (m.t === 'error') {
        if (m.fatal) this.seat = null;
        this.h.error(m.msg, !!m.fatal);
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closed) return;
      this.h.status('closed');
      // 1012 means the server is restarting (a redeploy): come straight back.
      const delay = e.code === 1012 ? 400 : Math.min(5000, 600 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.open(), delay);
    };
    ws.onerror = () => {};
  }

  send(m: ClientMsg) {
    if (m.t === 'create' || m.t === 'join') m = { ...m, pid: browserId() };
    if (m.t === 'create') this.seat = null;
    if (m.t === 'join') this.seat = { room: m.room, token: m.token ?? null, name: m.name };
    if (m.t === 'leave') this.seat = null;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
    else if (m.t === 'create' || m.t === 'join') this.outbox = [m];
  }

  rename(name: string) {
    if (this.seat) this.seat.name = name;
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
  }
}
