# PRAGMA — RPG Adventure Generator & Simulator

> **In short:** Pragma is a web app that generates interactive RPG adventures on the spot, then plays them with you as an AI Dungeon Master in real time.

## What's in v3.0

- **Live play with an AI Dungeon Master** — turn-by-turn chat that reacts to your choices.
- **Campaign generator** — premise, lore, locations/missions, NPCs, mechanics, and future threads (sandbox / long campaign / one-shot).
- **NPC mode** — load a character sheet as a central NPC played by the DM while you play a separate protagonist.
- **Blank / zero-lore start** — open a scene from just a character sheet.
- **Persistent worlds** — a world bible that carries facts across campaigns.
- **Story memory** — rolling summary + story bible so long sessions stay coherent.
- **Chronicle & relationship graph** — on-demand session chronicle and NPC relationship view.
- **Character creator & library** — create sheets from text, edit them, keep a synced library.
- **Portraits & ambient audio** — optional AI portraits (local SD / Gemini) and per-theme ambient sound.
- **Exports** — JSON, Markdown, Obsidian, Foundry VTT, and print/PDF.
- **Saves & sync** — local saves plus server sync across devices.
- **AI cascade** — multi-provider fallback (Gemini / Groq / Mistral / OpenRouter / local Ollama) with health/ops panels.
- **Content maturity levels** — 13+ / 16+ / 18+ / 21+ applied to generation and play.

## Quick start

> **First time running anything like this?** Follow the step-by-step beginner tutorial: [`TUTORIAL.md`](TUTORIAL.md) — no programming knowledge assumed, ~10 minutes.

1. Install Node.js (LTS).
2. Copy `.env.local.example` to `.env.local` and set your API key(s) (at minimum `GEMINI_API_KEY`).
3. Install and run:

```bash
npm install
npm run dev
```

4. Open `http://localhost:3000`.

## Notes

- `.env.local` contains secrets — never commit or share it.
- The app rate-limits generation/play requests to protect free API quotas.
- Optional local image generation uses an A1111-compatible SD endpoint (`SD_API_URL`).

## License

MIT
