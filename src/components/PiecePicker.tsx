'use client';

import { useEffect, useState } from 'react';
import { PIECES, UNLOCK_TEXT, isUnlocked, type Progress } from '@/game/pieces';
import { PieceIcon } from './Face';

interface Props {
  current: number;
  /** The colour the pieces are shown in: the player's own once they have a seat. */
  color: string;
  /** Pieces other people at the table already have, with their names. */
  taken: Record<number, string>;
  progress: Progress;
  onPick(piece: number): void;
  onClose(): void;
}

function Padlock() {
  return (
    <svg className="padlock" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1.5 1.5 0 0 1 13.5 8.5v4A1.5 1.5 0 0 1 12 14H4a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 4 7zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0z" />
    </svg>
  );
}

/** The tray of pieces. Some are there from the start, the rest are earned by playing. */
export default function PiecePicker({ current, color, taken, progress, onPick, onClose }: Props) {
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const earned = PIECES.filter((_, i) => isUnlocked(i, progress)).length;

  return (
    <div className="scrim" onClick={onClose}>
      <div className="panel modal pieces" role="dialog" aria-modal="true" aria-labelledby="pieces-title" onClick={(e) => e.stopPropagation()}>
        <button className="x" aria-label="Close" onClick={onClose}>×</button>
        <h2 id="pieces-title">Choose your piece</h2>
        <p className="hint" aria-live="polite">
          {note ?? `You have ${earned} of ${PIECES.length}. Play to earn the rest.`}
        </p>
        <ul className="tray">
          {PIECES.map((piece, i) => {
            const open = isUnlocked(i, progress);
            const owner = taken[i];
            const how = piece.unlock ? UNLOCK_TEXT[piece.unlock] : '';
            const state = !open ? 'is-locked' : owner ? 'is-taken' : i === current ? 'is-on' : '';
            return (
              <li key={piece.id}>
                <button
                  className={`slot ${state}`}
                  aria-pressed={i === current}
                  aria-disabled={!open || !!owner}
                  aria-label={!open ? `${piece.name}. Locked. ${how} to unlock it.` : owner ? `${piece.name}. ${owner} has it.` : piece.name}
                  onClick={() => {
                    if (!open) return setNote(`${piece.name} is locked. ${how} to unlock it.`);
                    if (owner) return setNote(`${owner} already has the ${piece.name.toLowerCase()}.`);
                    onPick(i);
                  }}
                >
                  <span className="slot-art">
                    <PieceIcon piece={i} color={color} />
                    {!open && <Padlock />}
                  </span>
                  <span className="slot-name">{piece.name}</span>
                  <span className="slot-sub">{!open ? how : owner ? owner : i === current ? 'Yours' : ''}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="actions">
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
