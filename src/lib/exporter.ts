import { getPresetById } from '@/lib/presets';
import { partitionConfirmedRequirements } from '@/lib/scopeSignals';
import type {
  BriefAnalysisResult,
  ClientQuestion,
  ExtractedRequirement,
  PresetId,
  QuestionPriority,
} from '@/lib/types';

const BRIEF_QUESTION_HEADINGS: Record<QuestionPriority, string> = {
  P1: 'Must confirm before quoting',
  P2: 'Setup & Content',
  P3: 'Design References',
};

const CLIENT_OUTREACH_HEADINGS: Record<QuestionPriority, string> = {
  P1: 'Before we quote:',
  P2: 'Setup & Content:',
  P3: 'Design References:',
};

const PRIORITY_SEQUENCE: readonly QuestionPriority[] = ['P1', 'P2', 'P3'];

function formatClauseRefs(clauseIds: number[]): string {
  if (!clauseIds || clauseIds.length === 0) return '';
  return clauseIds.map((id) => `[C${id}]`).join(', ');
}

function groupQuestionsByPriority(questions: ClientQuestion[]) {
  return {
    P1: questions.filter((q) => q.priority === 'P1'),
    P2: questions.filter((q) => q.priority === 'P2'),
    P3: questions.filter((q) => q.priority === 'P3'),
  };
}

/**
 * Deterministically strips internal developer/audit tags ([C#], P1/P2/P3
 * priority labels, "Missing: ..." prefixes, and raw snake_case pillar slugs)
 * from client-facing outreach messages without altering question meaning.
 */
