export const colors = {
  brand: '#0E8679',
  brandDark: '#0B6B61',
  brandSoft: '#DDF1EC',
  bg: '#EEF6F4',
  card: '#FFFFFF',
  text: '#0F2A2E',
  muted: '#5B7378',
  border: '#D5E4E1',
  danger: '#C2410C',
  white: '#FFFFFF',
  orange: '#F97316',
};

const AVATARS = ['#0E8679', '#F97316', '#2563EB', '#7C3AED', '#DB2777', '#0891B2', '#65A30D', '#B45309'];
export const avatarColor = (seed: string) => {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATARS[h % AVATARS.length]!;
};
