import { AccentThemeId, WallpaperPresetId } from '../types/finance';

export interface AccentThemePalette {
  id: AccentThemeId;
  label: string;
  description: string;
  swatchHex: string;
  light: {
    accent: string;
    accentHover: string;
    accentSoft: string;
    accentBorder: string;
    accentText: string;
    accentFg: string;
    chartPrimary: string;
    chartSecondary: string;
  };
  dark: {
    accent: string;
    accentHover: string;
    accentSoft: string;
    accentBorder: string;
    accentText: string;
    accentFg: string;
    chartPrimary: string;
    chartSecondary: string;
  };
}

export type KuxChartColors = AccentThemePalette['dark'];

export const ACCENT_THEMES: Record<AccentThemeId, AccentThemePalette> = {
  emerald: {
    id: 'emerald',
    label: 'Esmeralda',
    description: 'Verde financiero limpio y preciso',
    swatchHex: '#10B981',
    light: {
      accent: '#059669',
      accentHover: '#047857',
      accentSoft: 'rgba(5, 150, 105, 0.11)',
      accentBorder: 'rgba(5, 150, 105, 0.34)',
      accentText: '#047857',
      accentFg: '#FFFFFF',
      chartPrimary: '#10B981',
      chartSecondary: '#0EA5E9',
    },
    dark: {
      accent: '#10B981',
      accentHover: '#059669',
      accentSoft: 'rgba(16, 185, 129, 0.14)',
      accentBorder: 'rgba(16, 185, 129, 0.38)',
      accentText: '#34D399',
      accentFg: '#FFFFFF',
      chartPrimary: '#10B981',
      chartSecondary: '#38BDF8',
    },
  },
  rose: {
    id: 'rose',
    label: 'Rosa',
    description: 'Acento cálido en tono rosa carmesí',
    swatchHex: '#F43F5E',
    light: {
      accent: '#E11D48',
      accentHover: '#BE123C',
      accentSoft: 'rgba(225, 29, 72, 0.10)',
      accentBorder: 'rgba(225, 29, 72, 0.32)',
      accentText: '#BE123C',
      accentFg: '#FFFFFF',
      chartPrimary: '#E11D48',
      chartSecondary: '#F59E0B',
    },
    dark: {
      accent: '#F43F5E',
      accentHover: '#E11D48',
      accentSoft: 'rgba(244, 63, 94, 0.15)',
      accentBorder: 'rgba(244, 63, 94, 0.40)',
      accentText: '#FB7185',
      accentFg: '#FFFFFF',
      chartPrimary: '#FB7185',
      chartSecondary: '#FBBF24',
    },
  },
  blue: {
    id: 'blue',
    label: 'Azul',
    description: 'Azul cobalto corporativo y nítido',
    swatchHex: '#3B82F6',
    light: {
      accent: '#2563EB',
      accentHover: '#1D4ED8',
      accentSoft: 'rgba(37, 99, 235, 0.10)',
      accentBorder: 'rgba(37, 99, 235, 0.32)',
      accentText: '#1D4ED8',
      accentFg: '#FFFFFF',
      chartPrimary: '#2563EB',
      chartSecondary: '#06B6D4',
    },
    dark: {
      accent: '#3B82F6',
      accentHover: '#2563EB',
      accentSoft: 'rgba(59, 130, 246, 0.15)',
      accentBorder: 'rgba(59, 130, 246, 0.40)',
      accentText: '#60A5FA',
      accentFg: '#FFFFFF',
      chartPrimary: '#60A5FA',
      chartSecondary: '#22D3EE',
    },
  },
  purple: {
    id: 'purple',
    label: 'Morado',
    description: 'Violeta editorial de alto contraste',
    swatchHex: '#8B5CF6',
    light: {
      accent: '#7C3AED',
      accentHover: '#6D28D9',
      accentSoft: 'rgba(124, 58, 237, 0.10)',
      accentBorder: 'rgba(124, 58, 237, 0.32)',
      accentText: '#6D28D9',
      accentFg: '#FFFFFF',
      chartPrimary: '#7C3AED',
      chartSecondary: '#EC4899',
    },
    dark: {
      accent: '#8B5CF6',
      accentHover: '#7C3AED',
      accentSoft: 'rgba(139, 92, 246, 0.16)',
      accentBorder: 'rgba(139, 92, 246, 0.40)',
      accentText: '#A78BFA',
      accentFg: '#FFFFFF',
      chartPrimary: '#A78BFA',
      chartSecondary: '#F472B6',
    },
  },
  neutral: {
    id: 'neutral',
    label: 'Neutro / Oscuro',
    description: 'Monocromo minimalista en grafito',
    swatchHex: '#52525B',
    light: {
      accent: '#18181B',
      accentHover: '#27272A',
      accentSoft: 'rgba(24, 24, 27, 0.08)',
      accentBorder: 'rgba(24, 24, 27, 0.25)',
      accentText: '#18181B',
      accentFg: '#FFFFFF',
      chartPrimary: '#3F3F46',
      chartSecondary: '#71717A',
    },
    dark: {
      accent: '#E4E4E7',
      accentHover: '#D4D4D8',
      accentSoft: 'rgba(228, 228, 231, 0.12)',
      accentBorder: 'rgba(228, 228, 231, 0.30)',
      accentText: '#F4F4F5',
      accentFg: '#09090B',
      chartPrimary: '#E4E4E7',
      chartSecondary: '#A1A1AA',
    },
  },
};

