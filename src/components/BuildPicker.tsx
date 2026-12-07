'use client';

import { useState } from 'react';
import { domainLabel } from '@/game/board';
import type { SiteRef } from '@/game/types';

interface Props {
  tile: number;
  sites: SiteRef[];
  /** Names already standing on the board, which cannot be built twice. */
  used: Set<string>;
  onPick(site: SiteRef | null): void;
  onClose(): void;
}

/** Asked each time a signed-in player builds on a new domain: which real site, or none. */
export default function BuildPicker({ tile, sites, used, onPick, onClose }: Props) {
  const [query, setQuery] = useState('');
  const shown = sites.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="scrim" onClick={onClose}>
      <div className="panel modal picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" onClick={(e) => e.stopPropagation()}>
        <button className="x" aria-label="Close" onClick={onClose}>×</button>
        <h2 id="picker-title">Which site goes here?</h2>
        <p className="hint">
          You are building on {domainLabel(tile)}. Pick one of your sites and the other players will see its name, link
          and picture. Or keep it secret and a made-up site is built instead.
        </p>
        <button className="btn btn-dark" onClick={() => onPick(null)}>
          Keep it secret
        </button>
        {sites.length > 8 && (
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your sites" aria-label="Search your sites" />
        )}
        <ul className="picker-list">
          {shown.map((site) => (
            <li key={site.name}>
              <button disabled={used.has(site.name)} onClick={() => onPick(site)}>
                {site.shot ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={site.shot} alt="" loading="lazy" />
                ) : (
                  <span className="noshot" aria-hidden="true" />
                )}
                <span className="picker-name">
                  <strong>{site.name}</strong>
                  <span>{used.has(site.name) ? 'Already on the board' : site.url.replace(/^https:\/\//, '')}</span>
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="hint">No site matches that search.</li>}
        </ul>
      </div>
    </div>
  );
}
