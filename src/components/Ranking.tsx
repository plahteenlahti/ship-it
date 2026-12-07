'use client';

import { useEffect, useState } from 'react';
import { ROUNDS } from '@/game/board';
import { tableLabel } from '@/game/ranking';
import type { Boards, ScoreRow } from '@/game/types';
import { httpBase } from '@/lib/conn';
import { Photo } from './Face';

interface Props {
  boards: Boards | null;
  /** This browser's own entry, to mark it in the list. */
  me: { name: string; tag: string } | null;
}

const SHOW_MS = 3400;

function Gem() {
  return (
    <svg className="gem" viewBox="0 0 10 12" aria-hidden="true">
      <path d="M5 0l5 6-5 6-5-6z" />
    </svg>
  );
}

/**
 * The world ranking as a slim banner at the top of the screen. It shows the best
 * players one at a time. Press it for the whole list.
 */
export default function Ranking({ boards, me }: Props) {
  const top = boards?.[ROUNDS] ?? [];
  const [turn, setTurn] = useState(0);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<ScoreRow[] | null>(null);

  useEffect(() => {
    if (top.length < 2) return;
    const id = setInterval(() => setTurn((n) => n + 1), SHOW_MS);
    return () => clearInterval(id);
  }, [top.length]);

  // The banner gets the top ten over the socket. The full list is fetched when it is opened.
  useEffect(() => {
    if (!open) return;
    let dead = false;
    fetch(`${httpBase()}/api/leaderboard`)
      .then((r) => r.json())
      .then((data: { boards?: Boards }) => {
        if (!dead && data.boards?.[ROUNDS]) setAll(data.boards[ROUNDS]);
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      dead = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const i = top.length ? turn % top.length : 0;
  const row = top[i];
  const rows = all && all.length >= top.length ? all : top;

  return (
    <>
      <button className="rankbar" onClick={() => setOpen(true)} aria-label="World ranking. Open the list.">
        <span className="rankbar-label">World ranking</span>
        {row ? (
          <span className="rankbar-row" key={`${i}:${row.tag}:${row.worth}`} aria-hidden="true">
            <b className="mono">{i + 1}</b>
            <Photo src={row.avatar} />
            <span className="rankbar-name">{row.name}</span>
            <span className="tag mono">#{row.tag}</span>
            <span className="mono rankbar-worth">
              <Gem />
              {row.worth.toLocaleString('en-US')}
            </span>
          </span>
        ) : (
          <span className="rankbar-row is-empty" aria-hidden="true">
            {boards ? 'Nobody yet. Finish a game to be first' : 'Loading'}
          </span>
        )}
      </button>

      {open && (
        <div className="scrim scrim-rank" onClick={() => setOpen(false)}>
          <div className="panel modal ranking" role="dialog" aria-modal="true" aria-labelledby="ranking-title" onClick={(e) => e.stopPropagation()}>
            <button className="x" onClick={() => setOpen(false)} aria-label="Close the world ranking">
              ×
            </button>
            <h2 id="ranking-title">World ranking</h2>
            <p className="hint">Each player&apos;s best game. Finish a game with credits left and yours is counted.</p>
            {rows.length ? (
              <ol className="table ranking-list">
                {rows.map((r, n) => (
                  <li key={`${r.tag}:${r.name}:${r.at}`} className={n === 0 ? 'is-first' : ''}>
                    <span className="rank mono">{n + 1}</span>
                    <Photo src={r.avatar} />
                    <span className="ranking-who">
                      <span className="player-name">
                        {r.name} <span className="tag mono">#{r.tag}</span>
                        {me && me.tag === r.tag && me.name === r.name && <em>you</em>}
                      </span>
                      <span className="player-sub">{tableLabel(r)}</span>
                    </span>
                    <span className="mono worth">
                      <Gem />
                      {r.worth.toLocaleString('en-US')}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="ranking-empty">{boards ? 'Nobody has finished a game yet. You could be first.' : 'Loading the ranking'}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
