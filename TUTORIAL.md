# 🚀 LAUNCH TUTORIAL — for people who have never done anything like this

> This guide is written as if you were doing everything for the **first time in your life**.
> You do not need to know programming. You do not need to understand what the commands do.
> Follow the steps exactly, like a recipe, and in about 10 minutes you are playing.
>
> If you get stuck: see the **"COMMON PROBLEMS"** section at the end.

---

## 🎯 What you will get in the end

On your computer, an app will run that:

1. Invents a complete RPG story for you (with missions, characters, secrets)
2. Turns into a **Game Master** you talk to through messages, like WhatsApp
3. Remembers the story and automatically saves every session

Everything runs **on your computer**, for free. The only thing it needs is a free "entry ticket" from Google (you get it at Step 4).

---

## 🧰 What you need before you start

| You need | Why | Cost |
|---|---|---|
| A computer (Windows, Mac, or Linux) | that is where the game runs | — |
| Internet | to download 2 things + the game talks to the AI | — |
| A Google account (Gmail) | for the free ticket from Google | free |
| ~10 minutes of patience | that is how long the first install takes | — |

---

## STEP 1 — Install Node.js (the "engine" that starts the game) ⚙️

1. Open your browser (Chrome, Edge, etc.) and go to: **https://nodejs.org**
2. Press the big recommended button (it says **"LTS"**) — it downloads a file
   named something like `node-v22...-x64.msi`
3. Open the downloaded file (double-click)
4. In the install window, always press **Next → Next → Install → Finish**
   (you do not need to change anything)
5. **Restart your computer** (yes, even if it seems useless — that is how new
   programs become visible everywhere)

✅ **Check:** press the Windows key, type `cmd`, open "Command Prompt",
type `node -v` and Enter. A number like `v22.14.0` should appear.
If it appears — perfect. If it says "not recognized" — restart the computer and try again.

---

## STEP 2 — Download the project 📦

1. Go to the project page on GitHub:
   **https://github.com/LazyTitan0074/pragma-rpg**
2. Press the green **"<> Code"** button
3. In the small menu that opens, press **"Download ZIP"**
4. A file named `pragma-rpg-main.zip` downloads

> ℹ️ On Mac/Linux the same ZIP works — unzip it with a double-click (Mac)
> or right-click → Extract (Linux).

---

## STEP 3 — Unzip it 🔓

