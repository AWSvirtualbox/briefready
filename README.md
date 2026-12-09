# BriefReady

Evidence-anchored client brief reviewer that converts unstructured client messages (WhatsApp chats, emails, DMs) into clause-indexed requirements, missing-decision audits, editable deliverables checklists, and prioritized client clarification questions without assuming unstated facts.

## Core Features

- **Project Presets & Sample Briefs:** Audits 5 core project pillars (`pages_scope`, `core_features`, `content_owner`, `deadline`, `definition_of_done`) across 4 presets (`general`, `marketing_site`, `web_app_mvp`, `ecommerce`), adding domain-specific pillars for visual references, authentication/roles, cloud/database ownership, product catalog size, payment gateways, and shipping rules. Includes 3 built-in sample briefs for instant testing.
- **Deterministic Clause Indexing & Vague-Term Scanning:** Segments normalized client text into sequential `[C1]`, `[C2]`, … clauses with exact character offsets (`startOffset`, `endOffset`) and pre-scans for subjective design adjectives, vague urgency, open-ended scope phrasing, and conditional language.
- **Three-Layer Verification Pipeline:** Combines schema-constrained Gemini extraction anchored to integer `clause_ids` (Pass 1), an adversarial assumption audit of candidate `Confirmed` claims (Pass 2), and a deterministic post-processing guardrail that reconstructs verbatim quotes and blocks ungrounded or subjective claims from entering confirmed scope.
- **Model Cascade & Deterministic Offline Fallback:** Automatically retries retryable Gemini errors (`429`, `502`, `503`, `504`) across a fallback model chain within a 12-second cascade budget, and degrades to a deterministic offline analyzer (`runOfflineFallback`) when `MOCK_AI=true`, `GEMINI_API_KEY` is missing, or upstream APIs fail.
- **Interactive Split-Screen Review Workspace:** Pairs an indexed `SourcePane` with structured review buckets (`Confirmed`, `Unclear`, `Missing Decisions`), bidirectional `[C#]` clause spotlighting, and mobile Source/Review tab switching.
- **Human-in-the-Loop (HITL) Triage & Undo:** Routes conditional requirements (`Needs_User_Call`) to a triage bar where users confirm Phase 1 inclusion or convert items into client questions, backed by a lossless per-item undo stack.
- **Live Clarity Score & Inline Editing:** Recalculates a deterministic `0–100` Clarity Score (`Low Risk`, `Moderate Risk`, `High Scope Creep Risk`) on the client with zero extra API calls as users triage items or resolve `To be confirmed` decisions inline. Supports full CRUD and completion toggles on the deliverables checklist and `P1`/`P2`/`P3` client questions.
- **Audit Inspector & Multi-Format Exports:** Displays clause offsets, Pass 1/Pass 2 metrics, and adversarial audit decisions in `AuditInspectorModal`. Copies structured briefs or client outreach directly to clipboard as Markdown (`.md`), plain text, WhatsApp messages, or formatted emails with subject lines.
- **Local-First Persistence & Theming:** Auto-saves the active workspace to `localStorage` (`briefready_workspace_v1`), persists light/dark theme preference (`briefready_theme`), provides a one-click `Clear Local Data` reset, and supports `Ctrl/Cmd + Enter` to trigger analysis.

## Tech Stack

| Layer | Technology | Version / Package |
|---|---|---|
| Framework | Next.js (App Router + Turbopack) | `next@16.5.0` |
| UI Runtime | React & React DOM | `react@19.3.1`, `react-dom@19.3.1` |
| Language | TypeScript (strict mode) | `typescript@^5` |
| Styling | Tailwind CSS + Turbopack CSS loader | `tailwindcss@4.3.3`, `@tailwindcss/turbopack@4.3.3` |
| Icons & Fonts | Lucide React, `next/font/google` (`Inter`, `JetBrains_Mono`) | `lucide-react@^1.88.0` |
| AI SDK | Google GenAI SDK | `@google/genai@^3.7.0` |
| Testing & QA | Vitest, Vite, `tsx` | `vitest@^3.0.5`, `vite@^8.4.2`, `tsx@^4.19.2` |
| Linting | ESLint + Next.js Core Web Vitals & TS rules | `eslint@^10`, `eslint-config-next@16.5.0` |
| Storage | Browser `localStorage` (no backend database) | `briefready_workspace_v1`, `briefready_theme` |

## Architecture & Core Logic

### 1. API Request Lifecycle (`/api/analyze`)

