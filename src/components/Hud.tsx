'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CARDS,
  GAME_NAME,
  GROUPS,
  GROUP_TILES,
  LEVEL_NAMES,
  MAX_LEVEL,
  PLAYER_STYLES,
  ROUNDS,
  TILES,
  baseRent,
  buildCost,
  domainLabel,
} from '@/game/board';
import { buildable, netWorth, ownsGroup, standings } from '@/game/engine';
import type { ClientMsg, GameState, Player, RankNote } from '@/game/types';
import type { CameraMode } from '@/three/BoardScene';
import Face from './Face';
import type { LogLine } from './Game';
import { copyInvite } from './Lobby';
import Tutorial from './Tutorial';

interface Props {
  state: GameState;
  you: string | null;
  busy: boolean;
  rank: RankNote | null;
  /** Pieces this game unlocked, by name. */
  unlocks: string[];
  onPiece(): void;
  log: LogLine[];
  showLog: boolean;
  setShowLog(on: boolean): void;
  selected: number | null;
  setSelected(t: number | null): void;
  card: { card: number; pid: string } | null;
  closeCard(): void;
  send(m: ClientMsg): void;
  build(tile: number): void;
  comeBack(): void;
  camera: CameraMode;
  setCamera(mode: CameraMode): void;
  muted: boolean;
  toggleMute(): void;
  notify(msg: string): void;
  onLeave(): void;
  guide: boolean;
  endGuide(): void;
  startGuide(): void;
}

function Gem() {
  return (
    <svg className="gem" viewBox="0 0 10 12" aria-hidden="true">
      <path d="M5 0l5 6-5 6-5-6z" />
    </svg>
  );
}

function Credits({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 500);
      const v = Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3)));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <span className="credits mono">
      <Gem />
      {shown.toLocaleString('en-US')}
    </span>
  );
}

function PlayerRow({ p, s, you, active }: { p: Player; s: GameState; you: string | null; active: boolean }) {
  const domains = s.owners.filter((o) => o === p.id).length;
  const sites = s.owners.filter((o, t) => o === p.id && s.levels[t] > 0).length;
  return (
    <li className={`player ${active ? 'is-active' : ''} ${p.out ? 'is-out' : ''}`}>
      <Face p={p} />
      <div className="player-main">
        <span className="player-name">
          {p.name}
          {p.id === you && <em>you</em>}
          {p.bot && <em>bot</em>}
          {!p.bot && (!p.connected || p.away) && <em>away</em>}
          {p.skip && <em>snowed in</em>}
        </span>
        <span className="player-sub">
          {p.out ? 'Out of credits' : `${domains} ${domains === 1 ? 'domain' : 'domains'}, ${sites} ${sites === 1 ? 'site' : 'sites'}`}
        </span>
      </div>
      {!p.out && <Credits value={p.credits} />}
    </li>
  );
}

