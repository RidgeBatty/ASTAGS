import { validateSyntaxProfile } from './grammar-profile.js';
import { tokenize, type LexicalToken } from './tokenizer.js';
import { makeSpan, type SourceDocument, type SourceSpan, type VersionRef } from './source.js';
import type { Diagnostic, SyntaxItem, SyntaxNode } from './interpretation.js';
import type { GrammarDefinition, GrammarSymbol } from './profile.js';

export interface ParseLimits { readonly maxSteps: number; readonly maxDepth: number; readonly maxStates: number; readonly maxTokens: number }
export const DEFAULT_PARSE_LIMITS: Readonly<ParseLimits> = Object.freeze({maxSteps:100000,maxDepth:64,maxStates:64,maxTokens:4000});
export interface RecoveryPart { readonly role: 'head' | 'reading' | 'separator'; readonly span: SourceSpan; readonly candidates: readonly SyntaxNode[] }
export interface SyntaxFragment {
  readonly status: 'matched' | 'ambiguous' | 'unmatched' | 'incomplete' | 'boundary' | 'padding';
  readonly span: SourceSpan;
  /** Half-open indices into the original lexical token array. */
  readonly tokenStart: number; readonly tokenEnd: number;
  readonly candidates: readonly SyntaxNode[];
  readonly recovery?: readonly RecoveryPart[];
}
export interface SyntaxParseResult {
  readonly status: 'complete' | 'partial' | 'failed'; readonly source: SourceDocument;
  readonly profile?: VersionRef; readonly tokens: readonly LexicalToken[];
  readonly fragments: readonly SyntaxFragment[]; readonly diagnostics: readonly Diagnostic[];
  readonly steps: number;
}
class BudgetExceeded extends Error {}

/** Match all full-fragment alternatives. Never select a candidate after truncating search. */
function matchFragment(grammar: GrammarDefinition, tokens: readonly LexicalToken[], start: number, end: number, span: (a:number,b:number)=>SourceSpan, limits: ParseLimits, tick: ()=>void, startRule=grammar.start): SyntaxNode[] {
  const rules = new Map(grammar.rules.map(r=>[r.name,r.alternatives]));
  // Conservative FIRST-token lookahead. The validated grammar has no non-consuming
  // recursion, so checking the nullable-prefix graph terminates. Only impossible
  // alternatives are skipped; competing viable derivations are still explored.
  const nullable=new Set<string>();
  for(let changed=true;changed;){changed=false;for(const [name,alts] of rules)if(!nullable.has(name)&&alts.some(a=>a.every(s=>s.kind==='rule'&&nullable.has(s.name)))){nullable.add(name);changed=true;}}
  const terminalMatches=(s:Extract<GrammarSymbol,{kind:'token'}>,pos:number)=>{
    const t=pos<end?tokens[pos]:undefined;
    return !!t&&t.kind===s.tokenKind&&(s.literal===undefined||s.literal===t.raw)&&(s.literals===undefined||s.literals.includes(t.raw))&&(s.ruleId===undefined||s.ruleId===t.ruleId);
  };
  const firstMemo=new Map<string,boolean>();
  function starts(name:string,pos:number):boolean {
    const key=JSON.stringify([name,pos]);const hit=firstMemo.get(key);if(hit!==undefined)return hit;
    tick();const found=rules.get(name)!.some(a=>{tick();return possible(a,pos,false);});firstMemo.set(key,found);return found;
  }
  function possible(alt:readonly GrammarSymbol[],pos:number,allowEmpty:boolean):boolean {
    for(const s of alt){
      if(s.kind==='token')return terminalMatches(s,pos);
      if(starts(s.name,pos))return true;
      if(!nullable.has(s.name))return false;
    }
    return allowEmpty;
  }
  type State = {end:number;children:SyntaxItem[];expanded:number};
  type Match = {end:number;node:SyntaxNode;expanded:number};
  function push<T extends {expanded:number}>(out:T[], item:T) { tick(); if(item.expanded>limits.maxSteps)throw new BudgetExceeded('expanded tree limit'); if (out.length >= limits.maxStates) throw new BudgetExceeded('state limit'); out.push(item); }
  // Per-fragment memoization of fully explored rule results. Depth is part of the key
  // so a cached result can never bypass the configured depth ceiling. No cache is
  // shared across source fragments or recovery invocations; failed searches are not stored.
  const memo = new Map<string,Match[]>();
  function match(name:string,pos:number,depth:number): Match[] {
    tick(); if (depth > limits.maxDepth) throw new BudgetExceeded('depth limit');
    const key=JSON.stringify([name,pos,depth]);
    const cached=memo.get(key);if(cached!==undefined)return cached;
    const out: Match[] = [];
    for (const alt of rules.get(name)!) {
      tick(); if(!possible(alt,pos,true))continue; let states: State[] = [{end:pos,children:[],expanded:0}];
      for (const symbol of alt) {
        const next: State[] = [];
        for (const state of states) {
          tick();
          if (symbol.kind === 'rule') {
            for (const m of match(symbol.name,state.end,depth+1)) push(next,{end:m.end,children:[...state.children,{kind:'node',node:m.node}],expanded:state.expanded+1+m.expanded});
          } else {
            const token = state.end < end ? tokens[state.end] : undefined;
            if (token && terminalMatches(symbol,state.end)) push(next,{end:state.end+1,children:[...state.children,{kind:'token',token:token.id,span:token.span}],expanded:state.expanded+1});
          }
        }
        states = next;
        if (!states.length) break;
      }
      for (const state of states) push(out,{end:state.end,node:{rule:name,span:span(pos,state.end),children:state.children},expanded:1+state.expanded});
    }
    memo.set(key,out);
    return out;
  }
  const complete=match(startRule,start,0).filter(m=>m.end===end);
  // Memoized trees share subtrees internally; bound their expanded output too, so
  // serialization/traversal cannot explode on repeated nullable productions.
  for(const m of complete)for(let i=0;i<m.expanded;i++)tick();
  return complete.map(m=>m.node);
}

