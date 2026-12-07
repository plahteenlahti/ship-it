'use client';

import { useState } from 'react';
import { GAME_NAME, PLAYER_STYLES } from '@/game/board';
import { PIECES } from '@/game/pieces';
import type { NetlifyAccount } from '@/lib/netlify';
import { PieceIcon } from './Face';

interface Props {
  name: string;
  setName(n: string): void;
  connected: boolean;
  invite: string | null;
  pending: boolean;
  canSignIn: boolean;
  account: NetlifyAccount | null;
  piece: number;
  onPiece(): void;
  onSignIn(): void;
  onSignOut(): void;
  onBots(): void;
  onHost(): void;
  onJoin(code: string): void;
  onDismissInvite(): void;
}

export default function Landing(props: Props) {
  const { name, setName, connected, invite, pending, canSignIn, account, piece } = props;
  const { onPiece, onSignIn, onSignOut, onBots, onHost, onJoin, onDismissInvite } = props;
  const [code, setCode] = useState('');
  const disabled = pending;

  return (
    <section className="landing" aria-labelledby="title">
      <div className="landing-card">
        <h1 id="title">{GAME_NAME}</h1>
        <p className="lede">
          A board game for 2 to 6 players. Buy domains, build sites on them, and earn credits when others land there.
        </p>

        <label className="field">
          <span>Your name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={14}
            placeholder="Player"
            autoComplete="nickname"
            enterKeyHint="go"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !disabled) (invite ? onJoin(invite) : onBots());
            }}
          />
        </label>

        <button className="mypiece" onClick={onPiece}>
          <span className="face">
            <PieceIcon piece={piece} color={PLAYER_STYLES[0].color} />
          </span>
          <span className="mypiece-text">
            <span>Your piece</span>
            <strong>{PIECES[piece]?.name}</strong>
          </span>
          <span className="mypiece-change">Change</span>
        </button>

        {invite ? (
          <>
            <div className="actions">
              <button className="btn btn-primary" disabled={disabled} onClick={() => onJoin(invite)}>
                Join game <span className="mono">{invite}</span>
              </button>
            </div>
            <button className="link" onClick={onDismissInvite}>
              Start a different game instead
            </button>
          </>
        ) : (
          <>
            <div className="actions">
              <button className="btn btn-primary" disabled={disabled} onClick={onBots}>
                Play against bots
              </button>
              <button className="btn btn-dark" disabled={disabled} onClick={onHost}>
                Play with friends
              </button>
            </div>
            <form
              className="join"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 4 && !disabled) onJoin(code);
              }}
            >
              <label htmlFor="code">Have a game code?</label>
              <input
                id="code"
                className="mono"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
                placeholder="ABCD"
                size={4}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <button className="btn btn-ghost" disabled={disabled || code.length !== 4}>
                Join
              </button>
            </form>
          </>
        )}

        {canSignIn && (
          <div className="netlify">
            {account ? (
              <>
                {account.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={account.avatar} alt="" />
                ) : (
                  <span className="noavatar" aria-hidden="true" />
                )}
                <span className="netlify-text">
                  <strong>Signed in as {account.name}</strong>
                  <span>Other players see your picture. Each time you build, you choose which of your sites to show, or keep it secret.</span>
                </span>
                <button className="link" onClick={onSignOut}>Sign out</button>
              </>
            ) : (
              <>
                <span className="netlify-text">
                  <strong>Have a Netlify account?</strong>
                  <span>Sign in to build your real sites in the game. You can also play without signing in.</span>
                </span>
                <button className="btn btn-ghost" onClick={onSignIn}>Sign in with Netlify</button>
              </>
            )}
          </div>
        )}

        {!connected && (
          <p className="server" role="status">
            <i aria-hidden="true" />
            Connecting
          </p>
        )}
      </div>
    </section>
  );
}
