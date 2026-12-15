import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { count } from '../format';
import { colors } from '../theme';
import { Button } from '../ui';

/** "20:30" -> { h12: 8, m: 30, pm: true }. Empty or bad input -> null. */
export function parseHm(value: string): { h12: number; m: number; pm: boolean } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]); const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return { h12: h % 12 === 0 ? 12 : h % 12, m, pm: h >= 12 };
}

/** 12-hour parts -> "HH:MM" (24 h, what the booking backend stores). */
export function toHm(h12: number, m: number, pm: boolean) {
  const h = (h12 % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const two = (n: number) => count(n).padStart(2, '০');

/** "20:30" -> "৮:৩০ PM" */
export function hmLabel(value: string) {
  const p = parseHm(value);
  return p ? `${count(p.h12)}:${two(p.m)} ${p.pm ? 'PM' : 'AM'}` : '';
}

/**
 * Time field that opens a clock face (hour, then minute) with AM/PM, like the phone's own clock picker.
 * No typing. Pure JS so it reaches installed apps by OTA.
 */
export function ClockField({ label, value, onChange, placeholder = 'সময় বেছে নিন' }: {
  label: string; value: string; onChange: (hm: string) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)}
        style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 14, backgroundColor: colors.card, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 18 }}>🕒</Text>
        <Text style={{ fontSize: 17, fontWeight: '700', color: value ? colors.text : colors.textSoft }}>{value ? hmLabel(value) : placeholder}</Text>
      </Pressable>
      {open && <ClockModal initial={value} title={label} onClose={() => setOpen(false)} onPick={(hm) => { onChange(hm); setOpen(false); }} />}
    </View>
  );
}

const DIAL = 260;
const R = 100;

function ClockModal({ initial, title, onClose, onPick }: { initial: string; title: string; onClose: () => void; onPick: (hm: string) => void }) {
  const insets = useSafeAreaInsets();
  const start = parseHm(initial) ?? { h12: 8, m: 0, pm: true };
  const [h12, setH] = useState(start.h12);
  const [m, setM] = useState(start.m);
  const [pm, setPm] = useState(start.pm);
  const [step, setStep] = useState<'hour' | 'minute'>('hour');

  const items = step === 'hour'
    ? Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: count(i + 1), angle: ((i + 1) % 12) * 30 }))
    : Array.from({ length: 12 }, (_, i) => ({ value: i * 5, label: two(i * 5), angle: i * 30 }));
  const selected = step === 'hour' ? h12 : m;
  const handAngle = step === 'hour' ? (h12 % 12) * 30 : (m / 5) * 30;

  const head = (active: boolean) => ({ fontSize: 40, fontWeight: '800' as const, color: active ? colors.white : colors.onDeep });
  const ampm = (on: boolean) => ({
    paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1,
    borderColor: on ? colors.white : colors.onDeep, backgroundColor: on ? colors.white : 'transparent',
  });

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20, paddingBottom: 20 + insets.bottom }}>
        <View style={{ backgroundColor: colors.card, borderRadius: 24, overflow: 'hidden' }}>
          <View style={{ backgroundColor: colors.deep, padding: 18, gap: 8 }}>
            <Text style={{ color: colors.onDeep, fontWeight: '700' }}>{title}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="ঘণ্টা নির্বাচন করুন" onPress={() => setStep('hour')}><Text style={head(step === 'hour')}>{count(h12)}</Text></Pressable>
              <Text style={head(false)}>:</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="মিনিট নির্বাচন করুন" onPress={() => setStep('minute')}><Text style={head(step === 'minute')}>{two(m)}</Text></Pressable>
              <View style={{ marginLeft: 'auto', gap: 6 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="পূর্বাহ্ন" accessibilityState={{ selected: !pm }} onPress={() => setPm(false)} style={ampm(!pm)}>
                  <Text style={{ fontWeight: '800', color: !pm ? colors.deep : colors.white }}>AM</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="অপরাহ্ন" accessibilityState={{ selected: pm }} onPress={() => setPm(true)} style={ampm(pm)}>
                  <Text style={{ fontWeight: '800', color: pm ? colors.deep : colors.white }}>PM</Text>
                </Pressable>
              </View>
            </View>
            <Text style={{ color: colors.onDeep, fontSize: 12 }}>{step === 'hour' ? 'ঘণ্টা বেছে নিন' : 'মিনিট বেছে নিন'}</Text>
          </View>

          <View style={{ alignItems: 'center', paddingVertical: 18 }}>
            <View style={{ width: DIAL, height: DIAL, borderRadius: DIAL / 2, backgroundColor: colors.bg }}>
              <View style={{ position: 'absolute', left: DIAL / 2 - 4, top: DIAL / 2 - 4, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand }} />
              <View style={{
                position: 'absolute', left: DIAL / 2 - 1, top: DIAL / 2 - R, width: 2, height: R, backgroundColor: colors.brand,
                transform: [{ translateY: R / 2 }, { rotate: `${handAngle}deg` }, { translateY: -R / 2 }],
              }} />
              {items.map((it) => {
                const rad = (it.angle * Math.PI) / 180;
                const x = DIAL / 2 + R * Math.sin(rad) - 20;
                const y = DIAL / 2 - R * Math.cos(rad) - 20;
                const on = it.value === selected;
                return (
                  <Pressable key={it.value} hitSlop={2} accessibilityRole="button" accessibilityLabel={it.label} accessibilityState={{ selected: on }}
                    onPress={() => { if (step === 'hour') { setH(it.value); setStep('minute'); } else setM(it.value); }}
                    style={{ position: 'absolute', left: x, top: y, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.brand : 'transparent' }}>
                    <Text style={{ fontWeight: '700', fontSize: 15, color: on ? colors.white : colors.text }}>{it.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, padding: 16, paddingTop: 0 }}>
            <View style={{ flex: 1 }}><Button variant="outline" label="বাতিল" onPress={onClose} /></View>
            <View style={{ flex: 1 }}><Button label="ঠিক আছে" onPress={() => onPick(toHm(h12, m, pm))} /></View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
