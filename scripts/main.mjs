import { MODULE_ID, isMinion, isGroupAttack, groupBenefits, minionDamage, overkill, classifySource } from "./rules.mjs";
import { onPreApplyDamage, activateOverkillCard, applyOverkill, damageSource } from "./damage.mjs";
import { onPreUseActivity, onPreRollAttack, onPreRollDamage, onPostBuildDamage, renderGroupControls } from "./group.mjs";
import { overkillCandidates } from "./overkill.mjs";
import { registerGroupHooks, renderGroupHud, createGroup, removeFromGroup, groupOf, groupMembers, syncGroup }
  from "./groups.mjs";

Hooks.once("init", () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `MINIONS.Settings.${key}.Name`, hint: `MINIONS.Settings.${key}.Hint`,
    scope: "world", config: true, ...data
  });
  reg("enabled", { type: Boolean, default: true });
  reg("unknownSource", {
    type: String, default: "attack",
    choices: {
      attack: "MINIONS.Settings.unknownSource.attack",
      other: "MINIONS.Settings.unknownSource.other",
      normal: "MINIONS.Settings.unknownSource.normal"
    }
  });
  reg("groups", { type: Boolean, default: true });
  reg("groupAttacks", { type: Boolean, default: true });
  reg("overkill", { type: Boolean, default: true });
  reg("noCrits", { type: Boolean, default: true });
  reg("chatNotes", { type: Boolean, default: true });
});

Hooks.once("ready", () => {
  if ( game.system.id !== "dnd5e" ) {
    ui.notifications.warn("MINIONS.Warn.System", { localize: true });
    return;
  }
  game.modules.get(MODULE_ID).api = {
    /** Is this actor a minion (override flag, "Minion" subtype, or a "Minion" feature)? */
    isMinion,
    /** Force an actor to count (true) or not count (false) as a minion; null goes back to detection. */
    setMinion: (actor, value) => (value === null || value === undefined)
      ? actor.unsetFlag(MODULE_ID, "minion") : actor.setFlag(MODULE_ID, "minion", !!value),
    isGroupAttack, groupBenefits, minionDamage, overkill, classifySource, damageSource,
    overkillCandidates, applyOverkill,
    /** Minion groups: make one from token documents, take tokens out, read a token's group, re-sync the tracker. */
    createGroup, removeFromGroup, groupOf, groupMembers, syncGroup
  };
});

Hooks.on("dnd5e.preApplyDamage", (...args) => {
  if ( game.system.id !== "dnd5e" ) return;
  return onPreApplyDamage(...args);
});
registerGroupHooks();
Hooks.on("renderTokenHUD", renderGroupHud);
Hooks.on("dnd5e.preUseActivity", onPreUseActivity);
Hooks.on("dnd5e.preRollAttackV2", onPreRollAttack);
Hooks.on("dnd5e.preRollDamageV2", onPreRollDamage);
Hooks.on("dnd5e.postBuildDamageRollConfig", onPostBuildDamage);
Hooks.on("renderChatMessageHTML", (message, html) => activateOverkillCard(message, html));
// dnd5e rebuilds usage cards after the core render hook, so the group controls go in once it has finished.
Hooks.on("dnd5e.renderChatMessage", (message, html) => {
  renderGroupControls(message, html).catch(err => console.error(MODULE_ID, err));
});
