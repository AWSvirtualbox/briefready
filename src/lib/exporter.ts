import { getPresetById } from '@/lib/presets';
import type {
  BriefAnalysisResult,
  ClientQuestion,
  PresetId,
  QuestionPriority,
} from '@/lib/types';

const PRIORITY_META: Record<
  QuestionPriority,
  { title: string; short: string; emoji: string }
> = {
  P1: {
    title: 'P1 — Blockers (Scope, Functionality & Timeline)',
    short: 'P1 Blockers',
    emoji: '🔴',
  },
  P2: {
    title: 'P2 — Important (Content, Ownership & Handover)',
    short: 'P2 Important',
    emoji: '🟡',
  },
  P3: {
    title: 'P3 — Design & Polish (References & Preferences)',
    short: 'P3 Polish',
    emoji: '🔵',
  },
};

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
 * Generates a clean, evidence-anchored Markdown project brief.
 */
export function formatBriefAsMarkdown(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const confirmed = result.requirements.filter((r) => r.status === 'Confirmed');
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`# Project Brief Review — ${preset.name}`);
  lines.push('');
  lines.push(
    `- **Clarity Score:** ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `- **Guardrail Pillars Confirmed:** ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push(
    `- **Verification Mode:** ${result.meta.mode} (${result.meta.modelUsed})`
  );
  lines.push(
    `- **Reviewed At:** ${new Date(result.meta.analyzedAt).toLocaleString()}`
  );
  lines.push('');

  lines.push('## 1. Confirmed Requirements');
  if (confirmed.length === 0) {
    lines.push('_None explicitly confirmed yet._');
  } else {
    for (const req of confirmed) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `- **[${req.category}]** ${req.statement}${refs ? ` _(Source: ${refs})_` : ''}`
      );
    }
  }
  lines.push('');

  lines.push('## 2. Unclear Terms & Scope Risks');
  if (unclear.length === 0) {
    lines.push('_No unclear or subjective terms flagged._');
  } else {
    for (const req of unclear) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `- **[${req.category}]** ${req.statement}${refs ? ` _(Source: ${refs})_` : ''}`
      );
      if (req.risk_note) {
        lines.push(`  - _Risk:_ ${req.risk_note}`);
      }
    }
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('## 3. Pending Scoping Decisions (Needs Your Call)');
    for (const req of pendingTriage) {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `- **[${req.category}]** ${req.statement}${refs ? ` _(Source: ${refs})_` : ''}`
      );
      if (req.risk_note) {
        lines.push(`  - _Note:_ ${req.risk_note}`);
      }
    }
    lines.push('');
  }

  lines.push('## Missing Decisions & Project Pillars');
  if (result.missingDecisions.length === 0) {
    lines.push('_All required project pillars are resolved._');
  } else {
    for (const item of result.missingDecisions) {
      const statusLabel = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(
        `- **[${item.priority}] ${item.label}:** ${item.value} _(${statusLabel})_`
      );
    }
  }
  lines.push('');

  lines.push('## Deliverables Checklist');
  if (result.deliverables.length === 0) {
    lines.push('_No deliverables listed._');
  } else {
    for (const deliv of result.deliverables) {
      const box = deliv.completed ? '[x]' : '[ ]';
      const refs = formatClauseRefs(deliv.clause_ids);
      lines.push(
        `- ${box} **${deliv.title}** — _${deliv.status}_${refs ? ` (${refs})` : ''}`
      );
      if (deliv.note) {
        lines.push(`  - ${deliv.note}`);
      }
    }
  }
  lines.push('');

  lines.push('## Open Client Questions');
  if (result.questions.length === 0) {
    lines.push('_No open client questions._');
  } else {
    (['P1', 'P2', 'P3'] as QuestionPriority[]).forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`### ${PRIORITY_META[priority].title}`);
      bucket.forEach((q, idx) => {
        const ref = q.sourceRef ? ` _(${q.sourceRef})_` : '';
        lines.push(`${idx + 1}. ${q.question}${ref}`);
      });
      lines.push('');
    });
  }

  lines.push('---');
  lines.push('### Indexed Original Request');
  for (const clause of result.clauses) {
    lines.push(`- **[C${clause.id}]** ${clause.text}`);
  }
  lines.push('');
  lines.push(
    '_Generated with BriefReady (Zero-Assumption Scoping Aid — not legal counsel)._'
  );

  return lines.join('\n');
}

/**
 * Generates a clean plain-text project brief suitable for email, Notion, or Docs.
 */
