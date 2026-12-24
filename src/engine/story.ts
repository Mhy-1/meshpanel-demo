import { links, services, type LinkId, type ServiceId } from './graph';
import type { Picture } from './session';

/** What is happening, as a fact the page can put into words. */
export type Story =
  | { is: 'start' }
  | { is: 'steady'; breakers: boolean }
  /** The cable is back, and calls that were written down are being sent. */
  | { is: 'back'; service: ServiceId; owed: number }
  /** A cable is out and its callers still wait for answers. */
  | { is: 'waiting'; link: LinkId; breakers: boolean }
  /** A cable is out or cut by its lever, and the caller manages without. */
  | { is: 'covered'; link: LinkId; byHand: boolean }
  /** The cable is in, but its breaker has not tried it yet. */
  | { is: 'soon'; link: LinkId }
  /** Services with no line to the broken one fail. */
  | { is: 'spread'; service: ServiceId; how: 'gone' | 'slow'; failing: ServiceId[]; breakers: boolean }
  /** The callers of the broken service fail, nobody else. */
  | { is: 'strained'; service: ServiceId; how: 'gone' | 'slow'; failing: ServiceId[] }
  | { is: 'slow'; service: ServiceId }
  /** The gateway itself is slow. No call leads to it, so no breaker can guard it. */
  | { is: 'front'; leaving: boolean }
  /** So slow that calls time out: the breaker treats it as gone. */
  | { is: 'timed-out'; service: ServiceId }
  | { is: 'several'; out: number; failing: ServiceId[] };

/** Whether `from` calls `to`, directly or through another service. */
export function leansOn(from: ServiceId, to: ServiceId): boolean {
  return links.some((link) => link.from === from && (link.to === to || leansOn(link.to, to)));
}

export function storyOf(picture: Picture): Story {
  const { plugged, levers, cut, lamps, slow, breakers, owed, touched } = picture;
  const failing = (['checkout', 'catalogue', 'search'] as const).filter((id) => lamps[id] === 'failed');
  const out = links.filter(({ id }) => !plugged[id]);
  const dragging = services.filter(({ id }) => slow[id] > 0);

  if (out.length + dragging.length > 1) return { is: 'several', out: out.length + dragging.length, failing };

  const link = out[0];
  if (link) {
    const bystanders = failing.filter((id) => id !== link.to && !leansOn(id, link.to));
    if (bystanders.length > 0) return { is: 'spread', service: link.to, how: 'gone', failing: bystanders, breakers };
    if (breakers && levers[link.id] !== 'closed') return { is: 'covered', link: link.id, byHand: false };
    if (link.from !== 'gateway' && failing.length > 0) return { is: 'strained', service: link.to, how: 'gone', failing };
    return { is: 'waiting', link: link.id, breakers };
  }

  const service = dragging[0]?.id;
  if (service === 'gateway') return { is: 'front', leaving: failing.length > 0 };
  if (service) {
    const bystanders = failing.filter((id) => id !== service && !leansOn(id, service));
    if (bystanders.length > 0) return { is: 'spread', service, how: 'slow', failing: bystanders, breakers };
    if (breakers && links.some(({ id, to }) => to === service && levers[id] !== 'closed')) return { is: 'timed-out', service };
    if (failing.length > 0) return { is: 'strained', service, how: 'slow', failing };
    return { is: 'slow', service };
  }

  const draining = links.find(({ id }) => owed[id] > 0);
  if (draining && levers[draining.id] === 'closed') return { is: 'back', service: draining.to, owed: owed[draining.id] };
  const down = links.find(({ id }) => breakers && levers[id] !== 'closed');
  if (down) return cut[down.id] ? { is: 'covered', link: down.id, byHand: true } : { is: 'soon', link: down.id };
  return touched ? { is: 'steady', breakers } : { is: 'start' };
}
