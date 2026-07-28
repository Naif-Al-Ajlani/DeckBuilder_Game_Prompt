/**
 * The visual system.
 *
 * There are no image assets in v1 and there will not be any before M6. Cards
 * are typography, solid shapes, and one accent color per card type. Enemies are
 * geometric silhouettes. Everything here exists so the game reads clearly with
 * zero drawn art.
 *
 * Colors are named for their role, not their hue, so a theme swap after the
 * setting is chosen touches this file only.
 */

import type { TextStyle } from 'react-native';

export const palette = {
  /** Deep neutral background. Dark by default: this is a phone game played at night. */
  background: '#0E0E14',
  surface: '#191922',
  surfaceRaised: '#22222E',
  border: '#33334A',

  textPrimary: '#F2F2F7',
  textSecondary: '#A6A6BC',
  textInverse: '#0E0E14',

  /** Card type accents. One per type, used on the cost pill and the card frame. */
  attack: '#E5533D',
  skill: '#3D8BE5',
  power: '#B45FE5',

  /** Combat feedback. */
  health: '#D33B4D',
  block: '#5AA9E6',
  energy: '#E5B93D',
  danger: '#E5533D',
  positive: '#4FB477',
} as const;

/** 4pt base scale. Every gap and inset in the app is one of these. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  pill: 999,
} as const;

/**
 * Type scale. Sizes are deliberately large: this is a one-handed portrait game
 * and card text has to be readable at arm's length. The accessibility pass in
 * M6 checks these against the system text-size setting.
 */
export const type = {
  display: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '700' },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15, fontWeight: '400' },
  label: { fontSize: 13, fontWeight: '600', letterSpacing: 0.3 },
  caption: { fontSize: 12, fontWeight: '400' },
  /** Tabular figures, so a ticking damage number does not jitter its own width. */
  mono: { fontSize: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
} satisfies Record<string, TextStyle>;

export const theme = { palette, spacing, radius, type } as const;
export type Theme = typeof theme;
