

export type ArcTheme = 'dark' | 'light';

interface ArcPalette {
  background?: string;
  backgroundExtra?: string;
  foregroundPrimary?: string;
  foregroundSecondary?: string;
  focus?: string;
  title?: string;
}

interface UseArcThemeResult {
  isArc: boolean;
  theme: ArcTheme;
  palette: ArcPalette;
}

/**
 * Provides the theme for the extension.
 * As requested, all dynamic detection is completely removed.
 * We now strictly force the Dark Glass theme on all websites
 * to ensure a consistently premium and legible experience.
 */
export function useArcTheme(): UseArcThemeResult {
  return { isArc: false, theme: 'dark', palette: {} };
}
