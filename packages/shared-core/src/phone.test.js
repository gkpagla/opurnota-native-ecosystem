import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  parsePhone, identityToEmail, identityFromEmail, identityToDisplay, identityPinToPassword,
  checkBirthDate, INTL_IDENTITY_REGEX,
} from './phone.ts';
import { phoneToEmail, pinToPassword } from './identity.ts';

const sha = async (s) => createHash('sha256').update(s).digest('hex');

test('every Bangladesh format maps to the live 01 identity', () => {
  for (const raw of ['01712345678', '+8801712345678', '8801712345678', '008801712345678', '1712345678',
    '017-1234-5678', ' 01712 345678 ', '০১৭১২৩৪৫৬৭৮', '+880 1712-345678']) {
    const p = parsePhone(raw);
    assert.equal(p.ok, true, raw);
    assert.equal(p.kind, 'bd');
    assert.equal(p.identity, '01712345678');
    assert.equal(p.e164, '+8801712345678');
  }
  // +880 typed with another country picked still goes to Bangladesh.
  assert.equal(parsePhone('+8801712345678', 'GB').identity, '01712345678');
  assert.equal(parsePhone('0171234567').ok, false);
  assert.equal(parsePhone('017123456789').ok, false);
  assert.deepEqual(parsePhone(''), { ok: false, error: 'empty' });
});

test('BD email and password are byte-identical to the live mapping', async () => {
  const id = parsePhone('+8801712345678').identity;
  assert.equal(identityToEmail(id), phoneToEmail('01712345678'));
  assert.equal(await identityPinToPassword(id, '123456', sha), await pinToPassword('01712345678', '123456', sha));
});

test('international numbers use a 00 identity that never collides with BD', async () => {
  const uk = parsePhone('07911 123456', 'GB');
  assert.equal(uk.ok, true);
  assert.equal(uk.kind, 'intl');
  assert.equal(uk.identity, '00447911123456');
  assert.equal(uk.e164, '+447911123456');
  assert.equal(parsePhone('+44 7911 123456').identity, '00447911123456');
  assert.equal(parsePhone('0044 (0)7911 123456').identity, '00447911123456');
  assert.equal(parsePhone('447911123456', 'GB').identity, '00447911123456');
  assert.equal(parsePhone('0501234567', 'SA').identity, '00966501234567');
  assert.equal(parsePhone('+966 50 123 4567').identity, '00966501234567');
  assert.equal(parsePhone('3123456789', 'IT').identity, '00393123456789');
  assert.equal(parsePhone('2025550123', 'US').identity, '0012025550123');
  assert.equal(parsePhone('55123456', 'QA').identity, '0097455123456');
  assert.equal(parsePhone('12345', 'GB').error, 'invalid_length');
  // Unlisted country via full number.
  const ng = parsePhone('+234 803 123 4567');
  assert.equal(ng.ok, true);
  assert.equal(ng.country, null);
  assert.equal(ng.identity, '002348031234567');
  assert.equal(parsePhone('8031234567', 'OTHER').error, 'unknown_country');
  assert.equal(parsePhone('+0123').ok, false);
  assert.equal(parsePhone('+1234567890123456').ok, false);
  for (const p of [uk, ng]) {
    assert.match(p.identity, INTL_IDENTITY_REGEX);
    assert.ok(!p.identity.startsWith('01'));
    assert.equal(identityFromEmail(identityToEmail(p.identity)), p.identity);
  }
  assert.equal(identityToDisplay(uk.identity), '+447911123456');
  assert.equal(await identityPinToPassword(uk.identity, '123456', sha), await sha('kothabolar:00447911123456:123456'));
});

test('identityFromEmail ignores non-phone emails', () => {
  assert.equal(identityFromEmail('01712345678@kothabolar.app'), '01712345678');
  assert.equal(identityFromEmail('admin@opurnota.app'), null);
  assert.equal(identityFromEmail('0171@kothabolar.app'), null);
  assert.equal(identityFromEmail(null), null);
  assert.throws(() => identityToEmail('12345'));
});

test('18+ birth date check uses Dhaka date', () => {
  const now = Date.parse('2026-12-13T20:00:00Z'); // 14 Dec 02:00 in Dhaka
  assert.deepEqual(checkBirthDate('2008-12-14', now), { ok: true, iso: '2008-12-14' });
  assert.deepEqual(checkBirthDate('2008-12-15', now), { ok: false, error: 'under_18' });
  assert.deepEqual(checkBirthDate('২০০০-০১-০৫', now), { ok: true, iso: '2000-01-05' });
  assert.equal(checkBirthDate('2001-02-29', now).error, 'invalid_date');
  assert.equal(checkBirthDate('2030-01-01', now).error, 'future');
  assert.equal(checkBirthDate('1/2/2000', now).error, 'invalid_date');
});
