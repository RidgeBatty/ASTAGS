import { loadLexicalProfile, validateLexicalProfile, type LexicalProfile } from './lexical-profile.js';
import type { DocumentLayout, GrammarDefinition, GrammarFraming, GrammarRecovery, GrammarRule, GrammarSymbol } from './profile.js';
import { invalidUtf16Offset } from './ingestion.js';
import type { Diagnostic } from './interpretation.js';
export type SyntaxProfile = LexicalProfile & { readonly grammar: GrammarDefinition; readonly documentLayout?: DocumentLayout; readonly semantics?: unknown; readonly references?: unknown; readonly evidenceBindings?: unknown };
export type GrammarProfileResult = { readonly status: 'complete'; readonly profile: SyntaxProfile; readonly diagnostics: readonly [] } | { readonly status: 'failed'; readonly diagnostics: readonly Diagnostic[] };
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const name = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && invalidUtf16Offset(v) === undefined;
const keys = (v: Record<string, unknown>, allowed: readonly string[]) => Object.keys(v).every(k => allowed.includes(k));
const fail = (message: string): GrammarProfileResult => ({ status: 'failed', diagnostics: [{ code: 'GRAMMAR_CONFIG', severity: 'error', message }] });

/** Validate the lexical and grammar subsets; no reference assertions are certified here. */
export function validateSyntaxProfile(input: unknown): GrammarProfileResult {
  const lexical = validateLexicalProfile(input);
  if (lexical.status === 'failed') return { status: 'failed', diagnostics: lexical.diagnostics };
  const g = (input as Record<string, unknown>).grammar;
  if (!record(g) || !keys(g, ['start','rules','framing','recovery']) || !name(g.start) || !Array.isArray(g.rules) || g.rules.length === 0 || g.rules.length > 256) return fail('Expected a named start rule and 1–256 grammar rules');
  const lex = new Map(lexical.profile.lexicalRules.map(r => [r.id, r]));
  const rules = new Map<string, GrammarRule>();
  for (const r of g.rules) {
    if (!record(r) || !keys(r, ['name','alternatives']) || !name(r.name) || rules.has(r.name) || !Array.isArray(r.alternatives) || !r.alternatives.length || r.alternatives.length > 64) return fail('Invalid or duplicate grammar rule (maximum 64 alternatives per rule)');
    const alternatives: GrammarSymbol[][] = [];
    const seen = new Set<string>();
    for (const a of r.alternatives) {
      if (!Array.isArray(a) || a.length > 64) return fail(`Invalid alternative in ${r.name}`);
      const symbols: GrammarSymbol[] = [];
      for (const s of a) {
        if (!record(s)) return fail(`Invalid symbol in ${r.name}`);
        if (s.kind === 'rule' && keys(s, ['kind','name']) && name(s.name)) symbols.push({kind:'rule',name:s.name});
        else if (s.kind === 'token' && keys(s, ['kind','tokenKind','literal','literals','ruleId']) && name(s.tokenKind) && (!Object.hasOwn(s,'literal') || (typeof s.literal === 'string' && s.literal.length > 0 && s.literal.length <= 256 && invalidUtf16Offset(s.literal) === undefined)) && (!Object.hasOwn(s,'ruleId') || name(s.ruleId)) && (!Object.hasOwn(s,'literals') || (!Object.hasOwn(s,'literal') && Array.isArray(s.literals) && s.literals.length>0 && s.literals.length<=512 && s.literals.every(x=>typeof x==='string' && x.length>0 && x.length<=256 && invalidUtf16Offset(x)===undefined) && new Set(s.literals).size===s.literals.length))) {
          const matching = [...lex.values()].filter(l => l.tokenKind === s.tokenKind && (s.ruleId === undefined || l.id === s.ruleId) && (s.literal === undefined || l.match.kind === 'class' || l.match.value === s.literal));
          if (!matching.length || (Array.isArray(s.literals) && s.literals.some(x=>!matching.some(l=>l.match.kind==='class'||l.match.value===x)))) return fail(`Token matcher in ${r.name} has no corresponding lexical rule`);
          symbols.push({kind:'token',tokenKind:s.tokenKind,...(typeof s.literal === 'string' ? {literal:s.literal} : {}),...(typeof s.ruleId === 'string' ? {ruleId:s.ruleId} : {}),...(Array.isArray(s.literals)?{literals:s.literals as string[]}: {})});
        } else return fail(`Invalid symbol in ${r.name}`);
      }
      const signature = JSON.stringify(symbols);
      if (seen.has(signature)) return fail(`Duplicate alternative in ${r.name}`);
      seen.add(signature); alternatives.push(symbols);
    }
    rules.set(r.name,{name:r.name,alternatives});
  }
  if (!rules.has(g.start)) return fail('Unknown start rule');
  for (const r of rules.values()) for (const a of r.alternatives) for (const s of a) if (s.kind === 'rule' && !rules.has(s.name)) return fail(`Unknown rule ${s.name} in ${r.name}`);
  // Fixed-point nullable/productive sets; then reject recursion reachable without consuming a token.
  const nullable = new Set<string>(), productive = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const r of rules.values()) {
      if (!nullable.has(r.name) && r.alternatives.some(a => a.every(s => s.kind === 'rule' && nullable.has(s.name)))) { nullable.add(r.name); changed = true; }
      if (!productive.has(r.name) && r.alternatives.some(a => a.every(s => s.kind === 'token' || productive.has(s.name)))) { productive.add(r.name); changed = true; }
    }
  }
  if (nullable.has(g.start)) return fail('Start rule must consume input');
  if (productive.size !== rules.size) return fail('Nonproductive grammar rule');
  const edges = new Map<string, Set<string>>();
  for (const r of rules.values()) {
    const e = new Set<string>();
    for (const a of r.alternatives) for (const s of a) { if (s.kind === 'token') break; e.add(s.name); if (!nullable.has(s.name)) break; }
    edges.set(r.name,e);
  }
  const active = new Set<string>(), visited = new Set<string>();
  function cyclic(n: string): boolean {
    if (active.has(n)) return true;
    if (visited.has(n)) return false;
    active.add(n);
    for (const next of edges.get(n)!) if (cyclic(next)) return true;
    active.delete(n); visited.add(n); return false;
  }
  if ([...rules.keys()].some(cyclic)) return fail('Non-consuming recursion is not supported');
  let framing: GrammarFraming | undefined;
  if (Object.hasOwn(g,'framing')) {
    const f = g.framing;
    if (!record(f) || !keys(f,['boundaryRuleId','guardPairs','paddingRuleIds','boundaryContext']) || !name(f.boundaryRuleId) || lex.get(f.boundaryRuleId)?.match.kind !== 'literal' || (Object.hasOwn(f,'boundaryContext') && f.boundaryContext !== 'padding-or-edge') || !Array.isArray(f.guardPairs) || !Array.isArray(f.paddingRuleIds)) return fail('Invalid excerpt framing');
    const used = new Set([f.boundaryRuleId]);
    const pairs: {openRuleId:string;closeRuleId:string;allowUnpairedClose?:boolean}[] = [];
    for (const p of f.guardPairs) {
      if (!record(p) || !keys(p,['openRuleId','closeRuleId','allowUnpairedClose']) || !name(p.openRuleId) || !name(p.closeRuleId) || p.openRuleId === p.closeRuleId || (Object.hasOwn(p,'allowUnpairedClose') && typeof p.allowUnpairedClose !== 'boolean') || [p.openRuleId,p.closeRuleId].some(id => used.has(id) || lex.get(id)?.match.kind !== 'literal')) return fail('Invalid or conflicting framing guard pair');
      used.add(p.openRuleId); used.add(p.closeRuleId); pairs.push({openRuleId:p.openRuleId,closeRuleId:p.closeRuleId,...(p.allowUnpairedClose===true?{allowUnpairedClose:true}:{})});
    }
    const padding: string[] = [];
    for (const id of f.paddingRuleIds) {
      if (!name(id) || used.has(id) || lex.get(id)?.match.kind !== 'class' || lex.get(id)?.match.value !== 'whitespace') return fail('Framing padding must select distinct whitespace class rules');
      used.add(id); padding.push(id);
    }
    if(f.boundaryContext && !padding.length) return fail('Contextual boundaries require padding rules');
    framing = {boundaryRuleId:f.boundaryRuleId,guardPairs:pairs,paddingRuleIds:padding,...(f.boundaryContext === 'padding-or-edge' ? {boundaryContext:f.boundaryContext} : {})};
  }
  let recovery: GrammarRecovery | undefined;
  if (Object.hasOwn(g,'recovery')) {
    const r=g.recovery;
    if (!record(r) || !keys(r,['headRule','readingRule','lemmaDelimiterRuleId','readingDelimiterRuleId']) || !name(r.headRule) || !name(r.readingRule) || !rules.has(r.headRule) || !rules.has(r.readingRule) || nullable.has(r.headRule) || nullable.has(r.readingRule) || !name(r.lemmaDelimiterRuleId) || !name(r.readingDelimiterRuleId) || r.lemmaDelimiterRuleId===r.readingDelimiterRuleId || lex.get(r.lemmaDelimiterRuleId)?.match.kind!=='literal' || lex.get(r.readingDelimiterRuleId)?.match.kind!=='literal' || !framing || [r.lemmaDelimiterRuleId,r.readingDelimiterRuleId].includes(framing.boundaryRuleId)) return fail('Invalid hierarchical recovery convention');
    recovery={headRule:r.headRule,readingRule:r.readingRule,lemmaDelimiterRuleId:r.lemmaDelimiterRuleId,readingDelimiterRuleId:r.readingDelimiterRuleId};
  }
  const layout = (input as Record<string, unknown>).documentLayout;
  let documentLayout: DocumentLayout | undefined;
  if (Object.hasOwn(input as object,'documentLayout')) {
    if (!record(layout) || !keys(layout,['format','work','mainPrefix','apparatusVolume']) || layout.format !== 'accordance-plain-v1' || !name(layout.work) || !name(layout.mainPrefix) || !name(layout.apparatusVolume) || /[\r\n]/.test(layout.mainPrefix) || /[\r\n\]]/.test(layout.apparatusVolume)) return fail('Invalid document layout');
    documentLayout = {format:layout.format,work:layout.work,mainPrefix:layout.mainPrefix,apparatusVolume:layout.apparatusVolume};
  }
  return {status:'complete',diagnostics:[],profile:{...lexical.profile,...(Object.hasOwn(input as object,'semantics')?{semantics:(input as Record<string,unknown>).semantics}:{}),...(Object.hasOwn(input as object,'references')?{references:(input as Record<string,unknown>).references}:{}),...(Object.hasOwn(input as object,'evidenceBindings')?{evidenceBindings:(input as Record<string,unknown>).evidenceBindings}:{}),...(documentLayout?{documentLayout}:{}),grammar:{start:g.start,rules:[...rules.values()],...(framing ? {framing} : {}),...(recovery?{recovery}:{})}}};
}
export function loadSyntaxProfile(json: string): GrammarProfileResult {
  const lexical = loadLexicalProfile(json); // includes duplicate-key detection across the document
  if (lexical.status === 'failed') return {status:'failed',diagnostics:lexical.diagnostics};
  return validateSyntaxProfile(JSON.parse(json));
}
