/**
 * Live test of [Grainserver] Minions on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test). Needs no LegendKeeper access.
 *
 *   node tests/live/run-live.mjs [instance=mn1]
 *
 * Runs on Foundry 13 with dnd5e 5 and on Foundry 14 with dnd5e 6, whichever the instance has. A release covers both,
 * so run it on one instance of each.
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so
 * nothing talks to LegendKeeper), links this checkout in as the grainserver-minions module, holds the instance's
 * test lock, runs the checks in a headless Chrome as GM user claude2, then stops the server again.
 *
 * Env: FK_LIVE_HOME, FOUNDRY_USER (default claude2), HEADED=1, KEEP_UP=1 (leave the server running),
 *      SHOTS (screenshot folder, default <FK_LIVE_HOME>/minions-shots).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "mn1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "minions-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, win ? "junction" : "dir");
}

// 1. Instance: create once, swap FoundryKeeper out for this module.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules/grainserver-minions"));
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
try { writeFileSync(lockFile, `minions live test pid ${process.pid} ${new Date().toISOString()}\n`, { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, `minions live test pid ${process.pid} ${new Date().toISOString()}\n`);
}
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log(`KEEP_UP set: server left running (stop with fk-live stop ${NAME})`); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  let phase = "login";
  page.on("pageerror", e => errors.push(`[${phase}] ${e.stack ?? e}`));
  // Deprecated Foundry or dnd5e calls made by this module (the warning's stack names our files).
  const deprecated = new Set();
  page.on("console", m => {
    const text = m.text();
    if ( /deprecated/i.test(text) && /modules\/grainserver-minions\//.test(text) ) deprecated.add(text);
  });
  page.on("console", m => { if ( (m.type() === "error") && /grainserver-minions|minions/i.test(m.text()) ) errors.push(m.text()); });

  const login = async () => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"], select[name="userId"]', { label: USER });
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  };
  await login();

  const MOD = "grainserver-minions";
  const needsReload = await page.evaluate(async MOD => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if ( conf[MOD] === true && !conf.foundrykeeper ) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, [MOD]: true, foundrykeeper: false });
    return true;
  }, MOD);
  if ( needsReload ) { await page.waitForTimeout(1000); await login(); }
  const versions = await page.evaluate(MOD => ({
    foundry: game.version, dnd5e: game.system.version, active: game.modules.get(MOD)?.active,
    api: !!game.modules.get(MOD)?.api, title: game.modules.get(MOD)?.title,
    verified: game.modules.get(MOD)?.availability === CONST.PACKAGE_AVAILABILITY_CODES.VERIFIED
  }), MOD);
  console.log("versions", versions);
  check("module active with API", versions.active && versions.api);
  check("Foundry lists the module as verified for this version", versions.verified);
  check("title has the [Grainserver] prefix", versions.title === "[Grainserver] Minions", versions.title);

  phase = "fixture";
  // A fighter with weapons and spells, and a dozen minion hyenas (shaped like a Plutonium import).
  await page.evaluate(async () => {
    for ( const s of game.scenes.filter(s => s.name === "Minions Test") ) await s.delete();
    for ( const a of game.actors.filter(a => a.name.startsWith("MN ")) ) await a.delete();
    const rid = () => foundry.utils.randomID();
    const dmg = (formula, type) => ({ parts: [{ custom: { enabled: true, formula }, types: [type] }] });
    const attack = (name, formula, extra = {}) => {
      const id = rid();
      return { name, type: "weapon", system: {
        identifier: name.slugify(), ...(extra.system ?? {}),
        activities: { [id]: { _id: id, type: "attack", attack: { flat: true, bonus: "5", ability: "none",
          type: { value: extra.ranged ? "ranged" : "melee", classification: "weapon" } },
        damage: { includeBase: false, ...dmg(formula, "slashing") } } } } };
    };
    const save = (name, formula) => {
      const id = rid();
      return { name, type: "feat", system: { activities: { [id]: { _id: id, type: "save",
        save: { ability: ["dex"], dc: { calculation: "", formula: "15" } },
        damage: { onSave: "half", ...dmg(formula, "fire") } } } } };
    };
    const zap = (name, formula) => {
      const id = rid();
      return { name, type: "feat", system: { activities: { [id]: { _id: id, type: "damage",
        damage: dmg(formula, "force") } } } };
    };
    const fighter = await Actor.create({ name: "MN Fighter", type: "character", img: "icons/svg/mystery-man.svg" });
    await fighter.createEmbeddedDocuments("Item", [
      attack("Tap", "1"), attack("Smash", "20"),
      attack("Shoot", "20", { ranged: true, system: { type: { value: "simpleR" },
        range: { value: 80, long: 320, units: "ft" } } }),
      save("Burn", "3"), save("Blast", "20"), zap("Zap", "5"), zap("Big Zap", "8")
    ]);
    const biteId = rid();
    await Actor.create({
      name: "MN Hyena", type: "npc", img: "icons/svg/mystery-man.svg",
      system: { details: { type: { value: "fiend", subtype: "Minion" } },
        attributes: { hp: { value: 8, max: 8 } }, abilities: { dex: { value: 10 } } },
      prototypeToken: { actorLink: false },
      items: [
        { name: "Bite (Group Attack)", type: "weapon", system: {
          identifier: "bite-group-attack",
          description: { value: "<p>Hit: 1 piercing damage. If two or more hyenas joined the attack, the target "
            + "must succeed on a Strength saving throw or be knocked prone. The DC for this saving throw equals 10 "
            + "plus the number of hyenas who joined the attack.</p>" },
          activities: { [biteId]: { _id: biteId, type: "attack",
            attack: { flat: true, bonus: "4", ability: "none", type: { value: "melee", classification: "weapon" } },
            damage: { includeBase: false, parts: [{ custom: { enabled: true, formula: "1" }, types: ["piercing"] }] } } }
        } },
        { name: "Minion", type: "feat", system: { identifier: "minion",
          description: { value: "<p>Minion trait.</p>" } } }
      ]
    });
    const scene = await Scene.create({ name: "Minions Test", width: 3000, height: 2000, grid: { size: 100 } });
    const drawn = new Promise(r => Hooks.on("canvasReady", c => { if ( c.scene?.id === scene.id ) r(); }));
    await scene.activate();
    if ( canvas.scene?.id !== scene.id ) await scene.view();
    await Promise.race([drawn, new Promise(r => setTimeout(r, 15000))]);
    const hy = game.actors.getName("MN Hyena");
    const t = (actor, x, y, name) => ({ ...actor.prototypeToken.toObject(), actorId: actor.id, x, y, name,
      actorLink: actor.type === "character" });
    await scene.createEmbeddedDocuments("Token", [
      t(fighter, 500, 500, "Fighter"),
      t(hy, 2500, 100, "H1"),
      t(hy, 600, 500, "H2"), t(hy, 500, 600, "H3"), t(hy, 400, 400, "H4"), t(hy, 1500, 1500, "H5"),
      t(hy, 2500, 300, "H6"), t(hy, 2500, 500, "H7"),
      t(hy, 2000, 1500, "H8"), t(hy, 2100, 1500, "H9"), t(hy, 2200, 1500, "H10"),
      t(hy, 2700, 100, "H11"), t(hy, 2700, 300, "H12"),
      // Ranged overkill: Fighter shoots R1 at 1000,500; R2 is behind it on the line, R3 off the line, and H7 on the
      // line but beyond the bow's short range.
      t(hy, 1000, 500, "R1"), t(hy, 1300, 500, "R2"), t(hy, 1000, 900, "R3"),
      // Minion group: seven hyenas.
      ...[1, 2, 3, 4, 5, 6, 7].map(i => t(hy, 100 * i, 1800, `G${i}`)),
      // Overkill from damage typed in by hand: O1 takes 9, O2 is 5 ft away, O3 10 ft.
      t(hy, 100, 1000, "O1"), t(hy, 200, 1000, "O2"), t(hy, 300, 1000, "O3"),
      // Hand-typed overkill in a group: P1 takes 17 (2 more), P2 is 10 ft away, P3 far beyond 30 ft.
      t(hy, 2800, 1000, "P1"), t(hy, 2800, 1200, "P2"), t(hy, 1500, 100, "P3")
    ]);
  });
  await page.waitForFunction(() => canvas.ready && canvas.scene?.name === "Minions Test"
    && canvas.tokens.placeables.length === 29, null, { timeout: 30000 });
  await page.waitForTimeout(500);

  // Helpers in the page.
  await page.evaluate(() => {
    const tok = n => canvas.tokens.placeables.find(t => t.name === n);
    const fighter = () => game.actors.getName("MN Fighter");
    const act = name => fighter().items.getName(name).system.activities.contents[0];
    const v6 = !foundry.utils.isNewerVersion("6.0.0", game.system.version);
    window.mn = {
      v6,
      /** Message data that makes a roll come from this usage card, as the card's own buttons do. */
      from: id => v6 ? { system: { origin: id } } : { flags: { dnd5e: { originatingMessage: id } } },
      rollType: m => v6 ? m.type : m.getFlag("dnd5e", "roll.type"),
      /** Select a token and apply a damage message to it with the message's own damage tray. */
      tray: async (n, msg) => {
        ui.sidebar.expand?.(); ui.sidebar.changeTab?.("chat", "primary");
        await ui.chat.scrollBottom?.();
        canvas.tokens.releaseAll();
        mn.tok(n).control();
        const tray = document.querySelector(`#chat .chat-message[data-message-id="${msg.id}"] damage-application`);
        if ( !tray ) return "no tray";
        tray.open = true;
        await new Promise(r => setTimeout(r, 500));
        (tray.querySelector("recorded-targets") ?? tray).targetingMode = "selected";
        await new Promise(r => setTimeout(r, 200));
        tray.querySelector("[data-action=applyDamage]").click();
        await new Promise(r => setTimeout(r, 1000));
        return "applied";
      },
      tok, hp: n => tok(n).actor.system.attributes.hp.value,
      reset: async names => { for ( const n of names ) await tok(n).actor.update({ "system.attributes.hp.value": 8 }); },
      /** Use an activity, roll its damage from the usage card, and return the damage message. */
      damageFrom: async name => {
        const a = act(name);
        const use = await a.use({}, { configure: false }, {});
        const usageId = use.message.id;
        await a.rollDamage({}, { configure: false }, { data: mn.from(usageId) });
        const dmg = dnd5e.registry.messages.get(usageId, "damage").at(-1);
        return { usageId, dmg };
      },
      damagesOf: msg => msg.rolls.map(r => ({ value: r.total, type: r.options.type, properties: new Set(r.options.properties ?? []) })),
      apply: async (n, msg, multiplier = 1) => tok(n).actor.applyDamage(mn.damagesOf(msg),
        { multiplier, isDelta: true, originatingMessage: msg }),
      save: async (n, usageId, dc) => {
        const t = tok(n);
        return t.actor.rollSavingThrow({ ability: "dex", target: dc }, { configure: false },
          { data: { ...mn.from(usageId), speaker: ChatMessage.getSpeaker({ token: t.document }) } });
      }
    };
  });

  phase = "detect";
  const det = await page.evaluate(MOD => {
    const api = game.modules.get(MOD).api;
    return { hyena: api.isMinion(mn.tok("H1").actor), fighter: api.isMinion(mn.tok("Fighter").actor) };
  }, MOD);
  check("detects the hyena as a minion, not the fighter", det.hyena && !det.fighter, JSON.stringify(det));

  phase = "attack";
  const a1 = await page.evaluate(async () => {
    const { dmg } = await mn.damageFrom("Tap");
    await mn.apply("H1", dmg);
    return { total: dmg.rolls[0].total, hp: mn.hp("H1") };
  });
  check("1 damage from an attack drops a minion to 0", a1.total === 1 && a1.hp === 0, JSON.stringify(a1));

  const tr = await page.evaluate(async () => {
    await mn.reset(["H1"]);
    const tap = await mn.damageFrom("Tap");
    const r = { tap: await mn.tray("H1", tap.dmg), attack: mn.hp("H1") };
    await mn.reset(["H1"]);
    const zap = await mn.damageFrom("Zap");
    r.zap = await mn.tray("H1", zap.dmg);
    r.other = mn.hp("H1");
    canvas.tokens.releaseAll();
    return r;
  });
  check("the damage tray's Apply button: 1 from an attack drops, 5 from another effect does nothing",
    tr.attack === 0 && tr.other === 8, JSON.stringify(tr));

  phase = "overkill";
  const nOk = await page.evaluate(() => game.messages.size);
  const ok = await page.evaluate(async () => {
    // H4 resists slashing: overkill must still drop it (it takes half of the overkill, not half of 1).
    await mn.tok("H4").actor.update({ "system.traits.dr.value": ["slashing"] });
    const { dmg } = await mn.damageFrom("Smash");
    await mn.apply("H2", dmg);
    return { hp: mn.hp("H2") };
  });
  check("20 damage attack drops H2", ok.hp === 0, JSON.stringify(ok));
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => m.getFlag("grainserver-minions", "overkill")), nOk, { timeout: 10000 });
  const card = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => m.getFlag("grainserver-minions", "overkill"));
    const el = document.querySelector(`#chat .chat-message[data-message-id="${m.id}"]`);
    const boxes = [...(el?.querySelectorAll("input[name=target]") ?? [])].map(b => ({
      name: fromUuidSync(b.value)?.name, checked: b.checked }));
    return { id: m.id, extra: m.getFlag("grainserver-minions", "overkill").extra, boxes, whisper: m.whisper.length };
  }, nOk);
  check("overkill card: 12 over a max of 8 = 2 more", card.extra === 2, JSON.stringify(card));
  const names = card.boxes.map(b => b.name).sort();
  check("overkill candidates are the minions in reach (H3, H4), not H5", JSON.stringify(names) === '["H3","H4"]', JSON.stringify(card.boxes));
  check("overkill card is whispered to the GM", card.whisper > 0);
  await page.evaluate(async () => { ui.sidebar.expand?.(); ui.chat.activate?.(); await ui.chat.scrollBottom?.(); });
  await page.waitForTimeout(600);
  const okSel = `#chat .chat-message[data-message-id="${card.id}"]`;
  await page.locator(okSel).screenshot({ path: join(SHOTS, "1-overkill-card.png") }).catch(e => console.log("shot:", e.message));
  await page.locator(`${okSel} [data-action=minions-overkill]`).click();
  await page.waitForFunction(id => game.messages.get(id).getFlag("grainserver-minions", "overkill.done"), card.id, { timeout: 10000 });
  const after = await page.evaluate(() => ({ H3: mn.hp("H3"), H4: mn.hp("H4"), H5: mn.hp("H5") }));
  check("overkill button drops H3 and H4 (resists slashing), H5 untouched", after.H3 === 0 && after.H4 === 0 && after.H5 === 8, JSON.stringify(after));

  phase = "ranged overkill";
  const nR = await page.evaluate(() => game.messages.size);
  await page.evaluate(async () => { const { dmg } = await mn.damageFrom("Shoot"); await mn.apply("R1", dmg); });
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => m.getFlag("grainserver-minions", "overkill")), nR, { timeout: 10000 });
  const rc = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => m.getFlag("grainserver-minions", "overkill"));
    const el = document.querySelector(`#chat .chat-message[data-message-id="${m.id}"]`);
    return [...(el?.querySelectorAll("input[name=target]") ?? [])].map(b => fromUuidSync(b.value)?.name);
  }, nR);
  check("ranged overkill: only the minion on the line and in short range (R2)", JSON.stringify(rc) === '["R2"]', JSON.stringify(rc));

  phase = "saves";
  const sv = await page.evaluate(async () => {
    const burn = await mn.damageFrom("Burn");       // 3 fire, DC 15
    await mn.save("H6", burn.usageId, 30);          // fails
    await mn.save("H7", burn.usageId, 1);           // succeeds
    await mn.apply("H6", burn.dmg);                 // full
    await mn.apply("H7", burn.dmg, 0.5);            // half: 1, under max -> nothing
    const r = { failed: mn.hp("H6"), passedSmall: mn.hp("H7") };
    const blast = await mn.damageFrom("Blast");     // 20 fire
    await mn.save("H7", blast.usageId, 1);
    await mn.apply("H7", blast.dmg, 0.5);           // 10 >= 8 -> dies
    r.passedBig = mn.hp("H7");
    // A successful save found on the card wins over a full multiplier.
    await mn.reset(["H7"]);
    const burn2 = await mn.damageFrom("Burn");
    await mn.save("H7", burn2.usageId, 1);
    await mn.apply("H7", burn2.dmg, 1);             // 3 from "another effect" -> nothing
    r.passedFull = mn.hp("H7");
    return r;
  });
  check("failed save: 3 damage drops to 0", sv.failed === 0, JSON.stringify(sv));
  check("passed save, half of 3: no damage", sv.passedSmall === 8, JSON.stringify(sv));
  check("passed save, half of 20 (10 >= max 8): dies", sv.passedBig === 0, JSON.stringify(sv));
  check("linked successful save is used even at full multiplier", sv.passedFull === 8, JSON.stringify(sv));

  phase = "other";
  const ot = await page.evaluate(async () => {
    const z = await mn.damageFrom("Zap"); await mn.apply("H11", z.dmg);
    const r = { small: mn.hp("H11") };
    const b = await mn.damageFrom("Big Zap"); await mn.apply("H11", b.dmg);
    r.big = mn.hp("H11");
    await mn.tok("H12").actor.applyDamage(2);       // token HUD style, no source
    r.unknown = mn.hp("H12");
    await mn.reset(["H12"]);
    await mn.tok("H12").actor.update({ "system.attributes.hp.value": 4 });
    await mn.tok("H12").actor.applyDamage(-2);      // healing passes through
    r.healed = mn.hp("H12");
    return r;
  });
  check("5 force (no attack/save) under max 8: no damage", ot.small === 8, JSON.stringify(ot));
  check("8 force (= max): dies", ot.big === 0, JSON.stringify(ot));
  check("damage with no source counts as an attack (default)", ot.unknown === 0, JSON.stringify(ot));
  check("healing still works", ot.healed === 6, JSON.stringify(ot));

  phase = "manual overkill";
  const nM = await page.evaluate(() => game.messages.size);
  await page.evaluate(async () => { await mn.tok("O1").actor.applyDamage(9); });
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => m.getFlag("grainserver-minions", "overkill")), nM, { timeout: 10000 }).catch(() => {});
  const mk = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => m.getFlag("grainserver-minions", "overkill"));
    if ( !m ) return { hp: mn.hp("O1"), card: false };
    const el = document.querySelector(`#chat .chat-message[data-message-id="${m.id}"]`);
    return { hp: mn.hp("O1"), card: true, id: m.id, extra: m.getFlag("grainserver-minions", "overkill").extra,
      boxes: [...(el?.querySelectorAll("input[name=target]") ?? [])].map(b => ({ name: fromUuidSync(b.value)?.name, checked: b.checked })) };
  }, nM);
  check("9 typed into an 8 HP minion: overkill card for 1 more", mk.hp === 0 && mk.card && mk.extra === 1, JSON.stringify(mk));
  check("hand-typed overkill lists the nearby minions, nearest ticked",
    JSON.stringify(mk.boxes) === '[{"name":"O2","checked":true},{"name":"O3","checked":false}]', JSON.stringify(mk.boxes));
  if ( mk.id ) {
    await page.locator(`#chat .chat-message[data-message-id="${mk.id}"]`).screenshot({ path: join(SHOTS, "7-manual-overkill.png") }).catch(() => {});
    await page.locator(`#chat .chat-message[data-message-id="${mk.id}"] [data-action=minions-overkill]`).evaluate(b => b.click());
    await page.waitForFunction(id => game.messages.get(id).getFlag("grainserver-minions", "overkill.done"), mk.id, { timeout: 10000 }).catch(() => {});
  }
  const mo = await page.evaluate(() => ({ O2: mn.hp("O2"), O3: mn.hp("O3") }));
  check("dropping the ticked minion: O2 down, O3 untouched", mo.O2 === 0 && mo.O3 === 8, JSON.stringify(mo));

  // In a minion group, hand-typed overkill carries to the rest of the group, however far away.
  const nP = await page.evaluate(async () => {
    await game.modules.get("grainserver-minions").api.createGroup(["P1", "P2", "P3"].map(n => mn.tok(n).document));
    return game.messages.size;
  });
  await page.evaluate(async () => { await mn.tok("P1").actor.applyDamage(17); });
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => m.getFlag("grainserver-minions", "overkill")), nP, { timeout: 10000 }).catch(() => {});
  const pk = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => m.getFlag("grainserver-minions", "overkill"));
    if ( !m ) return { card: false };
    const el = document.querySelector(`#chat .chat-message[data-message-id="${m.id}"]`);
    return { card: true, id: m.id, extra: m.getFlag("grainserver-minions", "overkill").extra,
      boxes: [...(el?.querySelectorAll("input[name=target]") ?? [])].map(b => ({ name: fromUuidSync(b.value)?.name, checked: b.checked })) };
  }, nP);
  check("grouped minion: hand-typed overkill offers the rest of the group, both ticked",
    pk.extra === 2 && JSON.stringify(pk.boxes) === '[{"name":"P2","checked":true},{"name":"P3","checked":true}]', JSON.stringify(pk));
  if ( pk.id ) await page.locator(`#chat .chat-message[data-message-id="${pk.id}"]`).screenshot({ path: join(SHOTS, "8-group-overkill.png") }).catch(() => {});

  phase = "group";
  // Select H8..H10 and use H8's bite from its sheet's activity.
  const g = await page.evaluate(async () => {
    canvas.tokens.releaseAll();
    for ( const n of ["H8", "H9", "H10"] ) mn.tok(n).control({ releaseOthers: false });
    const a = mn.tok("H8").actor.items.getName("Bite (Group Attack)").system.activities.contents[0];
    const use = await a.use({}, { configure: false }, {});
    return { id: use.message.id, count: use.message.getFlag("grainserver-minions", "group")?.count };
  });
  check("group attack card starts with the 3 selected minions", g.count === 3, JSON.stringify(g));
  const gSel = `#chat .chat-message[data-message-id="${g.id}"]`;
  await page.evaluate(async () => { await ui.chat.scrollBottom?.(); });
  await page.waitForSelector(`${gSel} .minions-group`, { timeout: 10000 });
  const ui1 = await page.evaluate(sel => ({
    count: document.querySelector(`${sel} .minions-group .count`)?.textContent,
    effect: document.querySelector(`${sel} .minions-group .effect`)?.textContent,
    save: document.querySelector(`${sel} .minions-group .row.save`)?.textContent.replace(/\s+/g, " ").trim()
  }), gSel);
  check("card shows +3 to hit, x3 damage", ui1.count === "3" && /\+3/.test(ui1.effect) && /3/.test(ui1.effect), JSON.stringify(ui1));
  check("card shows the group save at DC 13", /DC 13/.test(ui1.save ?? ""), JSON.stringify(ui1));
  await page.locator(gSel).screenshot({ path: join(SHOTS, "2-group-card.png") }).catch(() => {});

  // The helpers' activity.use() calls leave dnd5e roll dialogs open; close them so the next one is ours.
  const closeRollDialogs = () => page.evaluate(() => Promise.all([...foundry.applications.instances.values()]
    .filter(a => a.element?.classList.contains("roll-configuration")).map(a => a.close())));
  // Plain DOM clicks: the dialog's fieldset can sit over its own buttons and block Playwright's click.
  const domClick = sel => page.locator(sel).last().evaluate(b => b.click());

  // Click the card's Attack button, then Normal in dnd5e's dialog.
  await closeRollDialogs();
  const nA = await page.evaluate(() => game.messages.size);
  await domClick(`${gSel} [data-action=rollAttack]`);
  await page.waitForSelector(".roll-configuration", { state: "visible", timeout: 10000 });
  await domClick(".roll-configuration button[data-action=normal]");
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => mn.rollType(m) === "attack"), nA, { timeout: 10000 });
  const atk = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => mn.rollType(m) === "attack");
    const r = m.rolls[0];
    return { formula: r.formula, crit: r.options.criticalSuccess, total: r.total, d20: r.d20.total };
  }, nA);
  check("group attack roll adds +3 (4 + 3)", /\+ 4/.test(atk.formula) && /\+ 3/.test(atk.formula) && atk.total === atk.d20 + 7, JSON.stringify(atk));
  check("minions can't crit (threshold 21)", atk.crit === 21, JSON.stringify(atk));

  await closeRollDialogs();
  const nD = await page.evaluate(() => game.messages.size);
  await domClick(`${gSel} [data-action=rollDamage]`);
  await page.waitForSelector(".roll-configuration", { state: "visible", timeout: 10000 });
  await domClick(".roll-configuration button[data-action=normal]");
  await page.waitForFunction(n => game.messages.contents.slice(n).some(m => mn.rollType(m) === "damage"), nD, { timeout: 10000 });
  const dm = await page.evaluate(n => {
    const m = game.messages.contents.slice(n).find(m => mn.rollType(m) === "damage");
    return { total: m.rolls.reduce((s, r) => s + r.total, 0), formula: m.rolls[0].formula, flavor: m.flavor };
  }, nD);
  check("group damage is 1 x 3 = 3", dm.total === 3, JSON.stringify(dm));

  if ( await page.evaluate(() => mn.v6) ) {
    // dnd5e 6 damage bonus rules (e.g. from an effect on the minion) are multiplied too, once.
    await page.evaluate(async () => { await mn.tok("H8").actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "MN Damage Bonus", system: { changes: [{ key: "damage", type: "dnd5e.bonus", value: "2" }] } }]); });
    await closeRollDialogs();
    const nB = await page.evaluate(() => game.messages.size);
    await domClick(`${gSel} [data-action=rollDamage]`);
    await page.waitForSelector(".roll-configuration", { state: "visible", timeout: 10000 });
    // A change in the dialog makes dnd5e build the roll again.
    await page.locator(".roll-configuration [name$=situational]").first().evaluate(i => {
      i.value = "0"; i.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForTimeout(300);
    await domClick(".roll-configuration button[data-action=normal]");
    await page.waitForFunction(n => game.messages.contents.slice(n).some(m => mn.rollType(m) === "damage"), nB, { timeout: 10000 });
    const rb = await page.evaluate(async ([n, id]) => {
      const sum = rolls => rolls.reduce((s, r) => s + r.total, 0);
      const m = game.messages.contents.slice(n).find(m => mn.rollType(m) === "damage");
      const a = mn.tok("H8").actor.items.getName("Bite (Group Attack)").system.activities.contents[0];
      const quick = await a.rollDamage({}, { configure: false }, { data: mn.from(id) });
      const r = { dialog: sum(m.rolls), quick: sum(quick), formula: m.rolls[0].formula };
      for ( const e of mn.tok("H8").actor.effects.filter(e => e.name === "MN Damage Bonus") ) await e.delete();
      return r;
    }, [nB, g.id]);
    check("a +2 damage bonus effect is multiplied once: (1 + 2) x 3 = 9", rb.dialog === 9 && rb.quick === 9, JSON.stringify(rb));
  }

  await domClick(`${gSel} .minions-group button[data-step="-1"]`);
  await page.waitForFunction(id => game.messages.get(id).getFlag("grainserver-minions", "group.count") === 2, g.id, { timeout: 5000 });
  await page.waitForTimeout(400);
  const ui2 = await page.evaluate(sel => document.querySelector(`${sel} .minions-group .row.save`)?.textContent ?? "", gSel);
  check("minus button lowers the group to 2 (save DC 12)", /DC 12/.test(ui2), ui2);

  // A lone minion gets no bonus.
  const solo = await page.evaluate(async () => {
    canvas.tokens.releaseAll();
    const a = mn.tok("H8").actor.items.getName("Bite (Group Attack)").system.activities.contents[0];
    const use = await a.use({}, { configure: false }, {});
    const id = use.message.id;
    const rolls = await a.rollAttack({}, { configure: false }, { data: mn.from(id) });
    return { count: use.message.getFlag("grainserver-minions", "group")?.count, formula: rolls?.[0]?.formula };
  });
  check("a lone minion: group of 1, no bonus", solo.count === 1 && !/\+ 1\b/.test(solo.formula ?? ""), JSON.stringify(solo));

  phase = "minion groups";
  // Select G1..G7, right-click G1 and use the HUD's "make a group" button.
  await closeRollDialogs();
  await page.evaluate(async () => {
    canvas.tokens.releaseAll();
    for ( let i = 1; i <= 7; i++ ) mn.tok(`G${i}`).control({ releaseOthers: false });
    await canvas.hud.token.bind(mn.tok("G1"));
  });
  await page.waitForSelector("#token-hud .minions-group-hud.create", { timeout: 10000 });
  const hudTip = await page.evaluate(() => document.querySelector("#token-hud .minions-group-hud.create")?.dataset.tooltip);
  check("token HUD offers to group the 7 selected minions", /7/.test(hudTip ?? ""), hudTip);
  await page.locator("#token-hud").screenshot({ path: join(SHOTS, "4-group-hud.png") }).catch(() => {});
  await domClick("#token-hud .minions-group-hud.create");
  await page.waitForFunction(() => [1, 2, 3, 4, 5, 6, 7].every(i => mn.tok(`G${i}`).document.getFlag("grainserver-minions", "group")?.id), null, { timeout: 10000 });
  const grp = await page.evaluate(() => {
    const ids = new Set([1, 2, 3, 4, 5, 6, 7].map(i => mn.tok(`G${i}`).document.getFlag("grainserver-minions", "group").id));
    return { ids: ids.size, name: mn.tok("G1").document.getFlag("grainserver-minions", "group").name };
  });
  check("all 7 share one group", grp.ids === 1, JSON.stringify(grp));
  check("the group is named after the creature, not the tokens", /^MN Hyena\b/.test(grp.name), grp.name);

  // Add the fighter and every group member to a combat: the group gets one entry.
  await page.evaluate(async () => {
    for ( const c of game.combats.filter(c => c.scene?.id === canvas.scene.id) ) await c.delete();
    const combat = await Combat.create({ scene: canvas.scene.id, active: true });
    const docs = ["Fighter", "G1", "G2", "G3", "G4", "G5", "G6", "G7"].map(n => mn.tok(n).document);
    await combat.createEmbeddedDocuments("Combatant", docs.map(d => ({ tokenId: d.id, sceneId: d.parent.id, actorId: d.actorId })));
  });
  await page.waitForFunction(() => game.combat?.combatants.size === 2
    && game.combat.combatants.some(c => /7 left/.test(c.name)), null, { timeout: 10000 }).catch(() => {});
  const cb1 = await page.evaluate(() => game.combat.combatants.map(c => c.name));
  check("group has one entry in the tracker, named with 7 left", cb1.length === 2 && cb1.some(n => /\(7 left\)/.test(n)), JSON.stringify(cb1));
  // Adding another member later is refused.
  const dup = await page.evaluate(async () => {
    const d = mn.tok("G3").document;
    await game.combat.createEmbeddedDocuments("Combatant", [{ tokenId: d.id, sceneId: d.parent.id, actorId: d.actorId }]);
    return game.combat.combatants.size;
  });
  check("a second member can't be added again", dup === 2, String(dup));

  // A group attack from a member: five of seven join automatically, no selection needed.
  const ga = await page.evaluate(async () => {
    canvas.tokens.releaseAll();
    const a = mn.tok("G2").actor.items.getName("Bite (Group Attack)").system.activities.contents[0];
    const use = await a.use({}, { configure: false }, {});
    return { id: use.message.id, group: use.message.getFlag("grainserver-minions", "group") };
  });
  check("group attack counts the living group: 5 join, 2 left over", ga.group?.count === 5 && ga.group?.remaining === 2, JSON.stringify(ga.group));
  await page.waitForSelector(`#chat .chat-message[data-message-id="${ga.id}"] .minions-group .from-group`, { timeout: 10000 }).catch(() => {});
  const gaText = await page.evaluate(id => document.querySelector(`#chat .chat-message[data-message-id="${id}"] .minions-group`)?.textContent.replace(/\s+/g, " ").trim(), ga.id);
  check("card says the other 2 can attack again", /2 more/.test(gaText ?? ""), gaText);
  await page.locator(`#chat .chat-message[data-message-id="${ga.id}"]`).screenshot({ path: join(SHOTS, "5-group-attack-card.png") }).catch(() => {});

  // Initiative, then kill the minion the entry shows: the entry moves on with its initiative.
  await closeRollDialogs();
  const before = await page.evaluate(async () => {
    const c = game.combat.combatants.find(c => c.token?.getFlag("grainserver-minions", "group"));
    await c.update({ initiative: 14 });
    const tok = c.token;
    await tok.actor.applyDamage(1);
    return { id: c.id, token: tok.name };
  });
  await page.waitForFunction(b => { const c = game.combat.combatants.get(b.id); return c && c.token?.name !== b.token && /6 left/.test(c.name); }, before, { timeout: 10000 }).catch(() => {});
  const moved = await page.evaluate(b => { const c = game.combat.combatants.get(b.id);
    return c && { token: c.token?.name, hp: c.actor?.system.attributes.hp.value, init: c.initiative, defeated: c.isDefeated, name: c.name }; }, before);
  check("entry moves to a living member, keeps initiative 14", moved && moved.token !== before.token && moved.hp > 0 && moved.init === 14 && !moved.defeated && /6 left/.test(moved.name), JSON.stringify({ before, moved }));
  await page.evaluate(() => { ui.sidebar.changeTab?.("combat", "primary"); });
  await page.waitForTimeout(500);
  await page.locator("#combat").screenshot({ path: join(SHOTS, "6-tracker.png") }).catch(() => {});

  // Delete the token the entry shows: it moves on.
  const del = await page.evaluate(async b => {
    const c = game.combat.combatants.get(b.id);
    const name = c.token.name;
    await c.token.delete();
    return { id: b.id, token: name };
  }, before);
  await page.waitForFunction(d => { const c = game.combat.combatants.get(d.id); return c?.token && /5 left/.test(c.name); }, del, { timeout: 10000 }).catch(() => {});
  const afterDel = await page.evaluate(d => { const c = game.combat.combatants.get(d.id); return c && { token: c.token?.name, init: c.initiative, name: c.name }; }, del);
  check("deleting the entry's token moves it to another member", !!afterDel?.token && afterDel.init === 14 && /5 left/.test(afterDel.name), JSON.stringify({ del, afterDel }));

  // Regroup the entry's token with a loose hyena (H8): the old group keeps its entry.
  const rg = await page.evaluate(async d => {
    const c = game.combat.combatants.get(d.id);
    const name = c.token.name;
    await game.modules.get("grainserver-minions").api.createGroup([c.token, mn.tok("H8").document]);
    return { id: d.id, token: name };
  }, del);
  await page.waitForFunction(r => { const c = game.combat.combatants.get(r.id); return c?.token && c.token.name !== r.token && /4 left/.test(c.name); }, rg, { timeout: 10000 }).catch(() => {});
  const afterRg = await page.evaluate(r => { const c = game.combat.combatants.get(r.id); return c && { token: c.token?.name, init: c.initiative, name: c.name }; }, rg);
  check("regrouping the entry's token leaves the old group its entry", !!afterRg && afterRg.token !== rg.token && afterRg.init === 14 && /4 left/.test(afterRg.name), JSON.stringify({ rg, afterRg }));

  // Delete the entry's token and the next member in line together: it moves past both.
  const two = await page.evaluate(async r => {
    const c = game.combat.combatants.get(r.id);
    const gid = c.token.getFlag("grainserver-minions", "group").id;
    const next = canvas.scene.tokens.find(t => t.getFlag("grainserver-minions", "group")?.id === gid
      && t.id !== c.tokenId && t.actor.system.attributes.hp.value > 0);
    const names = [c.token.name, next.name];
    await canvas.scene.deleteEmbeddedDocuments("Token", [c.tokenId, next.id]);
    return names;
  }, rg);
  await page.waitForFunction(r => { const c = game.combat.combatants.get(r.id); return c?.token && /2 left/.test(c.name); }, rg, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(500);
  const afterTwo = await page.evaluate(r => { const c = game.combat.combatants.get(r.id); return c && { token: c.token?.name, init: c.initiative, name: c.name }; }, rg);
  check("deleting two members at once leaves the entry with a living one", !!afterTwo?.token && !two.includes(afterTwo.token)
    && afterTwo.init === 14 && /2 left/.test(afterTwo.name), JSON.stringify({ two, afterTwo }));

  // Kill the rest: the entry is removed, the fighter stays.
  const stillGrouped = await page.evaluate(async r => {
    const gid = game.combat.combatants.get(r.id).token.getFlag("grainserver-minions", "group")?.id;
    const live = canvas.tokens.placeables.filter(t => /^G\d$/.test(t.name) && t.document.getFlag("grainserver-minions", "group")?.id === gid);
    const names = live.map(t => t.name);
    for ( const t of live ) if ( t.actor.system.attributes.hp.value > 0 ) await t.actor.applyDamage(1);
    return names;
  }, rg);
  await page.waitForFunction(() => game.combat.combatants.size === 1, null, { timeout: 10000 }).catch(() => {});
  const end = await page.evaluate(() => game.combat.combatants.map(c => c.name));
  check("entry is removed when every member is dead", JSON.stringify(end) === '["Fighter"]', JSON.stringify(end));

  // Remove from group through the HUD.
  const [ra, rb, rc3] = stillGrouped;
  await page.evaluate(async ([a, b]) => {
    await mn.reset([a, b]);
    canvas.tokens.releaseAll();
    mn.tok(a).control({ releaseOthers: false }); mn.tok(b).control({ releaseOthers: false });
    await canvas.hud.token.bind(mn.tok(a));
  }, [ra, rb]);
  await page.waitForSelector("#token-hud .minions-group-hud.remove", { timeout: 10000 });
  await domClick("#token-hud .minions-group-hud.remove");
  await page.waitForFunction(a => !mn.tok(a).document.getFlag("grainserver-minions", "group"), ra, { timeout: 10000 }).catch(() => {});
  const rem = await page.evaluate(names => names.map(n => !!mn.tok(n).document.getFlag("grainserver-minions", "group")), [ra, rb, rc3]);
  check("HUD takes the selected minions out of their group", JSON.stringify(rem) === "[false,false,true]", JSON.stringify(rem));
  // Delete a whole living group at once: its entry goes too.
  const whole = await page.evaluate(async () => {
    const docs = ["H9", "H10"].map(n => mn.tok(n).document);
    await game.modules.get("grainserver-minions").api.createGroup(docs);
    await game.combat.createEmbeddedDocuments("Combatant", [{ tokenId: docs[0].id, sceneId: docs[0].parent.id, actorId: docs[0].actorId }]);
    await new Promise(r => setTimeout(r, 500));
    const before = game.combat.combatants.size;
    await canvas.scene.deleteEmbeddedDocuments("Token", docs.map(d => d.id));
    await new Promise(r => setTimeout(r, 1000));
    return { before, after: game.combat.combatants.map(c => c.name) };
  });
  check("deleting a whole group removes its entry", whole.before === 2 && JSON.stringify(whole.after) === '["Fighter"]', JSON.stringify(whole));
  await page.evaluate(async () => { canvas.hud.token.close?.(); for ( const c of game.combats.filter(c => c.scene?.id === canvas.scene.id) ) await c.delete(); });

  // Three groups of the same creature and two loose ones, with dnd5e 6's "Roll Once per Creature" on (its default).
  phase = "group initiative";
  await page.evaluate(() => { ui.sidebar.changeTab?.("combat", "primary"); });
  const gi = await page.evaluate(async () => {
    const scene = canvas.scene;
    const hyena = game.actors.getName("MN Hyena");
    const src = { ...hyena.prototypeToken.toObject(), actorId: hyena.id, actorLink: false };
    const names = ["I1", "I2", "I3", "I4", "I5", "I6", "L1", "L2"];
    const docs = await scene.createEmbeddedDocuments("Token",
      names.map((name, i) => ({ ...foundry.utils.deepClone(src), name, x: 100 * i, y: 0 })));
    const api = game.modules.get("grainserver-minions").api;
    for ( const i of [0, 2, 4] ) await api.createGroup(docs.slice(i, i + 2));
    const combat = await Combat.create({ scene: scene.id, active: true });
    await combat.createEmbeddedDocuments("Combatant",
      docs.map(d => ({ tokenId: d.id, sceneId: scene.id, actorId: d.actorId })));
    for ( let i = 0; (i < 50) && (combat.combatants.size !== 5); i++ ) await new Promise(r => setTimeout(r, 100));
    const read = () => {
      const all = combat.combatants.contents;
      return {
        groups: all.filter(c => api.groupOf(c.token)).map(c => c.initiative),
        loose: all.filter(c => !api.groupOf(c.token)).map(c => c.initiative),
        rows: [...combat.createGroups().values()].map(g => g.combatants.length)
      };
    };
    const random = CONFIG.Dice.randomUniform;
    const out = { size: combat.combatants.size };
    try {
      let n = 0;
      CONFIG.Dice.randomUniform = () => [0.07, 0.27, 0.47, 0.67, 0.87][n++ % 5];
      await combat.rollAll();
      out.different = read();
      // One group rolled again on its own, before the combat starts.
      const one = combat.combatants.find(c => api.groupOf(c.token));
      const old = one.initiative;
      CONFIG.Dice.randomUniform = () => 0.97;
      await combat.rollInitiative([one.id]);
      out.again = { old, now: one.initiative };
      await combat.resetAll();
      await combat.rollAll();
      out.same = read();
    } finally { CONFIG.Dice.randomUniform = random; }
    return out;
  });
  check("three groups of one creature are three entries", gi.size === 5 && gi.different?.groups.length === 3, JSON.stringify(gi));
  check("each group rolls its own initiative", new Set(gi.different.groups).size === 3
    && gi.different.groups.every(Number.isFinite), JSON.stringify(gi.different));
  if ( await page.evaluate(() => mn.v6) ) check("loose creatures still share one roll (dnd5e's setting)",
    gi.different.loose.length === 2 && new Set(gi.different.loose).size === 1, JSON.stringify(gi.different));
  check("one group can roll again by itself", gi.again.now !== gi.again.old, JSON.stringify(gi.again));
  check("groups that roll the same number share a row in the tracker", new Set(gi.same.groups).size === 1
    && gi.same.rows.some(n => n >= 3), JSON.stringify(gi.same));
  await page.evaluate(async () => { for ( const c of game.combats.filter(c => c.scene?.id === canvas.scene.id) ) await c.delete(); });

  const notes = await page.evaluate(() => game.messages.filter(m => m.getFlag("grainserver-minions", "note")).length);
  check("GM notes posted", notes > 0, String(notes));
  await page.screenshot({ path: join(SHOTS, "3-screen.png") });

  check("no deprecated calls from this module", deprecated.size === 0, [...deprecated].join("\n"));
  check("no page errors", errors.length === 0, errors.join("\n"));

  await page.evaluate(async () => {
    for ( const c of game.combats.filter(c => c.scene?.name === "Minions Test") ) await c.delete();
    for ( const s of game.scenes.filter(s => s.name === "Minions Test") ) await s.delete();
    for ( const a of game.actors.filter(a => a.name.startsWith("MN ")) ) await a.delete();
  });
  await page.evaluate(() => game.logOut()).catch(() => {});
} catch (e) {
  console.error(e);
  check("run completed", false, e.message);
} finally {
  await browser?.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exitCode = failed.length ? 1 : 0;
