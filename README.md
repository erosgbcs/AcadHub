# AcadHub

A study workspace that turns your notes into summaries, flashcards, and practice quizzes. It also includes a calendar, a subject library, an AI study chat, a community space, and a browser-based file converter. Installable as a PWA.

## Features

- **AI Reviewer**: paste notes or upload a file (PDF, DOCX, PPTX, images via OCR) and get:
  - a summary,
  - flashcards that show the **definition first**; flip to reveal the term,
  - a quiz with True/False, Identification, Multiple choice, and Enumeration questions. Identification questions are **definition-first**: you get the description and name the term.
- **Quiz tools**: filter by question type, track your score, and **delete questions** you don't want (tap the trash icon twice to confirm). Deleting from a saved reviewer updates your library.
- **Library**: save reviewers locally, sync them to your account, and share them.
- **Test My Limits**: generate a test from your notes at easy, medium, or hard difficulty.
- **Notes, Calendar, Subject Library**: organize notes and deadlines, and keep files per subject in local storage (IndexedDB) with automatic backups.
- **Study Chat**: ask questions about your material.
- **Community**: share and discover public study materials.
- **File converter** (runs in the browser): Images to PDF, DOCX to PDF, PDF to images (ZIP), PDF to DOCX. DOCX conversions keep readable text, not the original layout.
- **AI fallback**: generation tries Gemini first and falls back to Groq. If no AI provider is available, a local NLP generator still produces basic materials.

## Tech stack

| Part | What it uses |
| --- | --- |
| Frontend | Plain HTML/CSS/JS, Tailwind CSS, Font Awesome, service worker (`sw.js`) |
| Backend | Python, FastAPI (`main.py`, served on Vercel through `api/index.py`) |
| AI | Google Gemini, Groq |
| Accounts and sync | Firebase Auth and Firestore (rules in `firestore.rules`) |
| Document parsing | pypdf, python-docx, python-pptx |

## Project layout

```
index.html / landing.html   App shell and landing page
core.js                     Config, auth, API calls, generation flow
study.js                    Flashcards, quiz rendering, study mode, library saving
app.js                      Initialization, library list, migrations
tools.js                    Subject library and file converter
social.js / social.css      Community features
main.py                     FastAPI backend (also imported by api/index.py)
firestore.rules             Firestore security rules
vercel.json                 Vercel routing (/api/* -> api/index.py)
```

## Backend API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check and usage limits |
| POST | `/api/generate-reviewer` | Summary, flashcards, and quiz from notes |
| POST | `/api/generate-test` | Test generation |
| POST | `/api/chat` | Study chat |
| POST | `/api/flashcards`, `/api/quiz` | Flashcards or quiz only |
| POST | `/api/enrich` | Enrich generated material |

## Getting started

### Backend

```bash
pip install -r requirements.txt
export GEMINI_API_KEY=your-key
export GROQ_API_KEY=your-key
uvicorn main:app --reload --port 8000
```

### Frontend

Serve the project folder with any static server:

```bash
python -m http.server 5500
```

When opened from localhost, the frontend calls the API at `http://127.0.0.1:8000`. To point it elsewhere, set `window.ACADHUB_API_URL` before `core.js` loads.

### Tailwind

If you change styles in `input.css` or add new utility classes, rebuild the CSS:

```bash
npm install
npx @tailwindcss/cli -i input.css -o tailwind-build.css
```

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | One of the two AI keys | Primary AI provider |
| `GROQ_API_KEY` | One of the two AI keys | Fallback AI provider |
| `GEMINI_MODEL` | No | Override the Gemini model |
| `GROQ_MODEL` | No | Override the Groq model |
| `DEFAULT_DAILY_LIMIT` | No | Daily AI requests per user (default 20) |
| `ADMIN_EMAIL` | No | Account treated as admin |
| `FIREBASE_SERVICE_ACCOUNT` | No | Service account JSON for usage tracking; limits are disabled without it |

Never commit API keys or the Firebase service account. `.env*` is already in `.gitignore`.

## Deployment

The project deploys to Vercel. `vercel.json` routes `/api/*` to `api/index.py` with a 60-second function limit. Add the environment variables above in your Vercel project settings.

When you change `study.js`, `app.js`, `core.js`, or `style.css`, bump the `?v=` number on its tag in `index.html` so browsers pick up the new file.