export const ACCENT_THEME_LIST: AccentThemePalette[] = [
  ACCENT_THEMES.emerald,
  ACCENT_THEMES.rose,
  ACCENT_THEMES.blue,
  ACCENT_THEMES.purple,
  ACCENT_THEMES.neutral,
];

export interface WallpaperPresetMeta {
  id: WallpaperPresetId;
  label: string;
  description: string;
  lightBackground: string;
  darkBackground: string;
}

export const WALLPAPER_PRESETS: Record<WallpaperPresetId, WallpaperPresetMeta> = {
  none: {
    id: 'none',
    label: 'Sin fondo',
    description: 'Lienzo sólido sin imagen de fondo',
    lightBackground: 'none',
    darkBackground: 'none',
  },
  aurora: {
    id: 'aurora',
    label: 'Bruma Esmeralda',
    description: 'Luz suave verde y aguamarina',
    lightBackground:
      'radial-gradient(circle at 12% 18%, rgba(16, 185, 129, 0.28), transparent 45%), radial-gradient(circle at 85% 22%, rgba(14, 165, 233, 0.24), transparent 46%), radial-gradient(circle at 50% 85%, rgba(52, 211, 153, 0.20), transparent 50%), linear-gradient(135deg, #ecfdf5 0%, #f0f9ff 100%)',
    darkBackground:
      'radial-gradient(circle at 15% 15%, rgba(16, 185, 129, 0.32), transparent 45%), radial-gradient(circle at 82% 20%, rgba(14, 165, 233, 0.24), transparent 48%), radial-gradient(circle at 48% 88%, rgba(5, 150, 105, 0.22), transparent 52%), linear-gradient(135deg, #061310 0%, #090c14 100%)',
  },
  sunset: {
    id: 'sunset',
    label: 'Horizonte Rosa',
    description: 'Atardecer cálido rosa y ámbar',
    lightBackground:
      'radial-gradient(circle at 18% 20%, rgba(244, 63, 94, 0.26), transparent 46%), radial-gradient(circle at 82% 25%, rgba(245, 158, 11, 0.22), transparent 48%), radial-gradient(circle at 50% 85%, rgba(251, 113, 133, 0.18), transparent 50%), linear-gradient(135deg, #fff1f2 0%, #fffbeb 100%)',
    darkBackground:
      'radial-gradient(circle at 18% 18%, rgba(244, 63, 94, 0.30), transparent 46%), radial-gradient(circle at 84% 24%, rgba(245, 158, 11, 0.22), transparent 48%), radial-gradient(circle at 52% 88%, rgba(190, 18, 60, 0.20), transparent 52%), linear-gradient(135deg, #17090e 0%, #140e0a 100%)',
  },
  ocean: {
    id: 'ocean',
    label: 'Profundidad Azul',
    description: 'Degradado nocturno azul cobalto',
    lightBackground:
      'radial-gradient(circle at 16% 18%, rgba(37, 99, 235, 0.26), transparent 46%), radial-gradient(circle at 85% 26%, rgba(6, 182, 212, 0.24), transparent 48%), radial-gradient(circle at 45% 88%, rgba(99, 102, 241, 0.20), transparent 52%), linear-gradient(135deg, #eff6ff 0%, #ecfeff 100%)',
    darkBackground:
      'radial-gradient(circle at 16% 18%, rgba(37, 99, 235, 0.34), transparent 46%), radial-gradient(circle at 85% 26%, rgba(6, 182, 212, 0.24), transparent 48%), radial-gradient(circle at 45% 88%, rgba(79, 70, 229, 0.24), transparent 52%), linear-gradient(135deg, #070d1c 0%, #06131a 100%)',
  },
  lavender: {
    id: 'lavender',
    label: 'Niebla Violeta',
    description: 'Tonos lavanda y ciruela sutiles',
    lightBackground:
      'radial-gradient(circle at 15% 20%, rgba(124, 58, 237, 0.24), transparent 46%), radial-gradient(circle at 85% 20%, rgba(236, 72, 153, 0.20), transparent 46%), radial-gradient(circle at 50% 85%, rgba(139, 92, 246, 0.18), transparent 52%), linear-gradient(135deg, #f5f3ff 0%, #fdf2f8 100%)',
    darkBackground:
      'radial-gradient(circle at 15% 20%, rgba(124, 58, 237, 0.32), transparent 46%), radial-gradient(circle at 85% 20%, rgba(236, 72, 153, 0.22), transparent 46%), radial-gradient(circle at 50% 85%, rgba(109, 40, 217, 0.24), transparent 52%), linear-gradient(135deg, #10091c 0%, #160914 100%)',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidiana Geométrica',
    description: 'Textura arquitectónica neutra y elegante',
    lightBackground:
      'radial-gradient(circle at 20% 20%, rgba(113, 113, 122, 0.22), transparent 45%), radial-gradient(circle at 80% 80%, rgba(63, 63, 70, 0.18), transparent 50%), repeating-linear-gradient(135deg, rgba(113,113,122,0.06) 0px, rgba(113,113,122,0.06) 1px, transparent 1px, transparent 22px), linear-gradient(135deg, #f4f4f5 0%, #e4e4e7 100%)',
    darkBackground:
      'radial-gradient(circle at 20% 20%, rgba(161, 161, 170, 0.18), transparent 45%), radial-gradient(circle at 80% 80%, rgba(82, 82, 91, 0.22), transparent 50%), repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 22px), linear-gradient(135deg, #09090b 0%, #18181b 100%)',
  },
};

