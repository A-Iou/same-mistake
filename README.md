# Same Mistake

> You think you got a pile of questions wrong. It was one thing, over and over.

**Live demo:** https://a-iou.github.io/same-mistake/

Students revising for a Linux systems course collect dozens of wrong answers and learn almost nothing
from them, because each mistake is reviewed in isolation. Same Mistake reads your mistakes
*against each other* and names the single habit that produced several of them.

The preset knowledge tree covers 27 topics from a real Linux systems final exam, but you can log
questions from any subject: unfamiliar topics get their own nodes, and clustering compares
mechanisms rather than subjects, so the same habit is caught even across courses.

## What it does

1. You log a question you got wrong, what you answered, and your own guess at why.
2. Each mistake is diagnosed into one of five error patterns, plus two separate descriptions:
   a `concreteDetail` for this question, and an abstracted `mechanism` with all
   question-specific nouns stripped out.
3. When a new mistake arrives, its `mechanism` is compared semantically against the
   mechanisms of the other mistakes — no `errorPattern` pre-filter, because the same
   habit gets labelled differently from one question to the next. Grouping by a label
   alone would be a `GROUP BY`; the judgement that matters is whether two differently-
   worded mechanisms describe the same root cause.
4. Once two or more mistakes are confirmed to share a root cause, an insight appears:
   not "you have 3 boundary errors" but "your 3 boundary errors are all the same thing:
   you act on input without checking it exists".

## Running it

```bash
npm install
npm run dev                  # http://localhost:3000
```

## Model provider

The site is exported as a **static site** (GitHub Pages), so there is no server to hold API
keys. The hosted demo ships with build-time provider defaults (base64-encoded in the bundle)
so it works out of the box. Open **Settings** in the top-right corner to override the base
URL, model and API key with your own — saved only in this browser's `localStorage`.

Providers are called directly from the browser (CORS-enabled OpenAI-compatible endpoints).
A fallback provider is used automatically when the primary one rate-limits or returns an
empty completion.

## Building the static site

```bash
NEXT_PUBLIC_BASE_PATH=/same-mistake \
NEXT_PUBLIC_PRIMARY_API_KEY_B64=<base64> \
NEXT_PUBLIC_FALLBACK_API_KEY_B64=<base64> \
npm run build   # emits ./out
```

Copy `out/` to `docs/` and push — GitHub Pages serves `main` → `/docs`.

## Design decisions

**Mistakes never leave your browser.** Everything is stored in `localStorage`; there is no
database, no account system and no server. Exam mistakes are sensitive, and a hackathon
project has no business collecting them.

**A failed diagnosis stays failed.** When every provider is exhausted the request returns a
retryable error and the mistake is marked `failed` in the UI. Inventing a plausible
`errorPattern` would silently poison the clustering, so the code never falls back to a guess.

**Confidence is shown, not hidden.** Diagnoses below 50% confidence are flagged, and the model
is required to state what information was missing. When the evidence contradicts your own guess
at the cause, the UI says so rather than quietly overriding you.

**Clustering is incremental.** Only the new mistake is compared against existing insights, so
groupings stay stable instead of being reshuffled on every page load, and one logged mistake
costs one short model call.

## Knowledge base

The 27 knowledge nodes in `lib/knowledge-tree.ts` were derived from a real Linux systems final
exam paper, across six areas: users and permissions, task scheduling, files and directories,
processes and jobs, shell scripting, and Makefiles.

## Stack

Next.js 15 (App Router), React 19, TypeScript, lucide-react. No database, no auth, no state
library.

## Cost

Each logged mistake costs one diagnosis call and at most one clustering call, roughly 2-3k
tokens combined. On a free-tier endpoint the running cost of the deployed app is zero.
