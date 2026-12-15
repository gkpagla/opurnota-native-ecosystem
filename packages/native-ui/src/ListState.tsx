import { Text, View } from 'react-native';
import { Button } from './ui';
import { colors } from './theme';

/** Shared presentation for read-only loading, empty and failed lists. */
export function ListState({ state, title, detail, onRetry }: {
  state: 'loading' | 'empty' | 'error';
  title: string;
  detail?: string;
  onRetry?: () => void;
}) {
  return (
    <View accessibilityLiveRegion="polite" style={{ padding: 18, gap: 10, borderRadius: 16,
      backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      {state === 'loading' ? (
        <View accessibilityLabel="লোড হচ্ছে" style={{ gap: 9 }}>
          {[1, 0.75, 0.45].map((width) => <View key={width} style={{
            height: 12, width: (width * 100 + '%') as '100%', borderRadius: 8, backgroundColor: colors.tealSoft,
          }} />)}
        </View>
      ) : <Text style={{ color: colors.brand, fontSize: 24 }}>{state === 'error' ? '!' : '◇'}</Text>}
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{title}</Text>
      {detail && <Text style={{ color: colors.textSoft, fontSize: 14 }}>{detail}</Text>}
      {state === 'error' && onRetry && <Button label="আবার চেষ্টা করুন" variant="outline" onPress={onRetry} />}
    </View>
  );
}