export function formatBriefAsPlainText(result: BriefAnalysisResult): string {
  const preset = getPresetById(result.presetId);
  const confirmed = result.requirements.filter((r) => r.status === 'Confirmed');
  const unclear = result.requirements.filter((r) => r.status === 'Unclear');
  const pendingTriage = result.requirements.filter(
    (r) => r.status === 'Needs_User_Call'
  );
  const groupedQuestions = groupQuestionsByPriority(result.questions);

  const lines: string[] = [];

  lines.push(`PROJECT BRIEF REVIEW — ${preset.name.toUpperCase()}`);
  lines.push('='.repeat(54));
  lines.push(
    `Clarity Score: ${result.clarity.score}/100 (${result.clarity.riskLevel})`
  );
  lines.push(
    `Guardrail Pillars Confirmed: ${result.clarity.confirmedPillars}/${result.clarity.totalPillars}`
  );
  lines.push(`Mode: ${result.meta.mode} (${result.meta.modelUsed})`);
  lines.push('');

  lines.push('CONFIRMED REQUIREMENTS');
  lines.push('-'.repeat(24));
  if (confirmed.length === 0) {
    lines.push('None explicitly confirmed yet.');
  } else {
    confirmed.forEach((req, idx) => {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `${idx + 1}. [${req.category}] ${req.statement}${refs ? ` (Source: ${refs})` : ''}`
      );
    });
  }
  lines.push('');

  lines.push('UNCLEAR TERMS & SCOPE RISKS');
  lines.push('-'.repeat(27));
  if (unclear.length === 0) {
    lines.push('No unclear terms flagged.');
  } else {
    unclear.forEach((req, idx) => {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `${idx + 1}. [${req.category}] ${req.statement}${refs ? ` (Source: ${refs})` : ''}`
      );
      if (req.risk_note) {
        lines.push(`   Risk: ${req.risk_note}`);
      }
    });
  }
  lines.push('');

  if (pendingTriage.length > 0) {
    lines.push('NEEDS YOUR CALL (PENDING TRIAGE)');
    lines.push('-'.repeat(32));
    pendingTriage.forEach((req, idx) => {
      const refs = formatClauseRefs(req.clause_ids);
      lines.push(
        `${idx + 1}. [${req.category}] ${req.statement}${refs ? ` (Source: ${refs})` : ''}`
      );
    });
    lines.push('');
  }

  lines.push('MISSING DECISIONS');
  lines.push('-'.repeat(18));
  if (result.missingDecisions.length === 0) {
    lines.push('All required pillars covered.');
  } else {
    result.missingDecisions.forEach((item) => {
      const badge = item.isResolved ? 'Resolved' : 'To be confirmed';
      lines.push(`- [${item.priority}] ${item.label}: ${item.value} (${badge})`);
    });
  }
  lines.push('');

  lines.push('DELIVERABLES CHECKLIST');
  lines.push('-'.repeat(22));
  if (result.deliverables.length === 0) {
    lines.push('No deliverables listed.');
  } else {
    result.deliverables.forEach((deliv) => {
      const mark = deliv.completed ? '[DONE]' : '[OPEN]';
      lines.push(`- ${mark} ${deliv.title} — ${deliv.status}`);
      if (deliv.note) {
        lines.push(`  Note: ${deliv.note}`);
      }
    });
  }
  lines.push('');

  lines.push('CLIENT CLARIFICATION QUESTIONS');
  lines.push('-'.repeat(30));
  if (result.questions.length === 0) {
    lines.push('No open questions.');
  } else {
    (['P1', 'P2', 'P3'] as QuestionPriority[]).forEach((priority) => {
      const bucket = groupedQuestions[priority];
      if (bucket.length === 0) return;
      lines.push(`${PRIORITY_META[priority].title}:`);
      bucket.forEach((q, idx) => {
        lines.push(`  ${idx + 1}. ${q.question}`);
      });
      lines.push('');
    });
  }

  lines.push('INDEXED SOURCE CLAUSES');
  lines.push('-'.repeat(22));
  result.clauses.forEach((clause) => {
    lines.push(`[C${clause.id}] ${clause.text}`);
  });

  return lines.join('\n');
}

/**
 * Generates a WhatsApp-friendly reply message with bold priority headers.
 */
export function formatQuestionsForWhatsApp(
  questions: ClientQuestion[],
  presetId: PresetId
): string {
  const preset = getPresetById(presetId);
  if (questions.length === 0) {
    return `Hi! Everything in your ${preset.shortLabel.toLowerCase()} brief looks clear so far — ready to proceed once you give the final go-ahead.`;
  }

  const grouped = groupQuestionsByPriority(questions);
  const lines: string[] = [];

  lines.push(
    `Hi! Thanks for sharing the details for the ${preset.shortLabel.toLowerCase()}. Before I finalize the timeline and quote, could you quickly confirm these points so we don't assume anything?`
  );
  lines.push('');

  (['P1', 'P2', 'P3'] as QuestionPriority[]).forEach((priority) => {
    const bucket = grouped[priority];
    if (bucket.length === 0) return;
    lines.push(`*${PRIORITY_META[priority].short}:*`);
    bucket.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Feel free to reply inline with numbers (or send a quick voice note). Once confirmed, I will share the exact scope and schedule!'
  );

  return lines.join('\n');
}

/**
 * Generates a polished, ready-to-send client email with Subject line.
 */
export function formatQuestionsForEmail(
  questions: ClientQuestion[],
  presetId: PresetId
): string {
  const preset = getPresetById(presetId);
  const lines: string[] = [];

  lines.push(`Subject: Quick clarifications before finalizing scope — ${preset.name}`);
  lines.push('');
  lines.push('Hi,');
  lines.push('');

  if (questions.length === 0) {
    lines.push(
      `Thank you for sharing the details for the ${preset.name.toLowerCase()}. Everything looks clear on my end, and I am ready to confirm the final deliverables and schedule.`
    );
    lines.push('');
    lines.push('Best regards,');
    return lines.join('\n');
  }

  lines.push(
    `Thank you for sharing your requirements for the ${preset.name.toLowerCase()}. To make sure the scope, deliverables, and timeline match your expectations with zero surprises, could you please clarify the following items?`
  );
  lines.push('');

  const grouped = groupQuestionsByPriority(questions);

  (['P1', 'P2', 'P3'] as QuestionPriority[]).forEach((priority) => {
    const bucket = grouped[priority];
    if (bucket.length === 0) return;
    lines.push(PRIORITY_META[priority].title);
    bucket.forEach((q, idx) => {
      lines.push(`  ${idx + 1}. ${q.question}`);
    });
    lines.push('');
  });

  lines.push(
    'Once you confirm these details, I will lock in the finalized brief, deliverables checklist, and launch milestones.'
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