/** Details of one tile. Read-only: building happens in the action bar at the bottom. */
function TileCard({ tile, s, you, onClose }: { tile: number; s: GameState; you: string | null; onClose(): void }) {
  const t = TILES[tile];
  if (t.kind !== 'domain') {
    return (
      <aside className="panel tilecard" aria-label={t.name}>
        <button className="x" aria-label="Close" onClick={onClose}>×</button>
        <h3>{t.name}</h3>
        <p>{t.blurb}</p>
      </aside>
    );
  }
  const g = GROUPS[t.group!];
  const ownerId = s.owners[tile];
  const owner = s.players.find((p) => p.id === ownerId);
  const level = s.levels[tile];
  const double = !!ownerId && ownsGroup(s, ownerId, t.group!);
  const mine = !!you && ownerId === you;
  const site = s.sites?.[tile] ?? null;
  return (
    <aside className="panel tilecard" aria-label={domainLabel(tile)}>
      <button className="x" aria-label="Close" onClick={onClose}>×</button>
      <h3>
        {t.name}
        <span className="tld" style={{ background: g.color, color: g.ink }}>{g.tld}</span>
      </h3>
      {site && (
        <a className="realsite" href={site.url} target="_blank" rel="noopener noreferrer">
          {site.shot ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={site.shot} alt="" loading="lazy" />
          ) : (
            <span className="noshot" aria-hidden="true" />
          )}
          <span>
            <strong>{site.name}</strong>
            <span>A real site. Open {site.url.replace(/^https:\/\//, '')}</span>
          </span>
        </a>
      )}
      <p className="owner">
        {owner ? (
          <>
            <i style={{ background: PLAYER_STYLES[owner.style].color }} aria-hidden="true" />
            {mine ? 'Yours' : `Owned by ${owner.name}`}
          </>
        ) : (
          <>Free. Costs <Gem />{t.price}</>
        )}
      </p>
      <table>
        <caption>What a visitor pays{double ? `, doubled for owning every ${g.tld}` : ''}</caption>
        <tbody>
          {LEVEL_NAMES.map((label, l) => (
            <tr key={label} className={owner && l === level ? 'is-current' : ''}>
              <th scope="row">{label}</th>
              <td className="mono"><Gem />{baseRent(tile, l) * (double ? 2 : 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!double && <p className="hint">Own all {GROUP_TILES[t.group!].length} {g.tld} domains and visitors pay double.</p>}
    </aside>
  );
}

/** The action bar: what you can do right now, including everything you can build. */
function Dock({ s, you, busy, send, build, comeBack, setSelected }: Pick<Props, 'you' | 'busy' | 'send' | 'build' | 'comeBack' | 'setSelected'> & { s: GameState }) {
  const cur = s.players[s.turn];
  const me = s.players.find((p) => p.id === you);
  const mine = !!me && cur?.id === you;
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!mine || !s.deadline) return setLeft(null);
    const tick = () => setLeft(Math.max(0, Math.ceil((s.deadline - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [mine, s.deadline]);

  const primary: ClientMsg | null =
    !mine || busy || me?.away ? null : s.step === 'roll' ? { t: 'roll' } : s.step === 'buy' ? { t: 'buy' } : { t: 'end' };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== ' ' && e.key !== 'Enter') || !primary) return;
      if ((e.target as HTMLElement).closest('button, input, a, textarea, select')) return;
      e.preventDefault();
      send(primary);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!cur) return null;
  if (me?.away) {
    return (
      <div className="dock panel is-mine">
        <div className="dock-row">
          <div className="dock-text">
            <strong aria-live="polite">You were away, so the game played for you</strong>
          </div>
          <div className="dock-actions">
            <button className="btn btn-primary btn-big" onClick={comeBack}>
              I am back
            </button>
          </div>
        </div>
      </div>
    );
  }
  const tile = TILES[cur.pos];
  const options = mine && s.step !== 'buy' ? buildable(s, you!) : [];
  const urgent = left !== null && left <= 15;

  let title: string;
  let sub: React.ReactNode = null;
  if (!me) title = `${cur.name} is playing. You are watching.`;
  else if (!mine) {
    title =
      s.step === 'buy' ? `${cur.name} is deciding on ${domainLabel(cur.pos)}` : s.step === 'manage' ? `${cur.name} is building` : `${cur.name} is rolling`;
  } else if (s.step === 'roll') title = s.doubles > 0 ? 'Doubles. Roll again' : 'Your turn';
  else if (s.step === 'buy') {
    title = `${domainLabel(cur.pos)} is free`;
    sub = (
      <>
        Others pay you <span className="mono"><Gem />{baseRent(cur.pos, 0)}</span> when they land here, up to{' '}
        <span className="mono"><Gem />{baseRent(cur.pos, MAX_LEVEL)}</span> once you build on it.
      </>
    );
  } else title = 'Build something, or end your turn';

  return (
    <div className={`dock panel ${mine ? 'is-mine' : ''}`}>
      <div className="dock-row">
        <Face p={cur} />
        <div className="dock-text">
          <span className="dock-title">
            <strong aria-live="polite">{title}</strong>
            {urgent && <span className="timer mono">{left}s</span>}
          </span>
          {sub && <span className="dock-sub">{sub}</span>}
        </div>
        {mine && (
          <div className="dock-actions">
            {s.step === 'roll' && (
              <button className="btn btn-primary btn-big" disabled={busy} onClick={() => send({ t: 'roll' })}>
                Roll dice
              </button>
            )}
            {s.step === 'buy' && (
              <>
                <button className="btn btn-primary btn-big" disabled={busy} onClick={() => send({ t: 'buy' })}>
                  Buy for <span className="mono"><Gem />{tile.price}</span>
                </button>
                <button className="btn btn-ghost btn-big" disabled={busy} onClick={() => send({ t: 'pass' })}>
                  Skip
                </button>
              </>
            )}
            {s.step === 'manage' && (
              <button className="btn btn-primary btn-big" disabled={busy} onClick={() => send({ t: 'end' })}>
                End turn
              </button>
            )}
          </div>
        )}
      </div>
      {options.length > 0 && (
        <div className="builds" aria-label="What you can build">
          <span className="builds-label">{s.step === 'roll' ? 'Or build first' : 'You can build'}</span>
          <div className="builds-list">
            {options.map((t) => {
              const level = s.levels[t];
              const twice = ownsGroup(s, you!, TILES[t].group!) ? 2 : 1;
              return (
                <button
                  key={t}
                  className="build"
                  disabled={busy}
                  onClick={() => {
                    // Show the domain's details beside the board when there is room for them.
                    if (window.innerWidth > 860) setSelected(t);
                    build(t);
                  }}
                >
                  <span className="build-where">
                    <i style={{ background: GROUPS[TILES[t].group!].color }} aria-hidden="true" />
                    {domainLabel(t)}
                  </span>
                  <strong>
                    Build {LEVEL_NAMES[level + 1].toLowerCase()} <span className="mono"><Gem />{buildCost(t)}</span>
                  </strong>
                  <span className="build-why">
                    Visitors pay <span className="mono">{baseRent(t, level) * twice}</span> now,{' '}
                    <span className="mono">{baseRent(t, level + 1) * twice}</span> after
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Rules({ onClose, onGuide }: { onClose(): void; onGuide(): void }) {
  return (
    <div className="scrim" onClick={onClose}>
      <div className="panel modal" role="dialog" aria-modal="true" aria-labelledby="rules-title" onClick={(e) => e.stopPropagation()}>
        <button className="x" aria-label="Close" onClick={onClose}>×</button>
        <h2 id="rules-title">How to play</h2>
        <ol>
          <li>Roll the dice and your piece moves. You get 200 credits each time you pass Launch.</li>
          <li>Land on a free domain and you can buy it. When other players land there, they pay you.</li>
          <li>Build sites on your domains. Each level makes visitors pay more.</li>
          <li>Own all three domains with the same ending, like .dev, and visitors pay double.</li>
          <li>Gifts give a surprise. Edge nodes jump you across the board. Snow makes you miss a turn.</li>
          <li>After {ROUNDS} rounds, the player worth the most wins. Credits, domains and sites all count.</li>
          <li>If a player runs out of credits, the game ends at once. That player comes last, and the richest of the others wins.</li>
        </ol>
        <p className="hint">Roll doubles and you roll again. You cannot spend your last credit, so keep enough for the next visit.</p>
        <p className="hint">What you are worth at the end also counts for the world ranking at the top of the screen.</p>
        <div className="actions">
          <button className="btn btn-ghost" onClick={onGuide}>
            Show the guide again
          </button>
        </div>
      </div>
    </div>
  );
}

/** Where this game put the player in the world ranking, in one or two plain sentences. */
function rankLine(r: RankNote): string {
  const n = (v: number) => v.toLocaleString('en-US');
  if (r.skip === 'idle') return 'This game does not count for the world ranking, because the game played more than a quarter of your moves for you.';
  if (r.skip === 'twice') return 'This seat does not count for the world ranking. Your browser had two seats in this game, and only the first one counts.';
  if (r.rank === null) {
    return r.floor === null
      ? `World ranking: your ${n(r.worth)} is not on the list.`
      : `World ranking: your ${n(r.worth)} did not reach the top 100. The list starts at ${n(r.floor)}.`;
  }
  if (r.best > r.worth) return `World ranking: your best is still ${n(r.best)}, at number ${r.rank}. This game: ${n(r.worth)}.`;
  return r.rank === 1 ? `World ranking: your ${n(r.worth)} is the best score in the world.` : `World ranking: your ${n(r.worth)} is number ${r.rank}.`;
}

/** "Snowman", "Snowman and Plug", "Snowman, Plug and Brackets". */
function listNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function EndScreen({ s, you, rank, unlocks, onPiece, send, onLeave }: Pick<Props, 'you' | 'rank' | 'unlocks' | 'onPiece' | 'send' | 'onLeave'> & { s: GameState }) {
  const table = standings(s);
  const winner = s.players.find((p) => p.id === s.winner);
  const broke = s.players.find((p) => p.out);
  const seated = !!you && s.players.some((p) => p.id === you);
  const isHost = s.host === you;
  const host = s.players.find((p) => p.id === s.host);
  return (
    <div className="scrim scrim-end">
      <div className="panel modal end" role="dialog" aria-labelledby="end-title">
        <p className="kicker">
          {broke ? (broke.id === you ? 'You ran out of credits. Game over' : `${broke.name} ran out of credits. Game over`) : `Game over after ${s.round} rounds`}
        </p>
        <h2 id="end-title">{winner?.id === you ? 'You win' : `${winner?.name} wins`}</h2>
        <ol className="table">
          {table.map((row, i) => {
            const p = s.players.find((q) => q.id === row.id)!;
            return (
              <li key={row.id} className={i === 0 ? 'is-first' : ''}>
                <span className="rank mono">{i + 1}</span>
                <Face p={p} />
                <span className="player-name">
                  {p.name}
                  {p.id === you && <em>you</em>}
                </span>
                <span className="mono worth">
                  {row.out ? 'out' : <><Gem />{netWorth(s, row.id).toLocaleString('en-US')}</>}
                </span>
              </li>
            );
          })}
        </ol>
        {rank && rank.rounds === s.maxRounds && (
          <p className={`world ${rank.rank === 1 && !rank.skip && rank.best <= rank.worth ? 'is-record' : ''}`}>{rankLine(rank)}</p>
        )}
        {unlocks.length > 0 && (
          <p className="world is-record">
            {unlocks.length === 1 ? 'New piece unlocked' : 'New pieces unlocked'}: {listNames(unlocks)}.
          </p>
        )}
        <div className="actions">
          {isHost ? (
            <button className="btn btn-primary" onClick={() => send({ t: 'again' })}>
              Play again
            </button>
          ) : (
            you && <p className="waiting">Waiting for {host?.name ?? 'the host'} to start a new game</p>
          )}
          {seated && (
            <button className="btn btn-ghost" onClick={onPiece}>
              Change piece
            </button>
          )}
          <button className="btn btn-ghost" onClick={onLeave}>
            Back to start
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Hud(props: Props) {
  const { state: s, you, busy, rank, unlocks, onPiece, log, showLog, setShowLog, selected, setSelected, card, closeCard, send, build, comeBack } = props;
  const { camera, setCamera, muted, toggleMute, notify, onLeave, guide, endGuide, startGuide } = props;
  const [rules, setRules] = useState(false);
  const logRef = useRef<HTMLOListElement>(null);
  const cur = s.players[s.turn];

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log, showLog]);

  const cardData = card ? CARDS[card.card] : null;
  const cardPlayer = card ? s.players.find((p) => p.id === card.pid) : null;

  return (
    <>
      <header className="topbar">
        <div className="brand panel">
          <strong>{GAME_NAME}</strong>
          <button className="code mono" onClick={() => copyInvite(s.room, notify)} title="Copy the invite link">
            {s.room}
          </button>
        </div>
        <div className="tools panel">
          <span className="round" aria-label={`Round ${s.round} of ${s.maxRounds}`}>
            <span className="wide">Round </span>
            <b className="mono">{s.round}</b>
            <span className="wide"> of </span>
            <span className="narrow">/</span>
            <b className="mono">{s.maxRounds}</b>
          </span>
          <button className="tool" onClick={() => setShowLog(!showLog)} aria-pressed={showLog} title={showLog ? 'Hide the log' : 'Show the log'}>
            Log
          </button>
          <button className="tool" onClick={() => setRules(true)}>
            Rules
          </button>
          <button className="tool" onClick={toggleMute} aria-pressed={!muted}>
            {muted ? 'Muted' : 'Sound'}
          </button>
          <button className="tool" onClick={onLeave}>
            Leave
          </button>
        </div>
      </header>

      <ul className="players panel" aria-label="Players">
        {s.players.map((p) => (
          <PlayerRow key={p.id} p={p} s={s} you={you} active={s.phase === 'playing' && cur?.id === p.id} />
        ))}
      </ul>

      <div className="side">
        {selected !== null && <TileCard tile={selected} s={s} you={you} onClose={() => setSelected(null)} />}
        {showLog && (
          <ol className="log panel" ref={logRef} aria-label="What has happened">
            {log.length === 0 && <li className="hint">What happens in the game shows up here.</li>}
            {log.slice(-14).map((l) => (
              <li key={l.id}>{l.text}</li>
            ))}
          </ol>
        )}
      </div>

      {s.phase === 'playing' && <Dock s={s} you={you} busy={busy} send={send} build={build} comeBack={comeBack} setSelected={setSelected} />}

      <div className="camera panel" role="group" aria-label="Camera">
        {(
          [
            ['follow', 'Follow', 'The camera follows whoever is taking their turn. Scroll or pinch to zoom'],
            ['free', 'Free', 'You move the camera: drag to turn, scroll or pinch to zoom'],
            ['top', 'Top', 'Look straight down at the whole board'],
          ] as const
        ).map(([mode, label, title]) => (
          <button key={mode} className={camera === mode ? 'is-on' : ''} aria-pressed={camera === mode} title={title} onClick={() => setCamera(mode)}>
            {label}
          </button>
        ))}
      </div>

      {guide && you && <Tutorial state={s} you={you} busy={busy} onDone={endGuide} />}

      {cardData && (
        <div className="scrim scrim-clear" onClick={closeCard}>
          <button className={`giftcard tone-${cardData.tone}`} onClick={closeCard} aria-label="Close gift">
            <span className="gift-for">{cardPlayer?.id === you ? 'You unwrapped' : `${cardPlayer?.name ?? 'Someone'} unwrapped`}</span>
            <strong>{cardData.title}</strong>
            <span className="gift-text">{cardData.text}</span>
          </button>
        </div>
      )}

      {rules && (
        <Rules
          onClose={() => setRules(false)}
          onGuide={() => {
            setRules(false);
            startGuide();
          }}
        />
      )}
      {s.phase === 'ended' && !busy && <EndScreen s={s} you={you} rank={rank} unlocks={unlocks} onPiece={onPiece} send={send} onLeave={onLeave} />}
    </>
  );
}
