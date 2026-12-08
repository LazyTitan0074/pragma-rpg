// Temele vizuale ale aplicației (Faza 7). Fiecare temă definește un set fix de
// tokeni de culoare consumați de componente prin ThemeContext — nicio componentă
// nu mai poartă culori hardcodate.
//
// Adaugă o temă nouă = adaugi un obiect aici + apare automat în selector.

import { createContext, useContext, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export interface ThemeVars {
  bg: string;
  panel: string;
  gameBg: string;
  modalBg: string;
  bubblePlayer: string;
  bubbleDm: string;
  cardActive: string;
  detailsBg: string;
  dangerBg: string;
  successBg: string;
  btnSecondary: string;
  btnTertiary: string;
  border: string;
  borderSoft: string;
  borderFaint: string;
  gold: string;
  goldBright: string;
  green: string;
  greenText: string;
  greenBrightText: string;
  danger: string;
  dangerText: string;
  textDim: string;
  textDimmer: string;
  textMuted: string;
  textMid: string;
  text: string;
  textBright: string;
  textPlayer: string;
  overlay: string;
}

export interface Theme {
  label: string;
  vars: ThemeVars;
}

export const THEMES: Record<string, Theme> = {
  dark_gold: {
    label: "Dark Gold (clasic)",
    vars: {
      bg: "#1c1b18",
      panel: "#221f1a",
      gameBg: "#181715",
      modalBg: "#1e1c18",
      bubblePlayer: "#26211a",
      bubbleDm: "#1f1d18",
      cardActive: "#24201a",
      detailsBg: "#241f16",
      dangerBg: "#241a1a",
      successBg: "#223326",
      btnSecondary: "#2a251e",
      btnTertiary: "#2a2824",
      border: "#3a3730",
      borderSoft: "#4a3e2b",
      borderFaint: "#2e2a22",
      gold: "#8a6d3b",
      goldBright: "#d4af37",
      green: "#5c7a6b",
      greenText: "#99d6a8",
      greenBrightText: "#b8ebd0",
      danger: "#6b2a2a",
      dangerText: "#e0b3a3",
      textDim: "#c9bd9e",
      textDimmer: "#a89a7a",
      textMuted: "#8a7d5e",
      textMid: "#d1c5a5",
      text: "#e8dfc8",
      textBright: "#f5edd6",
      textPlayer: "#f0ebe1",
      overlay: "rgba(10, 9, 8, 0.85)",
    },
  },

  pergament: {
    label: "Pergament antic",
    vars: {
      bg: "#efe4c9",
      panel: "#f6eed7",
      gameBg: "#f3ead2",
      modalBg: "#faf3e0",
      bubblePlayer: "#ece0c2",
      bubbleDm: "#f4ebd3",
      cardActive: "#f8f0da",
      detailsBg: "#f0e5c8",
      dangerBg: "#f3ded6",
      successBg: "#e4ecd8",
      btnSecondary: "#f1e7cd",
      btnTertiary: "#ede2c6",
      border: "#cdb98f",
      borderSoft: "#b99b62",
      borderFaint: "#dccfa8",
      gold: "#8a5a19",
      goldBright: "#a5711f",
      green: "#4e6b52",
      greenText: "#31543c",
      greenBrightText: "#274434",
      danger: "#8c3b2e",
      dangerText: "#6e2a20",
      textDim: "#5d4d33",
      textDimmer: "#6f5d40",
      textMuted: "#87744f",
      textMid: "#4f4028",
      text: "#3b2f1d",
      textBright: "#2e2313",
      textPlayer: "#33281a",
      overlay: "rgba(60, 45, 20, 0.55)",
    },
  },

  modern_dark: {
    label: "Modern Dark",
    vars: {
      bg: "#121417",
      panel: "#1b1f24",
      gameBg: "#14171b",
      modalBg: "#171b20",
      bubblePlayer: "#232930",
      bubbleDm: "#1d2228",
      cardActive: "#20262d",
      detailsBg: "#20252b",
      dangerBg: "#2a1d1f",
      successBg: "#16281e",
      btnSecondary: "#1f242b",
      btnTertiary: "#21262d",
      border: "#2a3038",
      borderSoft: "#454f5b",
      borderFaint: "#232930",
      gold: "#c9a34a",
      goldBright: "#ecc564",
      green: "#63b79a",
      greenText: "#8fd4bd",
      greenBrightText: "#b2e6d3",
      danger: "#b04a3e",
      dangerText: "#eda49a",
      textDim: "#cbd3da",
      textDimmer: "#aab3bd",
      textMuted: "#8b95a1",
      textMid: "#dbe2e8",
      text: "#e6e9ec",
      textBright: "#f2f5f8",
      textPlayer: "#eef1f4",
      overlay: "rgba(5, 7, 10, 0.85)",
    },
  },

  dark_purple: {
    label: "Dark Purple & Black",
    vars: {
      bg: "#0c0a11",
      panel: "#130f1b",
      gameBg: "#0e0b14",
      modalBg: "#110d18",
      bubblePlayer: "#1c1527",
      bubbleDm: "#161020",
      cardActive: "#191324",
      detailsBg: "#181223",
      dangerBg: "#26141c",
      successBg: "#122019",
      btnSecondary: "#1c1526",
      btnTertiary: "#1e1829",
      border: "#2b2140",
      borderSoft: "#483564",
      borderFaint: "#231b31",
      gold: "#7a58bd",
      goldBright: "#a98ce8",
      green: "#4f8a70",
      greenText: "#87cfb6",
      greenBrightText: "#ade3d1",
      danger: "#96395a",
      dangerText: "#eda0b8",
      textDim: "#c6bed9",
      textDimmer: "#a49aba",
      textMuted: "#82779e",
      textMid: "#d5cde5",
      text: "#e7e2f1",
      textBright: "#f4f0fb",
      textPlayer: "#efeaf8",
      overlay: "rgba(4, 2, 9, 0.88)",
    },
  },

  purpuriu_negru: {
    label: "Purpuriu & Negru Intens",
    vars: {
      bg: "#070509",
      panel: "#120a1f",
      gameBg: "#0a0612",
      modalBg: "#0f0a1a",
      bubblePlayer: "#1f0f2e",
      bubbleDm: "#160a24",
      cardActive: "#1a1030",
      detailsBg: "#140a24",
      dangerBg: "#2a0f1f",
      successBg: "#0f1a14",
      btnSecondary: "#1a0f2e",
      btnTertiary: "#1e1035",
      border: "#2e1048",
      borderSoft: "#6b3bbd",
      borderFaint: "#1e0f33",
      gold: "#a020f0",
      goldBright: "#c77dff",
      green: "#5ee1a6",
      greenText: "#8af0c2",
      greenBrightText: "#b8ffdd",
      danger: "#c02a5a",
      dangerText: "#ffb3c9",
      textDim: "#d8c6ff",
      textDimmer: "#b8a0e0",
      textMuted: "#9a82c2",
      textMid: "#e0d0ff",
      text: "#ece0ff",
      textBright: "#f5eeff",
      textPlayer: "#f0e6ff",
      overlay: "rgba(5, 2, 15, 0.9)",
    },
  },
};

export type ThemeId = keyof typeof THEMES;

// Culorile semantice ale pastilelor de maturitate (Faza 2): verde → roșu închis.
// Intenționat IDENTICE pe toate temele — codifică nivelul (13/16/18/21),
// nu estetica. Folosite în CampaignGenerator + BlankTab + NpcModeTab.
export const MATURITY_COLORS: Record<string, string> = {
  "13": "#5c7a6b",
  "16": "#8a6d3b",
  "18": "#a0622d",
  "21": "#6b2a2a",
};

export const DEFAULT_THEME_ID = "dark_gold";
const THEME_STORAGE_KEY = "pragma_theme_v1";

export const ThemeContext = createContext<ThemeVars>(
  THEMES[DEFAULT_THEME_ID].vars
);

/** Conveniență pentru componente: `const t = useTheme();` */
export function useTheme(): ThemeVars {
  return useContext(ThemeContext);
}

/** Tema salvată în localStorage sau cea implicită. Doar client-side. */
export function loadSavedThemeId(): string {
  try {
    const id = localStorage.getItem(THEME_STORAGE_KEY);
    return id && THEMES[id] ? id : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function saveThemeId(id: string): void {
  try {
    if (THEMES[id]) localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {}
}

/**
 * Temă sincronizată cu localStorage + celelalte tab-uri (12 sep, fix REIA).
 * De ce e nevoie: initializer-ul `useState(loadSavedThemeId)` ratează la
 * prima încărcare full-page (REIA din istoric via `window.location.href`
 * ajunge pe HTML prerenderat dark-gold și rămâne blocat acolo) — garda de
 * montare de mai jos recitește tema imediat ce rulează client-side, fără
 * să aștepte polling-ul de 1s din efectele de sync ale paginilor.
 */
export function useSyncedThemeId(): [string, Dispatch<SetStateAction<string>>] {
  const [themeId, setThemeId] = useState<string>(() => {
    try {
      return loadSavedThemeId();
    } catch {
      return DEFAULT_THEME_ID;
    }
  });
  useEffect(() => {
    try {
      const id = loadSavedThemeId();
      if (id !== themeId && THEMES[id]) setThemeId(id);
    } catch {}
    // o singură dată, la montare — sync-ul continuu rămâne în pagini
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [themeId, setThemeId];
}
