import type { EditionProfile, LexicalRule } from './profile.js';
import type { Diagnostic } from './interpretation.js';
import { invalidUtf16Offset } from './ingestion.js';

/** Only this subset is validated here. This does not certify grammar or reference data. */
export type LexicalProfile = Pick<EditionProfile, 'id' | 'version' | 'edition' | 'status' | 'lexicalRules' | 'normalization'>;
export type LexicalProfileResult =
  | { readonly status: 'complete'; readonly profile: LexicalProfile; readonly diagnostics: readonly [] }
  | { readonly status: 'failed'; readonly diagnostics: readonly Diagnostic[]; readonly profile?: never };
const classes = new Set(['greek', 'latin', 'decimal', 'whitespace', 'combining-mark']);
const normalizations = new Set(['none', 'NFC', 'NFD']);
const reservedKinds = new Set(['unknown']);
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && invalidUtf16Offset(value) === undefined;
}
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key)) && keys.every(key => Object.hasOwn(value, key));
}
function fail(code: string, message: string): LexicalProfileResult {
  return { status: 'failed', diagnostics: [{ code, severity: 'error', message }] };
}

/** Validate runtime data (not a TypeScript assertion). Reject duplicate IDs/matchers and invalid rules. */
export function validateLexicalProfile(input: unknown): LexicalProfileResult {
  if (!record(input) || !nonempty(input.id) || !nonempty(input.version) || !record(input.edition) || !exactKeys(input.edition, ['id', 'version']) || !nonempty(input.edition.id) || !nonempty(input.edition.version) || (input.status !== 'draft' && input.status !== 'reviewed' && input.status !== 'synthetic')) {
    return fail('LEX_PROFILE_IDENTITY', 'Invalid lexical profile identity, edition or review status');
  }
  if (!record(input.normalization) || !exactKeys(input.normalization, ['unicode']) || typeof input.normalization.unicode !== 'string' || !normalizations.has(input.normalization.unicode)) return fail('LEX_PROFILE_NORMALIZATION', 'Expected explicit Unicode normalization: none, NFC or NFD');
  if (!Array.isArray(input.lexicalRules) || input.lexicalRules.length === 0) return fail('LEX_PROFILE_RULES', 'Expected a nonempty ordered lexical rule array');
  const ids = new Set<string>(), matchers = new Set<string>();
  const rules: LexicalRule[] = [];
  for (const [index, rule] of input.lexicalRules.entries()) {
    if (!record(rule) || !exactKeys(rule, ['id', 'tokenKind', 'match']) || !nonempty(rule.id) || !nonempty(rule.tokenKind) || reservedKinds.has(rule.tokenKind) || !record(rule.match) || !exactKeys(rule.match, ['kind', 'value'])) return fail('LEX_PROFILE_RULE', `Invalid lexical rule at index ${index}`);
    const { kind, value } = rule.match;
    if (typeof value !== 'string' || value.length === 0 || invalidUtf16Offset(value) !== undefined || (kind !== 'literal' && kind !== 'class') || (kind === 'class' && !classes.has(value))) return fail('LEX_PROFILE_MATCHER', `Invalid matcher in rule ${rule.id}`);
    const key = JSON.stringify([kind, value]);
    if (ids.has(rule.id)) return fail('LEX_PROFILE_DUPLICATE_ID', `Duplicate lexical rule ID: ${rule.id}`);
    if (matchers.has(key)) return fail('LEX_PROFILE_DUPLICATE_MATCHER', `Duplicate matcher in rule ${rule.id}`);
    ids.add(rule.id); matchers.add(key);
    // The checks above establish the closed matcher vocabulary.
    rules.push({ id: rule.id, tokenKind: rule.tokenKind, match: { kind, value } as LexicalRule['match'] });
  }
  return { status: 'complete', diagnostics: [], profile: { id: input.id, version: input.version, edition: { id: input.edition.id, version: input.edition.version }, status: input.status, lexicalRules: rules, normalization: { unicode: input.normalization.unicode as LexicalProfile['normalization']['unicode'] } } };
}

/** JSON.parse discards duplicate keys. Scan valid JSON syntax for them, including escaped key spellings. */
export function duplicateKey(json: string): string | undefined {
  const stack: (Set<string> | null)[] = [];
  const colon = /\s*:/y;
  for (const token of json.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]]/g)) {
    const raw = token[0];
    if (raw === '{') stack.push(new Set());
    else if (raw === '[') stack.push(null);
    else if (raw === '}' || raw === ']') stack.pop();
    else {
      colon.lastIndex = token.index! + raw.length;
      if (!colon.test(json)) continue;
      const keys = stack.at(-1);
      const key: string = JSON.parse(raw);
      if (keys?.has(key)) return key;
      keys?.add(key);
    }
  }
  return undefined;
}

/** Load lexical subset from an edition profile JSON document. No arbitrary regex/code execution. */
export function loadLexicalProfile(json: string): LexicalProfileResult {
  let input: unknown;
  try { input = JSON.parse(json); }
  catch { return fail('LEX_PROFILE_JSON', 'Malformed profile JSON'); }
  const duplicate = duplicateKey(json);
  if (duplicate !== undefined) return fail('LEX_PROFILE_DUPLICATE_KEY', `Duplicate JSON key: ${JSON.stringify(duplicate)}`);
  return validateLexicalProfile(input);
}
