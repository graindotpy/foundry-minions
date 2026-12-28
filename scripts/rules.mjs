/**
 * Pure rules for Flee, Mortals! minions. No Foundry globals here, so tests/rules.test.mjs can run them in Node.
 */

export const MODULE_ID = "grainserver-minions";

/** Most minions that can join one group attack (Flee, Mortals! p12). */
export const MAX_GROUP = 5;

const MINION_RE = /\bminions?\b/i;
const GROUP_ATTACK_RE = /\(\s*group attack\s*\)/i;

/**
 * Is this actor a minion? Checks, in order: a manual override flag, the creature subtype ("Minion" from
 * Plutonium imports), then a feature named "Minion" (or with identifier "minion").
 * @param {object} actor  An Actor5e, or any object shaped like one.
 * @returns {boolean}
 */
export function isMinion(actor) {
  if ( !actor || (actor.type !== "npc") ) return false;
  const override = actor.flags?.[MODULE_ID]?.minion;
  if ( typeof override === "boolean" ) return override;
  const subtype = actor.system?.details?.type?.subtype;
  if ( subtype && MINION_RE.test(subtype) ) return true;
  for ( const item of actor.items ?? [] ) {
    if ( item.type !== "feat" ) continue;
    const id = item.system?.identifier;
    if ( (id === "minion") || (String(item.name ?? "").trim().toLowerCase() === "minion") ) return true;
  }
  return false;
}

/**
 * Is this item a group attack? Matches "(Group Attack)" in the name, or an identifier ending in "group-attack".
 * @param {object} item
 * @returns {boolean}
 */
export function isGroupAttack(item) {
  if ( !item ) return false;
  if ( GROUP_ATTACK_RE.test(item.name ?? "") ) return true;
  return /(^|-)group-attack$/.test(item.system?.identifier ?? "");
}

/**
 * A key that two group attack items share when they are "the same" attack (same stat block).
 * @param {object} item
 * @returns {string}
 */
export function groupAttackKey(item) {
  return item.system?.identifier || String(item.name ?? "").trim().toLowerCase();
}

/**
 * The group attack bonus and damage multiplier for a number of minions. A single minion gets no group benefits.
 * @param {number} count
 * @returns {{count: number, bonus: number, multiplier: number}}
 */
export function groupBenefits(count) {
  count = clampGroup(count);
  if ( count < 2 ) return { count, bonus: 0, multiplier: 1 };
  return { count, bonus: count, multiplier: count };
}

/** Clamp a group size to 1..MAX_GROUP. */
export function clampGroup(count) {
  count = Math.floor(Number(count) || 1);
  return Math.min(MAX_GROUP, Math.max(1, count));
}

/**
 * The part dnd5e 6 adds to a damage roll for damage bonuses from active effect rules. It re-checks for this exact
 * part whenever it builds the roll, so multiplyParts leaves it alone and multiplyRuleBonus does it afterwards.
 */
const RULE_BONUS = "@ruleBonus";

/**
 * Multiply damage roll parts for a group attack. Each part becomes `(part) * n`.
 * @param {string[]} parts
 * @param {number} multiplier
 * @returns {string[]}
 */
export function multiplyParts(parts, multiplier) {
  if ( !(multiplier > 1) ) return parts;
  return parts.map(p => p === RULE_BONUS ? p : `(${p}) * ${multiplier}`);
}

/**
 * Multiply the rule bonus part of a built damage roll, leaving the other parts as they are.
 * @param {string[]} parts
 * @param {number} multiplier
 * @returns {string[]}
 */
export function multiplyRuleBonus(parts, multiplier) {
  return parts.map(p => p === RULE_BONUS ? `(${p}) * ${multiplier}` : p);
}

/**
 * Find "DC equals 10 plus the number of <minions> who joined" style text, and the ability of that save.
 * @param {string} html  Item description.
 * @returns {{ability: string, base: number, minJoin: number}|null}
 */
export function parseGroupSave(html) {
  const text = String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  const dc = /DC[^.]*?equals?\s+(\d+)\s+plus\s+the\s+number\s+of/i.exec(text);
  if ( !dc ) return null;
  const abilities = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis",
    charisma: "cha" };
  const ab = /(strength|dexterity|constitution|intelligence|wisdom|charisma)\s+saving throw/i.exec(text);
  const join = /(two|three|four|five|\d+)\s+or\s+more\s+\S+\s+joined/i.exec(text);
  const words = { two: 2, three: 3, four: 4, five: 5 };
  return {
    ability: ab ? abilities[ab[1].toLowerCase()] : null,
    base: Number(dc[1]),
    minJoin: join ? (words[join[1].toLowerCase()] ?? Number(join[1])) : 1
  };
}

/**
 * What kind of damage source hit a minion.
 *  - "attack": an attack roll hit them.
 *  - "failedSave": damage from a saving throw they failed.
 *  - "other": anything else (a successful save for half, magic missile, spike growth...).
 *  - null: unknown (no chat message to go on, e.g. typing into the token HUD).
 * @param {object} info
 * @param {string} [info.explicit]       A source given by the caller (options.minionSource).
 * @param {string} [info.activityType]   Type of the activity behind the damage message, if any.
 * @param {boolean} [info.hasMessage]    Whether a damage message was given at all.
 * @param {boolean|null} [info.saveFailed]  Result of the target's linked save roll, if one was found.
 * @param {number} [info.multiplier]     Multiplier chosen when applying the damage.
 * @returns {"attack"|"failedSave"|"other"|null}
 */
