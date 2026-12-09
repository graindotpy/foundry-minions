/**
 * The Minion trait: hooks dnd5e's damage application so minions drop to 0 HP from attacks and failed saves,
 * and ignore other damage below their hit point maximum. Weapon attacks that overkill post a GM card that
 * drops more minions of the same stat block in overkill range.
 */
import { MODULE_ID, isMinion, classifySource, minionDamage, overkill } from "./rules.mjs";
import { overkillCandidates, nearbyCandidates, tokenDistance, sameStatBlock } from "./overkill.mjs";
import { groupOf, livingMembers } from "./groups.mjs";

const setting = key => game.settings.get(MODULE_ID, key);

/**
 * Work out where a hit came from, from the damage application options dnd5e passes along.
 * @param {Actor} actor
 * @param {object} options  DamageApplicationOptions (originatingMessage / origin, multiplier, minionSource).
 * @returns {{source: string|null, message: ChatMessage|null, activity: object|null}}
 */
export function damageSource(actor, options = {}) {
  const message = options.originatingMessage ?? options.origin ?? null;
  const flags = message?.flags?.dnd5e ?? {};
  const activityFlag = flags.activity;
  const activity = activityFlag?.uuid ? fromUuidSync(activityFlag.uuid, { strict: false }) : null;
  const activityType = activityFlag?.type ?? null;

  let saveFailed = null;
  if ( activityType === "save" ) saveFailed = linkedSaveFailed(actor, message);

  const source = classifySource({
    explicit: options.minionSource,
    activityType,
    hasMessage: !!message,
    saveFailed,
    multiplier: options.multiplier ?? 1
  }) ?? unknownSource();
  return { source, message, activity };
}

function unknownSource() {
  const s = setting("unknownSource");
  return s === "normal" ? null : s;
}

/**
 * The result of this actor's save against the activity behind a damage message, if the save was rolled from
 * the activity's chat card (dnd5e links those). true = failed, false = succeeded, null = no save found.
 */
function linkedSaveFailed(actor, damageMessage) {
  const origin = damageMessage.getFlag?.("dnd5e", "originatingMessage");
  if ( !origin ) return null;
  const saves = dnd5e.registry.messages.get(origin, "save").filter(m => speakerIs(m.speaker, actor));
  const roll = saves.at(-1)?.rolls?.[0];
  if ( !roll || !Number.isNumeric(roll.options?.target) ) return null;
  return roll.total < roll.options.target;
}

function speakerIs(speaker, actor) {
  if ( !speaker ) return false;
  if ( actor.isToken ) return speaker.token === actor.token?.id;
  return speaker.actor === actor.id;
}

/* -------------------------------------------- */

/**
 * dnd5e.preApplyDamage: rewrite the HP update for minions.
 * @param {Actor5e} actor
 * @param {number} amount   Damage after resistances (negative = healing).
 * @param {object} updates  The updates dnd5e is about to make.
 * @param {object} options
 * @returns {boolean|void}  false cancels the damage.
 */
export function onPreApplyDamage(actor, amount, updates, options = {}) {
  if ( !setting("enabled") || !isMinion(actor) ) return;
  if ( !(amount > 0) ) return;
  const hp = actor.system.attributes.hp;
  if ( !hp || (hp.value <= 0) ) return;

  const { source, message, activity } = damageSource(actor, options);
  if ( !source ) return; // "Apply normally" for damage with no known source.

  const { result, reason } = minionDamage({ amount, hpMax: hp.max, source });
  if ( result === "pass" ) return;
  if ( result === "drop" ) {
    updates["system.attributes.hp.value"] = 0;
    updates["system.attributes.hp.temp"] = 0;
    note(actor, "drop", reason, amount, hp.max);
    if ( (source === "attack") && (options.minionOverkill !== false) && setting("overkill") ) {
      maybeOverkill(actor, amount, message, activity, options).catch(err => console.error(MODULE_ID, err));
    }
    return;
  }
  // Ignore: take no damage.
  note(actor, "ignore", reason, amount, hp.max);
  return false;
}

