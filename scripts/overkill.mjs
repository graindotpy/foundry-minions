/**
 * Overkill range (Flee, Mortals! p11): which other minions of the same stat block an overkill attack can reach.
 *  - Melee: minions within the attack's reach of the attacker.
 *  - Ranged: minions in a line from the attacker towards the target, out to the weapon's short range.
 */
import { isMinion, pointToSegment, shortRange } from "./rules.mjs";

/** The name of a token document's stat block. On Foundry 14 an unlinked token's own actor has the token's name. */
export function statBlockName(doc) {
  return doc.baseActor?.name ?? doc.actor?.name ?? doc.name;
}

/** Do these two tokens show the same stat block? */
export function sameStatBlock(a, b) {
  if ( a.document.actorId && (a.document.actorId === b.document.actorId) ) return true;
  const hash = t => t.actor?.flags?.plutonium?.hash;
  if ( hash(a) && (hash(a) === hash(b)) ) return true;
  const base = statBlockName(a.document);
  return !!base && (base === statBlockName(b.document));
}

/** Grid distance between the nearest squares two tokens occupy (falls back to centers on gridless scenes). */
export function tokenDistance(a, b) {
  const grid = canvas.grid;
  if ( !grid.isGridless && a.document.getOccupiedGridSpaceOffsets ) {
    const pa = a.document.getOccupiedGridSpaceOffsets().map(o => grid.getCenterPoint(o));
    const pb = b.document.getOccupiedGridSpaceOffsets().map(o => grid.getCenterPoint(o));
    let best = Infinity;
    for ( const p of pa ) for ( const q of pb ) best = Math.min(best, grid.measurePath([p, q]).distance);
    if ( Number.isFinite(best) ) return best;
  }
  const d = grid.measurePath([a.center, b.center]).distance;
  const pxPerUnit = canvas.dimensions.size / canvas.dimensions.distance;
  const radius = t => (Math.max(t.w, t.h) / 2 / pxPerUnit) - (canvas.dimensions.distance / 2);
  return Math.max(0, d - Math.max(0, radius(a)) - Math.max(0, radius(b)));
}

/**
 * Minions of the target's stat block, other than the target, that are alive and in overkill range.
 * Nearest first.
 * @param {object} args
 * @param {Token} args.attacker
 * @param {Token} args.target    The minion the attack dropped.
 * @param {Activity} args.activity  The attack activity.
 * @returns {{token: Token, distance: number}[]}
 */
export function overkillCandidates({ attacker, target, activity }) {
  const item = activity.item;
  const ranged = activity.attack?.type?.value === "ranged";
  const others = canvas.tokens.placeables.filter(t => (t !== target) && (t !== attacker) && t.actor
    && isMinion(t.actor) && (t.actor.system.attributes?.hp?.value > 0) && sameStatBlock(t, target));

  let inRange;
  if ( !ranged ) {
    const reach = activity.range?.reach || item?.system?.range?.reach || 5;
    inRange = others.map(t => ({ token: t, distance: tokenDistance(attacker, t) })).filter(c => c.distance <= reach);
  } else {
    const short = shortRange(activity);
    const pxPerUnit = canvas.dimensions.size / canvas.dimensions.distance;
    const dx = target.center.x - attacker.center.x, dy = target.center.y - attacker.center.y;
    const len = Math.hypot(dx, dy) || 1;
    const end = { x: attacker.center.x + ((dx / len) * short * pxPerUnit),
      y: attacker.center.y + ((dy / len) * short * pxPerUnit) };
    inRange = others.map(t => {
      const { distance, along } = pointToSegment(t.center, attacker.center, end);
      return { token: t, off: distance, along, distance: along / pxPerUnit };
    }).filter(c => (c.along > 0) && (c.off <= Math.max(c.token.w, c.token.h) / 2));
  }
  return inRange.sort((a, b) => a.distance - b.distance).map(({ token, distance }) => ({ token, distance }));
}

/** How far from the target to look for overkill candidates when there is no attacker to measure from. */
export const NEARBY_RANGE = 30;

/**
 * Minions of the target's stat block, other than the target, alive and within NEARBY_RANGE feet of it. Nearest
 * first. Used for damage typed in by hand, where the attacker and weapon aren't known.
 * @param {Token} target
 * @returns {{token: Token, distance: number}[]}
 */
export function nearbyCandidates(target) {
  return canvas.tokens.placeables.filter(t => (t !== target) && t.actor && isMinion(t.actor)
    && (t.actor.system.attributes?.hp?.value > 0) && sameStatBlock(t, target))
    .map(t => ({ token: t, distance: tokenDistance(target, t) }))
    .filter(c => c.distance <= NEARBY_RANGE)
    .sort((a, b) => a.distance - b.distance);
}