export const WALLPAPER_PRESET_LIST: WallpaperPresetMeta[] = [
  WALLPAPER_PRESETS.none,
  WALLPAPER_PRESETS.aurora,
  WALLPAPER_PRESETS.sunset,
  WALLPAPER_PRESETS.ocean,
  WALLPAPER_PRESETS.lavender,
  WALLPAPER_PRESETS.obsidian,
];

export function applyKuxAccentTheme(themeId: AccentThemeId, mode: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return;
  const palette = ACCENT_THEMES[themeId] ?? ACCENT_THEMES.emerald;
  const tokens = mode === 'dark' ? palette.dark : palette.light;
  const root = document.documentElement;
  root.style.setProperty('--kux-accent', tokens.accent);
  root.style.setProperty('--kux-accent-hover', tokens.accentHover);
  root.style.setProperty('--kux-accent-soft', tokens.accentSoft);
  root.style.setProperty('--kux-accent-border', tokens.accentBorder);
  root.style.setProperty('--kux-accent-text', tokens.accentText);
  root.style.setProperty('--kux-accent-fg', tokens.accentFg);
  root.style.setProperty('--kux-chart-primary', tokens.chartPrimary);
  root.style.setProperty('--kux-chart-secondary', tokens.chartSecondary);
}

export function getActiveChartColors(themeId: AccentThemeId, mode: 'dark' | 'light') {
  const palette = ACCENT_THEMES[themeId] ?? ACCENT_THEMES.emerald;
  return mode === 'dark' ? palette.dark : palette.light;
}