export function sanitizeClientQuestionText(rawText: string): string {
  let text = rawText.trim();
  if (!text) return '';

  // 1. Strip parenthesized/bracketed clause citations like (Source: [C3]), ([C1], [C2]), [C3]
  text = text.replace(
    /\(\s*(?:(?:source|ref|clause)\s*:\s*)?\[C\d+(?:\s*,\s*C?\d+)*\](?:\s*,\s*\[C\d+\])*\s*\)/gi,
    ' '
  );
  text = text.replace(/\[C\d+(?:\s*,\s*C?\d+)*\]/gi, ' ');

  // 2. Strip parenthesized or bracketed "Missing: ..." audit references
  text = text.replace(/\(\s*Missing\s*:[^)]*\)/gi, ' ');
  text = text.replace(/\[\s*Missing\s*:[^\]]*\]/gi, ' ');

  // 3. Strip leading, trailing, or slug-based "Missing: ..." tags
  text = text.replace(/^Missing\s*:\s*[^—–:|.;?\n-]{1,80}\s*[—–:|-]\s*/i, '');
  text = text.replace(
    /(?:\s*[—–|,-]\s*|([.?!])\s+)Missing\s*:\s*[^?!\n]{1,80}$/i,
    '$1'
  );
  text = text.replace(
    /\bMissing\s*:\s*[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi,
    ' '
  );
  text = text.replace(/\bMissing\s*:\s*/g, ' ');

  // 4. Strip internal priority labels (P1 Blocker, P2 Important, P3, [P1], (P2), etc.)
  text = text.replace(
    /[\[(]\s*P[123](?:\s*[—–:-]?\s*(?:Blockers?|Important|Polish|Critical|Priority))?\s*[\])]/gi,
    ' '
  );
  text = text.replace(
    /\bP[123]\s*(?:[—–:-]\s*)?(?:Blockers?|Important|Polish|Critical|Priority)\b\s*[:—–-]?/gi,
    ' '
  );
  text = text.replace(/\bP[123]\b\s*[:—–-]?/g, ' ');

  // 5. Strip parenthesized, bracketed, leading, or trailing raw snake_case pillar slugs
  text = text.replace(
    /[\[(]\s*(?:pillar\s*:\s*)?[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*[\])]/gi,
    ' '
  );
  text = text.replace(
    /(?:^|\s*[—–|]\s*)[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*[:—–-]\s*/g,
    ' '
  );
  text = text.replace(
    /(?:\s*[—–|-]\s*|([.?!])\s+)[a-z][a-z0-9]*(?:_[a-z0-9]+)+\s*$/g,
    '$1'
  );

  // 6. Convert any remaining standalone inline snake_case slug into plain words
  // while leaving URL paths and email addresses intact
  text = text.replace(
    /(^|[\s"'(\[])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?=[\s"'.,;:!?)\]]|$)/g,
    (_match, prefix: string, slug: string) =>
      `${prefix}${slug.replace(/_/g, ' ')}`
  );

  // 7. Clean up empty wrappers, orphaned separators, and extra whitespace
  text = text.replace(/\(\s*[,;:\-—–]*\s*\)/g, ' ');
  text = text.replace(/\[\s*[,;:\-—–]*\s*\]/g, ' ');
  text = text.replace(/\s{2,}/g, ' ').trim();
  text = text.replace(/^[\s,;—–:-]+/, '').trim();
  text = text.replace(/\s+([?,.;:!])/g, '$1');
  text = text.replace(/\s*[—–:-]+$/, '').trim();

  if (text.length > 0) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text;
}

/**
 * Formats confirmed scope items (and explicit out-of-scope boundaries if present)
 * into a clean, proposal-ready list for one-click copying.
 */
export function formatConfirmedScopeAsList(
  requirements: ExtractedRequirement[]
): string {
  const confirmedAll = requirements.filter((r) => r.status === 'Confirmed');
  const { included, exclusions } = partitionConfirmedRequirements(confirmedAll);

  if (included.length === 0 && exclusions.length === 0) {
    return 'No confirmed scope items yet.';
  }

  const lines: string[] = [];

  if (included.length > 0) {
    lines.push('Confirmed Scope:');
    included.forEach((req) => {
      lines.push(`- ${req.statement}`);
    });
  }

  if (exclusions.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push('Out of Scope:');
    exclusions.forEach((req) => {
      lines.push(`- ${req.statement}`);
    });
  }

  return lines.join('\n');
}

/**
 * Generates a clean, evidence-anchored Markdown project brief with
 * continuous global question numbering.
 */
export function formatBriefAsMarkdown(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const titleSuffix = result.presetId !== 'general' ? ` — ${preset.name}` : '';
  const confirmedAll = result.requirements.filter(
    (r) => r.status === 'Confirmed'
  );
  const { included: confirmed, exclusions } =
    partitionConfirmedRequirements(confirmedAll);
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`# Project Scope Brief${titleSuffix}`);
  lines.push('');
  lines.push(
    `- **Clarity Score:** ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `- **Core Details Covered:** ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push(
    `- **Reviewed:** ${new Date(result.meta.analyzedAt).toLocaleString()}`
  );
  lines.push('');

  lines.push('## Confirmed Scope');
  if (confirmed.length === 0) {
    lines.push('_None explicitly confirmed yet._');
  } else {
    for (const req of confirmed) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `- **${req.category}:** ${req.statement}${refs ? ` _(${refs})_` : ''}`
      );
    }
  }
  lines.push('');

  if (exclusions.length > 0) {
    lines.push('## Out of Scope / Exclusions');
    for (const req of exclusions) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
    }
    lines.push('');
  }

  lines.push('## Unclear Requests & Scope Risks');
  if (unclear.length === 0) {
    lines.push('_No unclear or subjective terms flagged._');
  } else {
    for (const req of unclear) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
      if (req.risk_note) {
        lines.push(`  - _Risk:_ ${req.risk_note}`);
      }
    }
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('## Needs Your Call');
    for (const req of pendingTriage) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(`- ${req.statement}${refs ? ` _(${refs})_` : ''}`);
      if (req.risk_note) {
        lines.push(`  - _Note:_ ${req.risk_note}`);
      }
    }
    lines.push('');
  }

  lines.push('## Missing Details');
  if (result.missingDecisions.length === 0) {
    lines.push('_All core project details are covered._');
  } else {
    for (const item of result.missingDecisions) {
      const statusLabel = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(`- **${item.label}:** ${item.value} _(${statusLabel})_`);
    }
  }
  lines.push('');

  lines.push('## Open Client Questions');
  if (result.questions.length === 0) {
    lines.push('_No open client questions._');
    lines.push('');
  } else {
    let questionNumber = 1;
    PRIORITY_SEQUENCE.forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`### ${BRIEF_QUESTION_HEADINGS[priority]}`);
      bucket.forEach((q) => {
        lines.push(
          `${questionNumber++}. ${sanitizeClientQuestionText(q.question)}`
        );
      });
      lines.push('');
    });
  }

  lines.push('---');
  lines.push('### Original Client Message');
  lines.push(
    result.rawInput.trim() ||
      '_Original client message transcript omitted in shared snapshot._'
  );
  lines.push('');
  lines.push('_Prepared with BriefReady._');

  return lines.join('\n');
}

