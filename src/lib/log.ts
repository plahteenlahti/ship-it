import { CARDS, LEVEL_NAMES, domainLabel } from '../game/board';
import type { Ev, GameState } from '../game/types';

/** One line for the game log, or null for events that do not need one. */
export function describe(ev: Ev, s: GameState): string | null {
  const name = (id: string | null) => s.players.find((p) => p.id === id)?.name ?? 'Someone';
  switch (ev.k) {
    case 'roll': return `${name(ev.p)} rolled ${ev.d[0]} and ${ev.d[1]}`;
    case 'hop': return `${name(ev.p)} hopped across the edge network`;
    case 'cash':
      if (ev.why === 'lap') return `${name(ev.p)} passed Launch and collected ${ev.amt}`;
      if (ev.why === 'cocoa') return `${name(ev.p)} took a cocoa break and collected ${ev.amt}`;
      return `${name(ev.p)} collected ${ev.amt}`;
    case 'pay':
      if (ev.why === 'rent' && ev.tile !== undefined) {
        const site = s.sites?.[ev.tile];
        return `${name(ev.from)} visited ${site ? site.name : domainLabel(ev.tile)} and paid ${name(ev.to)} ${ev.amt}`;
      }
      if (ev.why === 'bill') return `${name(ev.from)} paid a bandwidth bill of ${ev.amt}`;
      if (ev.to) return `${name(ev.from)} gave ${name(ev.to)} ${ev.amt}`;
      return `${name(ev.from)} paid ${ev.amt}`;
    case 'buy': return `${name(ev.p)} bought ${domainLabel(ev.tile)} for ${ev.price}`;
    case 'site': return ev.site ? `${name(ev.p)} deployed ${ev.site.name} on ${domainLabel(ev.tile)}` : null;
    case 'pass': return `${name(ev.p)} skipped ${domainLabel(ev.tile)}`;
    case 'broke': return `${name(ev.p)} cannot afford ${domainLabel(ev.tile)}`;
    case 'build': return `${name(ev.p)} shipped a ${LEVEL_NAMES[ev.level].toLowerCase()} on ${domainLabel(ev.tile)}`;
    case 'card': return `${name(ev.p)} unwrapped “${CARDS[ev.card].title}”`;
    case 'snow': return `${name(ev.p)} is snowed in`;
    case 'skipped': return `${name(ev.p)} is snowed in and skips a turn`;
    case 'again': return `${name(ev.p)} rolls again`;
    case 'bankrupt': return `${name(ev.p)} ran out of credits. That ends the game`;
    case 'win': return `${name(ev.p)} wins the game`;
    default: return null;
  }
}
