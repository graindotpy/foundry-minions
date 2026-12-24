import { test } from "node:test";
import assert from "node:assert/strict";
import { messageActivity, messageOriginId, rollOriginId } from "../scripts/messages.mjs";

const activity = { id: "a", type: "attack", uuid: "Actor.x.Item.y.Activity.a" };

test("reads the activity from dnd5e 6 message data and dnd5e 5 flags", () => {
  const expected = { uuid: activity.uuid, type: "attack" };
  assert.deepEqual(messageActivity({ type: "damage", system: { activity }, flags: {} }), expected);
  assert.deepEqual(messageActivity({ type: "base", system: {}, flags: { dnd5e: { activity } } }), expected);
  assert.deepEqual(messageActivity({ type: "damage", system: { activity: null }, flags: {} }), { uuid: null, type: null });
  assert.deepEqual(messageActivity(null), { uuid: null, type: null });
});

test("reads the origin id from dnd5e 6 message data and dnd5e 5 flags", () => {
  // dnd5e 6 resolves system.origin to a document, or to null when the usage card was deleted.
  assert.equal(messageOriginId({ system: { origin: { id: "use" } }, _source: { system: { origin: "use" } } }), "use");
  assert.equal(messageOriginId({ system: { origin: null }, _source: { system: { origin: "use" } } }), "use");
  assert.equal(messageOriginId({ system: {}, _source: { system: {} }, flags: { dnd5e: { originatingMessage: "use" } } }), "use");
  assert.equal(messageOriginId({ system: {}, _source: { system: {} }, flags: {} }), null);
  assert.equal(messageOriginId(null), null);
});

test("finds the card a roll is made from", () => {
  assert.equal(rollOriginId({}, { data: { system: { origin: "use" } } }), "use");
  assert.equal(rollOriginId({}, { data: { "system.origin": "use" } }), "use");
  assert.equal(rollOriginId({}, { data: { flags: { dnd5e: { originatingMessage: "use" } } } }), "use");
  assert.equal(rollOriginId({}, { data: { "flags.dnd5e.originatingMessage": "use" } }), "use");
  const event = { target: { closest: s => (s === "[data-message-id]") ? { dataset: { messageId: "clicked" } } : null } };
  assert.equal(rollOriginId({ event }, { data: { system: { targets: [] } } }), "clicked");
  assert.equal(rollOriginId({}, {}), null);
});
