/**
 * Minion groups: the GM selects minion tokens and makes them one group from the token HUD (right-click).
 *  - The group has one entry in the combat tracker, shared by every member. When the minion it shows drops, the
 *    entry moves to a living member (keeping its initiative). When every member is dead, the entry is removed.
 *  - Each group rolls its own initiative, also when other groups are of the same creature.
 *  - A group attack made by a member counts the group's living members with that attack automatically.
 *
 * Membership is a flag on each token document: `flags.grainserver-minions.group = { id, name }`, so a group
 * belongs to one scene. Combat bookkeeping runs on the active GM's client only.
 */
import { MODULE_ID, isMinion, groupHudAction, pickGroupCombatant, separateGroupInitiative, groupAttackKey, isGroupAttack }
  from "./rules.mjs";
import { sameStatBlock, statBlockName } from "./overkill.mjs";

const setting = key => game.settings.get(MODULE_ID, key);

/** The group flag of a token (Token or TokenDocument), or null. */
export function groupOf(token) {
  const doc = token?.document ?? token;
  const g = doc?.getFlag?.(MODULE_ID, "group");
  return g?.id ? g : null;
}

const alive = doc => (doc.actor?.system.attributes?.hp?.value ?? 0) > 0;

/** Every token document on a scene in this group. */
export function groupMembers(scene, groupId) {
  if ( !scene || !groupId ) return [];
  return scene.tokens.filter(t => t.getFlag(MODULE_ID, "group")?.id === groupId);
}

/** Living token documents of a group. */
export function livingMembers(scene, groupId) {
  return groupMembers(scene, groupId).filter(alive);
}

/* -------------------------------------------- */
/*  Making and breaking groups                  */
/* -------------------------------------------- */

function groupName(scene, docs) {
  const names = new Set(docs.map(statBlockName));
  const base = (names.size === 1) ? [...names][0] : game.i18n.localize("MINIONS.Groups.Mixed");
  const taken = new Set(scene.tokens.map(t => t.getFlag(MODULE_ID, "group")?.name).filter(Boolean));
  if ( !taken.has(base) ) return base;
  for ( let n = 2; ; n++ ) if ( !taken.has(`${base} ${n}`) ) return `${base} ${n}`;
}

/**
 * Make these minion tokens one new group. Members of other groups move to it.
 * @param {TokenDocument[]} docs
 * @returns {Promise<{id: string, name: string}|null>}
 */
export async function createGroup(docs) {
  docs = docs.filter(d => d?.actor && isMinion(d.actor));
  const scene = docs[0]?.parent;
  if ( (docs.length < 2) || docs.some(d => d.parent !== scene) ) return null;
  const old = new Set(docs.map(d => groupOf(d)?.id).filter(Boolean));
  const group = { id: foundry.utils.randomID(), name: groupName(scene, docs) };
  // A group these tokens leave keeps its turn: hand its entry to a member who stays.
  const moving = new Set(docs.map(d => d.id));
  for ( const id of old ) await handOff(scene, id, moving);
  await scene.updateEmbeddedDocuments("Token", docs.map(d => ({ _id: d.id, [`flags.${MODULE_ID}.group`]: group })));
  // Groups they left may now need their tracker entry moved or renamed.
  for ( const id of old ) await syncGroup(scene, id);
  await syncGroup(scene, group.id);
  return group;
}

/**
 * Take these tokens out of their groups. If one of them carries its group's tracker entry and the group still has
 * living members, the entry moves to one of those; the tokens taken out leave the turn order with it.
 * When a whole group is taken apart, its entry stays on the token that has it and gets its own name back.
 * @param {TokenDocument[]} docs
 */
export async function removeFromGroup(docs) {
  docs = docs.filter(d => groupOf(d));
  const scene = docs[0]?.parent;
  if ( !scene ) return;
  const groups = new Set(docs.map(d => groupOf(d).id));
  const leaving = new Set(docs.map(d => d.id));
  for ( const id of groups ) {
    for ( const combatant of await handOff(scene, id, leaving) ) await combatant.update({ name: "" });
  }
  await scene.updateEmbeddedDocuments("Token", docs.map(d => ({ _id: d.id, ...removeGroupFlag() })));
  for ( const id of groups ) await syncGroup(scene, id);
}

