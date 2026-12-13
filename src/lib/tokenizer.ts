import { IndexedClause, VagueTermCategory, VagueTermHit } from './types';

export const MAX_INPUT_CHARS = 8000;

export interface RevisionTrapHit {
  term: string;
  clauseId: number;
  startOffset: number;
  endOffset: number;
  riskHint: string;
}

interface VaguePatternRule {
  category: VagueTermCategory;
  riskHint: string;
  terms: string[];
}

interface RevisionTrapRule {
  pattern: RegExp;
  riskHint: string;
}

const REVISION_TRAP_RISK_HINT =
  'Revision / Sign-Off Risk: Late-stage stakeholder review or open-ended revision phrasing risks unpriced rework and deadline slips unless sign-off milestones and revision caps are locked before build.';

const REVISION_TRAP_RULES: RevisionTrapRule[] = [
  {
    pattern:
      /\b(?:review|check|look\s+(?:at|over)|go\s+through|approve|sign\s*off)\b[^.!?\n]{0,60}\b(?:once\s+(?:it(?:'s|\s+is)?|everything(?:'s|\s+is)?|the\s+(?:site|app|mvp|build|store|project)\s+is)\s+(?:up\s+and\s+running|built|live|done|ready|finished|complete|completed)|once\s+built|after\s+(?:it(?:'s|\s+is)?\s+)?(?:built|build|launch|development|completion|it\s+goes\s+live)|at\s+the\s+end|later(?:\s+on)?)\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\bonce\s+(?:it(?:'s|\s+is)?|everything(?:'s|\s+is)?|the\s+(?:site|app|mvp|build|store|project)\s+is)\s+(?:up\s+and\s+running|built|live|done|ready|finished)\b(?:[^.!?\n]{0,60}\b(?:review|tweak|adjust|change|changes|refine|revise|modify|feedback|rework|polish)\b)?/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\b(?:tweak|adjust|change|refine|revise|modify|rework)\s+(?:the\s+)?(?:flow|flows|ux|ui|layout|design|pages?|screens?|features?|everything|things|stuff)\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\b(?:changes|tweaks|edits|revisions|adjustments|modifications)\s+(?:after|once|post[- ]?launch|post[- ]?build|later)\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\b(?:unlimited|endless|open[- ]?ended|ongoing|as\s+many\s+as\s+needed)\s+(?:revisions?|changes?|tweaks?|edits?|iterations?|feedback\s+rounds?)\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\b(?:keep\s+(?:tweaking|revising|iterating|changing)|until\s+(?:we(?:'re|\s+are)|i(?:'m|\s+am)|everyone\s+is|the\s+team\s+is)\s+(?:100%\s+)?(?:happy|satisfied|good\s+with\s+it))\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
  {
    pattern:
      /\b(?:co-?founder|cofounder|partner|boss|ceo|founder|investor(?:s)?|board|manager|director|stakeholder(?:s)?|leadership)\b[^.!?\n]{0,45}\b(?:will|can|wants?\s+to|needs?\s+to|is\s+going\s+to)\s+(?:review|check|look\s+(?:at|over)|give\s+feedback|weigh\s+in|suggest\s+changes)\b[^.!?\n]{0,60}\b(?:later|everything|once|after|tweak|change|changes|built|live|running|done|ready|end|flow)\b/gi,
    riskHint: REVISION_TRAP_RISK_HINT,
  },
];

const VAGUE_PATTERN_RULES: VaguePatternRule[] = [
  {
    category: 'subjective_design',
    riskHint: 'Subjective visual/UX adjective with no reference URLs or brand guidelines.',
    terms: [
      'modern',
      'clean',
      'simple',
      'sleek',
      'aesthetic',
      'nice',
      'beautiful',
      'good looking',
      'professional',
      'user-friendly',
      'user friendly',
      'intuitive',
      'super intuitive',
      'minimal',
      'minimalist',
      'fresh',
      'attractive',
      'polished',
      'premium',
      'high-end',
      'high end',
      'seamless',
      'smooth',
      'eye-catching',
    ],
  },
  {
    category: 'vague_urgency',
    riskHint: 'Relative urgency phrasing without a concrete calendar launch date or milestone.',
    terms: [
      'asap',
      'quickly',
      'fast',
      'urgent',
      'urgently',
      'very soon',
      'soon',
      'right away',
      'immediately',
      'earliest',
      'shortly',
      'quick turnaround',
      'fast delivery',
    ],
  },
  {
    category: 'ambiguous_scope',
    riskHint: 'Open-ended scope phrasing that invites unpriced feature creep during delivery.',
    terms: [
      'etc',
      'and more',
      'stuff like that',
      'things like that',
      'standard features',
      'basic features',
      'usual features',
      'everything needed',
      'full featured',
      'full-featured',
      'complete solution',
      'easy to use',
      'easily',
      'some pages',
      'a few pages',
      'all the usual',
      'seo friendly',
      'seo-friendly',
    ],
  },
  {
    category: 'conditional',
    riskHint: 'Conditional or tentative scope—confirm whether this belongs in Phase 1 or Phase 2.',
    terms: [
      'maybe',
      'if possible',
      'if time permits',
      'if time allows',
      'if not too hard',
      'ideally',
      'probably',
      'perhaps',
      'might need',
      'could also',
      'nice to have',
      'nice-to-have',
      'optional',
      'optionally',
      'would be great if',
      'hoping to',
      'thinking of',
    ],
  },
];

const ABBREVIATIONS = new Set([
  'e.g',
  'i.e',
  'etc',
  'vs',
  'mr',
  'mrs',
  'ms',
  'dr',
  'approx',
  'inc',
  'ltd',
  'no',
  'fig',
]);

/**
 * Normalizes line endings and trims outer whitespace so character offsets
 * remain 100% consistent between server tokenization and client rendering.
 */
export function normalizeInput(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function isSentenceBoundary(text: string, idx: number, segStart: number): boolean {
  const ch = text[idx];
  if (ch !== '.' && ch !== '!' && ch !== '?') return false;

  const next = text[idx + 1];
  if (next !== undefined && !/\s/.test(next)) {
    return false;
  }

  if (ch === '.') {
    const before = text.slice(segStart, idx).trim();
    // Avoid splitting numbered list prefixes like "1." or "2."
    if (/^\d{1,2}$/.test(before)) return false;

    // Avoid splitting abbreviations like "e.g." or "etc."
    const lastToken = before.split(/\s+/).pop()?.toLowerCase() ?? '';
    if (ABBREVIATIONS.has(lastToken)) return false;
  }

  return true;
}

function trimSpan(text: string, start: number, end: number): [number, number] | null {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  return s < e ? [s, e] : null;
}

/**
 * Splits overly long single sentences (> 140 chars) at strong natural breaks
 * so Source Pane highlights remain tight and scannable.
 */
function splitLongSpan(text: string, start: number, end: number): Array<[number, number]> {
  const length = end - start;
  if (length <= 140) return [[start, end]];

  const slice = text.slice(start, end);
  const breakRegex = /(?:,\s+(?:maybe|if|but|however|also|plus)\b|\s+—\s+|\s+-\s+)/gi;
  const spans: Array<[number, number]> = [];
  let localCursor = 0;

  let match: RegExpExecArray | null;
  while ((match = breakRegex.exec(slice)) !== null) {
    const splitAt = match.index;
    if (splitAt - localCursor >= 30 && slice.length - splitAt >= 25) {
      const first = trimSpan(text, start + localCursor, start + splitAt);
      if (first) spans.push(first);
      // Skip leading comma/dash separator into the next clause cleanly
      let nextOffset = splitAt;
      while (nextOffset < slice.length && /[,—\-\s]/.test(slice[nextOffset])) {
        nextOffset++;
      }
      localCursor = nextOffset;
    }
  }

  const tail = trimSpan(text, start + localCursor, end);
  if (tail) spans.push(tail);

  return spans.length > 0 ? spans : [[start, end]];
}

/**
 * Deterministically segments normalized rawInput into [C1], [C2]... clauses
 * with exact startOffset and endOffset indices.
 */
export function tokenizeClauses(rawInput: string): IndexedClause[] {
  const text = normalizeInput(rawInput);
  if (!text) return [];

  const rawSpans: Array<[number, number]> = [];
  let segStart = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\n') {
      const span = trimSpan(text, segStart, i);
      if (span) rawSpans.push(span);
      while (i < text.length && text[i] === '\n') i++;
      segStart = i;
      continue;
    }

    if (ch === ';' && (text[i + 1] === undefined || /\s/.test(text[i + 1]))) {
      const span = trimSpan(text, segStart, i + 1);
      if (span) rawSpans.push(span);
      i++;
      segStart = i;
      continue;
    }

    if (isSentenceBoundary(text, i, segStart)) {
      // Consume repeated terminal punctuation like "!!" or "..."
      while (i + 1 < text.length && /[.!?]/.test(text[i + 1])) {
        i++;
      }
      const span = trimSpan(text, segStart, i + 1);
      if (span) rawSpans.push(span);
      i++;
      segStart = i;
      continue;
    }

    i++;
  }

  const remainder = trimSpan(text, segStart, text.length);
  if (remainder) rawSpans.push(remainder);

  const refinedSpans: Array<[number, number]> = [];
  for (const [s, e] of rawSpans) {
    const parts = splitLongSpan(text, s, e);
    for (const part of parts) {
      refinedSpans.push(part);
    }
  }

  return refinedSpans.map(([startOffset, endOffset], index) => ({
    id: index + 1,
    text: text.slice(startOffset, endOffset),
    startOffset,
    endOffset,
  }));
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Checks whether an arbitrary text snippet contains post-build stakeholder review
 * or open-ended/unlimited revision trap phrasing.
 */
export function hasRevisionTrap(text: string): boolean {
  if (!text) return false;
  for (const rule of REVISION_TRAP_RULES) {
    const pattern = new RegExp(rule.pattern.source, 'gi');
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministically scans indexed clauses for late-stage stakeholder review
 * and unlimited revision phrasing with exact character offsets.
 */
export function scanRevisionTraps(clauses: IndexedClause[]): RevisionTrapHit[] {
  const rawHits: RevisionTrapHit[] = [];

  for (const clause of clauses) {
    for (const rule of REVISION_TRAP_RULES) {
      const pattern = new RegExp(rule.pattern.source, 'gi');
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(clause.text)) !== null) {
        const startOffset = clause.startOffset + match.index;
        const endOffset = startOffset + match[0].length;
        rawHits.push({
          term: match[0],
          clauseId: clause.id,
          startOffset,
          endOffset,
          riskHint: rule.riskHint,
        });
      }
    }
  }

  rawHits.sort((a, b) => {
    if (a.startOffset !== b.startOffset) return a.startOffset - b.startOffset;
    return b.endOffset - b.startOffset - (a.endOffset - a.startOffset);
  });

  const nonOverlapping: RevisionTrapHit[] = [];
  let lastEnd = -1;
  for (const hit of rawHits) {
    if (hit.startOffset >= lastEnd) {
      nonOverlapping.push(hit);
      lastEnd = hit.endOffset;
    }
  }

  return nonOverlapping;
}

/**
 * Deterministic regex pre-scanner that catches subjective adjectives,
 * vague urgency, open-ended scope, conditional phrasing, and revision traps across clauses.
 */
export function scanVagueTerms(clauses: IndexedClause[]): VagueTermHit[] {
  const rawHits: VagueTermHit[] = [];

  for (const clause of clauses) {
    for (const rule of VAGUE_PATTERN_RULES) {
      for (const term of rule.terms) {
        const pattern = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'gi');
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(clause.text)) !== null) {
          const startOffset = clause.startOffset + match.index;
          const endOffset = startOffset + match[0].length;
          rawHits.push({
            term: match[0],
            clauseId: clause.id,
            startOffset,
            endOffset,
            category: rule.category,
            riskHint: rule.riskHint,
          });
        }
      }
    }
  }

  for (const trap of scanRevisionTraps(clauses)) {
    rawHits.push({
      term: trap.term,
      clauseId: trap.clauseId,
      startOffset: trap.startOffset,
      endOffset: trap.endOffset,
      category: 'ambiguous_scope',
      riskHint: trap.riskHint,
    });
  }

  // Sort by startOffset ascending, preferring longer matches when starts tie
  rawHits.sort((a, b) => {
    if (a.startOffset !== b.startOffset) return a.startOffset - b.startOffset;
    return b.endOffset - b.startOffset - (a.endOffset - a.startOffset);
  });

  // Deduplicate overlapping hits (e.g., "very soon" vs "soon")
  const nonOverlapping: VagueTermHit[] = [];
  let lastEnd = -1;
  for (const hit of rawHits) {
    if (hit.startOffset >= lastEnd) {
      nonOverlapping.push(hit);
      lastEnd = hit.endOffset;
    }
  }

  return nonOverlapping;
}

/**
 * Formats indexed clauses cleanly for LLM Pass 1 and Pass 2 prompts.
 */
export function formatIndexedClausesForPrompt(clauses: IndexedClause[]): string {
  return clauses.map((c) => `[C${c.id}] ${c.text}`).join('\n');
}