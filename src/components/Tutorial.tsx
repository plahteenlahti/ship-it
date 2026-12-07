'use client';

import { useEffect, useRef, useState } from 'react';
import { buildable } from '@/game/engine';
import type { GameState } from '@/game/types';

type Tip = 'roll' | 'buy' | 'build' | 'wait';

const TIPS: Record<Tip, { title: string; text: string }> = {
  roll: { title: 'Your turn', text: 'Press Roll dice. Your piece moves by itself.' },
  buy: { title: 'A free domain', text: 'Nobody owns this one. Buy it, and other players pay you each time they land here.' },
  build: { title: 'Build a site', text: 'Build on a domain you own. Visitors then pay you more.' },
  wait: { title: 'Now the others play', text: 'The camera follows whoever is taking their turn. Scroll or pinch to zoom in.' },
};

interface Props {
  state: GameState;
  you: string | null;
  busy: boolean;
  onDone(): void;
}

/**
 * A first-game guide. It starts with the goal, then shows one short tip at a
 * time, each tied to what the player has to do right now, and ticks a tip off
 * once the player has done that thing.
 */
export default function Tutorial({ state: s, you, busy, onDone }: Props) {
  const [stage, setStage] = useState<'goal' | 'tips' | 'end'>('goal');
  const [done, setDone] = useState<Tip[]>([]);
  const prev = useRef<{ mine: boolean; step: string; turn: number } | null>(null);

  const cur = s.players[s.turn];
  const mine = !!you && cur?.id === you && s.phase === 'playing';

  // Tick tips off as the player does the thing they describe.
  useEffect(() => {
    const was = prev.current;
    prev.current = { mine, step: s.step, turn: s.turn };
    if (!was || stage !== 'tips') return;
    const finished: Tip[] = [];
    if (was.mine && was.step === 'roll' && s.step !== 'roll') finished.push('roll');
    if (was.mine && was.step === 'buy' && (s.step !== 'buy' || !mine)) finished.push('buy');
    if (was.mine && was.step === 'manage' && (s.step !== 'manage' || !mine)) finished.push('build');
    if (!was.mine && mine) finished.push('wait');
    if (finished.length) setDone((d) => [...new Set([...d, ...finished])]);
  }, [mine, s.step, s.turn, stage]);

  // The basics are covered once the player has rolled, bought something and seen a full round.
  useEffect(() => {
    if (stage === 'tips' && ['roll', 'buy', 'wait'].every((t) => done.includes(t as Tip)) && !mine) setStage('end');
  }, [done, mine, stage]);

  if (s.phase !== 'playing') return null;

  if (stage === 'goal') {
    return (
      <div className="scrim scrim-soft">
        <div className="panel modal coach-card" role="dialog" aria-labelledby="coach-title">
          <h2 id="coach-title">How to win</h2>
          <p>
            Be worth the most after 8 rounds. You earn credits when other players land on domains you own.
          </p>
          <p>Keep some credits in hand. If anyone runs out, the game ends at once and that player comes last.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => setStage('tips')}>
              Show me how
            </button>
            <button className="btn btn-ghost" onClick={onDone}>
              Skip the guide
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'end') {
    return (
      <div className="coach" role="status">
        <strong>You have got it</strong>
        <span>
          Three more things. Gifts give a surprise. Edge nodes jump you across the board. Snow makes you miss a turn.
        </span>
        <button className="btn btn-primary" onClick={onDone}>
          Got it
        </button>
      </div>
    );
  }

  let tip: Tip | null = null;
  if (!busy) {
    if (mine && s.step === 'roll' && !done.includes('roll')) tip = 'roll';
    else if (mine && s.step === 'buy' && !done.includes('buy')) tip = 'buy';
    else if (mine && s.step !== 'buy' && !done.includes('build') && buildable(s, you!).length) tip = 'build';
    else if (!mine && !done.includes('wait')) tip = 'wait';
  }
  if (!tip) return null;

  return (
    <div className="coach" role="status" key={tip}>
      <strong>{TIPS[tip].title}</strong>
      <span>{TIPS[tip].text}</span>
      <button className="link" onClick={onDone}>
        Skip the guide
      </button>
    </div>
  );
}
