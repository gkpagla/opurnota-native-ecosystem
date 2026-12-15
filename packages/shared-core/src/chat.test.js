import test from 'node:test';
import assert from 'node:assert/strict';
import { findContactInfo, checkChatMessage, chatMessageCharge, contactViolationOutcome, countWords, DEFAULT_CHAT_SETTINGS } from './chat.ts';

test('chat: any digit (English or Bangla), spelled numbers, email, link, outside apps are refused', () => {
  for (const [text, kind] of [
    ['01712345678', 'number'], ['call 5', 'number'], ['৫০০ টাকা', 'number'],
    ['zero one seven one two', 'number'], ['শূন্য এক সাত এক দুই', 'number'],
    ['abc@gmail', 'email'], ['https://x.org', 'link'], ['opurnota dot com', 'link'],
    ['whatsapp e aso', 'app'], ['টেলিগ্রামে আসো', 'app'],
    ['ami valo achi', null], ['আমি ইমোশনাল', null], ['ek dui kotha', null], ['instant reply', null],
  ]) assert.equal(findContactInfo(text), kind, text);
});

test('chat: 120 words max, never empty', () => {
  assert.equal(countWords('  a  b\nc '), 3);
  assert.equal(checkChatMessage('   ').ok, false);
  assert.equal(checkChatMessage('a '.repeat(120)).ok, true);
  assert.deepEqual(checkChatMessage('a '.repeat(121)), { ok: false, reason: 'too_long', words: 121 });
});

test('chat: Guest pays every message, Listener 10 free a day then pays', () => {
  assert.deepEqual(chatMessageCharge('a', 0), { free: false, paisa: 100, freeLeftAfter: 0 });
  assert.deepEqual(chatMessageCharge('b', 3), { free: true, paisa: 0, freeLeftAfter: 6 });
  assert.deepEqual(chatMessageCharge('b', 10), { free: false, paisa: 100, freeLeftAfter: 0 });
  assert.equal(DEFAULT_CHAT_SETTINGS.listenerFreePerDay, 10);
});

test('chat: first offence warning, then 7-day suspension', () => {
  assert.deepEqual(contactViolationOutcome(0), { action: 'warning' });
  assert.deepEqual(contactViolationOutcome(1), { action: 'suspend', days: 7 });
});
