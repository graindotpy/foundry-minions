# [Grainserver] Minions

A Foundry VTT module for the **dnd5e** system that runs the minion rules from Matt Colville's *Flee, Mortals!*
(MCDM): the Minion trait, group attacks and overkill attacks.

- Foundry VTT v13 with dnd5e 5.x, or v14 with dnd5e 6.x. One release covers both, so every change has to be tested on
  both (last on 13.351 with dnd5e 5.3.3 and 14.371 with dnd5e 6.1.2).
- dnd5e 6 moved a message's origin and activity from flags to message data. `scripts/messages.mjs` reads either.

## Which creatures are minions

An NPC counts as a minion if any of these is true:

- its creature subtype contains "Minion" (Plutonium imports from *Flee, Mortals!* set this), or
- it has a feature named **Minion** (identifier `minion`).

To force it either way, from the console or a macro:
`game.modules.get("grainserver-minions").api.setMinion(actor, true | false | null)` (`null` goes back to detection).

## Minion trait

When damage is applied through dnd5e (the damage tray on a chat card, the right-click damage buttons, the token
HP bar, or `Actor#applyDamage`), a minion:

- **drops to 0 HP** from any damage from an **attack**, or from a **saving throw it failed**;
- from **any other effect** (a successful save for half, *magic missile*, *spike growth*...), **dies** if the damage
  (after resistances) equals or exceeds its hit point maximum, and **otherwise takes no damage**.

How the module tells which it was:

- Damage from an **attack** activity counts as an attack.
- Damage from a **save** activity uses the minion's own save, if it was rolled from that spell's or feature's chat
  card. If no save is found, damage applied at full counts as a failed save and damage applied at ½ (or less)
  counts as a success.
- Damage from any other activity, or a damage roll with no activity behind it, counts as another effect.
- Damage with no chat card at all (typing `-3` into the token's HP bar) counts as an attack by default. Change this
  under **Damage with no known source** in the module settings.
- Other modules can say what it was: `actor.applyDamage(damages, { minionSource: "attack" | "failedSave" | "other" })`.

Healing works as usual. The GM gets a short whispered note each time a minion drops or shrugs off damage
(turn it off under **GM notes**).

## Minion groups

The GM selects minion tokens and clicks the people-group button on the token HUD (right-click) to make them one
group (a `flags.grainserver-minions.group = { id, name }` flag on each token document, so groups are per scene).

- **Combat:** a group has one combatant per combat. Adding several members (in one batch or later) leaves one
  (the one with an initiative, else the earliest). The combatant is named "<group> (N left)". When its minion drops,
  it moves (`tokenId`/`actorId`) to a living member, keeping its initiative and clearing `defeated`; when no member
  is alive, it's deleted. This runs on the active GM's client.
- **Initiative:** each group's combatant makes its own roll. dnd5e 6 rolls once for identical creatures ("Roll Once per
  Creature", on by default); the module wraps `Combatant5e#getInitiativeGroupingKey` to return `null` for a grouped
  minion, so groups of the same creature don't share a roll. The tracker still puts entries with the same creature and
  the same initiative under one row (dnd5e's "Group Combatants").
- **Group attacks:** a group attack used from a grouped minion counts the living members with the same attack
  (same stat block), up to five, ignoring the selection; the card notes how many more can attack again.
- HUD on a grouped token: select the group; take the selected members out (or break the group up).
- API: `createGroup(tokenDocs)`, `removeFromGroup(tokenDocs)`, `groupOf(token)`, `groupMembers(scene, id)`,
  `syncGroup(scene, id)`. Setting: **Minion groups**.

## Group attacks

Any item named "... (Group Attack)" (or with an identifier ending in `group-attack`) is a group attack.

1. From a minion in a minion group, the joining minions are counted for you (see above). Otherwise select the
   minions that are joining (2 to 5 of the same stat block), then use the group attack from one of them.
2. The chat card shows **Minions joining** with − and + buttons, starting at the number of selected minions with
   that attack. Adjust it before you roll.
3. **Attack** rolls once with +1 per minion; **Damage** multiplies the damage by the number of minions.
   A single minion gets no bonus.
4. If the attack's text says the DC "equals 10 plus the number of" minions who joined (like the hyena's knock
   prone), the card also shows a save button with that DC.

Minions can't score critical hits (setting **Minions can't crit**).

Advantage, cover and concealment are left to the GM, as the book describes: roll with advantage only if every
joining minion has it, and split the group when cover differs.

## Overkill attacks

When a **weapon attack** drops a minion with damage beyond its hit point maximum, the GM gets a whispered
**Overkill** card: how many more minions of the same stat block can drop (one for the first point over, and one
more for each further full hit point maximum), with the ones in overkill range listed and the nearest ticked:

- **Melee:** within the attack's reach of the attacker.
- **Ranged:** in a line from the attacker through the target, out to the weapon's short range.

Damage with no chat card that counts as an attack (typing `-9` into the HP bar, with **Damage with no known
source** on its default) also gets the card; with no attacker known, it lists the other living members of the target's minion group (any
distance), or, for an ungrouped minion, living minions of the same stat block within 30 ft. Nearest ticked.

Click **Drop the ticked minions** to reduce them to 0 HP. The book says overkill doesn't apply to opportunity
attacks; the module can't tell those apart, so just ignore the card then.

## Settings

All world settings, under Configure Settings → [Grainserver] Minions: Minion trait, Damage with no known
source, Minion groups, Group attacks, Overkill attacks, Minions can't crit, GM notes.

## Install

Manifest URL (once the repo is public):
`https://github.com/graindotpy/foundry-minions/releases/latest/download/module.json`.
Every merge to `main` publishes a release.

## Develop

- `npm test` runs the rule tests in Node.
- `node tests/live/run-live.mjs [instance=mn1]` runs the live test on a private Foundry instance from
  FoundryKeeper's `fk-live` tool (see that script's header).
