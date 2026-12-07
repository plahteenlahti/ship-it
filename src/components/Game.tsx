'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAYER_STYLES } from '@/game/board';
import { demoState } from '@/game/demo';
import { NO_PROGRESS, PIECES, isUnlocked, type Progress } from '@/game/pieces';
import { tagOf } from '@/game/ranking';
import type { Boards, ClientMsg, Ev, GameState, RankNote, ServerStats, SiteRef } from '@/game/types';
import { Conn, browserId, httpBase, savedSeat, type ConnStatus } from '@/lib/conn';
import { describe } from '@/lib/log';
import { NETLIFY_CLIENT_ID, loadAccount, mockAccount, netlifyToken, signIn, signOut, type NetlifyAccount } from '@/lib/netlify';
import { loadMuted, setMuted, sfx, unlockAudio } from '@/lib/sfx';
import type { BoardScene, CameraMode } from '@/three/BoardScene';
import BuildPicker from './BuildPicker';
import Hud from './Hud';
import Landing from './Landing';
import Lobby from './Lobby';
import PiecePicker from './PiecePicker';
import Ranking from './Ranking';

export interface LogLine {
  id: number;
  text: string;
}

// Seeded from the clock so ids stay unique even if this module is reloaded mid-game.
let logId = Date.now();

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export default function Game() {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [room, setRoom] = useState<string | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [view, setView] = useState<GameState | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [card, setCard] = useState<{ card: number; pid: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [muted, setMutedState] = useState(false);
  const [invite, setInvite] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [sceneReady, setSceneReady] = useState(0);
  const [noWebgl, setNoWebgl] = useState(false);
  const [, setStats] = useState<ServerStats | null>(null);
  const [camera, setCameraState] = useState<CameraMode>('follow');
  const [account, setAccount] = useState<NetlifyAccount | null>(null);
  const [canSignIn, setCanSignIn] = useState(false);
  const [choosing, setChoosing] = useState<number | null>(null);
  const [guide, setGuide] = useState(false);
  const [showLog, setShowLogState] = useState(true);
  const [boards, setBoards] = useState<Boards | null>(null);
  const [rank, setRank] = useState<RankNote | null>(null);
  const [myTag, setMyTag] = useState<string | null>(null);
  const [piece, setPieceState] = useState(0);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<Progress>(NO_PROGRESS);
  const [unlocks, setUnlocks] = useState<string[]>([]);

  const hostRef = useRef<HTMLDivElement>(null);
  const floatsRef = useRef<HTMLDivElement>(null);
  const conn = useRef<Conn | null>(null);
  const scene = useRef<BoardScene | null>(null);
  const queue = useRef<{ s: GameState; ev: Ev[] }[]>([]);
  const running = useRef(false);
  const youRef = useRef<string | null>(null);
  const roomRef = useRef<string | null>(null);
  const cardDone = useRef<(() => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressRef = useRef<Progress>(NO_PROGRESS);
  const accountRef = useRef<NetlifyAccount | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4200);
  }, []);

  /** Something the player did that pieces are earned for. Kept in this browser only. */
  const earn = useCallback((change: (p: Progress) => Progress) => {
    const prev = progressRef.current;
    const next = change(prev);
    progressRef.current = next;
    setProgress(next);
    remember('shipit:progress', JSON.stringify(next));
    const fresh = PIECES.filter((_, i) => !isUnlocked(i, prev) && isUnlocked(i, next)).map((p) => p.name);
    if (fresh.length) setUnlocks((u) => [...u, ...fresh]);
  }, []);

  const closeCard = useCallback(() => {
    cardDone.current?.();
    cardDone.current = null;
    setCard(null);
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (queue.current.length) {
      const backlog = queue.current.length;
      const { s, ev } = queue.current.shift()!;
      const board = scene.current;
      if (board) board.fast = backlog > 3;
      if (ev.length) setBusy(true);
      for (const e of ev) {
        const text = describe(e, s);
        if (text) setLog((l) => [...l.slice(-40), { id: ++logId, text }]);
        if (e.k === 'turn') {
          setSelected(null);
          if (e.p === youRef.current) sfx('turn');
        }
        if (board) await board.play(e);
      }
      setView(s);
      scene.current?.sync(s);
    }
    setBusy(false);
    running.current = false;
  }, []);

  const backToStart = useCallback(() => {
    queue.current = [];
    roomRef.current = null;
    youRef.current = null;
    setRoom(null);
    setYou(null);
    setView(null);
    setLog([]);
    setSelected(null);
    setChoosing(null);
    setPending(false);
    setInvite(null);
    setRank(null);
    setUnlocks([]);
    setPicking(false);
    window.history.replaceState(null, '', window.location.pathname);
    scene.current?.sync(demoState());
  }, []);

  // Connection to the game server.
  useEffect(() => {
    setMutedState(loadMuted());
    const saved = recall('shipit:name') ?? '';
    const cam = recall('shipit:camera');
    if (cam === 'follow' || cam === 'free' || cam === 'top') setCameraState(cam);
    setGuide(recall('shipit:guide') !== 'done');
    setShowLogState(recall('shipit:log') !== 'hidden' && window.innerWidth > 860);
    setName(saved);
    const savedPiece = Number(recall('shipit:piece'));
    try {
      const p = JSON.parse(recall('shipit:progress') ?? 'null') as Partial<Progress> | null;
      if (p) progressRef.current = { finished: Number(p.finished) || 0, won: Number(p.won) || 0, top10: !!p.top10 };
    } catch {}
    setProgress(progressRef.current);
    if (Number.isInteger(savedPiece) && savedPiece >= 0 && savedPiece < PIECES.length && isUnlocked(savedPiece, progressRef.current)) setPieceState(savedPiece);
    const query = new URLSearchParams(window.location.search);
    const code = (query.get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (code.length === 4) setInvite(code);

    // Optional Netlify account: restore it if this tab is already signed in.
    const mock = process.env.NODE_ENV !== 'production' && query.has('mock');
    setCanSignIn(!!NETLIFY_CLIENT_ID || mock);
    const token = netlifyToken();
    if (mock) {
      accountRef.current = mockAccount();
      setAccount(accountRef.current);
    } else if (token) {
      loadAccount(token)
        .then((acc) => {
          accountRef.current = acc;
          setAccount(acc);
          if (!saved) setName(acc.name);
          // Already back at a table after a reload: the picture catches up.
          if (roomRef.current && youRef.current) conn.current?.send({ t: 'avatar', url: acc.avatar });
        })
        .catch(() => {
          signOut();
          notify('Your Netlify sign-in ran out. Sign in again to use your sites.');
        });
    }

    // The tag the world ranking shows for this browser, to mark "you" in the lists.
    if (crypto.subtle) {
      crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(browserId()))
        .then((buf) => setMyTag(tagOf(Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join(''))))
        .catch(() => {});
    }

    const c = new Conn({
      status: setStatus,
      hello: setStats,
      board: setBoards,
      rank: (note) => {
        setRank(note);
        if (note.rank !== null && note.rank <= 10 && !note.skip) earn((p) => ({ ...p, top10: true }));
      },
      joined: (r, id) => {
        roomRef.current = r;
        youRef.current = id;
        setRoom(r);
        setYou(id);
        setPending(false);
        const next = new URLSearchParams(window.location.search);
        next.set('room', r);
        window.history.replaceState(null, '', `?${next}`);
      },
      state: (s, ev) => {
        if (s.room !== roomRef.current) return;
        // Who is here or away should show at once, not after the animations in the queue.
        setView((v) =>
          v && v.room === s.room
            ? {
                ...v,
                host: s.host,
                players: v.players.map((p) => {
                  const now = s.players.find((q) => q.id === p.id);
                  return now ? { ...p, away: now.away, connected: now.connected } : p;
                }),
              }
            : v,
        );
        queue.current.push({ s, ev });
        void pump();
      },
      error: (msg, fatal) => {
        notify(msg);
        setPending(false);
        if (fatal) backToStart();
      },
    });
    conn.current = c;
    // Coming back to a game in this tab (a refresh): take the same seat again.
    const seat = code.length === 4 ? savedSeat(code) : null;
    if (seat) {
      setPending(true);
      c.send({ t: 'join', room: code, name: saved || 'Player', token: seat });
    }
    return () => c.close();
  }, [pump, notify, backToStart, earn]);

  // The 3D board.
  useEffect(() => {
    let dead = false;
    let board: BoardScene | null = null;
    (async () => {
      const css = getComputedStyle(document.documentElement);
      const family = `${css.getPropertyValue('--font-allo').trim() || 'system-ui'}, sans-serif`;
      const fonts = { sans: family, mono: family };
      await Promise.race([
        Promise.all([500, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px ${family}`))),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
      const { BoardScene: Scene } = await import('@/three/BoardScene');
      if (dead || !hostRef.current || !floatsRef.current) return;
      try {
        board = new Scene(hostRef.current, floatsRef.current, fonts, {
          onSelect: (tile) => setSelected(tile),
          onCamera: (mode) => setCameraState(mode),
          shotUrl: (shot) => (shot ? `${httpBase()}/api/shot?u=${encodeURIComponent(shot)}` : null),
          sfx,
          showCard: (c, pid) =>
            new Promise<void>((resolve) => {
              setCard({ card: c, pid });
              const timer = setTimeout(() => {
                setCard(null);
                resolve();
              }, 3400);
              cardDone.current = () => {
                clearTimeout(timer);
                resolve();
              };
            }),
        });
      } catch {
        setNoWebgl(true);
        return;
      }
      scene.current = board;
      if (process.env.NODE_ENV !== 'production') (window as unknown as { __board?: BoardScene }).__board = board;
      setSceneReady((n) => n + 1);
    })();
    return () => {
      dead = true;
      board?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (!sceneReady || !scene.current) return;
    scene.current.sync(view ?? demoState());
    scene.current.setMode(!view || view.phase === 'lobby' ? 'attract' : view.phase === 'ended' ? 'ended' : 'play');
    // Only the phase should retrigger this: `view` changes on every move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneReady, view?.phase, view === null]);

  // A new game starts: the last game's ranking result no longer applies.
  useEffect(() => {
    if (view?.phase !== 'playing') return;
    setRank(null);
    setUnlocks([]);
    setPicking(false);
  }, [view?.phase]);

  // A game this player sat in has ended: count it once, for the pieces it unlocks.
  useEffect(() => {
    if (!view || view.phase !== 'ended' || busy || !you || !view.players.some((p) => p.id === you)) return;
    const key = `${view.room}:${view.game ?? 0}`;
    if (recall('shipit:counted') === key) return;
    remember('shipit:counted', key);
    const won = view.winner === you;
    earn((p) => ({ ...p, finished: p.finished + 1, won: p.won + (won ? 1 : 0) }));
    // Only the phase should retrigger this: `view` changes on every move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.phase, busy, you, earn]);

  useEffect(() => {
    scene.current?.select(selected);
  }, [selected, sceneReady]);

  useEffect(() => {
    scene.current?.setCamera(camera);
  }, [camera, sceneReady]);

  const setCamera = (mode: CameraMode) => {
    setCameraState(mode);
    // "top" is a one-off move, so remember the mode it leaves the player in.
    remember('shipit:camera', mode === 'top' ? 'free' : mode);
  };

  const send = useCallback((m: ClientMsg) => {
    unlockAudio();
    conn.current?.send(m);
  }, []);

  /**
   * Build one level. A signed-in player is asked which of their real sites to show
   * the first time they build on a domain, so nothing of theirs appears unasked.
   */
  const build = (tile: number) => {
    const fresh = !!view && view.levels[tile] === 0 && !view.sites?.[tile];
    if (account && account.sites.length && fresh) setChoosing(tile);
    else send({ t: 'build', tile });
  };

  const pickSite = (site: SiteRef | null) => {
    if (choosing === null) return;
    send({ t: 'build', tile: choosing, site: site ?? undefined });
    setChoosing(null);
  };

  const start = (m: ClientMsg) => {
    setPending(true);
    remember('shipit:name', name.trim());
    // The piece they chose, and their Netlify picture when signed in. Never the sign-in token.
    send(m.t === 'create' || m.t === 'join' ? { ...m, piece, avatar: account?.avatar ?? null } : m);
  };

  /** Choose a piece. At a table (not mid-game) the others see the change at once. */
  const choosePiece = (n: number) => {
    setPieceState(n);
    remember('shipit:piece', String(n));
    if (room && view && view.phase !== 'playing' && you) send({ t: 'piece', n });
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
    unlockAudio();
  };

  const leave = () => {
    send({ t: 'leave' });
    backToStart();
  };

  /** "I am back": show it at once, and tell the server. */
  const comeBack = () => {
    setView((v) => (v ? { ...v, players: v.players.map((p) => (p.id === you ? { ...p, away: false } : p)) } : v));
    send({ t: 'here' });
  };

  const inGame = !!room && !!view;
  const me = inGame ? view.players.find((p) => p.id === you) : undefined;
  const taken: Record<number, string> = {};
  if (inGame) for (const p of view.players) if (!p.bot && p.id !== you) taken[p.piece] = p.name;

  return (
    <main className={`app ${inGame && view.phase !== 'lobby' ? 'is-playing' : 'is-menu'}`} onPointerDown={unlockAudio}>
      <div className="stage" ref={hostRef} />
      <div className="floats" ref={floatsRef} aria-hidden="true" />
      {noWebgl && <p className="nowebgl">This game needs WebGL to draw the board. Try a current version of Chrome, Safari, Edge or Firefox.</p>}

      {!inGame && (
        <Landing
          name={name}
          setName={setName}
          connected={status === 'open'}
          invite={invite}
          pending={pending}
          canSignIn={canSignIn}
          account={account}
          piece={piece}
          onPiece={() => setPicking(true)}
          onSignIn={signIn}
          onSignOut={() => {
            signOut();
            accountRef.current = null;
            setAccount(null);
          }}
          onBots={() => start({ t: 'create', name: name.trim() || 'Player', bots: 2 })}
          onHost={() => start({ t: 'create', name: name.trim() || 'Player' })}
          onJoin={(code) => start({ t: 'join', room: code, name: name.trim() || 'Player' })}
          onDismissInvite={() => {
            setInvite(null);
            window.history.replaceState(null, '', window.location.pathname);
          }}
        />
      )}

      {inGame && view.phase === 'lobby' && <Lobby state={view} you={you} send={send} onLeave={leave} notify={notify} onPiece={() => setPicking(true)} />}

      {inGame && view.phase !== 'lobby' && (
        <Hud
          state={view}
          you={you}
          busy={busy}
          rank={rank}
          unlocks={unlocks}
          onPiece={() => setPicking(true)}
          log={log}
          showLog={showLog}
          setShowLog={(on) => {
            setShowLogState(on);
            remember('shipit:log', on ? 'shown' : 'hidden');
          }}
          selected={selected}
          setSelected={setSelected}
          card={card}
          closeCard={closeCard}
          send={send}
          build={build}
          comeBack={comeBack}
          camera={camera}
          setCamera={setCamera}
          muted={muted}
          toggleMute={toggleMute}
          notify={notify}
          onLeave={leave}
          guide={guide}
          endGuide={() => {
            setGuide(false);
            remember('shipit:guide', 'done');
          }}
          startGuide={() => setGuide(true)}
        />
      )}

      {choosing !== null && account && view && (
        <BuildPicker
          tile={choosing}
          sites={account.sites}
          used={new Set((view.sites ?? []).filter(Boolean).map((s) => s!.name))}
          onPick={pickSite}
          onClose={() => setChoosing(null)}
        />
      )}

      <Ranking boards={boards} me={myTag ? { name: (me?.name ?? name).trim() || 'Player', tag: myTag } : null} />

      {picking && (
        <PiecePicker
          current={me?.piece ?? piece}
          color={PLAYER_STYLES[me?.style ?? 0].color}
          taken={taken}
          progress={progress}
          onPick={choosePiece}
          onClose={() => setPicking(false)}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      {inGame && status !== 'open' && (
        <div className="reconnect" role="status">
          Connection lost. Trying again.
        </div>
      )}
    </main>
  );
}
