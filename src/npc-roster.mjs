import { openSync, closeSync, fstatSync, readFileSync, constants } from 'node:fs';
import { AvatarOwner } from './avatar-owner.mjs';
import { exact, fail, identifier } from './contract.mjs';
import { assertSecretFree } from './secret-boundary.mjs';

const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const mismatch = () => fail('npc_owner_mismatch', undefined, 409);

// A private, explicit two-seat binding. The caller cannot supply a path,
// namespace, model, principal or Avatar. No owner command runs at startup.
export function loadNpcRoster(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let config;
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > 8192 || st.mode & 0o077 || st.uid !== process.getuid())
      fail('private_npc_config_required');
    config = JSON.parse(readFileSync(fd, 'utf8'));
  } finally { closeSync(fd); }
  exact(config, ['actors']);
  if (!Array.isArray(config.actors) || config.actors.length !== 2) fail('npc_pair_required');
  return new NpcRoster(config.actors.map(actor => {
    exact(actor, ['participant_id', 'avatar_id', 'namespace_digest', 'owner_config']);
    const {owner_config, ...binding} = actor;
    if (typeof owner_config !== 'string' || !owner_config.startsWith('/')) fail('private_npc_config_required');
    return {...binding, owner: new AvatarOwner(owner_config)};
  }));
}

// Read-only identity resolution. Discovery proves namespace ownership only,
// never a grant to read memories, write proposals or act on behalf of a seat.
export class NpcRoster {
  #actors;
  #closed = false;
  constructor(actors) {
    if (!Array.isArray(actors) || actors.length !== 2) fail('npc_pair_required');
    const aliases = new Set(), namespaces = new Set(), pins = new Set();
    this.#actors = actors.map(({participant_id, avatar_id, namespace_digest, owner}) => {
      const config = owner.config;
      identifier(participant_id);
      identifier(avatar_id);
      identifier(config.namespaceId);
      if (config.avatarId !== avatar_id || !digest(namespace_digest)) mismatch();
      if (namespaces.has(config.namespaceId) || pins.has(namespace_digest) ||
          aliases.has(participant_id) || aliases.has(avatar_id)) fail('npc_binding_ambiguous', undefined, 409);
      aliases.add(participant_id);
      aliases.add(avatar_id);
      namespaces.add(config.namespaceId);
      pins.add(namespace_digest);
      return {participant_id, avatar_id, namespace_digest, owner, namespaceId: config.namespaceId};
    });
    if (actors[0].owner.config.integration !== actors[1].owner.config.integration) mismatch();
  }

  #checkOpen() {
    if (this.#closed) fail('npc_roster_closed', undefined, 503);
  }

  async preview(game, input) {
    this.#checkOpen();
    exact(input, ['swap']);
    if (Object.hasOwn(input, 'swap') && typeof input.swap !== 'boolean') fail('npc_swap_invalid');
    const actors = input.swap ? [...this.#actors].reverse() : this.#actors;
    for (const {participant_id, avatar_id} of actors) {
      if (!game?.admitted(participant_id) || !game.config.avatars.includes(avatar_id) ||
          (participant_id !== avatar_id && game.config.avatars.includes(participant_id)))
        fail('npc_not_admitted', undefined, 403);
    }
    const seats = [];
    for (const {participant_id, avatar_id, namespace_digest, namespaceId, owner} of actors) {
      if (owner.config.avatarId !== avatar_id || owner.config.namespaceId !== namespaceId) mismatch();
      let identity, page;
      try {
        identity = await owner.identity(avatar_id);
        this.#checkOpen();
        // Start immediately before the final character. Never walk unrelated
        // pages or fall back to mount/context, which would read record bodies.
        page = await owner.discover(namespaceId.slice(0, -1), 20);
      } catch {
        this.#checkOpen();
        fail('npc_owner_unavailable', undefined, 503);
      }
      this.#checkOpen();
      if (identity?.owner !== 'hapa-avatar-builder' || identity.avatar_id !== avatar_id ||
          !digest(identity.digest) || page?.contract !== 'hapa.avatar-memory/v1' ||
          page.ok !== true || !Array.isArray(page.namespaces) || page.namespaces.length > 20) mismatch();
      const matches = page.namespaces.filter(ns => ns?.namespace_id === namespaceId || ns?.owner_avatar_id === avatar_id);
      if (!matches.length) fail('npc_namespace_unresolved', undefined, 409);
      if (matches.length !== 1 || matches[0].namespace_id !== namespaceId ||
          matches[0].owner_avatar_id !== avatar_id || matches[0].digest !== namespace_digest) mismatch();
      seats.push({seat: seats.length ? 'B' : 'A', participant_id, avatar_id,
        identity_revision: identifier(identity.revision)});
    }
    assertSecretFree(seats);
    return {schema: 'hapa.npc-roster/v1', seats};
  }

  async close() {
    this.#closed = true;
    await Promise.all(this.#actors.map(({owner}) => owner.close()));
  }
}
