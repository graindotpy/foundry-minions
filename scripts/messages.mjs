/**
 * Where dnd5e keeps a chat message's origin and activity. dnd5e 6 stores them as message data (`system.origin`,
 * `system.activity`); dnd5e 5 stores them as flags (`flags.dnd5e.originatingMessage`, `flags.dnd5e.activity`).
 * No Foundry globals here, so tests/messages.test.mjs can run it in Node.
 */

/**
 * The activity a message was made from.
 * @param {ChatMessage|null} message
 * @returns {{uuid: string|null, type: string|null}}
 */
export function messageActivity(message) {
  const data = message?.system?.activity ?? message?.flags?.dnd5e?.activity;
  return { uuid: data?.uuid ?? null, type: data?.type ?? null };
}

/**
 * Id of the message this one came from: the usage card behind an attack, damage or save roll.
 * Read from the source, because dnd5e 6 turns `system.origin` into the message itself (or null once it's deleted).
 * @param {ChatMessage|null} message
 * @returns {string|null}
 */
export function messageOriginId(message) {
  return message?._source?.system?.origin ?? message?.flags?.dnd5e?.originatingMessage ?? null;
}

/**
 * Id of the message a roll about to be made will point back to: from its message data, else from the card whose
 * button was clicked.
 * @param {object} config         Roll process configuration.
 * @param {object} messageConfig  Roll message configuration.
 * @returns {string|null}
 */
export function rollOriginId(config, messageConfig) {
  const data = messageConfig?.data ?? {};
  return data.system?.origin ?? data["system.origin"]
    ?? data.flags?.dnd5e?.originatingMessage ?? data["flags.dnd5e.originatingMessage"]
    ?? config?.event?.target?.closest?.("[data-message-id]")?.dataset.messageId ?? null;
}
