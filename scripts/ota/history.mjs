#!/usr/bin/env node
// Keeps the per-channel OTA history (channels/<app>/<channel>/<runtime>/history.json in R2).
// The server never serves this file; the OTA workflow uses it to find what to roll back to.
//
//   node scripts/ota/history.mjs previous <history.json>
//       prints the id of the update before the current one (fails if there is none, or it was a
//       roll-back-to-APK, which has no code to republish)
//   node scripts/ota/history.mjs append <history.json> <update.json> <message> <commit> [<sourceId>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export function readHistory(file) {
  if (!existsSync(file)) return [];
  const raw = readFileSync(file, 'utf8').trim();
  if (!raw) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error('history.json is not a list');
  return list;
}

export function previousUpdate(list) {
  if (list.length < 2) throw new Error('No earlier update to roll back to. Use "rollback-to-apk" instead.');
  const prev = list[list.length - 2];
  if (prev.kind === 'embedded') throw new Error('The previous step was a roll-back to the APK. Use "rollback-to-apk" again or pick an update id.');
  return prev.id;
}

export function appendEntry(list, update, message, commit, sourceId) {
  // Keep the last 100 steps; older manifests stay in R2 and can still be republished by id.
  return [...list, { ...update, message, commit, ...(sourceId ? { sourceId } : {}) }].slice(-100);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, file, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'previous') {
      console.log(previousUpdate(readHistory(file)));
    } else if (cmd === 'append') {
      const [updateFile, message, commit, sourceId] = rest;
      const update = JSON.parse(readFileSync(updateFile, 'utf8'));
      writeFileSync(file, JSON.stringify(appendEntry(readHistory(file), update, message, commit, sourceId), null, 1));
    } else {
      throw new Error('Usage: history.mjs previous|append ...');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
