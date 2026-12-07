'use client';

import { useEffect, useState } from 'react';
import { finishSignIn } from '@/lib/netlify';

/** Netlify sends the player back here after they approve the sign-in. */
export default function AuthPage() {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const { ok, back } = finishSignIn();
    if (ok) window.location.replace(back);
    else setFailed(true);
  }, []);

  return (
    <main className="landing">
      <div className="landing-card">
        <h2>{failed ? 'Sign-in did not finish' : 'Signing you in'}</h2>
        <p className="lede small">
          {failed
            ? 'Netlify did not return a sign-in we asked for. Nothing was saved. You can play without signing in.'
            : 'One moment while we take you back to the game.'}
        </p>
        {failed && (
          <div className="actions">
            <a className="btn btn-primary" href="/">
              Back to the game
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