/* -------------------------------------------- */
/*  GM notes                                    */
/* -------------------------------------------- */

const pending = [];
let flushTimer = null;

/** Collect what happened to minions and whisper it to the GMs in one message per batch. */
function note(actor, result, reason, amount, max) {
  if ( !setting("chatNotes") ) return;
  const name = actor.token?.name ?? actor.name;
  pending.push(game.i18n.format(`MINIONS.Note.${result === "drop" ? "Drop" : "Ignore"}.${reason}`, {
    name: foundry.utils.escapeHTML(name), amount, max
  }));
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flushNotes, 150);
}

async function flushNotes() {
  const lines = pending.splice(0);
  if ( !lines.length ) return;
  await ChatMessage.create({
    content: `<div class="minions-note"><strong>${game.i18n.localize("MINIONS.Note.Title")}</strong>`
      + `<ul>${lines.map(l => `<li>${l}</li>`).join("")}</ul></div>`,
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    speaker: { alias: game.i18n.localize("MINIONS.Note.Title") },
    flags: { [MODULE_ID]: { note: true } }
  });
}

/* -------------------------------------------- */
/*  Overkill                                    */
/* -------------------------------------------- */

/**
 * After a weapon attack drops a minion, offer the overkill on a GM card. Damage typed in by hand (no chat card,
 * counted as an attack) gets the card too: with no attacker to measure from, it lists the nearest minions of the
 * same stat block around the target, for the GM to check.
 */
async function maybeOverkill(actor, amount, message, activity, options) {
  const manual = !message && !activity && !options.minionSource;
  if ( !manual && (!activity || !isWeaponAttack(activity)) ) return;
  const { overkill: over, extra } = overkill(amount, actor.system.attributes.hp.max);
  if ( !extra ) return;
  const targetToken = actor.token?.object ?? actor.getActiveTokens()[0];
  const speaker = message?.speaker ?? {};
  const attacker = (speaker.scene === canvas.scene?.id) ? canvas.tokens.get(speaker.token) : null;
  let candidates = [];
  // Typed in by hand, a grouped minion's overkill carries to the rest of its group (any distance, nearest first).
  const group = manual && targetToken ? groupOf(targetToken) : null;
  if ( group ) candidates = groupCandidates(targetToken, group.id);
  else if ( manual ) candidates = targetToken ? nearbyCandidates(targetToken) : [];
  else if ( targetToken && attacker ) candidates = overkillCandidates({ attacker, target: targetToken, activity });
  // Every damage type of the attack, so a minion immune to one of them still drops from the others.
  const components = (message?.rolls ?? []).map(r => ({
    type: r.options?.type ?? null, properties: Array.from(r.options?.properties ?? [])
  }));

  const chosen = new Set(candidates.slice(0, extra).map(c => c.token.document.uuid));
  const rows = candidates.map(c => {
    const uuid = c.token.document.uuid;
    return `<li><label><input type="checkbox" name="target" value="${uuid}" ${chosen.has(uuid) ? "checked" : ""}>
      ${foundry.utils.escapeHTML(c.token.name)}</label> <span class="dist">${Math.round(c.distance)} ft</span></li>`;
  }).join("");
  const name = foundry.utils.escapeHTML(targetToken?.name ?? actor.name);
  const content = `<div class="minions-overkill" data-extra="${extra}">
    <p>${game.i18n.format("MINIONS.Overkill.Summary", { name, overkill: over, extra })}</p>
    ${candidates.length
    ? `<ul class="candidates">${rows}</ul>
       <button type="button" data-action="minions-overkill">${game.i18n.localize("MINIONS.Overkill.Apply")}</button>`
    : `<p class="hint">${game.i18n.localize((attacker || manual) ? "MINIONS.Overkill.NoneInRange" : "MINIONS.Overkill.NoAttacker")}</p>`}
    <p class="hint">${group ? game.i18n.format("MINIONS.Overkill.GroupHint", { name: foundry.utils.escapeHTML(group.name) })
      : game.i18n.localize(manual ? "MINIONS.Overkill.ManualHint" : "MINIONS.Overkill.Hint")}</p>
  </div>`;
  await ChatMessage.create({
    content,
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    speaker: { alias: game.i18n.localize("MINIONS.Overkill.Title") },
    flags: { [MODULE_ID]: { overkill: { extra, damage: over, components, done: false } } }
  });
}

