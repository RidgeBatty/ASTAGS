import type { SyntaxProfile } from './grammar-profile.js';
import type { EditionId, PassageRef, VersionRef, QualifiedId } from './source.js';
import type { ReferenceDataset, ReferenceAssertion, ReferenceScope, ReviewStatus } from './profile.js';
import { duplicateKey } from './lexical-profile.js';
import type { WitnessKind } from './interpretation.js';

export interface LemmaForms {
  readonly endpointRule:string; readonly wordsRule:string; readonly rangeRule:string; readonly occurrenceRule:string;
  readonly ordinalNumberRuleId:string; readonly ordinalSuffix:string; readonly lastLiteral:string;
  readonly comparisonCheck?:'case-and-acute-grave';
  readonly boundaryRule?:string; readonly abbreviationRule?:string;
  readonly standaloneOmissionRule:string; readonly implicitReadingRule:string; readonly source:string;
}
export interface AlignmentPolicy {
  readonly comparison:'exact'|'case-and-acute-grave';
  /** Explicitly reviewed exception to the ordinal disagreement guard; never implied by comparison alone. */
  readonly ordinalCounting?:{readonly kind:'single-word-exact-absent';readonly source:string;readonly reviewer:string;readonly status:'reviewed'};
  /** Attached marks are meaningful parts of a word, never transparent punctuation. */
  readonly elision?:{readonly rule:string;readonly markRuleIds:readonly string[];readonly source:string};
  readonly mainTextPunctuationRuleIds:readonly string[];
  readonly source:string;
}
export interface ContextualAlignmentPolicy {
  readonly abbreviationMarkerRuleId:string;
  readonly orderedStarts:boolean;
  readonly implicitComparison:'accentless-permutation-and-edit-candidates';
  readonly source:string;
}
export interface AdvancedOperationsPolicy {
  readonly arcVerseRule:string;
  readonly arcDeletion:'before-second-occurrence';
  readonly transposition:'swap-two-operands';
  readonly boundaryStartLiteral:string;
  readonly boundaryEndLiteral:string;
  readonly edgeRuleIds:readonly string[];
  readonly source:string;
}
export interface WitnessSetPolicy {
  readonly source:string; readonly status:ReviewStatus; readonly reviewer?:string;
  readonly linked: {readonly conjunction:boolean;readonly groupExclusion:boolean};
  readonly complements:readonly {readonly excludedMeaning:string;readonly remainingMeaning:string;readonly kinds:readonly WitnessKind[];readonly witnesses?:readonly QualifiedId[];readonly groups?:readonly QualifiedId[];readonly source:string;readonly status:ReviewStatus;readonly reviewer?:string}[];
  readonly header:{readonly prefix:string;readonly open:string;readonly close:string;readonly separator:string;readonly opaqueSigla:readonly string[];readonly opaqueModifiers?:readonly string[];readonly availabilityKinds:readonly WitnessKind[]};
  readonly remainderKinds:readonly WitnessKind[];
}
export interface SemanticRules {
  readonly witnessSets?:WitnessSetPolicy;
  readonly remainder?:{readonly rule:string;readonly source:string;readonly status:ReviewStatus;readonly reviewer?:string;readonly scope?:{readonly kind:"exclusive-substitution-unit";readonly source:string;readonly status:ReviewStatus;readonly reviewer?:string}};
  readonly advancedOperations?:AdvancedOperationsPolicy;
  readonly contextualAlignment?:ContextualAlignmentPolicy;
  readonly alignment?:AlignmentPolicy;
  readonly lemmaForms?:LemmaForms;
  readonly nestedReading?:{readonly blockRule:string;readonly readingRule:string;readonly variantRule:string;readonly childVariantRule:string;readonly source:string};
  readonly versionExclusion?:{readonly rule:string;readonly baseRule:string;readonly memberRule:string;readonly source:string};
  readonly structuredNotes?:readonly {readonly rule:string;readonly meaning:string;readonly source:string;readonly targetRule?:string}[];
  readonly counterEvidence?:{readonly attachments:readonly string[];readonly clauses:readonly string[];readonly locatorClause:string;readonly source:string};
  readonly lemmaEvidenceRule?:string;
  readonly variantNotationRules?:readonly string[];
  readonly foreignVariantRule?:string;
  readonly transposition?:{readonly entryRule:string;readonly targetRule:string;readonly operandRule:string;readonly source:string};
  readonly arcOmission?:{readonly entryRule:string;readonly lemmaRule:string;readonly markerRule:string;readonly source:string};
  readonly agreement?:{readonly rule:string;readonly targetRule:string;readonly source:string};
  readonly version:string; readonly sections:readonly number[]; readonly lemmaRule:string; readonly readingRule:string; readonly variantRule:string;
  readonly wordRuleIds:readonly string[]; readonly gapRuleIds:readonly string[];
  readonly witnessRules:readonly string[]; readonly linkedWitnessRule?:string; readonly qualificationRule:string;
  readonly qualificationMeanings:readonly {notation:string;meaning:string;source:string;status?:ReviewStatus;reviewer?:string}[];
  readonly defaultOperation:{readonly meaning:'substitution'|'addition'|'omission';readonly source:string};
  readonly operations:readonly {rule:string;meaning:'addition'|'omission'|'transposition'|'other';source:string;placement?:'before'|'after';scope?:'reading-local';operandRule?:string}[];
  readonly citation:{rule:string;additionalCitationRules?:readonly string[];authorRule:string;singleAuthorRule?:string;continuedAuthorRule?:string;continuedSingleAuthorRule?:string;additionalAuthorRules?:readonly string[];additionalLocatorRules?:readonly string[];workRules?:readonly string[];workContinuationRules?:readonly string[];qualificationRule?:string;additionalQualificationRules?:readonly string[];extentRule?:string;volumeRule:string;pageRule:string;rangeUnits:readonly {author:string;first:'volume'|'page'|'section'|'other';second:'volume'|'page'|'section'|'other';source:string}[]};
  readonly scopedNoteRules?:readonly string[]; readonly noteRule:string; readonly noteMeanings:readonly {notation:string;meanings:readonly string[];source:string}[];
}
const rec=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=4096;
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(str)&&new Set(v).size===v.length;
const version=(v:unknown):v is VersionRef=>rec(v)&&str(v.id)&&str(v.version);
const same=(a:EditionId,b:EditionId)=>a.id===b.id&&a.version===b.version;
const unique=(values:string[])=>new Set(values).size===values.length;
const unit=(v:unknown)=>typeof v==='string'&&['volume','page','section','other'].includes(v);
const positiveIntegerString=(v:unknown):v is string=>typeof v==='string'&&/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)>0;
const review=(x:Record<string,unknown>)=>typeof x.status==='string'&&['draft','reviewed','synthetic'].includes(x.status)&&(x.status!=='reviewed'||str(x.reviewer));
const kinds:WitnessKind[]=['manuscript','group','version','printed-edition','patristic-source'];
const passage=(v:unknown):v is PassageRef=>rec(v)&&version(v.edition)&&str(v.work)&&positiveIntegerString(v.chapter)&&positiveIntegerString(v.verse);
const scope=(v:unknown,edition:EditionId):boolean=>rec(v)&&(v.kind==='unknown'||v.kind==='edition-wide'||(v.kind==='interval'&&passage(v.from)&&passage(v.through)&&same(v.from.edition,edition)&&same(v.through.edition,edition)&&v.from.work===v.through.work&&(Number(v.from.chapter)<Number(v.through.chapter)||(Number(v.from.chapter)===Number(v.through.chapter)&&Number(v.from.verse)<=Number(v.through.verse)))));
export function readSemanticRules(value:unknown, syntax:SyntaxProfile):SemanticRules | undefined {
  if(value===undefined)return;
  const rules=new Set(syntax.grammar.rules.map(r=>r.name)), lex=new Set(syntax.lexicalRules.map(r=>r.id));
  const rule=(v:unknown):v is string=>str(v)&&rules.has(v);
  const arr=(v:unknown,fn:(x:unknown)=>boolean)=>Array.isArray(v)&&v.length<=128&&v.every(fn);
  if(!rec(value)||!str(value.version)||!Array.isArray(value.sections)||!value.sections.length||!value.sections.every(x=>Number.isSafeInteger(x)&&x>0)||new Set(value.sections).size!==value.sections.length||![value.lemmaRule,value.readingRule,value.variantRule,value.qualificationRule,value.noteRule].every(rule)||!strings(value.wordRuleIds)||!value.wordRuleIds.length||!value.wordRuleIds.every(x=>lex.has(x))||!strings(value.gapRuleIds)||!value.gapRuleIds.every(x=>lex.has(x))||!strings(value.witnessRules)||!value.witnessRules.length||!value.witnessRules.every(rule))throw Error('Invalid semantic rule roles');
  if(Object.hasOwn(value,'alignment')){
    const a=value.alignment;
    if(!rec(a)||!['exact','case-and-acute-grave'].includes(String(a.comparison))||typeof a.comparison!=='string'||!str(a.source)||!strings(a.mainTextPunctuationRuleIds)||!a.mainTextPunctuationRuleIds.every(id=>syntax.lexicalRules.some(r=>r.id===id&&r.tokenKind==='punctuation'&&r.match.kind==='literal')&&!(value.wordRuleIds as string[]).includes(id)&&!(value.gapRuleIds as string[]).includes(id)))throw Error('Invalid alignment policy');
    if(Object.hasOwn(a,'elision')){
      const e=a.elision;
      if(!rec(e)||!rule(e.rule)||!str(e.source)||!strings(e.markRuleIds)||!e.markRuleIds.length||!value.lemmaForms)throw Error('Invalid attached elision policy');
      const marks=e.markRuleIds as string[], words=value.wordRuleIds as string[], gaps=value.gapRuleIds as string[];
      if(marks.some(id=>words.includes(id)||gaps.includes(id)||(a.mainTextPunctuationRuleIds as string[]).includes(id)||!syntax.lexicalRules.some(r=>r.id===id&&r.match.kind==='literal'&&['punctuation','prime-like'].includes(r.tokenKind))))throw Error('Invalid attached elision mark');
      const alternatives=syntax.grammar.rules.find(r=>r.name===e.rule)!.alternatives;
      if(!alternatives.length||alternatives.some(x=>x.length!==2||x[0]?.kind!=='token'||!words.includes(x[0].ruleId??'')||x[1]?.kind!=='token'||!marks.includes(x[1].ruleId??''))||marks.some(id=>!alternatives.some(x=>x[1]?.kind==='token'&&x[1].ruleId===id)))throw Error('Invalid attached elision grammar');
    }
    if(Object.hasOwn(a,'ordinalCounting')){const o=a.ordinalCounting;if(!rec(o)||o.kind!=='single-word-exact-absent'||o.status!=='reviewed'||!str(o.source)||!str(o.reviewer)||a.comparison!=='case-and-acute-grave'||!value.lemmaForms)throw Error('Invalid reviewed ordinal counting policy');}
  }
  if(Object.hasOwn(value,'lemmaForms')){
    const f=value.lemmaForms;
    if(!rec(f)||![f.endpointRule,f.wordsRule,f.rangeRule,f.occurrenceRule,f.standaloneOmissionRule,f.implicitReadingRule].every(rule)||!str(f.ordinalNumberRuleId)||!lex.has(f.ordinalNumberRuleId)||!str(f.ordinalSuffix)||!str(f.lastLiteral)||f.ordinalSuffix===f.lastLiteral||!str(f.source)||(Object.hasOwn(f,'comparisonCheck')&&f.comparisonCheck!=='case-and-acute-grave')||!unique([f.endpointRule,f.wordsRule,f.rangeRule,f.occurrenceRule,f.standaloneOmissionRule,f.implicitReadingRule] as string[]))throw Error('Invalid lemma form mapping');
  }
  if(value.lemmaForms && rec(value.lemmaForms) && ['boundaryRule','abbreviationRule'].some(k=>Object.hasOwn(value.lemmaForms as object,k)&&!rule((value.lemmaForms as Record<string,unknown>)[k])))throw Error('Invalid contextual lemma role');
  if(Object.hasOwn(value,'contextualAlignment')){
    const a=value.contextualAlignment, f=value.lemmaForms;
    if(!rec(a)||!rec(f)||!rule(f.abbreviationRule)||!value.alignment||typeof a.orderedStarts!=='boolean'||a.implicitComparison!=='accentless-permutation-and-edit-candidates'||!str(a.source)||!syntax.lexicalRules.some(r=>r.id===a.abbreviationMarkerRuleId&&r.tokenKind==='punctuation'&&r.match.kind==='literal')||(value.wordRuleIds as string[]).includes(a.abbreviationMarkerRuleId as string)||(value.gapRuleIds as string[]).includes(a.abbreviationMarkerRuleId as string))throw Error('Invalid contextual alignment policy');
  }
  if(Object.hasOwn(value,'advancedOperations')){
    const a=value.advancedOperations,f=value.lemmaForms;
    if(!rec(a)||!rec(f)||!rule(f.boundaryRule)||!value.arcOmission||!value.transposition||!rule(a.arcVerseRule)||a.arcDeletion!=='before-second-occurrence'||a.transposition!=='swap-two-operands'||!str(a.boundaryStartLiteral)||!str(a.boundaryEndLiteral)||a.boundaryStartLiteral===a.boundaryEndLiteral||!strings(a.edgeRuleIds)||!unique(a.edgeRuleIds)||!a.edgeRuleIds.every(id=>syntax.lexicalRules.some(r=>r.id===id&&['punctuation','format-character'].includes(r.tokenKind)&&r.match.kind==='literal')&&!(value.wordRuleIds as string[]).includes(id)&&!(value.gapRuleIds as string[]).includes(id))||!str(a.source))throw Error('Invalid advanced operation policy');
  }
  if(Object.hasOwn(value,'arcOmission')){const a=value.arcOmission;if(!rec(a)||![a.entryRule,a.lemmaRule,a.markerRule].every(rule)||!str(a.source))throw Error('Invalid arc omission mapping');}
  if(Object.hasOwn(value,'agreement')){const a=value.agreement;if(!rec(a)||![a.rule,a.targetRule].every(rule)||!str(a.source))throw Error('Invalid agreement mapping');}
  if(Object.hasOwn(value,'counterEvidence')){const a=value.counterEvidence;if(!rec(a)||!strings(a.attachments)||!a.attachments.length||!a.attachments.every(rule)||!strings(a.clauses)||!a.clauses.length||!a.clauses.every(rule)||!rule(a.locatorClause)||!a.clauses.includes(a.locatorClause)||!str(a.source)||!unique([...a.attachments,...a.clauses]))throw Error('Invalid counter-evidence mapping');}
  if(Object.hasOwn(value,'nestedReading')){const a=value.nestedReading;if(!rec(a)||![a.blockRule,a.readingRule,a.variantRule,a.childVariantRule].every(rule)||!unique([a.blockRule,a.readingRule,a.variantRule,a.childVariantRule] as string[])||!str(a.source))throw Error('Invalid nested reading mapping');}
  if(Object.hasOwn(value,'versionExclusion')){const a=value.versionExclusion;if(!rec(a)||![a.rule,a.baseRule,a.memberRule].every(rule)||!unique([a.rule,a.baseRule,a.memberRule] as string[])||!str(a.source))throw Error('Invalid version exclusion mapping');}
  if(Object.hasOwn(value,'structuredNotes')&&(!arr(value.structuredNotes,x=>rec(x)&&rule(x.rule)&&str(x.meaning)&&str(x.source)&&(!Object.hasOwn(x,'targetRule')||(rule(x.targetRule)&&x.targetRule!==x.rule)))))throw Error('Invalid structured note mapping');
  if(Object.hasOwn(value,'scopedNoteRules')&&(!strings(value.scopedNoteRules)||!value.scopedNoteRules.every(r=>rule(r)&&Array.isArray(value.structuredNotes)&&value.structuredNotes.some(n=>rec(n)&&n.rule===r))))throw Error('Invalid scoped note mapping');
  if(Object.hasOwn(value,'lemmaEvidenceRule')&&!rule(value.lemmaEvidenceRule))throw Error('Invalid lemma evidence mapping');
  if(Object.hasOwn(value,'foreignVariantRule')&&!rule(value.foreignVariantRule))throw Error('Invalid foreign variant mapping');
  if(Object.hasOwn(value,'variantNotationRules')&&(!strings(value.variantNotationRules)||!value.variantNotationRules.every(rule)))throw Error('Invalid variant notation mapping');
  if(Object.hasOwn(value,'transposition')){const a=value.transposition;if(!rec(a)||![a.entryRule,a.targetRule,a.operandRule].every(rule)||!unique([a.entryRule,a.targetRule,a.operandRule] as string[])||!str(a.source))throw Error('Invalid transposition mapping');}
  if(Object.hasOwn(value,'linkedWitnessRule')&&!rule(value.linkedWitnessRule))throw Error('Invalid linked witness role');
  if(!rec(value.defaultOperation)||typeof value.defaultOperation.meaning!=='string'||!['substitution','addition','omission'].includes(value.defaultOperation.meaning)||!str(value.defaultOperation.source)||!arr(value.qualificationMeanings,x=>rec(x)&&str(x.notation)&&str(x.meaning)&&str(x.source)&&(!Object.hasOwn(x,'status')||review(x)))||!arr(value.operations,x=>rec(x)&&rule(x.rule)&&typeof x.meaning==='string'&&['addition','omission','transposition','other'].includes(x.meaning)&&str(x.source)&&(!Object.hasOwn(x,'scope')||x.scope==='reading-local')&&(x.meaning!=='other'||x.scope==='reading-local')&&(!Object.hasOwn(x,'operandRule')||(x.scope==='reading-local'&&rule(x.operandRule)&&x.operandRule!==x.rule))&&(x.scope!=='reading-local'||!Object.hasOwn(x,'placement'))&&(!Object.hasOwn(x,'placement')||(x.meaning==='addition'&&(x.placement==='before'||x.placement==='after'))))||!arr(value.noteMeanings,x=>rec(x)&&str(x.notation)&&strings(x.meanings)&&x.meanings.length>0&&str(x.source)))throw Error('Invalid semantic interpretation mappings');
  const c=value.citation;
  if(!rec(c)||![c.rule,c.authorRule,c.volumeRule,c.pageRule].every(rule)||(['singleAuthorRule','continuedAuthorRule','continuedSingleAuthorRule','qualificationRule','extentRule'].some(k=>Object.hasOwn(c,k)&&!rule(c[k])))||(['additionalCitationRules','additionalAuthorRules','additionalLocatorRules','workRules','workContinuationRules','additionalQualificationRules'].some(k=>Object.hasOwn(c,k)&&(!strings(c[k])||!(c[k] as string[]).every(rule))))||!arr(c.rangeUnits,x=>rec(x)&&str(x.author)&&unit(x.first)&&unit(x.second)&&str(x.source)))throw Error('Invalid citation mapping');
  if(Object.hasOwn(value,'remainder')){
    const r=value.remainder;
    if(!rec(r)||!rule(r.rule)||!str(r.source)||!review(r))throw Error('Invalid remainder mapping');
    if(Object.hasOwn(r,'scope')){const scope=r.scope;if(!rec(scope)||scope.kind!=='exclusive-substitution-unit'||!str(scope.source)||!review(scope)||!value.witnessSets||!value.lemmaEvidenceRule)throw Error('Invalid remainder scope policy');}
  }
  if(Object.hasOwn(value,'witnessSets')){
    const w=value.witnessSets;
    const witnessKinds=(v:unknown):v is WitnessKind[]=>strings(v)&&v.length>0&&unique(v)&&v.every(k=>kinds.includes(k as WitnessKind)&&k!=='group'&&k!=='patristic-source');
    if(!rec(w)||!str(w.source)||!review(w)||!rec(w.linked)||typeof w.linked.conjunction!=='boolean'||typeof w.linked.groupExclusion!=='boolean'||!rec(w.header)||![w.header.prefix,w.header.open,w.header.close,w.header.separator].every(str)||![w.header.open,w.header.close,w.header.separator].every(x=>typeof x==='string'&&x.length===1&&!/\s/u.test(x))||!unique([w.header.open,w.header.close,w.header.separator] as string[])||!strings(w.header.opaqueSigla)||!unique(w.header.opaqueSigla)||!witnessKinds(w.header.availabilityKinds)||!witnessKinds(w.remainderKinds)||!w.remainderKinds.every(k=>(w.header as {availabilityKinds:WitnessKind[]}).availabilityKinds.includes(k))||!arr(w.complements,x=>rec(x)&&str(x.excludedMeaning)&&str(x.remainingMeaning)&&x.excludedMeaning!==x.remainingMeaning&&witnessKinds(x.kinds)&&str(x.source)&&review(x)))throw Error('Invalid witness-set policy');
    const header=w.header;
    if(Object.hasOwn(header,'opaqueModifiers')&&(!strings(header.opaqueModifiers)||header.opaqueModifiers.some(s=>/\s/u.test(s)||[header.open,header.close,header.separator].some(x=>s.includes(String(x)))||(header.opaqueSigla as string[]).includes(s))))throw Error('Invalid opaque header modifier');
    const ids=(v:unknown,allowed:readonly string[])=>Array.isArray(v)&&v.length>0&&v.length<=1000&&v.every(x=>rec(x)&&version(x.edition)&&same(x.edition,syntax.edition)&&typeof x.kind==='string'&&allowed.includes(x.kind)&&str(x.localId))&&unique(v.map(x=>JSON.stringify([x.kind,x.localId])));
    if(!(w.complements as Record<string,unknown>[]).every(x=>(!Object.hasOwn(x,'witnesses')||ids(x.witnesses,x.kinds as string[]))&&(!Object.hasOwn(x,'groups')||ids(x.groups,['group']))))throw Error('Invalid qualification complement scope');
    const policy=w as unknown as WitnessSetPolicy;
    if(!unique(policy.complements.flatMap(x=>x.kinds.map(k=>JSON.stringify([k,x.excludedMeaning]))))||policy.complements.some(x=>![x.excludedMeaning,x.remainingMeaning].every(m=>(value.qualificationMeanings as {meaning:string}[]).some(q=>q.meaning===m))))throw Error('Invalid or overlapping qualification complement');
  }
  const result=value as unknown as SemanticRules;
  if(!unique(result.qualificationMeanings.map(x=>x.notation))||!unique(result.operations.map(x=>x.rule))||!unique(result.noteMeanings.map(x=>x.notation))||!unique(result.citation.rangeUnits.map(x=>x.author))||!unique([result.lemmaRule,result.readingRule,result.variantRule,result.qualificationRule,result.noteRule,...result.witnessRules,...(result.remainder?[result.remainder.rule]:[]),...(result.linkedWitnessRule?[result.linkedWitnessRule]:[]),...result.operations.map(x=>x.rule),...(result.counterEvidence?[...result.counterEvidence.attachments,...result.counterEvidence.clauses]:[]),...(result.lemmaEvidenceRule?[result.lemmaEvidenceRule]:[]),...(result.variantNotationRules??[]),...(result.foreignVariantRule?[result.foreignVariantRule]:[]),...(result.transposition?[result.transposition.entryRule,result.transposition.targetRule]:[]),...(result.citation.extentRule?[result.citation.extentRule]:[]),...(result.lemmaForms?[result.lemmaForms.endpointRule,result.lemmaForms.wordsRule,result.lemmaForms.rangeRule,result.lemmaForms.occurrenceRule,result.lemmaForms.standaloneOmissionRule,result.lemmaForms.implicitReadingRule]:[]),...(result.lemmaForms?.boundaryRule?[result.lemmaForms.boundaryRule]:[]),...(result.lemmaForms?.abbreviationRule?[result.lemmaForms.abbreviationRule]:[]),...(result.arcOmission?[result.arcOmission.entryRule,result.arcOmission.lemmaRule]:[]),...(result.agreement?[result.agreement.rule,result.agreement.targetRule]:[]),...(result.citation.singleAuthorRule?[result.citation.singleAuthorRule]:[]),...(result.citation.continuedAuthorRule?[result.citation.continuedAuthorRule]:[]),...(result.citation.continuedSingleAuthorRule?[result.citation.continuedSingleAuthorRule]:[]),...(result.citation.additionalAuthorRules??[]),...(result.citation.additionalLocatorRules??[]),...(result.citation.additionalQualificationRules??[]),...(result.citation.workRules??[]),...(result.citation.workContinuationRules??[]),...(result.nestedReading?[result.nestedReading.blockRule,result.nestedReading.readingRule,result.nestedReading.variantRule]:[]),...(result.versionExclusion?[result.versionExclusion.rule,result.versionExclusion.baseRule,result.versionExclusion.memberRule]:[]),...(result.structuredNotes??[]).map(x=>x.rule),...(result.citation.qualificationRule?[result.citation.qualificationRule]:[]),result.citation.rule,...(result.citation.additionalCitationRules??[]),result.citation.authorRule,result.citation.volumeRule,result.citation.pageRule])||result.wordRuleIds.some(x=>result.gapRuleIds.includes(x)))throw Error('Duplicate semantic mapping');
  if(result.arcOmission&&!result.operations.some(o=>o.rule===result.arcOmission!.markerRule&&o.meaning==='omission'))throw Error('Arc marker must map to omission operation');
  return result;
}
export function readReferenceDeclarations(value:unknown):readonly VersionRef[] {
  if(!Array.isArray(value)||!value.every(version)||!unique(value.map(v=>v.id)))throw Error('Invalid or duplicate reference declarations');
  return value;
}
export function validateReferenceDataset(value:unknown, edition:EditionId, declarations:readonly VersionRef[]):ReferenceDataset {
  if(!rec(value)||!version(value)||!version(value.edition)||!same(value.edition,edition)||!declarations.some(d=>same(d,value))||!Array.isArray(value.assertions)||value.assertions.length>10000)throw Error('Reference dataset not declared for this edition or version');
  for(const a of value.assertions){
    if(!rec(a)||!str(a.siglum)||!str(a.source)||(typeof a.status!=='string'||!['draft','reviewed','synthetic'].includes(a.status))||(a.status==='reviewed'&&!str(a.reviewer))||!rec(a.witness)||!kinds.includes(a.witness.kind as WitnessKind)||!rec(a.witness.id)||!version(a.witness.id.edition)||!same(a.witness.id.edition,edition)||a.witness.id.kind!==a.witness.kind||!str(a.witness.id.localId)||!scope(a.scope,edition))throw Error('Invalid reference assertion');
    if(Object.hasOwn(a,'setMember')&&(!rec(a.setMember)||!(a.setMember.kind==='identity-only'||a.setMember.kind==='qualified'&&str(a.setMember.qualification))||a.witness.kind==='group'||a.witness.kind==='patristic-source'))throw Error('Invalid set-member alias assertion');
  }
  if(Object.hasOwn(value,'works')){
    const qualified=(x:unknown,kind:string):boolean=>rec(x)&&version(x.edition)&&same(x.edition,edition)&&x.kind===kind&&str(x.localId);
    if(!Array.isArray(value.works)||value.works.length>10000)throw Error('Invalid work assertions');
    for(const w of value.works){
      if(!rec(w)||!qualified(w.author,'patristic-source')||!qualified(w.work,'bibliographic-work')||!str(w.title)||!str(w.source)||!review(w)||!scope(w.scope,edition)||Object.hasOwn(w,'notation')&&!str(w.notation)||Object.hasOwn(w,'rangeUnits')&&(!rec(w.rangeUnits)||!unit(w.rangeUnits.first)||!unit(w.rangeUnits.second)))throw Error('Invalid bibliographic work assertion');
    }
  }
  if(Object.hasOwn(value,'groups')){
    const qualified=(x:unknown,kind:string):boolean=>rec(x)&&version(x.edition)&&same(x.edition,edition)&&x.kind===kind&&str(x.localId);
    if(!Array.isArray(value.groups)||value.groups.length>10000)throw Error('Invalid group assertions');
    for(const g of value.groups){
      if(!rec(g)||!qualified(g.group,'group')||!str(g.source)||!review(g)||!scope(g.scope,edition)||typeof g.complete!=='boolean'||!Array.isArray(g.members)||g.members.length>1000||!g.members.every(m=>rec(m)&&str(m.siglum)&&rec(m.witness)&&kinds.includes(m.witness.kind as WitnessKind)&&m.witness.kind!=='patristic-source'&&qualified(m.witness.id,m.witness.kind as string))||!unique(g.members.map(m=>m.siglum)))throw Error('Invalid group membership assertion');
    }
  }
  return value as unknown as ReferenceDataset;
}
export function loadReferenceDataset(json:string,edition:EditionId,declarations:readonly VersionRef[]):ReferenceDataset {
  const value:unknown=JSON.parse(json);if(duplicateKey(json)!==undefined)throw Error('Duplicate key in reference JSON');return validateReferenceDataset(value,edition,declarations);
}
/** Unknown scope and missing passage are not negative evidence. */
export function referenceScope(scope:ReferenceScope,edition:EditionId,at?:PassageRef):'applicable'|'outside'|'unknown' {
  if(at!==undefined&&(!passage(at)||!same(at.edition,edition)))return 'outside';
  if(scope.kind==='edition-wide')return 'applicable';
  if(scope.kind==='unknown'||!at)return 'unknown';
  if(!same(at.edition,scope.from.edition)||at.work!==scope.from.work)return 'outside';
  const cmp=(x:PassageRef,y:PassageRef)=>Number(x.chapter)-Number(y.chapter)||Number(x.verse)-Number(y.verse);
  return cmp(at,scope.from)>=0&&cmp(at,scope.through)<=0?'applicable':'outside';
}
export function assertionApplies(a:ReferenceAssertion, at?:PassageRef):boolean {
  return referenceScope(a.scope,a.witness.id.edition,at)==='applicable';
}
