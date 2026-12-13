import { Text, View } from 'react-native';
import { count } from '../format';
import { colors } from '../theme';

/**
 * 60-second daily free-time ring for the Deep Ocean canopy. Built from plain Views (12 dots, one per
 * 5 seconds) so it needs no SVG dependency. Display only: the free-time rule itself is unchanged.
 */
export function FreeRing({ secondsLeft, total, size = 96 }: { secondsLeft: number | null; total: number; size?: number }) {
  const dots = 12;
  const left = secondsLeft === null ? 0 : Math.max(0, Math.min(total, secondsLeft));
  const lit = secondsLeft === null ? 0 : Math.ceil((left / total) * dots);
  const r = size / 2 - 6;
  return (
    <View accessible accessibilityLabel={secondsLeft === null ? 'ফ্রি সময় লোড হচ্ছে' : `আজ ফ্রি সময় বাকি ${count(left)} সেকেন্ড`}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: dots }, (_, i) => {
        const angle = (i / dots) * Math.PI * 2 - Math.PI / 2;
        const on = i < lit;
        return (
          <View key={i} style={{
            position: 'absolute', width: 9, height: 9, borderRadius: 5,
            left: size / 2 + r * Math.cos(angle) - 4.5, top: size / 2 + r * Math.sin(angle) - 4.5,
            backgroundColor: on ? colors.mint : 'rgba(255,255,255,0.16)',
          }} />
        );
      })}
      <Text style={{ color: colors.white, fontSize: 22, fontWeight: '800' }}>{secondsLeft === null ? '…' : count(left)}</Text>
      <Text style={{ color: colors.mintSoft, fontSize: 10, fontWeight: '700', marginTop: -2 }}>সেকেন্ড ফ্রি</Text>
    </View>
  );
}