1. Find the `pragma-rpg-main.zip` file (usually in **Downloads**)
2. Right-click it → **Extract All...** → press **Extract**
3. You get a folder named `pragma-rpg-main`
4. Move it wherever you want the game to live (recommended: directly in `C:\` or in `Documents`)
   — **avoid a OneDrive-synced Desktop**, sometimes it slows things down

---

## STEP 4 — Get the free "entry ticket" from Google 🔑

The app talks to Google's Gemini artificial intelligence, and Google asks for
a secret key (a long code of letters and digits) so it knows who is using it.

> ℹ️ The app also has backup AI providers you can add later (Groq, Mistral, local Ollama).
> If Gemini goes down or its free quota runs out, generation can continue automatically.
> You only truly need one key to start: the Gemini one.

1. Go to: **https://aistudio.google.com/apikey**
2. Log in with your Google account (if asked)
3. Press the **"Create API key"** button
4. Choose creating it in a new project ("Create API key in new project")
5. A long code is displayed — press the **copy** button (📋) next to it
6. Paste the code somewhere temporary, like Notepad — you use it in the next step

⚠️ Treat the code like a password: do not send it to anyone, do not post it online.

> 💡 **No key yet? No problem.** You can skip ahead after Step 8 and open
> `http://localhost:3000/demo` — five ready-made stories you can load and play
> without any API key. Come back here when you want generating your own campaigns.

---

## STEP 5 — Put the key into the game (the `.env.local` file) 🗝️

Everyone gets this wrong at first, so read carefully.

Windows **hides** file extensions (for example `note.txt`). We will create
a file whose name starts with a dot: `.env.local`. Here is how, mistake-proof:

1. Open the `pragma-rpg-main` folder from Step 3
2. You will see a file named `.env.local.example` — make a **copy** of it in the same
   folder (right-click → Copy, then right-click → Paste)
3. Rename the copy EXACTLY to: `.env.local`
   (right-click it → Rename; delete everything and write only `.env.local`)
   - Windows will warn you "the file may become unusable" → press **Yes**
4. Open the file with **Notepad** (right-click → Open with → Notepad)
5. You will see a line with the text `GEMINI_API_KEY=put_your_key_here_without_quotes`
6. Replace the part after `=` with your code copied at Step 4.
   The line must look like this (the code is an example, yours is different):
   ```
   GEMINI_API_KEY=AIzaSyB1234567890abcdefgHIJKLMNoPQRsTUV
   ```
7. Save (Ctrl+S) and close

✅ **Check:** the `.env.local` file exists in the game folder and contains your key.

---

## STEP 6 — Open the "remote control" (the terminal) inside the game folder 🖥️

The terminal is a black window where you type commands. It sounds complicated, but we
will use only two commands in the whole install.

1. Open the `pragma-rpg-main` folder
2. Click in the top bar of the window (the one with the folder address), delete what is there,
   type exactly `powershell` and press **Enter**
3. A blue/black window opens — that is the terminal, already placed correctly

---

## STEP 7 — Install the game's parts (only once) 🧩

In the terminal window, type exactly:

```
npm install
```

and press Enter. Many lines of text will move for 1–2 minutes.
When it finishes, the last line mentions how many packages were installed.

> 💡 This step is done **only once**, at the first install.

---

## STEP 8 — Start the game 🎮

In the same terminal, type exactly:

```
npm run dev
```

and press Enter. After a few seconds you will see something like:

```
▲ Next.js
- Local: http://localhost:3000
✓ Ready in ...
```

**Leave this window open!** As long as it is open, the game runs.
If you close it, the game stops (you restart it anytime by repeating this step).

---

## STEP 9 — Play! 🏛️

1. Open your browser and go to: **http://localhost:3000**
2. Choose the atmosphere and content level (13+ ... 21+) and press **GENERATE WORLD**
3. After ~10–30 seconds you receive the story → press the big gold button
   **"START THE STORY IN REAL TIME"** (or "PLAY THE CAMPAIGN NOW" for mission campaigns)
4. Write what your character does and press Enter. The Game Master answers you!

Saves are made automatically. You find them under the **📂 SAVED CAMPAIGNS** area
and the **History** page.

---

## 🔄 How to stop and restart the game later

- **Stop:** click in the terminal window and press `Ctrl+C` (or close the window)
- **Start later:** open the game folder → top bar → type `powershell`
  → Enter → type `npm run dev` → Enter → open http://localhost:3000
- No need to repeat `npm install` — only at the first install.

---

## 🆘 COMMON PROBLEMS (and their fix)

| Symptom | Likely cause | Fix |
|---|---|---|
| `'npm' is not recognized...` | Node.js not installed or old terminal | Redo Step 1 and **restart the computer** |
| `http://localhost:3000` does not open | the game is not running | Run `npm run dev` in the terminal (Step 8) and leave the window open |
| `Port 3000 is in use` | another game instance is already running | Close the other terminal windows and try again |
| Generation error: "API key not valid" | the key was copied wrong | Open `.env.local` and check the line (no spaces, no quotes); restart the game |
| `Cannot find module...` at startup | missing parts | Make sure you are in the right folder and run `npm install` |
| Windows Firewall asks at first start | normal, the app listens locally | Press **Allow** (it only runs on your computer) |

---

## 🎁 BONUS — useful things

- **Your saves** live in the browser (localStorage) and in a local database file
  (`data/pragma.db`) inside the game folder, so they survive restarts.
  To move a story to another computer: the **SAVE** / export buttons in the app,
  then **LOAD JSON** on the other PC.
- **Your key never leaves your computer** — it is read only from `.env.local`,
  and that file is never sent anywhere.
- **Game updates:** download the new ZIP (Step 2), unzip it, copy your old
  `.env.local` into the new folder, run `npm install` and `npm run dev`.

---

*Made with care for brave people with no technical experience. If you got this far,
you installed a complete web application by yourself. Well done! 🎉*
