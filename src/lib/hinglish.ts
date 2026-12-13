import type {
  HinglishPendingCue,
  HinglishSignals,
  IndexedClause,
  InrBudgetMention,
  VagueTermHit,
} from './types';

// --- WhatsApp Metadata & Forwarded Header Stripping ---

const PURE_WHATSAPP_NOISE_LINE_REGEX =
  /^\s*(?:↪\s*)?(?:forwarded(?:\s+many\s+times)?|[-—]{2,}\s*forwarded\s+message\s*[-—]{2,}|<media omitted>|image omitted|video omitted|audio omitted|document omitted|sticker omitted|this message was deleted|you deleted this message)\s*$/i;

const WHATSAPP_LINE_PREFIX_PATTERNS: readonly RegExp[] = [
  // [10:41 PM] Raj:  OR  [13/12/26, 9:15:02 PM] Dr. Deshmukh:
  /^\s*\[\s*(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s*)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\s*\]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // 13/12/2026, 9:15 pm - Dr. Deshmukh:  OR  12/13/26, 21:15 - ~Rajesh:
  /^\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\s*[-–—]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // 9:15 PM - Raj:
  /^\s*\d{1,2}:\d{2}\s*(?:am|pm)\s*[-–—]\s*(?:~?\s*[^:\n]{1,45}:\s*)?/i,
  // Forwarded: ...
  /^\s*(?:↪\s*)?forwarded(?:\s+many\s+times)?\s*[:\-–—]\s*/i,
];

export function isPureWhatsAppMetadataLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return PURE_WHATSAPP_NOISE_LINE_REGEX.test(trimmed);
}

export function stripWhatsAppLinePrefix(line: string): {
  cleaned: string;
  prefixLength: number;
  stripped: boolean;
} {
  if (isPureWhatsAppMetadataLine(line)) {
    return { cleaned: '', prefixLength: line.length, stripped: true };
  }

  let current = line;
  let totalPrefix = 0;
  let stripped = false;

  for (const pattern of WHATSAPP_LINE_PREFIX_PATTERNS) {
    const match = current.match(pattern);
    if (match && match[0].length > 0) {
      totalPrefix += match[0].length;
      current = current.slice(match[0].length);
      stripped = true;
    }
  }

  return { cleaned: current, prefixLength: totalPrefix, stripped };
}

/**
 * Strips WhatsApp export timestamps, sender labels, and "Forwarded" headers
 * line-by-line without altering inline slot timings (e.g. "10 AM to 7 PM").
 */
export function stripWhatsAppMetadata(raw: string): {
  cleanedText: string;
  hadWhatsAppNoise: boolean;
} {
  if (!raw) return { cleanedText: '', hadWhatsAppNoise: false };

  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let hadWhatsAppNoise = false;
  const keptLines: string[] = [];

  for (const line of lines) {
    if (isPureWhatsAppMetadataLine(line)) {
      hadWhatsAppNoise = true;
      continue;
    }
    const { cleaned, stripped } = stripWhatsAppLinePrefix(line);
    if (stripped) {
      hadWhatsAppNoise = true;
    }
    const trimmed = cleaned.trim();
    if (trimmed) {
      keptLines.push(trimmed);
    }
  }

  return {
    cleanedText: keptLines.join('\n'),
    hadWhatsAppNoise,
  };
}

export function stripWhatsAppHeaders(raw: string): string {
  return stripWhatsAppMetadata(raw).cleanedText;
}

// --- INR Budget & Fee Parser ---

const NON_MONEY_UNIT_FOLLOW_REGEX =
  /^\s*(?:video|videos|resolution|display|screen|tv|uhd|hdr|px|pixels|mb|gb|tb|kb|ml|litre|litres|liter|liters|km|m|cm|kg|g|grams|followers|users|visitors|views|subscribers|skus?|products?|items?|patients?|clients?|orders?|downloads?|records?|rows?)\b/i;

const FEE_CONTEXT_REGEX =
  /\b(?:fee|fees|consultation|booking\s+fee|slot\s+fee|advance|token|per\s+(?:session|visit|slot|appointment|month|user)|monthly|razorpay|stripe|upi|charge|charges|ticket|entry|subscription|plan|delivery\s+(?:charge|fee)|shipping\s+(?:charge|fee)|deposit)\b/i;

const BUDGET_CONTEXT_REGEX =
  /\b(?:budget|total\s+(?:cost|price|budget)|project\s+(?:cost|budget)|overall\s+budget|approx(?:imate)?\s+budget|fixed\s+budget|estimate|estimated|max\s+budget|around\s+budget)\b/i;