- `GET /api/analyze`: Returns service health, active `mockMode` flag, configured model name, and `MAX_INPUT_CHARS` (`8000`).
- `POST /api/analyze` (`maxDuration = 60`):
  1. Applies an in-memory per-IP sliding-window rate limiter (`25` requests per `60,000 ms`, reading `x-forwarded-for` / `x-real-ip`).
  2. Normalizes line endings (`\r\n` and `\r` to `\n`), trims outer whitespace, and validates input length (`5` to `8,000` characters) and `presetId` (defaults to `'general'`).
  3. Routes execution based on configuration:
     - `MOCK_AI=true` -> runs `runOfflineFallback` with `mode: 'mock'`.
     - Missing or placeholder `GEMINI_API_KEY` -> runs `runOfflineFallback` with `mode: 'offline_fallback'`.
     - Live key present -> tokenizes clauses, scans vague terms, and iterates through deduplicated model candidates (`[GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash']`). Retryable errors (`429`, `502`, `503`, `504`) advance to the next candidate unless `MAX_CASCADE_BUDGET_MS` (`12,000 ms`) has elapsed. Any unrecovered failure falls back to `runOfflineFallback` and returns HTTP `200` with a transparent `meta.warning`.

### 2. Three-Layer Verification Pipeline

1. **Layer 1 — Deterministic Indexing & Constrained Extraction (`tokenizer.ts`, `gemini.ts`)**
   - `tokenizeClauses` splits normalized input on newlines, semicolons, and sentence boundaries while preserving abbreviations (e.g., `e.g.`, `dr.`, `etc.`), numbered list prefixes, and subdividing spans longer than `140` characters at conjunction/dash boundaries.
   - `scanVagueTerms` runs word-boundary regex matching across 4 categories (`subjective_design`, `vague_urgency`, `ambiguous_scope`, `conditional`) and deduplicates overlapping hits.
   - Gemini Pass 1 runs at `temperature: 0.1` (`22,000 ms` timeout) with `responseMimeType: 'application/json'` and a strict `responseSchema` requiring 1-based integer `clause_ids` instead of free-typed quotes.

2. **Layer 2 — Adversarial Assumption Audit & Deterministic Guardrails (`gemini.ts`, `guardrail.ts`)**
   - Gemini Pass 2 audits only candidate `Confirmed` requirements against the indexed clauses and emits per-item verdicts (`kept`, `demoted_to_unclear`, `demoted_to_triage`, `stripped`). If Pass 2 fails on the active model, it retries once on a backup model (`GEMINI_FALLBACK_MODEL` or `'gemini-3.5-flash-lite'`) before continuing to deterministic guardrails.
   - `applyGuardrails` enforces hard invariants in code for both live AI and offline modes:
     - Drops any requirement with zero valid integer `clause_ids` in `[1..clauses.length]`.
     - Reconstructs `quotes` verbatim from `clauses[id].text`.
     - Demotes `Confirmed` timelines/deadlines lacking a concrete calendar or duration anchor (`CONCRETE_TIME_ANCHOR_REGEX`) to `Unclear`.
     - Routes conditional wording (`CONDITIONAL_STATEMENT_REGEX` or conditional clause hits) into `Needs_User_Call`.
     - Guarantees all uncovered non-conditional vague hits appear under `Unclear`.
     - Audits all pillars in the selected preset and injects uncovered pillars into `missingDecisions` with `value: 'To be confirmed'`.
     - Deduplicates deliverables (demoting any deliverable without valid `clause_ids` to `'To be confirmed'`) and sorts/caps client questions to at most `8` (`P1` -> `P2` -> `P3`).

3. **Layer 3 — Clarity Score & Client-Side State (`guardrail.ts`, `page.tsx`)**
   - `calculateClarityScore` computes a deterministic `0–100` score shared by backend and frontend:
     - `70%` weight: confirmed preset pillar ratio (`confirmedPillars / totalPillars * 70`).
     - `30%` weight: `30 - min(20, unclearCount * 5) - min(10, pendingTriageCount * 5)`.
     - Guard: if both `confirmedReqCount` and `confirmedPillars` are `0`, the score is capped at `min(20, round(clarityBonus * 0.5))`.
     - Risk bands: `>= 75` (`Low Risk`), `>= 45` (`Moderate Risk`), `< 45` (`High Scope Creep Risk`).
   - Workspace state (`rawInput`, `presetId`, `result`, `triageUndoStack`, `isComposerCollapsed`, `savedAt`) is persisted as versioned JSON under `briefready_workspace_v1`.