/** The update that deletes a token's group flag: `_del` from Foundry 14 on, the older "-=" key on 13. */
function removeGroupFlag() {
  if ( game.release.generation >= 14 ) return { [`flags.${MODULE_ID}.group`]: _del };
  return { [`flags.${MODULE_ID}.-=group`]: null };
}

/**
 * Before these tokens leave a group: move any of the group's tracker entries they carry to a living member who
 * stays. Returns the entries that couldn't move (no living member stays), which go with the leaving token.
 * @returns {Promise<Combatant[]>}
 */
async function handOff(scene, groupId, leaving) {
  const stay = livingMembers(scene, groupId).filter(d => !leaving.has(d.id));
  const stuck = [];
  for ( const { combatant } of groupCombatants(scene, groupId) ) {
    if ( !leaving.has(combatant.tokenId) ) continue;
    if ( stay.length ) await combatant.update({ tokenId: stay[0].id, actorId: stay[0].actorId, defeated: false });
    else stuck.push(combatant);
  }
  return stuck;
}

/* -------------------------------------------- */
/*  Combat tracker                              */
/* -------------------------------------------- */

/**
 * Every combatant, in every combat, that stands for a member of this group.
 * @param {Iterable<string>} [formerIds]  Ids of members just deleted from the scene, whose entries still count.
 */
function groupCombatants(scene, groupId, formerIds = []) {
  const ids = new Set([...groupMembers(scene, groupId).map(d => d.id), ...formerIds]);
  const out = [];
  for ( const combat of game.combats ) {
    for ( const combatant of combat.combatants ) {
      if ( ((combatant.sceneId ?? combat.scene?.id) === scene.id) && ids.has(combatant.tokenId) ) {
        out.push({ combat, combatant });
      }
    }
  }
  return out;
}

const leavingTokens = new WeakMap();

/**
 * preDeleteToken: Foundry 14 removes a deleted token's tracker entry, initiative and all, unless the deletion names a
 * token to replace it. Name a living member of its group that isn't being deleted too. One deletion shares one
 * options object between its tokens, so each token added to it re-checks the ones before.
 */
export function nameReplacement(doc, options) {
  if ( !setting("groups") || !groupOf(doc) || options.replacements?.[doc.id] ) return;
  const leaving = [...(leavingTokens.get(options) ?? []), doc];
  leavingTokens.set(options, leaving);
  const ids = new Set(leaving.map(d => d.id));
  options.replacements ??= {};
  for ( const d of leaving ) {
    const heir = livingMembers(d.parent, groupOf(d).id).find(m => !ids.has(m.id));
    if ( heir ) options.replacements[d.id] = heir.uuid;
    else delete options.replacements[d.id];
  }
}

const queues = new Map();
const deleted = new Map();

/**
 * Queue a sync of a group's tracker entries (GM only; repeated calls for the same group run one after another).
 * @param {string} [deletedId]  A member token that was just deleted: its tracker entry moves to a living member.
 */
export function queueSync(scene, groupId, deletedId) {
  if ( !scene || !groupId || !game.users.activeGM?.isSelf || !setting("groups") ) return;
  const key = `${scene.id}.${groupId}`;
  if ( deletedId ) {
    if ( !deleted.has(key) ) deleted.set(key, new Set());
    deleted.get(key).add(deletedId);
  }
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(() => new Promise(r => setTimeout(r, 50)))
    .then(() => {
      const formerIds = deleted.get(key) ?? new Set();
      deleted.delete(key);
      return syncGroup(scene, groupId, formerIds);
    })
    .catch(err => console.error(MODULE_ID, err))
    .finally(() => { if ( queues.get(key) === next ) queues.delete(key); });
  queues.set(key, next);
  return next;
}