function parseNumericUnit(numStr: string, unitRaw?: string): number {
  const base = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(base) || base <= 0) return 0;
  const unit = (unitRaw ?? '').toLowerCase().trim();
  if (unit === 'k') return Math.round(base * 1_000);
  if (
    unit === 'l' ||
    unit === 'lac' ||
    unit === 'lacs' ||
    unit === 'lakh' ||
    unit === 'lakhs'
  ) {
    return Math.round(base * 100_000);
  }
  if (unit === 'cr' || unit === 'crore' || unit === 'crores') {
    return Math.round(base * 10_000_000);
  }
  return Math.round(base);
}

export function formatInrAmount(amount: number): string {
  try {
    return `₹${Math.round(amount).toLocaleString('en-IN')}`;
  } catch {
    return `₹${Math.round(amount)}`;
  }
}

function classifyMoneyKind(
  text: string,
  matchStart: number,
  matchEnd: number,
  minInr: number
): 'project_budget' | 'fee_or_price' {
  const windowStart = Math.max(0, matchStart - 36);
  const windowEnd = Math.min(text.length, matchEnd + 36);
  const context = text.slice(windowStart, windowEnd);

  const hasBudgetCue = BUDGET_CONTEXT_REGEX.test(context);
  const hasFeeCue = FEE_CONTEXT_REGEX.test(context);

  if (hasBudgetCue && !hasFeeCue) return 'project_budget';
  if (hasFeeCue && !hasBudgetCue) return 'fee_or_price';
  if (hasBudgetCue && hasFeeCue) {
    const tight = text.slice(
      Math.max(0, matchStart - 16),
      Math.min(text.length, matchEnd + 18)
    );
    if (FEE_CONTEXT_REGEX.test(tight) && !BUDGET_CONTEXT_REGEX.test(tight)) {
      return 'fee_or_price';
    }
    return 'project_budget';
  }

  return minInr >= 3_000 ? 'project_budget' : 'fee_or_price';
}

// Range: ₹15k-18k, 15k–18k, 15-18k, Rs 15,000 to 18,000, 1.2L - 1.5L, 1.2 lakh to 1.5 lakh
const INR_RANGE_REGEX =
  /(?<![$€£\w])(?:(?:₹|rs\.?|inr)\s*)?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?\s*(?:-|–|—|\bto\b)\s*(?:(?:₹|rs\.?|inr)\s*)?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?(?:\s*(?:rs\.?|inr|rupees?)(?!\w)|\/-)?/gi;

// Single with leading INR currency: ₹500, ₹500/-, Rs. 500, INR 45,000, ₹1.2L, ₹15k
const INR_PREFIX_SINGLE_REGEX =
  /(?<![$€£\w])(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?)?(?:\/-|(?!\w))/gi;

// Single with trailing Indian shorthand or rupee word: 15k, 1.2L, 1.5 lakhs, 500 rs, 500/-
const INR_SUFFIX_SINGLE_REGEX =
  /(?<![$€£\w])(\d+(?:\.\d{1,2})?)\s*(k|l|lacs?|lakhs?|cr|crores?|rs\.?|inr|rupees?)(?!\w)|(?<![$€£\w])(\d{2,6})\/-/gi;

/**
 * Deterministically parses INR budgets and transactional fees (e.g. "15k-18k",
 * "₹500", "1.2L", "INR 45,000") while ignoring USD/EUR amounts and non-money units.
 */
