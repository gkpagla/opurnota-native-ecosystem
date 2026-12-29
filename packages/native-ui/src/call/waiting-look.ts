/**
 * Colours of the Guest's "waiting for a Listener" / "connecting" screen. Change WAITING_LOOK to 'B' to switch the whole screen to the deep-teal look.
 * (Both looks were shown to the owner as pictures first.)
 */
export interface WaitingLook {
  bg: string; glow: string; rings: [string, string, string]; ringEdge: string;
  kind: string; title: string; sub: string; accent: string; chipBorder: string; ok: string;
  freeBg: string; freeBorder: string; freeText: string; cancelBg: string; cancelBorder: string; cancelText: string; badgeBorder: string;
}

export const WAITING_LOOKS: Record<'A' | 'B', WaitingLook> = {
  A: { // calm, light (brand teal on soft mint)
    bg: '#EEF6F4', glow: '#E2F2EE', rings: ['rgba(14,134,121,0.10)', 'rgba(14,134,121,0.17)', 'rgba(14,134,121,0.28)'], ringEdge: '#0E8679',
    kind: '#0E8679', title: '#12302C', sub: '#4B6A65', accent: '#F97316', chipBorder: '#FFFFFF', ok: '#16A34A',
    freeBg: '#FFF0E3', freeBorder: '#FBD0A8', freeText: '#C2540A', cancelBg: '#FFFFFF', cancelBorder: '#CFE3DE', cancelText: '#41605B', badgeBorder: '#FFFFFF',
  },
  B: { // warm, deep teal
    bg: '#0B6F66', glow: '#0F8A7C', rings: ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.11)', 'rgba(255,255,255,0.18)'], ringEdge: '#FFFFFF',
    kind: '#BFF3EA', title: '#FFFFFF', sub: '#D5F1EC', accent: '#F97316', chipBorder: '#0E8679', ok: '#16A34A',
    freeBg: '#F97316', freeBorder: '#F97316', freeText: '#FFFFFF', cancelBg: 'rgba(255,255,255,0.14)', cancelBorder: 'rgba(255,255,255,0.55)', cancelText: '#FFFFFF', badgeBorder: 'rgba(255,255,255,0.95)',
  },
};

export const WAITING_LOOK: 'A' | 'B' = 'A';
