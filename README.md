# BriefReady

Evidence-anchored client brief reviewer that converts unstructured client messages (WhatsApp exports, emails, DMs, and Hinglish chats) into clause-indexed scope, missing-decision audits, multi-turn diff reconciliations, client reply drafts, URL-encoded snapshots, and printable A4 scope sheets without assuming unstated requirements.

**Live Demo:** [briefready-three-pied.vercel.app](https://briefready-three-pied.vercel.app)

![BriefReady landing page](docs/screenshots/hero-light.png)

## Core Features

- **5 Domain Presets & Auto-Classification:** Audits 5 universal pillars (`pages_scope`, `core_features`, `content_owner`, `deadline`, `definition_of_done`) across `general`, `marketing_site`, `web_app_mvp`, `ecommerce`, and `service_booking`. Automatically selects the closest preset using weighted domain-intent clusters where payment keywords (`Razorpay`, `UPI`, `Stripe`) assist an already-anchored domain and never classify a booking brief as `ecommerce`.
- **Customizable Scoping Rubrics:** Lets users toggle checks, adjust per-pillar clarity weights (`1x`–`5x`), edit detection keywords and default questions, create custom pillars, or reset to defaults via `PresetEditorModal` (persisted in `localStorage` under `briefready:presets:v1` with automatic corruption recovery).
- **WhatsApp, Hinglish & INR Pre-Scanning:** Strips WhatsApp timestamps, sender prefixes, `"Forwarded"` lines, and `<Media omitted>` noise while preserving inline slot timings and exact character offsets. Parses INR project budgets (`15k-18k`, `1.2L`, `₹45,000`) separately from transactional fees (`₹500`) and flags Hinglish pending cues (`kal tak bhej dunga`, `KYC abhi pending hai`), vague urgency (`jaldi`, `fatafat`), and conditional phrasing (`shayad`, `agar possible ho`).
- **Three-Layer Turn 1 Verification Pipeline:** Combines integer-indexed Gemini extraction (Pass 1), an Adversarial Assumption Auditor separating client ambiguity from Pass 1 extractor overreach (Pass 2), and a deterministic guardrail (`applyGuardrails`) that reconstructs verbatim quotes, detects post-build stakeholder/revision traps, routes unverified client prerequisites out of HITL triage and deliverables, and enforces priority-floored, topic-deduplicated client questions.
- **Multi-Turn Client-Reply Merge & Diff Reconciliation (Turn 2+):** Accepts follow-up client replies (`ClientReplyComposer`), verifies every `evidenceQuote` verbatim against the reply, keeps Hinglish/English deferred promises (`"Friday tak logo de dunga"`) as `partial` rather than `resolved`, detects budget/timeline conflicts and 14 categories of unpriced net-new scope creep (e.g., admin dashboards, mobile apps, analytics), maintains per-turn history with `Undo Last Merge`, and regenerates Turn 2+ follow-up replies in **Crisp English** or **Friendly Hinglish**.
- **2-Tab Split-Screen Workspace:** Pairs an editable `SourcePane` (dotted vague-term underlines, hover/tap risk hints, bidirectional clause spotlighting) with **Scope & Risks** (HITL `Needs your call` triage with per-item Undo, inline-editable `Missing details`, `Vague & risky requests`, `Confirmed scope` with explicit `Out of scope` partitioning and 5 engineering complexity badges) and **Client Reply** (live WhatsApp/Email preview, optional `Setup & Content` and `Design References` switches, inline question CRUD, and collapsible resolved questions).
- **Zero-Backend URL Sharing & A4 Print/PDF Export:** Compresses snapshots into `#b=...` URL hashes via `lz-string` in **Client-Safe View** (default; strips internal risk notes, scope-creep alerts, vague hits, audit logs, and `[C#]`/`P1`/snake_case tags) or **Full Audit View** with a 3-tier URL length budget, read-only `Clone to Workspace`, corrupted-link recovery, and a print-only A4 proposal sheet (`PrintableBriefSheet`) with client sign-off lines.
- **Model Cascade & Deterministic Offline Parity:** Retries transient Gemini failures (`429`, `502`, `503`, `504`) across a fallback model chain within a `12,000 ms` cascade budget, degrading to deterministic offline analyzers (`runOfflineFallback` / `runOfflineMergeFallback`) that run through the same guardrails, diff engine, and clarity score formula.

## Product Walkthrough

### Scope Audit & Risk Triage
Underlines vague terms in the original message, calculates a weighted clarity score, flags tentative features for triage, and tracks missing decisions.

![BriefReady scope audit and risk triage](docs/screenshots/scope-audit.png)

### Client Follow-Up Generator
Builds a ready-to-send WhatsApp or Email reply in Crisp English or Friendly Hinglish with toggleable question groups and one-click copy.

![BriefReady WhatsApp and Email client reply generator](docs/screenshots/client-reply.png)

*Sample fixture shown: Turn 1 bakery website brief (`Marketing Site` preset). A4 PDF export is available from the top bar.*

## Tech Stack

| Layer | Technology | Version / Key |
|---|---|---|
| Framework | Next.js (App Router + Turbopack) | `next@16.5.0` |
| UI Runtime | React & React DOM | `react@19.3.1`, `react-dom@19.3.1` |
| Language | TypeScript (strict mode) | `typescript@^5` |
| Styling | Tailwind CSS v4 + Turbopack CSS loader | `tailwindcss@4.3.3`, `@tailwindcss/turbopack@4.3.3` |
| Icons & Fonts | Lucide React, `next/font/google` (`Inter`, `JetBrains_Mono`) | `lucide-react@^1.88.0` |
| AI SDK | Google GenAI SDK | `@google/genai@^3.7.0` |
| Compression | LZ-String (`compressToEncodedURIComponent`) | `lz-string@^1.5.0` |
| Testing & QA | Vitest, Vite, `tsx` | `vitest@^3.0.5`, `vite@^8.4.2`, `tsx@^4.19.2` |
| Linting | ESLint + Next.js Core Web Vitals & TS rules | `eslint@^10`, `eslint-config-next@16.5.0` |
| Storage | Browser `localStorage` (no backend database) | `briefready_workspace_v1`, `briefready:presets:v1`, `briefready_theme` |

## Architecture & Core Logic

### 1. API Request Lifecycle (`src/app/api/analyze/route.ts`)

- `GET /api/analyze`: Returns health status, `mockMode`, configured model name (`GEMINI_MODEL` or `gemini-3.5-flash-lite`), and `maxChars` (`8000`).
- `POST /api/analyze` (`export const maxDuration = 60`):
  1. Enforces an in-memory per-IP sliding-window rate limit (`25` requests per `60,000 ms`, reading `x-forwarded-for` / `x-real-ip`).
  2. Normalizes line endings (`\r\n` / `\r` to `\n`), trims outer whitespace, validates length (`5` to `8,000` characters), resolves `presetId` (defaults to `'general'`), and sanitizes optional `customPillars`.
  3. Routes execution:
     - **Turn 1 (Initial Analysis):** Runs `runOfflineFallback` when `MOCK_AI=true` or `GEMINI_API_KEY` is missing/placeholder. Otherwise tokenizes clauses, runs Hinglish/WhatsApp/INR pre-scanning, merges vague hits, and iterates through deduplicated Gemini models (`[GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash']`). Retryable errors (`429`, `502`, `503`, `504`) advance to the next model unless `MAX_CASCADE_BUDGET_MS` (`12,000 ms`) has elapsed. Unrecovered failures fall back to `runOfflineFallback` and return HTTP `200` with `meta.warning`.
     - **Turn 2+ (Client-Reply Merge):** Activated when `previousAudit` is included in the payload (validated structurally; returns HTTP `400` if invalid). Runs `runGeminiTurnMerge` through the same model cascade or degrades to `runOfflineMergeFallback`, returning combined clauses, `replyClauses`, and `diffSummary`.

### 2. Turn 1 Three-Layer Verification Pipeline

1. **Layer 1 — Deterministic Indexing & Constrained Extraction (`tokenizer.ts`, `hinglish.ts`, `gemini.ts`)**
   - `tokenizeClauses` splits normalized text into 1-based `[C1]`, `[C2]`, … spans with exact `startOffset` and `endOffset` indices, preserving abbreviations (`e.g.`, `dr.`, `etc.`), numbered list prefixes, and subdividing spans longer than `140` characters at natural conjunction/dash boundaries.
   - `scanVagueTerms`, `scanRevisionTraps`, and `analyzeHinglishBrief` scan for subjective design terms, vague urgency, ambiguous scope, conditional phrasing, late-stage stakeholder/revision traps, WhatsApp noise, INR budgets vs. fees, and Hinglish pending cues.
   - Gemini Pass 1 runs at `temperature: 0.1` (`22,000 ms` timeout) with `responseMimeType: 'application/json'` and a strict `responseSchema` requiring 1-based integer `clause_ids` instead of free-text quote strings.

2. **Layer 2 — Adversarial Assumption Audit & Deterministic Guardrails (`gemini.ts`, `guardrail.ts`, `presets.ts`, `scopeSignals.ts`)**
   - Gemini Pass 2 audits candidate `Confirmed` requirements against `[C#]` clauses and assigns `kept`, `trimmed`, `stripped`, `demoted_to_unclear`, or `demoted_to_triage`. Pass 1 extractor overreach is handled via `trimmed`/`stripped` so invented AI wording is not surfaced as a client-authored risk card. If Pass 2 fails on the active model, it retries once on a backup model (`GEMINI_FALLBACK_MODEL` or `gemini-3.5-flash-lite`).
   - `applyGuardrails` enforces hard invariants identically in live AI and offline modes:
     - Drops requirements with zero valid `clause_ids` and reconstructs `quotes` verbatim from `clauses[id].text`.
     - Routes unverified client prerequisites (e.g., domain registered by a relative, pending Razorpay KYC, missing DNS credentials) into `missingDecisions` (`client_dependency_*`) and `questions` instead of HITL triage or deliverables.
     - Flags post-build stakeholder reviews and unlimited-revision wording as `Revision / Sign-Off Risk` in `Unclear`.
     - Blocks vague urgency (`ASAP`, `quickly`, `jaldi`) from resolving `deadline` and routes conditional clauses (`maybe`, `if possible`, `shayad`) to `Needs_User_Call`.
     - Validates multi-decision pillar satisfaction (`isPillarSatisfied`) so single broad phrases (e.g., `"shipping across India only"`) or pending cues do not resolve complex pillars.
     - Injects uncovered active pillars as `'To be confirmed'`, deduplicates deliverables, enforces question priority floors (keeping auth/payment/deadline/scope blockers out of `P3`), deduplicates questions by canonical topic, interpolates extracted brief nouns into fallback questions, and caps output at `8` prioritized questions (`P1` -> `P2` -> `P3`).
   - `scopeSignals.ts` partitions confirmed scope into in-scope vs. explicit exclusions (`Out of scope`) and flags 5 complexity triggers (`Recurring Billing`, `Legacy Data Migration`, `Live Booking + Payments`, `Multi-Role Portal`, `Custom Integrations`).

3. **Layer 3 — Multi-Turn Diff Engine & Weighted Clarity Score (`diffEngine.ts`, `guardrail.ts`, `page.tsx`)**
   - `computeTurnMerge` reconciles `[R#]`-indexed Turn 2+ replies against Turn `N-1`: validates every `evidenceQuote` verbatim (`verifyVerbatimEvidenceQuote`), downgrades Hinglish/English deferred promises to `partial`, prevents asset-delivery weekdays from satisfying `deadline`, flags lowered budgets (INR/USD/EUR/GBP) and shifted deadlines as `conflict`, scans a 14-item catalog for unpriced net-new features (`scope_creep`, bypassed if budget increases), updates pending HITL items and resolved questions, and appends offset-shifted reply clauses to `rawInput` for cross-turn spotlighting.
   - `calculateClarityScore` computes a deterministic `0`–`100` score shared by server and client (recalculated locally on every HITL decision or inline missing-detail edit):
     - `70%` weight: weighted confirmed pillar ratio (`confirmedWeight / totalWeight * 70`, with per-pillar weights clamped to `1`–`5`).
     - `30%` weight: `max(0, 30 - min(20, unclearCount * 5) - min(10, pendingTriageCount * 5) - min(10, unresolvedDependencies * 4))`.
     - Zero-confirmed cap: when both confirmed requirements and confirmed pillars equal `0`, score is capped at `min(20, round(clarityBonus * 0.5))`.
     - Engine risk bands: `>= 75` (`Low Risk`), `>= 45` (`Moderate Risk`), `< 45` (`High Scope Creep Risk`). Workspace UI readiness thresholds display `>= 80` (`Ready to quote`), `>= 50` (`Almost ready`), and `< 50` (`High risk of scope creep`).

### 3. Local Persistence, URL Sharing & Print Sheet (`page.tsx`, `presetStore.ts`, `shareCodec.ts`, `PrintableBriefSheet.tsx`)

- **Local Persistence:** Active multi-turn workspace state is stored as versioned JSON under `briefready_workspace_v1`; custom pillar rubrics under `briefready:presets:v1`; theme preference under `briefready_theme`.
- **URL-Hash Sharing (`#b=...`):** `encodeBriefForShare` packs a compact v1 payload compressed with `lz-string` across a 3-tier length budget:
  - **Tier 1 (`< 3,800` chars):** Full snapshot including raw transcript and clause offsets.
  - **Tier 2 (`3,800`–`6,500` chars):** Automatically drops `rawInput`, `clauses`, `vagueHits`, and `auditLog` while preserving structured scope, missing decisions, diff summaries, and questions.
  - **Tier 3 (`> 6,500` chars):** Blocks link generation and prompts A4 PDF export.
  - `decodeBriefFromHash` enforces a `512,000`-character decompressed cap, validates every field, re-applies `Client-Safe` redaction on decode, and returns typed error codes (`missing_hash`, `empty_payload`, `decompression_failed`, `invalid_json`, `unsupported_version`, `invalid_schema`).
- **A4 Print/PDF Sheet:** `PrintableBriefSheet` is hidden on screen (`hidden print:block`), formatted via `@page { size: A4; margin: 14mm 12mm; }` in `globals.css`, and temporarily sets `document.title` to `BriefReady - <ProjectTitle>` until `afterprint`.

## Project Structure

```text
.
├── .env.example                           # Environment variable template (safe for Git)
├── eslint.config.mjs                      # ESLint flat config (Next Core Web Vitals + TS)
├── next.config.ts                         # Next.js 16 config (cacheComponents, partialPrefetching, Turbopack CSS loader)
├── package.json                           # Dependencies and dev/build/lint/test/QA scripts
├── tsconfig.json                          # Strict TypeScript config with @/* -> ./src/* alias
├── vitest.config.ts                       # Vitest node test runner config
├── src/
│   ├── app/
│   │   ├── api/analyze/route.ts           # GET health check & POST Turn 1 + Turn 2+ merge endpoint with rate limit & model cascade
│   │   ├── globals.css                    # Tailwind v4 entrypoint, dark variant, A4 @page rules, spotlight & toast animations
│   │   ├── layout.tsx                     # Root HTML layout, Inter & JetBrains Mono fonts, metadata
│   │   └── page.tsx                       # Main 2-tab workspace, multi-turn history, localStorage sync, #b= hydration, print/share
│   ├── components/
│   │   ├── AuditInspectorModal.tsx        # Modal inspecting clause offsets, vague hits, Pass 2 audit log & clarity breakdown
│   │   ├── BucketSection.tsx              # Inline-editable Missing details, Vague & risky requests, Confirmed & Out-of-scope lists
│   │   ├── ClientQuestions.tsx            # WhatsApp/Email & English/Hinglish reply composer, priority toggles, CRUD & resolved list
│   │   ├── DiffSummaryPanel.tsx           # Turn 2+ visual diff card (score delta, scope creep, conflicts, resolutions & open blockers)
│   │   ├── Header.tsx                     # New brief trigger, Share popover, Export dropdown (incl. A4 PDF) & dark mode toggle
│   │   ├── HitleTriageBar.tsx             # HITL "Needs your call" queue (Include in scope / Ask client)
│   │   ├── InputComposer.tsx              # Intake composer, sample loaders, loading view & Turn 2+ ClientReplyComposer
│   │   ├── PresetEditorModal.tsx          # Modal to toggle, weight (1x–5x), edit, add, or reset custom preset pillars
│   │   ├── PrintableBriefSheet.tsx        # Print-only A4 proposal brief with metadata, scope, diff, decisions, questions & sign-off
│   │   ├── ProjectTypeMenu.tsx            # Preset switcher popover with Auto/Custom badges and customize trigger
│   │   └── SourcePane.tsx                 # Natural-reading message pane with vague underlines, hints, spotlight & inline editor
│   └── lib/
│       ├── diffEngine.ts                  # Turn 2+ merge engine, verbatim quote verifier, conflict & 14-item scope-creep detector
│       ├── exporter.ts                    # Question tag sanitizer, confirmed-scope list, Markdown, plain text, WhatsApp & Email exports
│       ├── fallback.ts                    # Deterministic offline & mock analyzers for Turn 1 and Turn 2+ merge
│       ├── gemini.ts                      # Dual-pass @google/genai extractor/auditor and Turn 2+ merge client
│       ├── guardrail.ts                   # Deterministic invariants, prerequisite routing, pillar auditor, dedup & Clarity Score math
│       ├── hinglish.ts                    # WhatsApp metadata stripper, INR budget/fee parser, Hinglish pending & vague scanner
│       ├── inferPreset.ts                 # Weighted domain-intent preset classifier with payment-neutral guards
│       ├── presetStore.ts                 # Versioned localStorage persistence & corruption recovery for custom rubrics
│       ├── presets.ts                     # 5 built-in presets, multi-decision pillar satisfaction & contextual question builders
│       ├── samples.ts                     # 3 built-in sample client requests (bakery, coaching portal, apparel store)
│       ├── scopeSignals.ts                # Explicit out-of-scope partitioner & 5 engineering complexity detectors
│       ├── shareCodec.ts                  # lz-string compact #b=... codec, Client-Safe redactor & 3-tier URL length budgeter
│       ├── tokenizer.ts                   # Input normalization, clause offset tokenizer, vague-term & revision-trap scanners
│       └── types.ts                       # Shared TypeScript interfaces for clauses, requirements, multi-turn diffs, presets & API
└── tests/
    ├── adversarial-benchmark.ts           # 16-case CLI QA benchmark (C01–C16, offline & live HTTP modes)
    ├── guardrail.test.ts                  # 24 Vitest tests for tokenizer, guardrails, revision traps, clarity math & exports
    ├── hinglish-presets.test.ts           # 10 Vitest tests for Hinglish/WhatsApp/INR parsing, preset inference & preset store
    ├── merge.test.ts                      # 6 Vitest tests for Turn 2+ diff merge, partial promises, scope creep & API chaining
    └── shareCodec.test.ts                 # 5 Vitest tests for #b= round-trips, Client-Safe redaction, 3-tier budgets & error codes
```

## Getting Started

### Prerequisites

- **Node.js 20+** (aligned with `@types/node@^20` and `next@16.5.0`)
- **npm** (repository uses `package-lock.json`)
- A **Google AI Studio Gemini API key** (optional if running with `MOCK_AI=true` or deterministic offline mode)

### Installation & Local Run

1. Clone the repository and open the project directory.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create `.env.local` from `.env.example`:
   ```bash
   cp .env.example .env.local
   ```
   Set `GEMINI_API_KEY` to your real Google AI Studio key in `.env.local`, or set `MOCK_AI=true` to develop locally without API calls.
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000`.

### Environment Variables

| Variable Name | Required | Purpose | Example Value |
|---|---|---|---|
| `GEMINI_API_KEY` | Required for live AI (optional in mock/offline mode) | API key passed to `@google/genai` (`GoogleGenAI`) for Turn 1 Pass 1/Pass 2 and Turn 2+ merge calls. If unset, `/api/analyze` runs deterministic offline analysis. | `AIzaSy...` |
| `GEMINI_MODEL` | Optional | Primary Gemini model prepended to the cascade in `route.ts` and default primary in `gemini.ts` (defaults to `gemini-3.8-flash` in `gemini.ts`; `GET /api/analyze` reports `gemini-3.5-flash-lite` if unset). | `gemini-3.8-flash` |
| `GEMINI_FALLBACK_MODEL` | Optional | Backup Gemini model in `src/lib/gemini.ts` for Pass 2 retry or standalone fallback (defaults to `gemini-3.5-flash-lite`). | `gemini-3.5-flash-lite` |
| `MOCK_AI` | Optional | Set to `true` to bypass Gemini API calls and execute deterministic offline/merge analyzers in `mock` mode. Defaults to `false`. | `false` |

### External Service Setup (Google Gemini API)

1. Create an API key in Google AI Studio.
2. Add it to `.env.local` under `GEMINI_API_KEY` (`.env*` is gitignored except `.env.example`).
3. No OAuth scopes, callback URLs, webhooks, or external databases are used.

## Available Scripts & Verification

| Command | Action |
|---|---|
| `npm run dev` | Starts the Next.js development server on `http://localhost:3000`. |
| `npm run build` | Builds the production Next.js bundle. |
| `npm run start` | Starts the production server from `.next`. |
| `npm run lint` | Runs ESLint across the repository. |
| `npm test` | Runs all 45 Vitest unit tests in `tests/*.test.ts`. |
| `npm run test:watch` | Runs Vitest in watch mode. |
| `npm run qa:offline` | Runs the 16-case adversarial benchmark (`C01`–`C16`) directly against `runOfflineFallback` with zero API calls. |
| `npm run qa:live` | Runs the 16-case adversarial benchmark via HTTP `POST` against `http://localhost:3000/api/analyze`. |

### Adversarial Benchmark CLI Options

`tests/adversarial-benchmark.ts` accepts optional flags via `npx tsx`:

```bash
# Run offline 16-case benchmark and write a Markdown report
npx tsx tests/adversarial-benchmark.ts --mode=offline --out=benchmark-offline.md

# Run live benchmark against a custom URL with a custom delay between requests (ms)
npx tsx tests/adversarial-benchmark.ts --mode=live --url=http://localhost:3000/api/analyze --delay=3000 --out=benchmark-live.md
```

The benchmark checks exact character-offset slicing, zero invalid `clause_id` citations, verbatim quote grounding, 100% preset pillar coverage, vague-deadline blocking, low scoring on under-specified briefs, prompt-injection score resistance, and `service_booking` preset inference on Hinglish clinic briefs.

## Design Decisions & Constraints

- **Integer Clause Pointers Over Free-Text Quotes:** Turn 1 Gemini schemas accept only 1-based integer `clause_ids`; `applyGuardrails` reconstructs quotes verbatim from `clauses[id].text`. Turn 2+ merges verify every AI `evidenceQuote` character-for-character against the reply (`verifyVerbatimEvidenceQuote`) and discard ungrounded claims.
- **Live and Offline Guardrail Parity:** Both Gemini pipelines (`runDualPassGeminiAnalysis`, `runGeminiTurnMerge`) and offline fallbacks (`runOfflineFallback`, `runOfflineMergeFallback`) execute through `applyGuardrails`, `computeTurnMerge`, and `calculateClarityScore`.
- **Stateless Serverless Rate Limiter:** `/api/analyze` uses an in-memory `Map` (`25` requests / `60s` per IP) to avoid adding Redis or a database. Limits reset on cold starts and are scoped per serverless instance.
- **Latency & Input Limits:** Input text is capped at `8,000` characters (`MAX_INPUT_CHARS`). Each Gemini pass times out at `22,000 ms`, the multi-model cascade stops starting retries after `12,000 ms` (`MAX_CASCADE_BUDGET_MS`), and the route sets `maxDuration = 60`.
- **Client-Side Privacy & URL Budgets:** No accounts or backend database exist; workspace state (`briefready_workspace_v1`) and custom rubrics (`briefready:presets:v1`) live in `localStorage`. Shared links store compressed payloads strictly in the client-side URL hash (`#b=...`), capped at `6,500` characters.
- **Next.js 16 Config:** `next.config.ts` enables `cacheComponents: true`, `partialPrefetching: true`, and explicit `@tailwindcss/turbopack` CSS loader rules.
- **Scoping Aid Only:** BriefReady is a technical scoping and clarification tool, not legal or contractual counsel.

## Deployment

BriefReady is configured for Node.js / Next.js hosting (such as Vercel):

1. Run local checks before deploying:
   ```bash
   npm run lint
   npm test
   npm run qa:offline
   npm run build
   ```
2. Deploy the repository to your hosting provider.
3. Configure environment variables in the hosting dashboard:
   - `GEMINI_API_KEY` (required for live AI analysis)
   - `GEMINI_MODEL` (optional, e.g. `gemini-3.8-flash`)
   - `GEMINI_FALLBACK_MODEL` (optional, e.g. `gemini-3.5-flash-lite`)
   - `MOCK_AI=false`
4. Verify your hosting tier honors `export const maxDuration = 60` in `src/app/api/analyze/route.ts` for dual-pass live Gemini calls.