/**
 * Generates a clean plain-text project brief suitable for email, Notion, or Docs,
 * with continuous global question numbering.
 */
export function formatBriefAsPlainText(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const titleSuffix =
    result.presetId !== 'general' ? ` — ${preset.name.toUpperCase()}` : '';
  const confirmedAll = result.requirements.filter(
    (r) => r.status === 'Confirmed'
  );
  const { included: confirmed, exclusions } =
    partitionConfirmedRequirements(confirmedAll);
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`PROJECT SCOPE BRIEF${titleSuffix}`);
  lines.push('='.repeat(48));
  lines.push(
    `Clarity Score: ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `Core Details Covered: ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push('');

  lines.push('CONFIRMED SCOPE');
  lines.push('-'.repeat(20));
  if (confirmed.length === 0) {
    lines.push('None explicitly confirmed yet.');
  } else {
    confirmed.forEach((req, idx) => {
      lines.push(`${idx + 1}. [${req.category}] ${req.statement}`);
    });
  }
  lines.push('');

  if (exclusions.length > 0) {
    lines.push('OUT OF SCOPE / EXCLUSIONS');
    lines.push('-'.repeat(25));
    exclusions.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
    });
    lines.push('');
  }

  lines.push('UNCLEAR REQUESTS & RISKS');
  lines.push('-'.repeat(24));
  if (unclear.length === 0) {
    lines.push('No unclear terms flagged.');
  } else {
    unclear.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
      if (req.risk_note) {
        lines.push(`   Risk: ${req.risk_note}`);
      }
    });
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('NEEDS YOUR CALL');
    lines.push('-'.repeat(16));
    pendingTriage.forEach((req, idx) => {
      lines.push(`${idx + 1}. ${req.statement}`);
    });
    lines.push('');
  }

  lines.push('MISSING DETAILS');
  lines.push('-'.repeat(16));
  if (result.missingDecisions.length === 0) {
    lines.push('All core project details covered.');
  } else {
    result.missingDecisions.forEach((item) => {
      const badge = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(`- ${item.label}: ${item.value} (${badge})`);
    });
  }
  lines.push('');

  lines.push('CLIENT QUESTIONS');
  lines.push('-'.repeat(18));
  if (result.questions.length === 0) {
    lines.push('No open questions.');
    lines.push('');
  } else {
    let questionNumber = 1;
    PRIORITY_SEQUENCE.forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`${BRIEF_QUESTION_HEADINGS[priority]}:`);
      bucket.forEach((q) => {
        lines.push(
          `  ${questionNumber++}. ${sanitizeClientQuestionText(q.question)}`
        );
      });
      lines.push('');
    });
  }

  lines.push('ORIGINAL CLIENT MESSAGE');
  lines.push('-'.repeat(23));
  lines.push(
    result.rawInput.trim() ||
      '(Original client message transcript omitted in shared snapshot.)'
  );

  return lines.join('\n');
}