export function parseInrBudgets(
  text: string,
  clauseId?: number
): InrBudgetMention[] {
  if (!text.trim()) return [];

  const results: InrBudgetMention[] = [];
  const occupiedRanges: Array<[number, number]> = [];

  const overlapsOccupied = (start: number, end: number) =>
    occupiedRanges.some(([s, e]) => start < e && end > s);

  const hasNonInrCurrencyBefore = (start: number): boolean => {
    const before = text.slice(Math.max(0, start - 6), start);
    return /(?:[$€£]|\b(?:usd|eur|gbp))\s*$/i.test(before);
  };

  // 1. Ranges first so "15k-18k" isn't split into two singletons
  let match: RegExpExecArray | null;
  const rangeRegex = new RegExp(INR_RANGE_REGEX.source, 'gi');
  while ((match = rangeRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const hasCurrencyToken = /(?:₹|\brs\.?|\binr\b|\brupees?\b|\/-)/i.test(raw);
    const unit1 = match[2];
    const unit2 = match[4];
    const effectiveUnit1 = unit1 || unit2;
    const effectiveUnit2 = unit2 || unit1;

    if (!hasCurrencyToken && !effectiveUnit1 && !effectiveUnit2) continue;

    const after = text.slice(end, end + 24);
    if (!hasCurrencyToken && NON_MONEY_UNIT_FOLLOW_REGEX.test(after)) continue;

    const val1 = parseNumericUnit(match[1], effectiveUnit1);
    const val2 = parseNumericUnit(match[3], effectiveUnit2);
    if (val1 <= 0 || val2 <= 0) continue;

    const minInr = Math.min(val1, val2);
    const maxInr = Math.max(val1, val2);

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: `${formatInrAmount(minInr)}–${formatInrAmount(maxInr)}`,
      minInr,
      maxInr,
      kind: classifyMoneyKind(text, start, end, minInr),
      clauseId,
    });
  }

  // 2. Prefix currency singletons (₹500, INR 45,000, Rs. 15,000)
  const prefixRegex = new RegExp(INR_PREFIX_SINGLE_REGEX.source, 'gi');
  while ((match = prefixRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const val = parseNumericUnit(match[1], match[2]);
    if (val <= 0) continue;

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: formatInrAmount(val),
      minInr: val,
      maxInr: val,
      kind: classifyMoneyKind(text, start, end, val),
      clauseId,
    });
  }

  // 3. Suffix shorthand singletons (15k, 1.2L, 500 rs, 500/-)
  const suffixRegex = new RegExp(INR_SUFFIX_SINGLE_REGEX.source, 'gi');
  while ((match = suffixRegex.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index;
    const end = start + match[0].length;
    if (hasNonInrCurrencyBefore(start) || overlapsOccupied(start, end)) continue;

    const after = text.slice(end, end + 24);
    if (NON_MONEY_UNIT_FOLLOW_REGEX.test(after)) continue;

    const numPart = match[1] ?? match[3];
    const unitPart = match[2];

    if (unitPart && /^l$/i.test(unitPart)) {
      const hasDecimal = numPart.includes('.');
      const nearWindow = text.slice(
        Math.max(0, start - 24),
        Math.min(text.length, end + 24)
      );
      if (
        !hasDecimal &&
        !/(?:budget|cost|price|inr|rs|₹|lakhs?|fees?)/i.test(nearWindow)
      ) {
        continue;
      }
    }

    if (unitPart && /^k$/i.test(unitPart) && /^(?:2|4|8)$/.test(numPart)) {
      const nearWindow = text.slice(
        Math.max(0, start - 24),
        Math.min(text.length, end + 24)
      );
      if (
        !/(?:budget|cost|price|inr|rs|₹|fees?|charge|pay)/i.test(nearWindow)
      ) {
        continue;
      }
    }

    const val = parseNumericUnit(numPart, unitPart);
    if (val <= 0) continue;

    occupiedRanges.push([start, end]);
    results.push({
      raw,
      formatted: formatInrAmount(val),
      minInr: val,
      maxInr: val,
      kind: classifyMoneyKind(text, start, end, val),
      clauseId,
    });
  }

  return results;
}

// --- Hinglish Pending-Asset & Client-Dependency Detection ---

const PENDING_CUE_PATTERNS: readonly RegExp[] = [
  /\b(?:kal|parso)\s+tak\b(?:\s+(?:bhej|share|de|send)\s+(?:dunga|dungi|denge|kar\s+(?:dunga|dungi|denge)))?/gi,
  /\b(?:bhej|de)\s+(?:dunga|dungi|denge)\b/gi,
  /\bshare\s+kar\s+(?:dunga|dungi|denge)\b/gi,
  /\b(?:abhi\s+)?(?:ready\s+nahi(?:\s+hai)?|nahi\s+ready|taiyar\s+nahi(?:\s+hai)?)\b/gi,
  /\b(?:abhi\s+)?(?:pending\s+hai|still\s+pending|is\s+pending|are\s+pending|bhi\s+pending(?:\s+hai)?)\b/gi,
  /\b(?:kyc|approval|verification|domain(?:\s+access)?|hosting(?:\s+access)?|assets?|logo|photos?|content)\s+(?:is\s+|are\s+|abhi\s+|bhi\s+)?pending\b/gi,
  /\b(?:baad\s+m(?:ein|e)|call\s+(?:pe|par))\s+(?:bhej(?:unga|ungi|enge)?|share|discuss|decide|batata|bataunga|bataungi|confirm)\w*\b/gi,
  /\b(?:confirm|check|soch)\s+karke\s+(?:batata|bataunga|bataungi|bata\s+dunga|bata\s+dungi)\b/gi,
  /\b(?:abhi\s+)?final\s+nahi(?:\s+hua)?\b/gi,
  /\b(?:ban\s+raha\s+hai|process\s+m(?:ein|e)\s+hai|under\s+process)\b/gi,
  /\b(?:will\s+decide\s+on\s+call|decide\s+on\s+call\s+tomorrow)\b/gi,
];

