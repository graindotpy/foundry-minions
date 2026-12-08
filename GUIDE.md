---
category: Running combat
audience: GM
---

# Minions

Runs the minion rules from *Flee, Mortals!* for you: minions drop from a single hit, gang up with group attacks, and big hits carry over to knock down the minions around them.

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

### Group attacks

Minions can attack together. Any attack named "... (Group Attack)" is a group attack.

1. Select the minions that are joining in (2 to 5 of the same kind).
2. Use the group attack from one of them, from its sheet or token actions.
3. The chat card shows **Minions joining** with **−** and **+** buttons. It starts at the number you selected; adjust it if needed.
4. Roll the attack: it gets **+1 to hit for each minion**. Roll damage: it's **multiplied by the number of minions**.

If the attack's text says the save DC is "10 plus the number of minions", the card also gives you a save button with the right DC. Minions never score critical hits.

Advantage, cover and concealment are up to you, as the book says: only roll with advantage if every minion joining has it.

### Overkill

When a player's weapon attack drops a minion with more damage than its hit point maximum, you get a private **Overkill** card. It shows how many more minions of the same kind can drop: one for the first point over, and one more for every further full hit point maximum. The minions in range are listed, with the nearest ones ticked:

- **melee:** minions within the weapon's reach of the attacker;
- **ranged:** minions in a line from the attacker through the target, up to the weapon's short range.

Check the ticks and click **Drop the ticked minions**. Overkill doesn't apply to opportunity attacks; the module can't tell those apart, so ignore the card when that happens.

## Settings

Under **Configure Settings → [Grainserver] Minions**. Each part can be switched off on its own:

- **Minion trait**: minions drop from attacks and failed saves, and ignore smaller damage from everything else.
- **Damage with no known source**: what to do when you type damage straight into a minion's HP bar. Treat it as an attack (drops it, the default), as another effect (only kills at max HP), or apply it normally.
- **Group attacks**: the joining minions counter, +1 to hit and multiplied damage.
- **Overkill attacks**: the Overkill card after a big hit.
- **Minions can't crit**: minions' attacks never crit.
- **GM notes**: the short private note each time a minion drops or shrugs off damage.

## Good to know

- To make a creature a minion that the module didn't spot, give it a feature named **Minion**.
- Healing works on minions as usual.