/** The other living members of a minion's group with its stat block (groups can be mixed), nearest first. */
function groupCandidates(target, groupId) {
  return livingMembers(target.document.parent, groupId)
    .filter(d => d.object && (d.object !== target) && sameStatBlock(d.object, target))
    .map(d => ({ token: d.object, distance: tokenDistance(target, d.object) }))
    .sort((a, b) => a.distance - b.distance);
}

function isWeaponAttack(activity) {
  if ( activity.type !== "attack" ) return false;
  const classification = activity.attack?.type?.classification;
  if ( classification ) return ["weapon", "unarmed"].includes(classification);
  return activity.item?.type === "weapon";
}

/** Wire up the overkill card's button. Called from renderChatMessageHTML. */
export function activateOverkillCard(message, html) {
  const data = message.getFlag(MODULE_ID, "overkill");
  if ( !data ) return;
  const card = html.querySelector(".minions-overkill");
  const button = card?.querySelector("[data-action=minions-overkill]");
  if ( !button ) return;
  if ( data.done ) {
    button.disabled = true;
    button.textContent = game.i18n.localize("MINIONS.Overkill.Done");
    card.querySelectorAll("input").forEach(i => i.disabled = true);
    return;
  }
  const boxes = [...card.querySelectorAll("input[name=target]")];
  const limit = () => {
    const checked = boxes.filter(b => b.checked).length;
    boxes.forEach(b => b.disabled = !b.checked && (checked >= data.extra));
  };
  boxes.forEach(b => b.addEventListener("change", limit));
  limit();
  for ( const li of card.querySelectorAll("li") ) {
    const uuid = li.querySelector("input")?.value;
    li.addEventListener("pointerenter", () => fromUuidSync(uuid)?.object?._onHoverIn?.(new Event("pointerenter")));
    li.addEventListener("pointerleave", () => fromUuidSync(uuid)?.object?._onHoverOut?.(new Event("pointerleave")));
  }
  button.addEventListener("click", async event => {
    event.preventDefault();
    if ( !game.user.isGM ) return;
    button.disabled = true;
    const uuids = boxes.filter(b => b.checked).map(b => b.value).slice(0, data.extra);
    await applyOverkill(uuids, data.components, data.damage);
    await message.setFlag(MODULE_ID, "overkill.done", true);
  });
}

/**
 * Drop minions to 0 HP with overkill damage. It counts as a weapon attack against them, so any of it that gets
 * through their resistances and immunities drops them; it doesn't chain into another overkill.
 * The whole overkill amount is offered once per damage type of the original attack: only whether any of it
 * gets through matters, since any damage from an attack drops a minion.
 * @param {string[]} tokenUuids
 * @param {{type: string|null, properties: string[]}[]} [components]  Damage types and properties of the attack.
 * @param {number} [damage]  The overkill damage.
 */
export async function applyOverkill(tokenUuids, components = [], damage = 1) {
  if ( !components.length ) components = [{ type: null, properties: [] }];
  const value = Math.max(1, damage);
  for ( const uuid of tokenUuids ) {
    const actor = fromUuidSync(uuid)?.actor;
    if ( !actor ) continue;
    const damages = components.map(c => ({ value, type: c.type ?? undefined, properties: new Set(c.properties ?? []) }));
    await actor.applyDamage(damages, { minionSource: "attack", minionOverkill: false, isDelta: true });
  }
}
