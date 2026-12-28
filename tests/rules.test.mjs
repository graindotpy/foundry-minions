import { test } from "node:test";
import assert from "node:assert/strict";
import { isMinion, isGroupAttack, groupAttackKey, groupBenefits, clampGroup, multiplyParts, multiplyRuleBonus, shortRange, parseGroupSave,
  classifySource, minionDamage, overkill, pointToSegment, groupAttackSplit, groupHudAction, pickGroupCombatant,
  separateGroupInitiative, MODULE_ID } from "../scripts/rules.mjs";

// Shaped like a Plutonium import of a Flee, Mortals! minion.
const hyena = {
  type: "npc",
  system: { details: { type: { value: "fiend", subtype: "Minion" } }, attributes: { hp: { value: 8, max: 8 } } },
  items: [
    { name: "Bite (Group Attack)", type: "weapon", system: { identifier: "bite-group-attack" } },
    { name: "Death Snap", type: "feat", system: { identifier: "death-snap" } },
    { name: "Minion", type: "feat", system: { identifier: "minion" } }
  ]
};

test("detects minions", () => {
  assert.equal(isMinion(hyena), true);
  assert.equal(isMinion({ ...hyena, system: { details: { type: { subtype: "" } } } }), true, "by the Minion feature");
  assert.equal(isMinion({ type: "npc", system: { details: { type: { subtype: "Minion, Goblinoid" } } }, items: [] }), true);
  assert.equal(isMinion({ type: "npc", system: { details: { type: { subtype: "goblinoid" } } }, items: [] }), false);
  assert.equal(isMinion({ type: "npc", system: {}, items: [{ name: "Minion Master", type: "feat", system: {} }] }), false);
  assert.equal(isMinion({ ...hyena, type: "character" }), false);
  assert.equal(isMinion({ ...hyena, flags: { [MODULE_ID]: { minion: false } } }), false, "override off");
  assert.equal(isMinion({ type: "npc", system: {}, items: [], flags: { [MODULE_ID]: { minion: true } } }), true);
  assert.equal(isMinion(null), false);
});

test("detects group attacks", () => {
  assert.equal(isGroupAttack(hyena.items[0]), true);
  assert.equal(isGroupAttack({ name: "Bite", system: { identifier: "bite-group-attack" } }), true);
  assert.equal(isGroupAttack({ name: "Bite", system: { identifier: "bite" } }), false);
  assert.equal(groupAttackKey(hyena.items[0]), "bite-group-attack");
  assert.equal(groupAttackKey({ name: " Claw (Group Attack)", system: {} }), "claw (group attack)");
});

test("group benefits: +1 and ×1 per minion, none alone, max five", () => {
  assert.deepEqual(groupBenefits(1), { count: 1, bonus: 0, multiplier: 1 });
  assert.deepEqual(groupBenefits(4), { count: 4, bonus: 4, multiplier: 4 });
  assert.deepEqual(groupBenefits(9), { count: 5, bonus: 5, multiplier: 5 });
  assert.equal(clampGroup(0), 1);
  assert.equal(clampGroup("3"), 3);
  assert.deepEqual(multiplyParts(["1"], 4), ["(1) * 4"]);
  assert.deepEqual(multiplyParts(["1", "@mod"], 1), ["1", "@mod"]);
});

test("dnd5e 6's rule bonus is multiplied once, after dnd5e has built the roll", () => {
  const before = multiplyParts(["1d4", "@ruleBonus"], 3);
  assert.deepEqual(before, ["(1d4) * 3", "@ruleBonus"], "left for dnd5e to find");
  assert.deepEqual(multiplyRuleBonus(before, 3), ["(1d4) * 3", "(@ruleBonus) * 3"]);
  assert.deepEqual(multiplyRuleBonus(["(1) * 3"], 3), ["(1) * 3"]);
});

test("short range is the weapon's, not the long range dnd5e puts on the activity", () => {
  const bow = { type: "weapon", system: { range: { value: 80, long: 320 } } };
  assert.equal(shortRange({ item: bow, range: { value: 320, override: false } }), 80);
  assert.equal(shortRange({ item: bow, range: { value: 30, override: true } }), 30);
  assert.equal(shortRange({ item: { type: "spell", system: {} }, range: { value: 120 } }), 120);
  assert.equal(shortRange({ item: { type: "weapon", system: { range: { value: null } } }, range: { value: null } }), 0);
});

test("parses a group save DC", () => {
  const html = "<p>If two or more wolves joined the attack, the target must succeed on a "
    + "<b>Dexterity saving throw</b> or fall. The DC for this saving throw equals 10 plus the number of wolves "
    + "who joined the attack.</p>";
  assert.deepEqual(parseGroupSave(html), { ability: "dex", base: 10, minJoin: 2 });
  assert.equal(parseGroupSave("<p>Hit: 1 damage.</p>"), null);
});