export function classifySource({ explicit, activityType, hasMessage, saveFailed, multiplier = 1 } = {}) {
  if ( ["attack", "failedSave", "other"].includes(explicit) ) return explicit;
  if ( activityType === "attack" ) return "attack";
  if ( activityType === "save" ) {
    if ( saveFailed === true ) return "failedSave";
    if ( saveFailed === false ) return "other";
    return multiplier < 1 ? "other" : "failedSave";
  }
  if ( activityType || hasMessage ) return "other";
  return null;
}

/**
 * Decide what happens to a minion that takes `amount` damage (after resistances) from `source`.
 * @param {object} args
 * @param {number} args.amount   Damage after resistances etc. (<= 0 means healing or nothing).
 * @param {number} args.hpMax    The minion's hit point maximum.
 * @param {"attack"|"failedSave"|"other"} args.source
 * @returns {{result: "pass"|"drop"|"ignore", reason: string}}
 *   "pass": apply normally (healing / no damage); "drop": HP to 0; "ignore": take no damage.
 */
export function minionDamage({ amount, hpMax, source }) {
  if ( !(amount > 0) ) return { result: "pass", reason: "noDamage" };
  if ( (source === "attack") || (source === "failedSave") ) return { result: "drop", reason: source };
  if ( amount >= hpMax ) return { result: "drop", reason: "overMax" };
  return { result: "ignore", reason: "underMax" };
}

/**
 * How many extra minions an overkill attack can drop (Flee, Mortals! p10). Every point beyond the target's
 * maximum kills one more minion, and each further full maximum's worth kills another.
 * @param {number} damage  Total damage of the weapon attack against the first minion.
 * @param {number} hpMax   Hit point maximum of the minions (same stat block).
 * @returns {{overkill: number, extra: number}}
 */
export function overkill(damage, hpMax) {
  const over = Math.max(0, Math.floor(damage) - hpMax);
  if ( !over || !(hpMax > 0) ) return { overkill: over, extra: 0 };
  return { overkill: over, extra: Math.ceil(over / hpMax) };
}

/**
 * An attack's short range. dnd5e replaces a weapon activity's own range value with the long range, so the weapon's
 * range is read instead, unless the activity overrides it.
 * @param {Activity} activity
 * @returns {number}
 */
export function shortRange(activity) {
  const weapon = (activity.item?.type === "weapon") && !activity.range?.override;
  return (weapon ? activity.item.system.range?.value : activity.range?.value) || 0;
}

/**
 * Distance from point p to the segment a-b (all {x, y}), and how far along the segment the closest point is.
 * @returns {{distance: number, along: number}}  `along` is in the same units, from a.
 */
export function pointToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = (dx * dx) + (dy * dy);
  let t = len2 ? (((p.x - a.x) * dx) + ((p.y - a.y) * dy)) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + (t * dx), cy = a.y + (t * dy);
  return { distance: Math.hypot(p.x - cx, p.y - cy), along: t * Math.sqrt(len2) };
}

/* -------------------------------------------- */
/*  Minion groups                               */
/* -------------------------------------------- */

/**
 * Split the living minions of a group that share an attack into one group attack (up to MAX_GROUP) and the rest,
 * who can make another group attack of their own.
 * @param {number} living  Living group members with this attack.
 * @returns {{count: number, remaining: number}}
 */
export function groupAttackSplit(living) {
  living = Math.max(1, Math.floor(Number(living) || 1));
  const count = Math.min(MAX_GROUP, living);
  return { count, remaining: living - count };
}

/**
 * Which token HUD action fits a set of selected minion tokens.
 * @param {(string|null)[]} groupIds  The group id of each selected minion token (null when it has none).
 * @returns {"create"|"remove"|null}
 *   "create": make them one new group; "remove": take them out of their group; null: nothing to offer.
 */
export function groupHudAction(groupIds) {
  if ( !groupIds.length ) return null;
  const ids = new Set(groupIds);
  if ( (ids.size === 1) && !ids.has(null) ) return "remove";
  return groupIds.length >= 2 ? "create" : null;
}

/**
 * Of a group's combatants in one combat, the one that stays: one with an initiative first, then the earliest in
 * the turn order. The rest are duplicates.
 * @param {{id: string, initiative: number|null, turn: number}[]} combatants  `turn` = index in combat.turns.
 * @returns {{keep: object|null, extras: object[]}}
 */
export function pickGroupCombatant(combatants) {
  const sorted = [...combatants].sort((a, b) => {
    const ai = Number.isFinite(a.initiative) ? 0 : 1, bi = Number.isFinite(b.initiative) ? 0 : 1;
    return (ai - bi) || ((a.turn ?? Infinity) - (b.turn ?? Infinity));
  });
  return { keep: sorted[0] ?? null, extras: sorted.slice(1) };
}

/**
 * dnd5e 6 rolls initiative once for identical creatures ("Roll Once per Creature", on by default), which would give
 * every minion group of one creature the same turn. Leave minion groups out of that sharing, so each group's entry
 * makes its own roll. Other creatures, and tracker groups the GM made, keep dnd5e's behaviour.
 * @param {object} proto                         The Combatant class's prototype.
 * @param {(token: object) => boolean} isGrouped  Is this combatant's token in a minion group?
 * @returns {boolean}  False when the system has no shared rolls (dnd5e 5), and nothing was changed.
 */
export function separateGroupInitiative(proto, isGrouped) {
  const original = proto.getInitiativeGroupingKey;
  if ( typeof original !== "function" ) return false;
  proto.getInitiativeGroupingKey = function(...args) {
    if ( !this.group && isGrouped(this.token) ) return null;
    return original.apply(this, args);
  };
  return true;
}
