/**
 * Group attacks (Flee, Mortals! p12): two to five minions of the same stat block make one attack roll with
 * +1 per minion, and on a hit the damage is multiplied by the number of minions. Minions can't crit.
 *
 * Flow: use a "(Group Attack)" item from a minion in a minion group (every living member with that attack joins,
 * up to five), or with the joining minions selected. The usage card gets a group size control (starts at that
 * number). The attack and damage buttons on that
 * card then add the bonus and multiply the damage.
 */
import { MODULE_ID, isMinion, isGroupAttack, groupAttackKey, groupBenefits, clampGroup, multiplyParts,
  multiplyRuleBonus, parseGroupSave, groupAttackSplit, MAX_GROUP } from "./rules.mjs";
import { sameStatBlock, statBlockName } from "./overkill.mjs";
import { attackerGroupToken, groupAttackers, groupOf } from "./groups.mjs";
import { messageActivity, messageOriginId, rollOriginId } from "./messages.mjs";

const setting = key => game.settings.get(MODULE_ID, key);

/** Tokens on the canvas that can join this minion's group attack: selected, alive, same stat block and attack. */
export function joiningTokens(activity) {
  const key = groupAttackKey(activity.item);
  const actor = activity.actor;
  const own = actor.token?.object ?? actor.getActiveTokens?.()[0] ?? null;
  return canvas.tokens?.controlled.filter(t => t.actor && isMinion(t.actor)
    && (t.actor.system.attributes?.hp?.value > 0)
    && ((t.actor === actor) || (own ? sameStatBlock(t, own) : (statBlockName(t.document) === actor.name)))
    && t.actor.items.some(i => isGroupAttack(i) && (groupAttackKey(i) === key))) ?? [];
}

/** dnd5e.preUseActivity: start a group with the selected minions. */
export function onPreUseActivity(activity, usageConfig, dialogConfig, messageConfig) {
  if ( !setting("groupAttacks") || (activity.type !== "attack") ) return;
  if ( !isGroupAttack(activity.item) || !isMinion(activity.actor) ) return;
  // A minion in a group: every living member with this attack joins (up to five; the rest can attack again).
  const groupToken = setting("groups") ? attackerGroupToken(activity.actor) : null;
  if ( groupToken ) {
    const { count, remaining } = groupAttackSplit(groupAttackers(groupToken, activity.item).length);
    foundry.utils.setProperty(messageConfig, `data.flags.${MODULE_ID}.group`,
      { count, remaining, name: groupOf(groupToken).name });
    return;
  }
  const tokens = joiningTokens(activity);
  // Used from the base actor's sheet, a selected unlinked token of that actor stands for it.
  const actor = activity.actor;
  const selfIncluded = tokens.some(t => (t.actor === actor) || (!actor.isToken && (t.document.actorId === actor.id)));
  const count = clampGroup(tokens.length + (selfIncluded ? 0 : 1));
  foundry.utils.setProperty(messageConfig, `data.flags.${MODULE_ID}.group`, { count });
}

/** Find the usage message a roll came from (the card whose button was clicked, or its origin). */
export function usageMessageFor(config, messageConfig) {
  const id = rollOriginId(config, messageConfig);
  let msg = id ? game.messages.get(id) : null;
  if ( msg && !msg.getFlag(MODULE_ID, "group") ) {
    const origin = messageOriginId(msg);
    if ( origin ) msg = game.messages.get(origin) ?? msg;
  }
  return msg;
}

function groupFor(config, messageConfig) {
  const usage = usageMessageFor(config, messageConfig);
  const group = usage?.getFlag(MODULE_ID, "group");
  return group ? groupBenefits(group.count) : null;
}

/** dnd5e.preRollAttackV2: no crits for minions; +1 per minion in a group. */
export function onPreRollAttack(config, dialog, message) {
  const activity = config.subject;
  if ( !activity?.actor || !isMinion(activity.actor) ) return;
  const roll = config.rolls?.[0];
  if ( !roll ) return;
  roll.options ??= {};
  if ( setting("noCrits") ) roll.options.criticalSuccess = 21;
  if ( !setting("groupAttacks") || !isGroupAttack(activity.item) ) return;
  const group = groupFor(config, message);
  if ( !group?.bonus ) return;
  roll.parts = [...(roll.parts ?? []), String(group.bonus)];
  if ( message?.data ) message.data.flavor = `${message.data.flavor ?? ""} ${groupLabel(group.count)}`.trim();
}