/**
 * Bring a group's tracker entries in line with its members:
 *  - one entry per combat (the one with an initiative, or the earliest, stays; duplicates go);
 *  - the entry shows a living member, keeps its initiative and isn't marked defeated;
 *  - it's named after the group with the number left;
 *  - when no member is alive, the entry is removed.
 * @param {Iterable<string>} [formerIds]  Members just deleted from the scene (their entries still belong here).
 */
export async function syncGroup(scene, groupId, formerIds = []) {
  if ( !game.user.isGM || !setting("groups") ) return;
  const members = groupMembers(scene, groupId);
  const living = members.filter(alive);
  const byCombat = new Map();
  for ( const entry of groupCombatants(scene, groupId, formerIds) ) {
    if ( !byCombat.has(entry.combat) ) byCombat.set(entry.combat, []);
    byCombat.get(entry.combat).push(entry.combatant);
  }
  for ( const [combat, combatants] of byCombat ) {
    const turns = combat.turns.map(t => t.id);
    const { keep, extras } = pickGroupCombatant(combatants.map(c => ({
      id: c.id, initiative: c.initiative, turn: turns.indexOf(c.id) })));
    const kept = combat.combatants.get(keep.id);
    // Foundry 14 is already removing the entry of a deleted token that no living member replaces.
    if ( !living.length && (game.release.generation >= 14) && !scene.tokens.has(kept.tokenId) ) continue;
    const remove = extras.map(e => e.id);
    if ( !living.length ) remove.push(kept.id);
    if ( remove.length ) await combat.deleteEmbeddedDocuments("Combatant", remove);
    if ( !living.length ) continue;

    const update = {};
    const current = living.find(d => d.id === kept.tokenId);
    if ( !current ) Object.assign(update, { tokenId: living[0].id, actorId: living[0].actorId });
    // Foundry's own replacement of a deleted token changes only the token.
    else if ( kept.actorId !== current.actorId ) update.actorId = current.actorId;
    if ( kept.defeated ) update.defeated = false;
    const name = game.i18n.format("MINIONS.Groups.Combatant", {
      name: groupOf(members[0])?.name ?? "", alive: living.length });
    if ( kept.name !== name ) update.name = name;
    if ( !foundry.utils.isEmpty(update) ) await kept.update(update);
  }
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** Token documents that an actor's update can concern. */
function tokensOfActor(actor) {
  if ( actor.isToken ) return actor.token ? [actor.token] : [];
  return actor.getActiveTokens(false, true);
}

function syncTokens(docs) {
  const seen = new Set();
  for ( const d of docs ) {
    const g = groupOf(d);
    if ( !g || seen.has(`${d.parent?.id}.${g.id}`) ) continue;
    seen.add(`${d.parent?.id}.${g.id}`);
    queueSync(d.parent, g.id);
  }
}

export function registerGroupHooks() {
  // The system has set its Combatant class by now.
  Hooks.once("setup", () => {
    if ( game.system.id !== "dnd5e" ) return;
    separateGroupInitiative(CONFIG.Combatant.documentClass.prototype, token => setting("groups") && !!groupOf(token));
  });
  Hooks.on("updateActor", (actor, changes) => {
    if ( foundry.utils.hasProperty(changes, "system.attributes.hp") ) syncTokens(tokensOfActor(actor));
  });
  Hooks.on("updateToken", (doc, changes) => {
    if ( foundry.utils.hasProperty(changes, "delta.system.attributes.hp") ) syncTokens([doc]);
  });
  // A copied grouped token joins its group: update the "N left" count.
  Hooks.on("createToken", doc => syncTokens([doc]));
  Hooks.on("preDeleteToken", nameReplacement);
  Hooks.on("deleteToken", doc => {
    const g = groupOf(doc);
    if ( g ) queueSync(doc.parent, g.id, doc.id);
  });

  // A group already in this combat doesn't get a second entry (e.g. toggling combat on the whole selection).
  Hooks.on("preCreateCombatant", (combatant) => {
    if ( !setting("groups") ) return;
    const token = combatant.token;
    const g = groupOf(token);
    if ( !g ) return;
    const combat = combatant.parent;
    const others = new Set(groupMembers(token.parent, g.id).map(d => d.id));
    const taken = combat.combatants.some(c => (c.sceneId === token.parent.id) && others.has(c.tokenId));
    if ( taken ) return false;
  });
  // Several members added in one go: keep one, rename it.
  Hooks.on("createCombatant", combatant => { if ( combatant.token ) syncTokens([combatant.token]); });
  // Core marks the entry defeated when its minion dies; the sync moves it on if the group lives.
  Hooks.on("updateCombatant", (combatant, changes) => {
    if ( changes.defeated && combatant.token ) syncTokens([combatant.token]);
  });
}

/* -------------------------------------------- */
/*  Token HUD                                   */
/* -------------------------------------------- */

/** renderTokenHUD: "Make a minion group" / "Remove from group" and "Select the group" buttons. */
export function renderGroupHud(hud, html) {
  if ( !game.user.isGM || !setting("groups") || (game.system.id !== "dnd5e") ) return;
  const col = html.querySelector(".col.left") ?? html.querySelector(".col");
  if ( !col || col.querySelector(".minions-group-hud") ) return;
  const token = hud.object;
  const selection = new Set(canvas.tokens.controlled);
  if ( token ) selection.add(token);
  const minions = [...selection].filter(t => t.actor && isMinion(t.actor));
  if ( !minions.length || !minions.includes(token) ) return;
  const action = groupHudAction(minions.map(t => groupOf(t)?.id ?? null));

  const addButton = (cls, icon, tooltip, onClick, count) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `control-icon minions-group-hud ${cls}`;
    button.dataset.tooltip = tooltip;
    button.setAttribute("aria-label", tooltip);
    button.innerHTML = `<i class="${icon}"></i>${count ? `<span class="count">${count}</span>` : ""}`;
    button.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      hud.close();
      try { await onClick(); } catch (err) { console.error(MODULE_ID, err); ui.notifications.error(err.message); }
    });
    col.append(button);
  };

  if ( action === "create" ) {
    addButton("create", "fa-solid fa-people-group",
      game.i18n.format("MINIONS.Groups.Create", { count: minions.length }), async () => {
        const group = await createGroup(minions.map(t => t.document));
        if ( group ) ui.notifications.info(game.i18n.format("MINIONS.Groups.Created",
          { name: group.name, count: minions.length }));
      }, minions.length);
  }
  const g = groupOf(token);
  if ( g ) {
    const members = groupMembers(token.document.parent, g.id);
    if ( action === "remove" ) {
      const whole = minions.length >= members.length;
      addButton("remove", "fa-solid fa-user-minus",
        game.i18n.format(whole ? "MINIONS.Groups.Disband" : "MINIONS.Groups.Remove",
          { name: g.name, count: minions.length }),
        () => removeFromGroup(minions.map(t => t.document)));
    }
    addButton("select", "fa-solid fa-object-group",
      game.i18n.format("MINIONS.Groups.Select", { name: g.name, alive: members.filter(alive).length }), () => {
        canvas.tokens.releaseAll();
        for ( const d of members ) d.object?.control({ releaseOthers: false });
      });
  }
}

/* -------------------------------------------- */
/*  Group attacks                               */
/* -------------------------------------------- */

/**
 * The token a group attack is made from, if it belongs to a group: the token behind a token actor, or the
 * selected token of that actor when used from the base actor's sheet.
 * @returns {TokenDocument|null}
 */
export function attackerGroupToken(actor) {
  if ( actor.isToken ) return groupOf(actor.token) ? actor.token : null;
  return canvas.tokens?.controlled.map(t => t.document)
    .find(d => (d.actorId === actor.id) && groupOf(d)) ?? null;
}

/** Living members of the attacker's group that have this group attack (the attacker included). */
export function groupAttackers(doc, item) {
  const g = groupOf(doc);
  const key = groupAttackKey(item);
  const own = doc.object;
  return livingMembers(doc.parent, g.id).filter(d => (d === doc) || (d.actor
    && (own && d.object ? sameStatBlock(d.object, own) : true)
    && d.actor.items.some(i => isGroupAttack(i) && (groupAttackKey(i) === key))));
}
