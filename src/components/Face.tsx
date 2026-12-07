'use client';

import { useEffect, useState } from 'react';
import { PLAYER_STYLES } from '@/game/board';
import type { Player } from '@/game/types';

/** A small picture of a piece in a colour. Drawn in the browser the first time it is needed. */
export function usePieceThumb(piece: number, color: string): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let dead = false;
    import('@/three/pieces')
      .then(({ pieceThumb }) => {
        if (!dead) setUrl(pieceThumb(piece, color));
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [piece, color]);
  return url;
}

export function PieceIcon({ piece, color }: { piece: number; color: string }) {
  const url = usePieceThumb(piece, color);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="piece-img" src={url} alt="" draggable={false} /> : <i className="piece-dot" style={{ background: color }} />;
}

/**
 * How a player shows up in lists: their Netlify picture when they are signed in,
 * otherwise their piece. Either way it carries their colour.
 */
export default function Face({ p }: { p: Pick<Player, 'style' | 'piece' | 'avatar'> }) {
  const color = PLAYER_STYLES[p.style]?.color ?? PLAYER_STYLES[0].color;
  const [broken, setBroken] = useState<string | null>(null);
  if (p.avatar && broken !== p.avatar) {
    return (
      <span className="face is-photo" style={{ borderColor: color }} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.avatar} alt="" referrerPolicy="no-referrer" onError={() => setBroken(p.avatar)} />
      </span>
    );
  }
  return (
    <span className="face" aria-hidden="true">
      <PieceIcon piece={p.piece ?? 0} color={color} />
    </span>
  );
}

/** The same for someone who is not at a table: a row of the world ranking. */
export function Photo({ src }: { src: string | null | undefined }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <span className="face is-photo" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    </span>
  );
}
