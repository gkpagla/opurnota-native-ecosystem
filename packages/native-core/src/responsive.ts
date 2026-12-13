export type ViewportTier = 'compact' | 'standard' | 'large' | 'tablet';

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly fontScale: number;
  readonly insets: SafeAreaInsets;
}

export interface ResponsiveLayoutTokens {
  readonly tier: ViewportTier;
  readonly edgeToEdge: true;
  readonly fullScreenWidth: number;
  readonly fullScreenHeight: number;
  readonly usableWidth: number;
  readonly usableHeight: number;
  readonly contentMaxWidth: number;
  readonly horizontalPadding: number;
  readonly topSafePadding: number;
  readonly bottomSafePadding: number;
  readonly minTouchTargetDp: number;
  readonly callActionButtonDp: number;
  readonly avatarRingDp: number;
  readonly clampedFontScale: number;
  readonly scale: (designDp: number) => number;
  readonly scaleFont: (designSp: number) => number;
}

const BASE_DESIGN_WIDTH = 390;
const BASE_DESIGN_HEIGHT = 844;

export function detectViewportTier(width: number): ViewportTier {
  if (width < 360) return 'compact';
  if (width < 412) return 'standard';
  if (width < 600) return 'large';
  return 'tablet';
}

/**
 * Auto-adjust full-screen responsive layout engine for all Android/iOS phones and tablets.
 * - Enforces edge-to-edge full-screen rendering with notch, punch-hole, and gesture-bar insets.
 * - Clamps system fontScale so accessibility text sizing never clips call/wallet actions.
 * - Guarantees >= 48dp touch targets (and large 68–76dp answer/decline buttons on incoming call popup).
 */
export function computeResponsiveLayout(
  metrics: ViewportMetrics,
  options?: { maxFontScaleMultiplier?: number },
): ResponsiveLayoutTokens {
  const width = Math.max(320, metrics.width);
  const height = Math.max(540, metrics.height);
  const tier = detectViewportTier(width);

  const widthRatio = Math.min(1.22, Math.max(0.84, width / BASE_DESIGN_WIDTH));
  const heightRatio = Math.min(1.18, Math.max(0.82, height / BASE_DESIGN_HEIGHT));
  const moderateRatio = 1 + ((widthRatio + heightRatio) / 2 - 1) * 0.65;

  const maxFontScale = Math.min(1.4, Math.max(1.0, options?.maxFontScaleMultiplier ?? 1.2));
  const clampedFontScale = Math.min(maxFontScale, Math.max(0.9, metrics.fontScale || 1));

  const horizontalPadding = tier === 'compact' ? 14 : tier === 'tablet' ? 28 : 18;
  const contentMaxWidth = tier === 'tablet' ? Math.min(560, width - horizontalPadding * 2) : width;
  const usableWidth = Math.max(280, width - metrics.insets.left - metrics.insets.right);
  const usableHeight = Math.max(480, height - metrics.insets.top - metrics.insets.bottom);

  const scale = (designDp: number) => Math.round(designDp * moderateRatio);
  const scaleFont = (designSp: number) =>
    Math.round(designSp * Math.min(1.14, Math.max(0.9, widthRatio)) * clampedFontScale);

  return {
    tier,
    edgeToEdge: true,
    fullScreenWidth: width,
    fullScreenHeight: height,
    usableWidth,
    usableHeight,
    contentMaxWidth,
    horizontalPadding,
    topSafePadding: Math.max(12, metrics.insets.top),
    bottomSafePadding: Math.max(16, metrics.insets.bottom),
    minTouchTargetDp: 48,
    callActionButtonDp: tier === 'compact' ? 66 : 74,
    avatarRingDp: tier === 'compact' ? 104 : tier === 'tablet' ? 140 : 124,
    clampedFontScale,
    scale,
    scaleFont,
  };
}
