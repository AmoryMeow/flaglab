// Primitive colour scales. Hex, so the contrast test can compute with them directly.
export const palette = {
  neutral: {
    50: '#f8f9fa',
    100: '#f1f3f5',
    200: '#e4e7eb',
    300: '#cdd2d8',
    400: '#9aa2ad',
    500: '#6b7480',
    600: '#4f5763',
    700: '#3b424c',
    800: '#262b32',
    // An extra step for the dark theme, which needs more surfaces between 800 and 900.
    850: '#1f2329',
    900: '#181b20',
    950: '#0f1114',
  },
  indigo: {
    50: '#eef0ff',
    100: '#e0e4ff',
    200: '#c6ccff',
    300: '#a3abff',
    400: '#8087f7',
    500: '#6366ea',
    600: '#4f4dd8',
    700: '#423dbd',
    800: '#363399',
    900: '#2f2f78',
    950: '#1c1b45',
  },
  green: {
    50: '#edfcf2',
    100: '#d3f8df',
    200: '#aaf0c4',
    300: '#72e2a3',
    400: '#3acb7e',
    500: '#17b065',
    600: '#0b8e51',
    700: '#0a7244',
    800: '#0b5a38',
    900: '#0a4a30',
    950: '#032a1a',
  },
  amber: {
    50: '#fff8eb',
    100: '#ffecc6',
    200: '#ffd588',
    300: '#ffb94a',
    400: '#ff9f20',
    500: '#f97c07',
    600: '#dd5802',
    700: '#b73b06',
    800: '#942d0c',
    900: '#7a260d',
    950: '#461102',
  },
  red: {
    50: '#fef2f2',
    100: '#fee2e2',
    200: '#fecaca',
    300: '#fca5a5',
    400: '#f87171',
    500: '#ef4444',
    600: '#dc2626',
    700: '#b91c1c',
    800: '#991b1b',
    900: '#7f1d1d',
    950: '#450a0a',
  },
} as const;

export type Scale = keyof typeof palette;
/** A primitive colour, such as `indigo.600`. */
export type ColorRef = {
  [S in Scale]: `${S}.${keyof (typeof palette)[S] & number}`;
}[Scale];

/** The hex value of a primitive colour. */
export function colorOf(ref: ColorRef): string {
  const [scale = '', shade = ''] = ref.split('.');
  const shades: Readonly<Record<string, Readonly<Record<string, string>>>> = palette;
  const value = shades[scale]?.[shade];
  if (value === undefined) {
    throw new Error(`No colour ${ref}`);
  }
  return value;
}
