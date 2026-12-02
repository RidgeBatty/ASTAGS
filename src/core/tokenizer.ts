import { idKey, makeSpan, sourceText, type SourceDocument, type Token, type VersionRef } from './source.js';
import type { Diagnostic } from './interpretation.js';
import type { LexicalMatcher, LexicalRule } from './profile.js';
import { validateLexicalProfile, type LexicalProfile } from './lexical-profile.js';
import { invalidUtf16Offset } from './ingestion.js';

export interface LexicalToken extends Token {
  /** Absent only for explicit unknown fallback tokens. */
  readonly ruleId?: string;
}
export type TokenizationResult = { readonly diagnostics: readonly Diagnostic[]; readonly tokens: readonly LexicalToken[] } & (
  | { readonly status: 'complete' | 'partial'; readonly profile: VersionRef; readonly normalization: LexicalProfile['normalization']['unicode'] }
  | { readonly status: 'failed'; readonly profile?: never; readonly normalization?: never }
);

const letter = /\p{Letter}/u, greek = /\p{Script=Greek}/u, latin = /\p{Script=Latin}/u;
const mark = /\p{Mark}/u, decimal = /\p{Decimal_Number}/u, whitespace = /\p{White_Space}/u;
function codePoint(text: string, offset: number): string {
  const cp = text.codePointAt(offset);
  return cp === undefined ? '' : String.fromCodePoint(cp);
}
function inClass(value: Extract<LexicalMatcher, { kind: 'class' }>['value'], cp: string): boolean {
  switch (value) {
    case 'greek': return letter.test(cp) && greek.test(cp);
    case 'latin': return letter.test(cp) && latin.test(cp);
    case 'decimal': return decimal.test(cp);
    case 'whitespace': return whitespace.test(cp);
    case 'combining-mark': return mark.test(cp);
  }
}
function matchLength(rule: LexicalRule, text: string, offset: number): number {
  const match = rule.match;
  if (match.kind === 'literal') return text.startsWith(match.value, offset) ? match.value.length : 0;
  const first = codePoint(text, offset);
  if (!inClass(match.value, first)) return 0;
  let end = offset + first.length;
  while (end < text.length) {
    const cp = codePoint(text, end);
    if (!inClass(match.value, cp) && !((match.value === 'greek' || match.value === 'latin') && mark.test(cp))) break;
    end += cp.length;
  }
  return end - offset;
}
function failure(code: string, message: string): TokenizationResult {
  return { status: 'failed', tokens: [], diagnostics: [{ code, severity: 'error', message }] };
}

/** Maximal munch: longest match wins; declaration order breaks equal-length ties. */
export function tokenize(source: SourceDocument, inputProfile: unknown): TokenizationResult {
  const validated = validateLexicalProfile(inputProfile);
  if (validated.status === 'failed') return { status: 'failed', tokens: [], diagnostics: validated.diagnostics };
  const profile = validated.profile;
  if (source.id.edition.id !== profile.edition.id || source.id.edition.version !== profile.edition.version) return failure('LEX_EDITION_MISMATCH', 'Source and lexical profile belong to different editions');
  if (invalidUtf16Offset(source.text) !== undefined) return failure('LEX_INVALID_UTF16', 'Source contains an unpaired UTF-16 surrogate; use ingestion first');
  const tokens: LexicalToken[] = [], diagnostics: Diagnostic[] = [];
  for (let offset = 0; offset < source.text.length;) {
    let best: LexicalRule | undefined, length = 0;
    for (const rule of profile.lexicalRules) {
      const n = matchLength(rule, source.text, offset);
      if (n > length) { best = rule; length = n; }
    }
    if (!best) length = codePoint(source.text, offset).length;
    const span = makeSpan(source, offset, offset + length);
    const raw = source.text.slice(span.start, span.end);
    const normalized = profile.normalization.unicode === 'none' ? raw : raw.normalize(profile.normalization.unicode);
    tokens.push({
      id: { edition: source.id.edition, kind: 'token', localId: JSON.stringify([idKey(source.id), profile.id, profile.version, span.start, span.end]) },
      span, raw, kind: best?.tokenKind ?? 'unknown', ...(best ? { ruleId: best.id } : {}),
      comparison: [{ text: normalized, source: span }],
    });
    if (!best) diagnostics.push({ code: 'LEX_UNKNOWN', severity: 'warning', message: `No lexical rule for U+${raw.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`, span });
    offset += length;
  }
  return { status: diagnostics.length === 0 ? 'complete' : 'partial', profile: { id: profile.id, version: profile.version }, normalization: profile.normalization.unicode, tokens, diagnostics };
}

/** Verify contiguous, exact, source-linked coverage; do not reconstruct from comparison values. */
export function reconstructSource(source: SourceDocument, tokens: readonly Token[]): string {
  let offset = 0;
  const pieces: string[] = [];
  for (const token of tokens) {
    if (token.span.start !== offset || token.span.end <= offset || sourceText(source, token.span) !== token.raw) throw new RangeError('Token coverage or raw text mismatch');
    pieces.push(token.raw);
    offset = token.span.end;
  }
  if (offset !== source.text.length) throw new RangeError('Incomplete token coverage');
  return pieces.join('');
}