## Project Structure

```text
.
├── .env.example                           # Environment variable template (safe for Git)
├── eslint.config.mjs                      # ESLint flat config (Next Core Web Vitals + TS)
├── next.config.ts                         # Next.js 16 config (cacheComponents, partialPrefetching, Turbopack Tailwind loader)
├── package.json                           # Dependencies and dev/build/test/QA scripts
├── tsconfig.json                          # Strict TypeScript config with @/* -> ./src/* path alias
├── vitest.config.ts                       # Vitest node test configuration
├── src/
│   ├── app/
│   │   ├── api/analyze/route.ts           # GET health check & POST analysis endpoint with rate limit + model cascade
│   │   ├── globals.css                    # Tailwind v4 entrypoint, dark variant, clause spotlight animation
│   │   ├── layout.tsx                     # Root HTML layout, Inter & JetBrains Mono fonts, page metadata
│   │   └── page.tsx                       # Main client workspace, localStorage sync, HITL triage, exports
│   ├── components/
│   │   ├── AuditInspectorModal.tsx        # Modal inspecting clause indexing and Pass 2 adversarial audit logs
│   │   ├── BucketSection.tsx              # Confirmed, Unclear, and inline-editable Missing Decisions sections
│   │   ├── ClientQuestions.tsx            # Prioritized P1/P2/P3 client questions with inline CRUD and copy actions
│   │   ├── DeliverablesChecklist.tsx      # Interactive checklist with add/edit/delete/complete controls
│   │   ├── Header.tsx                     # Clarity summary, export dropdown, Clear Local Data, and dark mode toggle
│   │   ├── HitleTriageBar.tsx             # HITL triage controls for conditional items with per-item Undo
│   │   ├── InputComposer.tsx              # Preset selector, sample brief loaders, textarea, and analyze trigger
│   │   └── SourcePane.tsx                 # Indexed [C#] source view with vague-term badges and spotlight sync
│   └── lib/
│       ├── exporter.ts                    # Formatters for Markdown, plain text, WhatsApp, email + clipboard helper
│       ├── fallback.ts                    # Deterministic offline & mock analyzer sharing applyGuardrails
│       ├── gemini.ts                      # Dual-pass @google/genai structured extraction & adversarial auditor
│       ├── guardrail.ts                   # Deterministic invariants, pillar auditor, and Clarity Score engine
│       ├── presets.ts                     # 4 project presets and pillar detection rules
│       ├── samples.ts                     # 3 realistic sample client requests
│       ├── tokenizer.ts                   # Input normalization, clause offset tokenizer, and vague-term scanner
│       └── types.ts                       # Shared TypeScript interfaces for clauses, requirements, audits, and API payloads
└── tests/
    ├── adversarial-benchmark.ts           # 15-case CLI QA benchmark runner (offline & live HTTP modes)
    └── guardrail.test.ts                  # 11 Vitest unit tests covering tokenizer, guardrails, and Clarity Score
```

## Getting Started

### Prerequisites

- **Node.js 20+** (aligned with `@types/node: ^20` and `next@16.5.0`)
- **npm** (lockfile is `package-lock.json`)
- A **Google AI Studio Gemini API key** (optional if running with `MOCK_AI=true` or offline fallback)

### Installation & Local Setup