function inferPendingCategories(
  clauseText: string
): Array<HinglishPendingCue['category']> {
  const categories: Array<HinglishPendingCue['category']> = [];

  if (
    /\b(?:logo|photos?|images?|pictures?|videos?|copy|content|text|branding|assets?|brochure|menu\s+items?|clinic\s+photos?)\b/i.test(
      clauseText
    )
  ) {
    categories.push('assets_content');
  }
  if (
    /\b(?:kyc|razorpay|stripe|payment|merchant|bank|upi|gateway|gst)\b/i.test(
      clauseText
    )
  ) {
    categories.push('kyc_payment');
  }
  if (
    /\b(?:domain|dns|hosting|registrar|godaddy|namecheap|cloudflare|server|cpanel|access)\b/i.test(
      clauseText
    )
  ) {
    categories.push('domain_hosting');
  }
  if (
    /\b(?:budget|pricing|price|cost|timeline|deadline|launch\s+date|date)\b/i.test(
      clauseText
    )
  ) {
    categories.push('pricing_timeline');
  }

  return categories.length > 0 ? categories : ['general'];
}

export function detectHinglishPendingCues(
  clauses: IndexedClause[]
): HinglishPendingCue[] {
  const cues: HinglishPendingCue[] = [];
  const seen = new Set<string>();

  for (const clause of clauses) {
    const { cleaned } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;

    let firstMatchedPhrase: string | null = null;
    for (const pattern of PENDING_CUE_PATTERNS) {
      const regex = new RegExp(pattern.source, 'gi');
      const match = regex.exec(cleaned);
      if (match) {
        firstMatchedPhrase = match[0].trim();
        break;
      }
    }

    if (!firstMatchedPhrase) continue;

    const categories = inferPendingCategories(cleaned);
    for (const category of categories) {
      const key = `${clause.id}:${category}`;
      if (seen.has(key)) continue;
      seen.add(key);

      cues.push({
        phrase: firstMatchedPhrase,
        category,
        clauseId: clause.id,
        clauseText: cleaned.trim(),
      });
    }
  }

  return cues;
}

// --- Hinglish Vague / Tentative Cues (Exact Offset Preserving) ---

interface HinglishVagueRule {
  category: VagueTermHit['category'];
  riskHint: string;
  pattern: RegExp;
}

const HINGLISH_VAGUE_RULES: readonly HinglishVagueRule[] = [
  {
    category: 'vague_urgency',
    riskHint:
      'Hinglish urgency phrasing without a concrete calendar launch date or milestone.',
    pattern:
      /\b(?:jitna\s+jaldi\s+ho\s+sake|jaldi\s+(?:chahiye|karna\s+hai|se|bana\s+do|live\s+karna)|jaldi|fatafat|turant|thoda\s+urgent)\b/gi,
  },
  {
    category: 'conditional',
    riskHint:
      'Tentative Hinglish scope phrasing — confirm whether to include this in Phase 1 or defer to Phase 2.',
    pattern:
      /\b(?:shayad|agar\s+possible\s+ho|agar\s+ho\s+sake|ho\s+sake\s+toh?|baad\s+m(?:ein|e)\s+(?:add|dekh\s+lenge)|dekhte\s+hai)\b/gi,
  },
  {
    category: 'subjective_design',
    riskHint:
      'Subjective visual/UX phrasing without concrete reference URLs or brand guidelines.',
    pattern:
      /\b(?:ekdum\s+(?:clean|simple|modern|mast|premium)|(?:mast|badiya|royal|classy|sundar)\s+(?:look|design|ui|website|site)|(?:clean|simple|attractive)\s+sa)\b/gi,
  },
];

const HINGLISH_LEXICON_REGEX =
  /\b(?:chahiye|ke\s+liye|kar\s+sake|hona\s+chahiye|nahi|abhi|kal\s+tak|parso\s+tak|baad\s+m(?:ein|e)|bhej\s+(?:dunga|dungi|denge)|pending\s+hai|jaldi|fatafat|turant|bhai|aur|bhi|karenge|karna\s+hai|wala|wali|shayad|ekdum|badiya|mast)\b/i;

