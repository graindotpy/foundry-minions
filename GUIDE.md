---
category: Running combat
audience: GM
---

# Minions

Runs the minion rules from *Flee, Mortals!* for you: minions drop from a single hit, fight as groups that share one turn, gang up with group attacks, and big hits carry over to knock down the minions around them.

## What it's for

*Flee, Mortals!* minions are weak creatures meant to come in crowds. Their rules are simple on paper but fiddly to track for a dozen tokens at once. This module does the bookkeeping, so you can throw a horde at the party and keep the fight moving.

## When to use it

Turn it on in any world where you use *Flee, Mortals!* minions. It works on its own: a creature counts as a minion if its type says "Minion" (creatures imported from the book with Plutonium already do) or if it has a feature called **Minion**. Everything else in the world is unaffected.

## How it plays at the table

### Minions drop from one hit

Apply damage the way you normally do (the damage buttons on a chat card, the right-click damage options, or typing into the token's HP bar). For a minion:

- **any hit from an attack** drops it to 0 HP;
- **a failed saving throw** against a damaging effect drops it to 0 HP;
- **anything else** (a successful save for half damage, *magic missile*, *spike growth*...) only kills it if the damage is at least its hit point maximum. Otherwise it shrugs it off completely.

You get a short private note in chat each time a minion drops or ignores damage, saying why.

### Minion groups

A horde is easier to run as a few groups than as a dozen separate creatures.

1. Select the minions that belong together (drag a box around them, or shift-click).
2. Right-click one of them and click the **group** button (the people icon, with the number selected) in the token's right-click menu.

The group gets a name from the creature (for example *Hyena*, or *Hyena 2* for a second pack on the same map). From then on:

- **One turn in combat.** Add the group to combat the usual way (it doesn't matter if you add one member or all of them): the combat tracker shows a single entry, such as *Hyena (7 left)*, and you roll one initiative for the whole group.
- **Each group rolls for itself.** Three groups of gargoyles get three separate rolls and act on their own turns. If two groups of the same creature happen to roll the same number, the combat tracker shows them together under one heading. Creatures that aren't in a minion group still follow the game system's **Roll Once per Creature** setting.
- **The turn lasts while any of them are alive.** When the minion shown in the tracker drops, the entry moves to another living member and keeps its initiative. Only when the last minion in the group is dead is the entry removed from the turn order.
- **Group attacks count themselves.** When a minion in a group uses its group attack, every living member with that attack joins automatically; you don't need to select anyone.

In a grouped minion's right-click menu you also get:

- **Select the group**: selects every member, to move them together.
- **Take out of the group / Break up the group**: with some members selected, takes them out (they leave the turn order unless one of them carried the group's entry and nobody else is left). With the whole group selected, breaks it up; the entry stays in the tracker as a normal creature.

Selecting minions from different groups, or a group plus some loose minions, and clicking the group button makes them one new group.

Groups belong to one scene. Copies of a grouped token join the same group.

### Group attacks

Minions can attack together. Any attack named "... (Group Attack)" is a group attack.

1. Use the group attack from one of the minions, from its sheet or token actions.
   - **In a minion group**, every living member with that attack joins, up to five. If more than five are left, the card says how many more can make a second group attack: use the attack again for them (and lower the count to match).
   - **Not in a group**, select the minions that are joining in (2 to 5 of the same kind) before you use it.
2. The chat card shows **Minions joining** with **−** and **+** buttons. Adjust the number if some of them can't reach the target.
3. Roll the attack: it gets **+1 to hit for each minion**. Roll damage: it's **multiplied by the number of minions**.

If the attack's text says the save DC is "10 plus the number of minions", the card also gives you a save button with the right DC. Minions never score critical hits.

Advantage, cover and concealment are up to you, as the book says: only roll with advantage if every minion joining has it.

### Overkill

When a player's weapon attack drops a minion with more damage than its hit point maximum, you get a private **Overkill** card. It shows how many more minions of the same kind can drop: one for the first point over, and one more for every further full hit point maximum. The minions in range are listed, with the nearest ones ticked:

- **melee:** minions within the weapon's reach of the attacker;
- **ranged:** minions in a line from the attacker through the target, up to the weapon's short range.

Check the ticks and click **Drop the ticked minions**. If you typed the damage straight into the minion's HP bar, the module doesn't know who attacked. For a minion in a minion group, the overkill carries to the rest of its group: the card lists the other living members of the same kind, nearest ticked, so you just click the button. For a minion not in a group, it lists the minions of the same kind within 30 feet of the one that dropped, nearest ticked: untick any the attack couldn't reach. Ignore the card if it wasn't a weapon attack. Overkill doesn't apply to opportunity attacks; the module can't tell those apart, so ignore the card when that happens.

## Settings

Under **Configure Settings → [Grainserver] Minions**. Each part can be switched off on its own:

- **Minion trait**: minions drop from attacks and failed saves, and ignore smaller damage from everything else.
- **Damage with no known source**: what to do when you type damage straight into a minion's HP bar. Treat it as an attack (drops it, the default), as another effect (only kills at max HP), or apply it normally.
- **Minion groups**: the group button in the right-click menu, the shared combat turn, and group attacks that count the group's members for you.
- **Group attacks**: the joining minions counter, +1 to hit and multiplied damage.
- **Overkill attacks**: the Overkill card after a big hit.
- **Minions can't crit**: minions' attacks never crit.
- **GM notes**: the short private note each time a minion drops or shrugs off damage.

## Good to know

- To make a creature a minion that the module didn't spot, give it a feature named **Minion**.
- Healing works on minions as usual.
- Works on Foundry 13 and Foundry 14.
