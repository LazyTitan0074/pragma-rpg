// Soundtrack per temă (01 sep 2026) — mapare temă → URL ambient (gratuit, CC0)
// URL-urile sunt placeholder Pixabay CC0; userul poate pune propriile .mp3 în /public/sounds/

export const THEME_SOUNDS: Record<string, string> = {
  dark_gold: "https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3?filename=ambient-piano-112199.mp3",
  pergament: "https://cdn.pixabay.com/download/audio/2021/08/04/audio_0625c1539c.mp3?filename=ambient-background-9949.mp3",
  modern_dark: "https://cdn.pixabay.com/download/audio/2022/10/30/audio_8ef11c7db3.mp3?filename=ambient-111241.mp3",
  mov_inchis: "https://cdn.pixabay.com/download/audio/2022/03/24/audio_119bfae3f9.mp3?filename=lofi-ambient-112191.mp3",
  purpuriu_negru: "https://cdn.pixabay.com/download/audio/2021/11/01/audio_00fa5593f3.mp3?filename=ambient-atmosphere-9411.mp3",
};

export function soundForTheme(themeId: string): string | null {
  return THEME_SOUNDS[themeId] || THEME_SOUNDS.dark_gold || null;
}