export function scanHinglishVagueHits(clauses: IndexedClause[]): VagueTermHit[] {
  const hits: VagueTermHit[] = [];

  for (const clause of clauses) {
    const { cleaned, prefixLength } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;

    for (const rule of HINGLISH_VAGUE_RULES) {
      const regex = new RegExp(rule.pattern.source, 'gi');
      let match: RegExpExecArray | null;
      while ((match = regex.exec(cleaned)) !== null) {
        const localStart = prefixLength + match.index;
        const localEnd = localStart + match[0].length;
        const startOffset = clause.startOffset + localStart;
        const endOffset = clause.startOffset + localEnd;

        hits.push({
          term: clause.text.slice(localStart, localEnd),
          clauseId: clause.id,
          startOffset,
          endOffset,
          category: rule.category,
          riskHint: rule.riskHint,
        });
      }
    }
  }

  return mergeVagueHits([], hits);
}

/**
 * Merges base tokenizer VagueTermHits with Hinglish VagueTermHits without
 * overlapping character spans (preferring longer matches when starts tie).
 */
export function mergeVagueHits(
  baseHits: VagueTermHit[],
  extraHits: VagueTermHit[]
): VagueTermHit[] {
  const combined = [...baseHits, ...extraHits];
  combined.sort((a, b) => {
    if (a.startOffset !== b.startOffset) return a.startOffset - b.startOffset;
    return b.endOffset - b.startOffset - (a.endOffset - a.startOffset);
  });

  const nonOverlapping: VagueTermHit[] = [];
  let lastEnd = -1;
  for (const hit of combined) {
    if (hit.startOffset >= lastEnd) {
      nonOverlapping.push(hit);
      lastEnd = hit.endOffset;
    }
  }

  return nonOverlapping;
}

/**
 * Runs deterministic WhatsApp cleanup, INR budget/fee parsing, Hinglish pending-asset
 * detection, and exact-offset Hinglish vague-term scanning in < 1ms.
 */
export function analyzeHinglishBrief(clauses: IndexedClause[]): HinglishSignals {
  const rawJoined = clauses.map((c) => c.text).join('\n');
  const { cleanedText, hadWhatsAppNoise } = stripWhatsAppMetadata(rawJoined);

  const budgets: InrBudgetMention[] = [];
  for (const clause of clauses) {
    const { cleaned } = stripWhatsAppLinePrefix(clause.text);
    if (!cleaned.trim()) continue;
    budgets.push(...parseInrBudgets(cleaned, clause.id));
  }

  const pendingCues = detectHinglishPendingCues(clauses);
  const extraVagueHits = scanHinglishVagueHits(clauses);

  const hasHinglish =
    HINGLISH_LEXICON_REGEX.test(cleanedText) ||
    pendingCues.length > 0 ||
    extraVagueHits.length > 0;

  return {
    hasHinglish,
    hadWhatsAppNoise,
    cleanedText,
    budgets,
    pendingCues,
    extraVagueHits,
  };
}

/**
 * Formats extracted Hinglish, WhatsApp, and INR signals for Pass 1 LLM grounding.
 * Returns empty string for standard English briefs without WhatsApp/INR/pending cues.
 */
export function formatHinglishSignalsForPrompt(signals: HinglishSignals): string {
  const lines: string[] = [];

  if (signals.hadWhatsAppNoise) {
    lines.push(
      '- WhatsApp timestamps/forwarded headers detected: ignore speaker prefixes and "Forwarded" labels when summarizing requirements, but keep all clause_ids anchored to the provided [C#] indices.'
    );
  }

  if (signals.hasHinglish) {
    lines.push(
      '- Hinglish (Hindi-English code-mixed) message detected: write concise, clean English requirement summaries and client questions without dropping Hindi-nuanced caveats.'
    );
  }

  if (signals.budgets.length > 0) {
    const budgetText = signals.budgets
      .map(
        (b) =>
          `${b.formatted} (${b.kind === 'project_budget' ? 'Project Budget' : 'Fee / Transactional Price'}${b.clauseId ? `, [C${b.clauseId}]` : ''})`
      )
      .join('; ');
    lines.push(
      `- Parsed INR amounts (preserve Project Budget vs. Fee distinction): ${budgetText}`
    );
  }

  if (signals.pendingCues.length > 0) {
    const pendingText = signals.pendingCues
      .map(
        (p) =>
          `"${p.phrase}" (${p.category.replace(/_/g, ' ')}, [C${p.clauseId}])`
      )
      .join('; ');
    lines.push(
      `- Pending client assets / prerequisites (DO NOT mark as Confirmed ready assets or satisfied pillars): ${pendingText}`
    );
  }

  return lines.join('\n');
}