'use client';

import { MAX_PLAYERS, ROUNDS } from '@/game/board';
import { PIECES } from '@/game/pieces';
import type { ClientMsg, GameState } from '@/game/types';
import Face from './Face';

interface Props {
  state: GameState;
  you: string | null;
  send(m: ClientMsg): void;
  onLeave(): void;
  notify(msg: string): void;
  onPiece(): void;
}

export async function copyInvite(room: string, notify: (msg: string) => void) {
  const url = `${window.location.origin}${window.location.pathname}?room=${room}`;
  try {
    await navigator.clipboard.writeText(url);
    notify('Invite link copied');
  } catch {
    notify(url);
  }
}

export default function Lobby({ state, you, send, onLeave, notify, onPiece }: Props) {
  const isHost = state.host === you;
  const host = state.players.find((p) => p.id === state.host);
  const canStart = state.players.length >= 2;
  const full = state.players.length >= MAX_PLAYERS;

  return (
    <section className="landing" aria-labelledby="lobby-title">
      <div className="landing-card">
        <p className="kicker">
          Game code <span className="mono code">{state.room}</span>
        </p>
        <h2 id="lobby-title">{canStart ? 'Ready when you are' : 'Waiting for players'}</h2>
        <p className="lede small">
          Send the invite link to friends. Anyone who opens it lands at this table, no sign-up.
        </p>
        <div className="actions">
          <button className="btn btn-dark" onClick={() => copyInvite(state.room, notify)}>
            Copy invite link
          </button>
          {isHost && (
            <button className="btn btn-ghost" disabled={full} onClick={() => send({ t: 'addBot' })}>
              Add a bot
            </button>
          )}
        </div>

        <ul className="seats">
          {state.players.map((p) => (
            <li key={p.id} className={p.connected ? '' : 'is-away'}>
              <Face p={p} />
              <span className="seat-name">
                {p.name}
                <span className="seat-piece">{PIECES[p.piece]?.name}</span>
              </span>
              <span className="seat-tags">
                {p.id === you && <em>you</em>}
                {p.bot && <em>bot</em>}
                {p.id === state.host && <em>host</em>}
                {!p.bot && !p.connected && <em>away</em>}
              </span>
              {isHost && p.id !== you && (
                <button className="x" aria-label={`Remove ${p.name}`} onClick={() => send({ t: 'kick', id: p.id })}>
                  ×
                </button>
              )}
            </li>
          ))}
          {state.players.length < 2 && <li className="seat-empty">Add a bot or invite a friend to start</li>}
        </ul>

        <div className="rounds">
          <span>{ROUNDS} rounds. The game ends early if someone runs out of credits.</span>
          {you && (
            <button className="chip" onClick={onPiece}>
              Choose your piece
            </button>
          )}
        </div>

        <div className="actions">
          {isHost ? (
            <button className="btn btn-primary" disabled={!canStart} onClick={() => send({ t: 'start' })}>
              Start game
            </button>
          ) : (
            <p className="waiting">Waiting for {host?.name ?? 'the host'} to start the game</p>
          )}
          <button className="btn btn-ghost" onClick={onLeave}>
            Leave
          </button>
        </div>
      </div>
    </section>
  );
}