/**
 * Generates a casual, jargon-free WhatsApp reply message.
 * Uses continuous global numbering and omits section headers when only one priority group is active.
 */
export function formatQuestionsForWhatsApp(
  questions: ClientQuestion[],
  presetId: PresetId = 'general'
): string {
  const preset = getPresetById(presetId);
  const projectLabel =
    presetId !== 'general' ? ` for the ${preset.shortLabel.toLowerCase()}` : '';
  const sanitizedQuestions = questions
    .map((q) => ({
      ...q,
      question: sanitizeClientQuestionText(q.question),
    }))
    .filter((q) => q.question.length > 0);

  if (sanitizedQuestions.length === 0) {
    return `Thanks for sharing the details${projectLabel}! Everything looks clear so far — ready to proceed once you give the final go-ahead.`;
  }

  const grouped = groupQuestionsByPriority(sanitizedQuestions);
  const activePriorities = PRIORITY_SEQUENCE.filter(
    (priority) => grouped[priority].length > 0
  );
  const showSectionHeaders = activePriorities.length >= 2;

  const lines: string[] = [];

  lines.push(
    'Thanks for sharing the details! Before I lock in an accurate quote and timeline, could you quickly confirm a few points?'
  );
  lines.push('');

  let questionNumber = 1;
  activePriorities.forEach((priority) => {
    const bucket = grouped[priority];
    if (showSectionHeaders) {
      lines.push(`*${CLIENT_OUTREACH_HEADINGS[priority]}*`);
    }
    bucket.forEach((q) => {
      lines.push(`${questionNumber++}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Feel free to reply inline with numbers (or send a quick voice note). Once confirmed, I will share the exact scope and schedule!'
  );

  return lines.join('\n');
}

/**
 * Generates a polished, jargon-free formal client email with Subject line.
 * Uses continuous global numbering and omits section headers when only one priority group is active.
 */
export function formatQuestionsForEmail(
  questions: ClientQuestion[],
  presetId: PresetId = 'general'
): string {
  const preset = getPresetById(presetId);
  const subjectSuffix = presetId !== 'general' ? ` — ${preset.name}` : '';
  const projectPhrase =
    presetId !== 'general' ? ` for the ${preset.name.toLowerCase()}` : '';
  const sanitizedQuestions = questions
    .map((q) => ({
      ...q,
      question: sanitizeClientQuestionText(q.question),
    }))
    .filter((q) => q.question.length > 0);

  const lines: string[] = [];

  lines.push(
    `Subject: Quick clarifications before finalizing scope${subjectSuffix}`
  );
  lines.push('');
  lines.push('Hi,');
  lines.push('');

  if (sanitizedQuestions.length === 0) {
    lines.push(
      `Thank you for sharing the details${projectPhrase}. Everything looks clear on my end, and I am ready to confirm the final scope and schedule.`
    );
    lines.push('');
    lines.push('Best regards,');
    return lines.join('\n');
  }

  lines.push(
    `Thank you for sharing your requirements${projectPhrase}. Before I lock in an accurate quote, scope, and timeline, could you please clarify the following points?`
  );
  lines.push('');

  const grouped = groupQuestionsByPriority(sanitizedQuestions);
  const activePriorities = PRIORITY_SEQUENCE.filter(
    (priority) => grouped[priority].length > 0
  );
  const showSectionHeaders = activePriorities.length >= 2;

  let questionNumber = 1;
  activePriorities.forEach((priority) => {
    const bucket = grouped[priority];
    if (showSectionHeaders) {
      lines.push(CLIENT_OUTREACH_HEADINGS[priority]);
    }
    bucket.forEach((q) => {
      const indent = showSectionHeaders ? '  ' : '';
      lines.push(`${indent}${questionNumber++}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Once you confirm these details, I will share the finalized scope and timeline.'
  );
  lines.push('');
  lines.push('Best regards,');

  return lines.join('\n');
}

/**
 * Safe cross-browser clipboard write helper.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}