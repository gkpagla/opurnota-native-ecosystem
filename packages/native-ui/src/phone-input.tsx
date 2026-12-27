import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { PHONE_COUNTRIES, PHONE_ERROR_BN, parsePhone, type ParsedPhone } from '@opurnota/shared-core';
import { colors, radius } from './theme';
import { Button, getStyles } from './ui';

const flag = (iso: string) =>
  iso === 'OTHER' ? '🌐' : String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export interface PhoneValue { country: string; text: string }

export function usePhoneValue(initialCountry = 'BD') {
  const [value, setValue] = useState<PhoneValue>({ country: initialCountry, text: '' });
  const parsed: ParsedPhone = useMemo(() => parsePhone(value.text, value.country), [value]);
  return { value, setValue, parsed };
}

export function phoneErrorText(parsed: ParsedPhone, international: boolean): string | null {
  if (parsed.ok) return !international && parsed.kind === 'intl' ? PHONE_ERROR_BN.invalid_bd : null;
  return PHONE_ERROR_BN[parsed.error];
}

/**
 * Country picker + number. With `international` false it looks and behaves like the live
 * Bangladesh-only field (01712345678, 11 digits); `+880…` is still accepted and normalised.
 */
export function PhoneField({ value, onChange, international, label = 'ফোন নম্বর', error }: {
  value: PhoneValue; onChange: (next: PhoneValue) => void; international: boolean; label?: string; error?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const country = PHONE_COUNTRIES.find((c) => c.iso === value.country);
  const isBd = value.country === 'BD';
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = [...PHONE_COUNTRIES.map((c) => ({ iso: c.iso, name: `${c.nameBn} · ${c.nameEn}`, dial: `+${c.dial}` })),
      { iso: 'OTHER', name: 'অন্য দেশ · Other country', dial: '+…' }];
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.dial.includes(q)) : rows;
  }, [query]);

  return (
    <View style={{ gap: 6 }}>
      <Text style={getStyles().label}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {international && (
          <Pressable accessibilityRole="button" accessibilityLabel={`দেশ: ${country?.nameBn ?? 'অন্য দেশ'}`} onPress={() => setOpen(true)}
            style={[getStyles().input, { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10 }]}>
            <Text style={{ fontSize: 18 }}>{flag(value.country)}</Text>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{country ? `+${country.dial}` : '+'}</Text>
            <Text style={{ color: colors.muted }}>▾</Text>
          </Pressable>
        )}
        <TextInput
          accessibilityLabel={label}
          value={value.text}
          onChangeText={(t) => onChange({ ...value, text: t.replace(/[^\d০-৯+\s-]/g, '') })}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder={isBd ? '01712345678' : country ? 'নম্বর' : '+44 7911 123456'}
          placeholderTextColor="#94A3B8"
          maxLength={isBd && !international ? 14 : 20}
          style={[getStyles().input, { flex: 1, minWidth: 0 }, error ? { borderColor: colors.danger } : null]}
        />
      </View>
      {error ? <Text style={getStyles().fieldError}>{error}</Text> : null}

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: colors.bg, padding: 16, gap: 12 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>দেশ বেছে নিন</Text>
          <TextInput value={query} onChangeText={setQuery} placeholder="খুঁজুন (যেমন Saudi, +971)" placeholderTextColor="#94A3B8"
            style={getStyles().input} accessibilityLabel="দেশ খুঁজুন" />
          <FlatList
            data={list}
            keyExtractor={(r) => r.iso}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" accessibilityLabel={item.name.split(' · ')[0] ?? item.name} onPress={() => { onChange({ ...value, country: item.iso }); setOpen(false); setQuery(''); }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border,
                  backgroundColor: item.iso === value.country ? colors.tealSoft : 'transparent', borderRadius: radius.sm }}>
                <Text style={{ fontSize: 20 }}>{flag(item.iso)}</Text>
                <Text style={{ flex: 1, color: colors.text }}>{item.name.split(' · ')[0] ?? item.name}</Text>
                <Text style={{ color: colors.textSoft, fontWeight: '700' }}>{item.dial}</Text>
              </Pressable>
            )}
          />
          <Button label="বন্ধ করুন" variant="outline" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </View>
  );
}
