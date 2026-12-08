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
2. Copy `.env.local.example` to `.env.local` and set the API key(s) for whichever providers you want to use — see [AI providers](#ai-providers--use-all-of-them-or-only-the-ones-you-want) below. All of them are optional; with none set, only local Ollama (if running) is available.
3. Install and run:

```bash
npm install
npm run dev
```

4. Open `http://localhost:3000`.

## AI providers — use all of them, or only the ones you want

Generation and live play run through a **fallback cascade**: the app tries each
configured provider in order, and if one fails (timeout, quota, error) it moves
to the next automatically. **Every provider is optional** — a provider with no
API key set is simply skipped. You can run with a single provider, several, or
all of them.

| Order | Provider | Set this in `.env.local` | Notes |
|---|---|---|---|
| 1 | Groq | `GROQ_API_KEY`, optional `GROQ_MODELS`, `GROQ_TIMEOUT_MS` | Fastest first stop; 4096-token output cap |
| 2 | Mistral | `MISTRAL_API_KEY`, optional `MISTRAL_MODELS`, `MISTRAL_TIMEOUT_MS` | 8192-token cap, good for long campaigns |
| 3 | OpenRouter | `OPENROUTER_API_KEY`, optional `OPENROUTER_MODELS`, `OPENROUTER_TIMEOUT_MS` | Access to many models behind one key |
| 4 | Gemini | `GEMINI_API_KEY`, optional `GEMINI_TIMEOUT_MS`, `GEMINI_BASE_URL` | **13+/16+ only — see below** |
| 5 | Ollama (local) | nothing required; optional `OLLAMA_URL`, `OLLAMA_MODEL` | Last safety net, no API key, runs on your machine |

### ⚠️ The Gemini rule (important)

Gemini participates **only at the 13+ and 16+ maturity levels**. Its content
policies can silently block adult scenes, so for 18+/21+ content — and whenever
the maturity level is missing or unrecognized — Gemini is excluded from the
cascade entirely, no matter what the client sends.

What this means for you:

- **Gemini-only setup:** works fully at 13+/16+, but 18+/21+ generations have
  no provider left and will fail. Add at least one of Groq / Mistral /
  OpenRouter (or local Ollama) if you want adult content.
- **Adult content (18+/21+):** always goes Groq → Mistral → OpenRouter →
  Ollama. Gemini is never called.
- The Gemini **model list is chosen by the app per route** (fast "lite" models
  first); you only provide the key. Image models for portraits have their own
  optional list: `GEMINI_IMAGE_MODELS`.

### Examples

Minimal setup — Gemini only (13+/16+ only):

```env
GEMINI_API_KEY=your_key_here
```

All cloud providers + local fallback (recommended):

```env
GEMINI_API_KEY=your_key_here
GROQ_API_KEY=your_key_here
MISTRAL_API_KEY=your_key_here
OPENROUTER_API_KEY=your_key_here
# OLLAMA_URL=http://localhost:11434        (default)
# OLLAMA_MODEL=qwen2.5:7b                  (a stronger local model helps)
```

Fully local, no cloud keys at all — install [Ollama](https://ollama.com), pull a
model, and set only:

```env
OLLAMA_MODEL=qwen2.5:7b
```

Local-only works, but expect slower answers and weaker prose than the cloud
providers. You can also pick your own models per provider with a comma-separated
list, e.g. `GROQ_MODELS=model-a,model-b`, and point any cloud provider at a
custom OpenAI-compatible endpoint with `GROQ_BASE_URL` / `MISTRAL_BASE_URL` /
`OPENROUTER_BASE_URL`.

> Full list of settings with defaults: see [`.env.local.example`](.env.local.example).

## Notes

- `.env.local` contains secrets — never commit or share it.
- The app rate-limits generation/play requests to protect free API quotas.
- Optional local image generation uses an A1111-compatible SD endpoint (`SD_API_URL`).

## License

MIT