/** Parse a declared, already isolated apparatus excerpt, not an arbitrary edition page. */
export function parseSyntax(source: SourceDocument, inputProfile: unknown, requested: Partial<ParseLimits> = {}): SyntaxParseResult {
  const lexical = tokenize(source,inputProfile);
  const diagnostics: Diagnostic[] = [...lexical.diagnostics];
  const tokens = lexical.tokens, fragments: SyntaxFragment[] = [];
  let steps = 0;
  const span = (a:number,b:number) => makeSpan(source,tokens[a]?.span.start ?? source.text.length,b===a ? (tokens[a]?.span.start ?? source.text.length) : tokens[b-1]!.span.end);
  const add = (status:SyntaxFragment['status'],a:number,b:number,candidates:readonly SyntaxNode[]=[],recovery?:readonly RecoveryPart[]) => fragments.push({status,span:span(a,b),tokenStart:a,tokenEnd:b,candidates,...(recovery?{recovery}:{})});
  const result = (status:SyntaxParseResult['status']): SyntaxParseResult => ({status,source,tokens,fragments,diagnostics,steps,...(lexical.status !== 'failed' ? {profile:lexical.profile} : {})});
  const fatal = (code:string,message:string) => {diagnostics.push({code,severity:'error',message}); if(tokens.length) add('incomplete',0,tokens.length); return result('failed');};
  if (lexical.status === 'failed') return result('failed');
  if (source.role !== 'apparatus') return fatal('PARSE_ROLE','Only apparatus sources are accepted by the syntax parser');
  const validated = validateSyntaxProfile(inputProfile);
  if (validated.status === 'failed') { diagnostics.push(...validated.diagnostics); if(tokens.length) add('incomplete',0,tokens.length); return result('failed'); }
  const limits = {...DEFAULT_PARSE_LIMITS,...requested};
  if ((Object.keys(DEFAULT_PARSE_LIMITS) as (keyof ParseLimits)[]).some(k=>!Number.isSafeInteger(limits[k]) || limits[k]<1 || limits[k]>DEFAULT_PARSE_LIMITS[k])) return fatal('PARSE_LIMIT_CONFIG','Parse limits must be positive integers at or below the supported ceilings');
  if (tokens.length > limits.maxTokens) return fatal('PARSE_TOKEN_LIMIT',`Excerpt exceeds the ${limits.maxTokens}-token syntax limit; original tokens retained`);
  const grammar = validated.profile.grammar;
  const tick = () => { if (steps >= limits.maxSteps) throw new BudgetExceeded('step limit'); steps++; };
  // Recovery is a separate, bounded interpretation of an unmatched fragment. Never turn it into a full match.
  function recover(a:number,b:number): RecoveryPart[] | undefined {
    const config=grammar.recovery, framing=grammar.framing;
    if(!config||!framing) return;
    const guardStack:string[]=[]; const openers=new Map(framing.guardPairs.map(p=>[p.openRuleId,p.closeRuleId]));
    const closers=new Set(framing.guardPairs.map(p=>p.closeRuleId));
    let delimiter=-1; const separators:number[]=[];
    for(let i=a;i<b;i++) {
      tick(); const id=tokens[i]?.ruleId; if(!id)continue;
      if(openers.has(id)){guardStack.push(openers.get(id)!);continue;}
      if(guardStack.length && closers.has(id)){if(guardStack.pop()!==id)return;continue;}
      if(guardStack.length)continue;
      if(id===config.lemmaDelimiterRuleId){if(delimiter>=0)return;delimiter=i;}
      else if(closers.has(id))return;
      if(id===config.readingDelimiterRuleId){if(delimiter<0)return;separators.push(i);}
    }
    if(guardStack.length||delimiter<0)return;
    const isPadding=(i:number)=>framing.paddingRuleIds.includes(tokens[i]?.ruleId??'');
    let headEnd=delimiter+1;while(headEnd<b&&isPadding(headEnd))headEnd++;
    const head=matchFragment(grammar,tokens,a,headEnd,span,limits,tick,config.headRule);
    if(head.length!==1)return;
    const parts:RecoveryPart[]=[{role:'head',span:span(a,headEnd),candidates:head}];
    let start=headEnd;
    for(const end of [...separators,b]){
      let left=start,right=end;while(left<right&&isPadding(left))left++;while(right>left&&isPadding(right-1))right--;
      // Whole reading (ignoring edge padding) only; never promote an arbitrary matched prefix.
      const candidates=left<right?matchFragment(grammar,tokens,left,right,span,limits,tick,config.readingRule):[];
      parts.push({role:'reading',span:span(start,end),candidates});
      if(end<b)parts.push({role:'separator',span:span(end,end+1),candidates:[]});
      start=end+1;
    }
    return parts;
  }
  let stopped = false, entries = 0;
  const segment = (a:number,b:number) => {
    entries++;
    if (stopped) { add('incomplete',a,b); return; }
    try {
      const candidates = matchFragment(grammar,tokens,a,b,span,limits,tick);
      if (candidates.length===1) add('matched',a,b,candidates);
      else if(candidates.length>1) { add('ambiguous',a,b,candidates); diagnostics.push({code:'PARSE_AMBIGUOUS',severity:'warning',message:`${candidates.length} full syntax alternatives; none selected`,span:span(a,b)}); }
      else { const recovery=recover(a,b); add('unmatched',a,b,[],recovery); diagnostics.push({code:'PARSE_UNSUPPORTED',severity:'warning',message:'No complete grammar match for this fragment; original tokens retained',span:span(a,b)}); }
    } catch (e) {
      if (!(e instanceof BudgetExceeded)) throw e;
      stopped = true; add('incomplete',a,b); diagnostics.push({code:'PARSE_BUDGET',severity:'error',message:`Search stopped at ${e.message}; no candidate selected for this or later fragments`,span:span(a,b)});
    }
  };
  const framing = grammar.framing;
  const guards: string[] = [];
  const open = new Map(framing?.guardPairs.map(p=>[p.openRuleId,p.closeRuleId]));
  const closers = new Map(framing?.guardPairs.map(p=>[p.closeRuleId,p]));
  let start=0, guardUncertain=false;
  for(let i=0;i<tokens.length;i++) {
    const id=tokens[i]!.ruleId;
    if (!id || !framing) continue;
    const close=open.get(id);
    if(close) guards.push(close);
    else if(closers.has(id)) {
      if(guards.at(-1)===id) guards.pop();
      else if(guards.length || !closers.get(id)!.allowUnpairedClose) guardUncertain=true;
    }
    // Only an explicitly allowed unpaired closer can also act as a structural delimiter.
    if(id===framing.boundaryRuleId && guards.length===0 && !guardUncertain) {
      const padded = (index:number) => index < 0 || index >= tokens.length || framing.paddingRuleIds.includes(tokens[index]!.ruleId ?? '');
      if (!framing.boundaryContext || (padded(i-1) && padded(i+1))) { segment(start,i); add('boundary',i,i+1); start=i+1; }
      else diagnostics.push({code:'PARSE_BOUNDARY_UNCERTAIN',severity:'warning',message:'Unspaced boundary candidate retained in fragment; manuscript notation or structural role not established',span:span(i,i+1)});
    }
  }
  if (guards.length || guardUncertain) diagnostics.push({code:'PARSE_FRAMING_GUARD',severity:'warning',message:'Unbalanced or conflicting guarded notation; no recovery within remaining fragment',span:span(start,tokens.length)});
  const padding = framing && tokens.slice(start).every(t=>t.ruleId!==undefined && framing.paddingRuleIds.includes(t.ruleId));
  if (start>0 && padding) { if(start<tokens.length) add('padding',start,tokens.length); }
  else if (start<tokens.length) {
    if (guards.length || guardUncertain) { entries++; add('unmatched',start,tokens.length); }
    else segment(start,tokens.length);
  }
  if (!entries) diagnostics.push({code:'PARSE_EMPTY',severity:'warning',message:'No apparatus entry supplied',span:span(0,0)});
  return result(!entries || diagnostics.length || fragments.some(f=>!['matched','boundary','padding'].includes(f.status)) ? 'partial' : 'complete');
}
