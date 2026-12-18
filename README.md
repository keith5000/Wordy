# Wordy

Wordy is a desktop writing companion for fast lookups of **synonyms**, **antonyms**, and **definitions**, designed to sit comfortably alongside your word processor. Run it in a web browser or as a standalone desktop app.

## Features

- **Multi-Source Lookups**
  - **Synonyms & Antonyms:** Compares **Thesaurus.com** (first) and **Merriam-Webster** (second) in separated sections, with Datamuse fallback when needed.
  - **Definitions & Examples:** Pulls definitions and usage examples from **Merriam-Webster**, **Dictionary.com**, and **Wiktionary (Free Dictionary API)**.
  - **Phrase & Slang Fallback (Gemini):** When a word, idiom, or slang phrase returns no exact dictionary/thesaurus match—or when fewer than three usage examples are available in Definitions mode—**Google Gemini** provides contextual results.
- **Click-Through Exploration:** Click any word in synonym, antonym, or definition results to inspect it without overwriting what you typed in the search box. Use **Return to `<word>`** or Back/Forward history to jump back.
- **Dictionary Autocomplete & Recent History:** Live word suggestions as you type and a **Recent** dropdown of previously entered terms stored locally in your browser.
- **Light & Dark Themes:** Unobtrusive icon toggle in the footer below results (`localStorage`-persisted).

## How to Install

1. In **Google Chrome** or **Microsoft Edge**, go to [wordy-app.ai.studio](https://wordy-app.ai.studio)
2. Click the **Install** icon on the right side of the address bar (or open the browser menu and select **Cast, save, and share → Install page as app**).
3. Once installed, you can pin Wordy to your taskbar and snap it beside your writing app.

## Keyboard & Mouse Shortcuts

| Input | Action |
| --- | --- |
| Type any letter/character anywhere | Automatically types into the search box |
| `Enter` | Submits the search box regardless of current focus |
| `Esc` | Focuses the search box and clears it |
| `Esc` twice | Clear the screen |
| Paste / `Ctrl-V` / `Cmd-V` | Automatically pastes into the search box regardless of current focus |
| `Alt + ←` / `Alt + →` | Navigate Back / Forward across word & mode history |
| `ArrowUp` / `ArrowDown` / `Tab` | Navigate and accept autocomplete suggestions |

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons
- **Backend:** Node.js, Express, `tsx`, Cheerio (HTML parsing), `@google/genai` (Gemini Interactions API)
- **Desktop Packaging:** Web App Manifest + PNG/ICO icon assets for Chrome/Edge PWA installation
- Built in Google AI Studio

## Local Setup

### Prerequisites

- **Node.js** 22+ (required to run TypeScript directly or via `tsx`)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and set your Gemini API key (used server-side only for phrase/slang fallbacks and missing usage examples):

```bash
cp .env.example .env
```

Environment variables:

- `GEMINI_API_KEY` — Gemini API key for server-side fallbacks
- `PORT` — Optional server port (defaults to `3000`)
- `APP_URL` — Optional hosted URL reference

### 3. Run in Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Type-Check, Build & Run Production

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```