1. Clone the repository and enter the project directory.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `.env.local` from `.env.example`:
   ```bash
   cp .env.example .env.local
   ```
   Edit `.env.local` to add your real `GEMINI_API_KEY` (or set `MOCK_AI=true` for zero-credit local UI development).
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` in your browser.

### Environment Variables

| Variable Name | Required | Purpose | Example Value |
|---|---|---|---|
| `GEMINI_API_KEY` | Required for live AI (optional in mock/offline mode) | API key passed to `@google/genai` (`GoogleGenAI`) for Pass 1 extraction and Pass 2 auditing. If unset, `/api/analyze` falls back to deterministic offline analysis. | `AIzaSy...` |
| `GEMINI_MODEL` | Optional | Primary Gemini model prepended to the cascade in `route.ts` and used as default primary in `gemini.ts` (defaults to `gemini-3.8-flash` in `gemini.ts`; `GET /api/analyze` falls back to `gemini-3.5-flash-lite` if unset). | `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODEL` | Optional | Secondary Gemini model used inside `src/lib/gemini.ts` for Pass 2 retry or standalone fallback (defaults to `gemini-3.5-flash-lite`). | `gemini-3.5-flash-lite` |
| `MOCK_AI` | Optional | Set to `true` to bypass Gemini API calls completely and execute `runOfflineFallback` in `mock` mode. Defaults to `false`. | `false` |

### External Service Setup (Google Gemini API)

1. Generate an API key in Google AI Studio.
2. Place it in `.env.local` under `GEMINI_API_KEY` (`.env*` is gitignored except `.env.example`; never commit real keys).
3. No OAuth redirect URIs, webhooks, or external databases are used.

## Available Scripts & Verification

| Command | Action |
|---|---|
| `npm run dev` | Starts the Next.js development server at `http://localhost:3000`. |
| `npm run build` | Builds the production Next.js bundle. |
| `npm run start` | Runs the production server from the built `.next` output. |
| `npm run lint` | Runs ESLint across the repository. |
| `npm test` | Runs all 11 Vitest unit tests in `tests/guardrail.test.ts`. |
| `npm run test:watch` | Runs Vitest in interactive watch mode. |
| `npm run qa:offline` | Runs the 15-case adversarial benchmark (`C01`–`C15`) directly against `runOfflineFallback` with zero API calls. |
| `npm run qa:live` | Runs the 15-case adversarial benchmark via HTTP `POST` against `http://localhost:3000/api/analyze`. |

### Adversarial Benchmark CLI Options

`tests/adversarial-benchmark.ts` accepts optional CLI flags (pass after `--` with npm, or directly via `npx tsx`):

```bash
# Run offline benchmark and save Markdown report
npx tsx tests/adversarial-benchmark.ts --mode=offline --out=benchmark-offline.md

# Run live benchmark against a custom URL with a custom inter-request delay (ms)
npx tsx tests/adversarial-benchmark.ts --mode=live --url=http://localhost:3000/api/analyze --delay=3000 --out=benchmark-live.md
```

The benchmark verifies exact character-offset slicing, zero invalid `clause_id` citations, verbatim quote grounding, 100% preset pillar coverage, vague-deadline blocking, low scoring on under-specified inputs, and prompt-injection score resistance.

## Design Decisions & Constraints

- **Integer Clause Pointers Over Free-Typed Quotes:** The LLM schema never accepts free-text quote strings. Pass 1 and Pass 2 reference 1-based integer `clause_ids`, and `applyGuardrails` reconstructs quotes verbatim from `clauses[id].text`, preventing paraphrased or fabricated citations.
- **Shared Guardrail Parity Between Live and Offline Modes:** Both `runDualPassGeminiAnalysis` and `runOfflineFallback` route through `applyGuardrails` and `calculateClarityScore`, ensuring identical schema guarantees, pillar checks, and risk math even when Gemini is unreachable.
- **Stateless Serverless Rate Limiter:** `/api/analyze` uses an in-memory `Map` (`25` req / `60s` per IP) to avoid adding an external database or Redis dependency. Limits reset on cold starts and are scoped per serverless instance.
- **Latency & Input Bounds:** Client messages are capped at `8,000` characters (`MAX_INPUT_CHARS`). Each Gemini pass has a `22,000 ms` timeout, multi-model fallback stops starting new retries after `12,000 ms` (`MAX_CASCADE_BUDGET_MS`), and the route declares `maxDuration = 60` to prevent serverless gateway timeouts.
- **Local-First Browser Storage:** No accounts, authentication, or backend persistence exist; drafts stay in the user's browser under `localStorage` (`briefready_workspace_v1`) and can be wiped at any time via `Clear Local Data`.
- **Next.js 16 Config:** `next.config.ts` enables `cacheComponents: true`, `partialPrefetching: true`, and explicit `@tailwindcss/turbopack` CSS loader rules.
- **Scoping Aid Only:** BriefReady is designed as a technical scoping and clarification tool, not legal or contractual counsel.

## Deployment

BriefReady is configured for standard Next.js hosting (such as Vercel):

1. Verify linting, tests, and production build locally:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
2. Deploy the repository to your Node.js/Next.js host (or connect directly in Vercel).
3. Configure environment variables in your hosting dashboard:
   - `GEMINI_API_KEY` (required for live analysis)
   - `GEMINI_MODEL` (optional, e.g., `gemini-3.8-flash`)
   - `GEMINI_FALLBACK_MODEL` (optional, e.g., `gemini-3.5-flash-lite`)
   - `MOCK_AI=false`
4. Ensure your platform honors `export const maxDuration = 60` in `src/app/api/analyze/route.ts` if running dual-pass live Gemini calls on serverless functions.