/** dnd5e.preRollDamageV2: no crits for minions; multiply group attack damage. */
export function onPreRollDamage(config, dialog, message) {
  const activity = config.subject;
  if ( !activity?.actor || !isMinion(activity.actor) ) return;
  if ( setting("noCrits") ) {
    config.isCritical = false;
    for ( const r of config.rolls ?? [] ) if ( r.options ) r.options.isCritical = false;
  }
  if ( !setting("groupAttacks") || !isGroupAttack(activity.item) ) return;
  const group = groupFor(config, message);
  if ( !(group?.multiplier > 1) ) return;
  for ( const r of config.rolls ?? [] ) r.parts = multiplyParts(r.parts ?? [], group.multiplier);
  config[MODULE_ID] = { multiplier: group.multiplier };
  if ( message?.data ) message.data.flavor = `${message.data.flavor ?? ""} ${groupLabel(group.count)}`.trim();
}

/**
 * dnd5e.postBuildDamageRollConfig: multiply the damage bonus dnd5e 6 adds from active effect rules. dnd5e looks for
 * its "@ruleBonus" part each time it builds the roll and adds another if it's gone, so it can only be wrapped here.
 */
export function onPostBuildDamage(process, roll) {
  const multiplier = process?.[MODULE_ID]?.multiplier;
  if ( multiplier > 1 ) roll.parts = multiplyRuleBonus(roll.parts ?? [], multiplier);
}

function groupLabel(count) {
  return game.i18n.format("MINIONS.Group.Flavor", { count });
}

/* -------------------------------------------- */
/*  Usage card                                  */
/* -------------------------------------------- */

/** renderChatMessageHTML: add the group size control (and any group save) to a group attack's usage card. */
export async function renderGroupControls(message, html) {
  const group = message.getFlag(MODULE_ID, "group");
  if ( !group ) return;
  const { count, bonus, multiplier } = groupBenefits(group.count);
  const canEdit = message.isOwner;
  const activity = fromUuidSync(messageActivity(message).uuid ?? "", { strict: false });

  const box = document.createElement("div");
  box.className = "minions-group";
  const effect = count > 1
    ? game.i18n.format("MINIONS.Group.Effect", { bonus, multiplier })
    : game.i18n.localize("MINIONS.Group.Single");
  box.innerHTML = `
    <div class="row">
      <span class="label"><i class="fa-solid fa-people-group"></i> ${game.i18n.localize("MINIONS.Group.Label")}</span>
      ${canEdit ? `<button type="button" class="step" data-step="-1" ${count <= 1 ? "disabled" : ""}
        aria-label="${game.i18n.localize("MINIONS.Group.Fewer")}">−</button>` : ""}
      <span class="count">${count}</span>
      ${canEdit ? `<button type="button" class="step" data-step="1" ${count >= MAX_GROUP ? "disabled" : ""}
        aria-label="${game.i18n.localize("MINIONS.Group.More")}">+</button>` : ""}
      <span class="effect">${effect}</span>
    </div>`;

  if ( group.name ) {
    const row = document.createElement("div");
    row.className = "row from-group";
    row.textContent = game.i18n.format(group.remaining > 0 ? "MINIONS.Group.FromGroupMore" : "MINIONS.Group.FromGroup",
      { name: group.name, remaining: group.remaining });
    box.append(row);
  }

  // "The DC for this saving throw equals 10 plus the number of hyenas who joined the attack."
  const save = parseGroupSave(activity?.item?.system?.description?.value);
  if ( save?.ability && (count >= save.minJoin) ) {
    const dc = save.base + count;
    const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      `[[/save ability=${save.ability} dc=${dc}]]`, { rollData: activity?.getRollData?.() ?? {} });
    const row = document.createElement("div");
    row.className = "row save";
    row.innerHTML = `<span class="label">${game.i18n.format("MINIONS.Group.Save", { dc })}</span> ${enriched}`;
    box.append(row);
  }

  box.querySelectorAll("button.step").forEach(b => b.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    const next = clampGroup(count + Number(b.dataset.step));
    if ( next !== count ) await message.setFlag(MODULE_ID, "group.count", next);
  }));

  // Above the card's buttons: dnd5e 5 has them in .card-buttons, dnd5e 6 in a row of the card.
  const buttons = html.querySelector(".card-buttons")
    ?? html.querySelector(".chat-card .icon-row :is(button[data-action], button[data-group])")?.closest(".icon-row");
  if ( buttons ) buttons.before(box);
  else html.querySelector(".message-content")?.append(box);
}
