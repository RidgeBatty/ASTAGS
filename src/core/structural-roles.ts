import { validateSyntaxProfile } from './grammar-profile.js';
import type { SyntaxParseResult } from './parser.js';
import type { SyntaxNode } from './interpretation.js';
import { idKey, type EditionId, type SourceSpan, type VersionRef } from './source.js';

/** A direct terminal in a named grammar production, not a lexical guess. */
export interface StructuralRoleRule {
  readonly rule: string;
  readonly lexicalRule: string;
  readonly role: string;
  readonly description: string;
}
export interface StructuralRoleProfile extends VersionRef {
  readonly profile: VersionRef;
  readonly edition: EditionId;
  readonly entries: readonly StructuralRoleRule[];
}
export interface StructuralRoleObservation extends StructuralRoleRule {
  readonly span: SourceSpan;
  readonly scope: SourceSpan;
  readonly configuration: VersionRef;
}
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const version=(v:unknown):v is VersionRef=>record(v)&&text(v.id)&&text(v.version)&&Object.keys(v).every(k=>k==='id'||k==='version');
const same=(a:VersionRef,b:VersionRef)=>a.id===b.id&&a.version===b.version;
const selector=(rule:string,lexicalRule:string)=>JSON.stringify([rule,lexicalRule]);

/** Bind a separate versioned projection to the exact declared syntax profile.
 * No semantic rules, reference identities or parse alternatives are changed. */
export function bindStructuralRoles(input:unknown,syntaxProfile:unknown):StructuralRoleProfile {
  const syntax=validateSyntaxProfile(syntaxProfile);
  if(syntax.status!=='complete')throw Error('Invalid syntax profile for structural roles');
  const p=syntax.profile;
  if(!record(input)||!text(input.id)||!text(input.version)||!version(input.profile)||!version(input.edition)||
    !same(input.profile,p)||!same(input.edition,p.edition)||!Array.isArray(input.entries)||input.entries.length>512||
    !Object.keys(input).every(k=>['id','version','profile','edition','entries'].includes(k)))throw Error('Invalid or incompatible structural role profile');
  const seen=new Set<string>(),entries:StructuralRoleRule[]=[];
  for(const entry of input.entries){
    if(!record(entry)||!text(entry.rule)||!text(entry.lexicalRule)||!text(entry.role)||!text(entry.description)||
      !Object.keys(entry).every(k=>['rule','lexicalRule','role','description'].includes(k)))throw Error('Invalid structural role entry');
    const lex=p.lexicalRules.find(l=>l.id===entry.lexicalRule),rule=p.grammar.rules.find(r=>r.name===entry.rule);
    if(!lex||lex.tokenKind==='whitespace'||!rule?.alternatives.some(a=>a.some(s=>s.kind==='token'&&s.ruleId===lex.id&&s.tokenKind===lex.tokenKind)))throw Error(`Structural role selector is not a direct grammar terminal: ${entry.rule}/${entry.lexicalRule}`);
    const key=selector(entry.rule,entry.lexicalRule);if(seen.has(key))throw Error(`Duplicate structural role selector: ${key}`);seen.add(key);
    entries.push(Object.freeze({rule:entry.rule,lexicalRule:entry.lexicalRule,role:entry.role,description:entry.description}));
  }
  return Object.freeze({id:input.id,version:input.version,profile:Object.freeze({...input.profile}),edition:Object.freeze({...input.edition}),entries:Object.freeze(entries)});
}

/** Project only uniquely matched whole fragments. Recovered partial syntax,
 * ambiguous alternatives and framing candidates are not ordinary observations.
 * A caller may explicitly inspect a candidate parse, but must retain its status. */
export function projectStructuralRoles(parse:SyntaxParseResult,config:StructuralRoleProfile):readonly StructuralRoleObservation[] {
  if(!parse.profile||!same(parse.profile,config.profile)||!same(parse.source.id.edition,config.edition))return [];
  const entries=new Map(config.entries.map(e=>[selector(e.rule,e.lexicalRule),e]));
  const tokens=new Map(parse.tokens.map(t=>[idKey(t.id),t]));
  const out:StructuralRoleObservation[]=[];
  function visit(node:SyntaxNode){
    for(const c of node.children){
      if(c.kind==='node'){visit(c.node);continue;}
      if(c.kind!=='token')continue;
      const token=tokens.get(idKey(c.token));
      if(!token?.ruleId||token.span.start!==c.span.start||token.span.end!==c.span.end)continue;
      const e=entries.get(selector(node.rule,token.ruleId));
      if(e)out.push({...e,span:c.span,scope:node.span,configuration:{id:config.id,version:config.version}});
    }
  }
  for(const f of parse.fragments)if(f.status==='matched'&&f.candidates.length===1)visit(f.candidates[0]!);
  return out;
}