test("classifies the damage source", () => {
  assert.equal(classifySource({ activityType: "attack", hasMessage: true }), "attack");
  assert.equal(classifySource({ activityType: "save", saveFailed: true }), "failedSave");
  assert.equal(classifySource({ activityType: "save", saveFailed: false }), "other");
  assert.equal(classifySource({ activityType: "save", saveFailed: null, multiplier: 1 }), "failedSave");
  assert.equal(classifySource({ activityType: "save", saveFailed: null, multiplier: 0.5 }), "other");
  assert.equal(classifySource({ activityType: "damage", hasMessage: true }), "other");
  assert.equal(classifySource({ hasMessage: true }), "other");
  assert.equal(classifySource({}), null);
  assert.equal(classifySource({ explicit: "failedSave", activityType: "attack" }), "failedSave");
});

test("minion trait", () => {
  assert.equal(minionDamage({ amount: 1, hpMax: 8, source: "attack" }).result, "drop");
  assert.equal(minionDamage({ amount: 1, hpMax: 8, source: "failedSave" }).result, "drop");
  assert.equal(minionDamage({ amount: 7, hpMax: 8, source: "other" }).result, "ignore");
  assert.equal(minionDamage({ amount: 8, hpMax: 8, source: "other" }).result, "drop");
  assert.equal(minionDamage({ amount: 0, hpMax: 8, source: "attack" }).result, "pass", "immune: nothing");
  assert.equal(minionDamage({ amount: -5, hpMax: 8, source: "other" }).result, "pass", "healing");
});

test("overkill matches the book's examples", () => {
  assert.deepEqual(overkill(18, 5), { overkill: 13, extra: 3 });
  assert.deepEqual(overkill(19, 6), { overkill: 13, extra: 3 }); // Lady Ulnock
  assert.deepEqual(overkill(14, 6), { overkill: 8, extra: 2 });  // Perigold
  assert.deepEqual(overkill(13, 6), { overkill: 7, extra: 2 });  // lackeys, example B
  assert.deepEqual(overkill(4, 6), { overkill: 0, extra: 0 });   // example A
  assert.deepEqual(overkill(6, 6), { overkill: 0, extra: 0 });
});

test("point to segment", () => {
  const r = pointToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(r.distance, 3);
  assert.equal(r.along, 5);
  assert.equal(pointToSegment({ x: -4, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }).along, 0);
});

test("group attack split: up to five join, the rest attack again", () => {
  assert.deepEqual(groupAttackSplit(3), { count: 3, remaining: 0 });
  assert.deepEqual(groupAttackSplit(5), { count: 5, remaining: 0 });
  assert.deepEqual(groupAttackSplit(8), { count: 5, remaining: 3 });
  assert.deepEqual(groupAttackSplit(0), { count: 1, remaining: 0 });
});

test("token HUD group action", () => {
  assert.equal(groupHudAction([null, null]), "create");
  assert.equal(groupHudAction([null]), null, "one ungrouped minion");
  assert.equal(groupHudAction(["a"]), "remove");
  assert.equal(groupHudAction(["a", "a", "a"]), "remove");
  assert.equal(groupHudAction(["a", "b"]), "create", "merge two groups");
  assert.equal(groupHudAction(["a", null]), "create", "add a minion to a group");
  assert.equal(groupHudAction([]), null);
});

test("a group keeps one combatant", () => {
  const r = pickGroupCombatant([
    { id: "x", initiative: null, turn: 0 }, { id: "y", initiative: 12, turn: 2 }, { id: "z", initiative: 15, turn: 1 }]);
  assert.equal(r.keep.id, "z");
  assert.deepEqual(r.extras.map(e => e.id), ["y", "x"]);
  assert.equal(pickGroupCombatant([{ id: "a", initiative: null, turn: 3 }, { id: "b", initiative: null, turn: 1 }]).keep.id, "b");
  assert.equal(pickGroupCombatant([]).keep, null);
});

// Shaped like dnd5e 6: with "Roll Once per Creature" on, combatants with the same key share one roll; null rolls alone.
function combatantClass() {
  return class {
    constructor(minionGroup, group = null) { this.token = { minionGroup }; this.group = group; }
    getInitiativeGroupingKey() { return this.group ? this.group.id : "1d20:-1:gargoyle"; }
  };
}

test("minion groups roll their own initiative, other creatures still share one", () => {
  const cls = combatantClass();
  assert.equal(separateGroupInitiative(cls.prototype, token => !!token?.minionGroup), true);
  assert.equal(new cls("a").getInitiativeGroupingKey(), null);
  assert.equal(new cls("b").getInitiativeGroupingKey(), null);
  assert.equal(new cls(null).getInitiativeGroupingKey(), "1d20:-1:gargoyle");
  assert.equal(new cls("a", { id: "tracker-group" }).getInitiativeGroupingKey(), "tracker-group",
    "a tracker group the GM made is left alone");
});

test("dnd5e 5 has no shared initiative rolls, so nothing is changed", () => {
  const proto = {};
  assert.equal(separateGroupInitiative(proto, () => true), false);
  assert.deepEqual(proto, {});
});
