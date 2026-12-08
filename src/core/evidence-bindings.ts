import { editorialProvenance, type EditorialReferenceUse, qualificationProvenance, manuscriptProvenance, versionProvenance, citationProvenance, operationProvenance, compoundProvenance, type CompoundReferenceUse, type OperationReferenceUse, type QualificationReferenceUse, type ManuscriptReferenceUse, type VersionReferenceUse, type CitationReferenceUse } from './evidence-provenance.js';
import { validateSyntaxProfile, type SyntaxProfile } from './grammar-profile.js';
import type { ReferenceDataset } from './profile.js';
import type { WitnessKind } from './interpretation.js';
import type { VersionRef } from './source.js';
import type { EvidenceRegistry, EvidenceRecordLocation } from './evidence-registry.js';
import { readSemanticRules, readReferenceDeclarations, validateReferenceDataset } from './semantic-profile.js';

/** Explicit addresses of existing operational definitions. No inference from source prose. */
export type EvidenceBindingTarget =
  | { readonly kind: 'editorial'; readonly scope: EditorialScope; readonly rule:string; readonly notation:string }
  | { readonly kind: 'qualification' | 'note'; readonly notation: string; readonly meaning: string }
  | { readonly kind: 'operation'; readonly rule: string; readonly notation: string; readonly meaning: string }
  | { readonly kind: 'compound'; readonly rule: string; readonly notation: string; readonly meaning: CompoundMeaning; readonly qualifiedParts?:true }
  | { readonly kind: 'remainder'; readonly rule: string; readonly notation: string }
  | { readonly kind: 'reference'; readonly dataset: VersionRef; readonly siglum: string; readonly witnessKind: string; readonly localId: string }
  | { readonly kind: 'named-work'; readonly dataset:VersionRef; readonly authorSiglum:string; readonly authorId:string; readonly workId:string; readonly workNotation:string }
  | { readonly kind: 'work'; readonly dataset: VersionRef; readonly authorSiglum: string; readonly authorId: string; readonly workId: string };
export type EditorialScope = 'lemma-occurrence'|'note'|'counter';
export interface EditorialDefinition { readonly scope:EditorialScope; readonly rule:string; readonly notation:string; readonly description:string; readonly recordKind:'abbreviation' }
export interface QualificationContext { readonly notation:string; readonly sourceNotation:string; readonly example:string; readonly uncertaintyScope:string; readonly meaning:string }
export interface QualificationDefinition {
  readonly context?:QualificationContext;
  readonly meaning: string;
  readonly appliesTo: readonly WitnessKind[];
}
export type ManuscriptKind = 'uncial' | 'minuscule';
export interface ManuscriptDefinition { readonly notation:string; readonly manuscriptKind:ManuscriptKind }
export interface VersionDefinition { readonly notation:string; readonly description:string; readonly recordKind:'translation'|'version-source' }
export type CitationDefinition = { readonly notation:string; readonly description:string; readonly recordKind:'greek-author-or-work' } | { readonly notation:string; readonly description:string; readonly recordKind:'latin-work-label'; readonly authorNotation:string; readonly sourceLabel:string; readonly authorSourceLabel:string; readonly authorHeadingId:string };
export interface OperationDefinition { readonly notation:string; readonly rule:string; readonly meaning:string; readonly description:string; readonly recordKind:'sign'|'abbreviation' }
export type CompoundMeaning = 'conjunction'|'exclusion'|'version-exclusion';
export interface CompoundDefinition { readonly notation:string; readonly rule:string; readonly meaning:CompoundMeaning; readonly description:string; readonly recordKind:'sign'; readonly qualifiedParts?:true }
export interface EvidenceBinding {
  readonly target: EvidenceBindingTarget;
  /** Supporting draft evidence, not proof of interpretation, review or passage applicability. */
  readonly records: readonly EvidenceRecordLocation[];
  /** Explicitly opted-in draft definition; not a reviewed semantic assertion. */
  readonly qualificationDefinition?: QualificationDefinition;
  readonly qualificationProvenance?: Omit<QualificationReferenceUse,'outcome'>;
  readonly manuscriptProvenance?: ManuscriptReferenceUse;
  readonly versionProvenance?: VersionReferenceUse;
  readonly citationProvenance?: CitationReferenceUse;
  readonly operationProvenance?: OperationReferenceUse;
  readonly compoundProvenance?: CompoundReferenceUse;
  readonly editorialProvenance?: EditorialReferenceUse;
}
export interface EvidenceBindings {
  readonly editionId: string;
  readonly sourceEditionId: string;
  readonly version: '1';
  readonly entries: readonly EvidenceBinding[];
  matches(profile: SyntaxProfile, datasets: readonly ReferenceDataset[]): boolean;
  get(target: EvidenceBindingTarget): EvidenceBinding | undefined;
}
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function reject(message:string):never {throw Error(`Evidence bindings: ${message}`);}
function version(v:unknown):v is VersionRef {return record(v)&&exact(v,['id','version'])&&text(v.id)&&text(v.version);}
function same(a:VersionRef,b:VersionRef){return a.id===b.id&&a.version===b.version;}
function key(t:EvidenceBindingTarget):string {
  switch(t.kind){
    case 'editorial': return JSON.stringify([t.kind,t.scope,t.rule,t.notation]);
    case 'qualification': case 'note': return JSON.stringify([t.kind,t.notation,t.meaning]);
    case 'compound': return JSON.stringify([t.kind,t.rule,t.notation,t.meaning,t.qualifiedParts??false]);
    case 'operation': return JSON.stringify([t.kind,t.rule,t.notation,t.meaning]);
    case 'remainder': return JSON.stringify([t.kind,t.rule,t.notation]);
    case 'reference': return JSON.stringify([t.kind,t.dataset.id,t.dataset.version,t.siglum,t.witnessKind,t.localId]);
    case 'named-work': return JSON.stringify([t.kind,t.dataset.id,t.dataset.version,t.authorSiglum,t.authorId,t.workId,t.workNotation]);
    case 'work': return JSON.stringify([t.kind,t.dataset.id,t.dataset.version,t.authorSiglum,t.authorId,t.workId]);
  }
}
function readTarget(v:unknown):EvidenceBindingTarget {
  if(!record(v))return reject('invalid target');
  switch(v.kind){
    case 'editorial':
      if(exact(v,['kind','scope','rule','notation'])&&(v.scope==='lemma-occurrence'||v.scope==='note'||v.scope==='counter')&&text(v.rule)&&text(v.notation))return Object.freeze({kind:v.kind,scope:v.scope,rule:v.rule,notation:v.notation});break;
    case 'qualification': case 'note':
      if(exact(v,['kind','notation','meaning'])&&text(v.notation)&&text(v.meaning))return Object.freeze({kind:v.kind,notation:v.notation,meaning:v.meaning});break;
    case 'compound':
      if((exact(v,['kind','rule','notation','meaning'])||exact(v,['kind','rule','notation','meaning','qualifiedParts'])&&v.qualifiedParts===true&&v.meaning==='conjunction')&&text(v.rule)&&text(v.notation)&&(v.meaning==='conjunction'||v.meaning==='exclusion'||v.meaning==='version-exclusion'))return Object.freeze({kind:v.kind,rule:v.rule,notation:v.notation,meaning:v.meaning,...(v.qualifiedParts===true?{qualifiedParts:true as const}:{})});break;
    case 'operation':
      if(exact(v,['kind','rule','notation','meaning'])&&text(v.rule)&&text(v.notation)&&text(v.meaning))return Object.freeze({kind:v.kind,rule:v.rule,notation:v.notation,meaning:v.meaning});break;
    case 'remainder':
      if(exact(v,['kind','rule','notation'])&&text(v.rule)&&text(v.notation))return Object.freeze({kind:v.kind,rule:v.rule,notation:v.notation});break;
    case 'reference':
      if(exact(v,['kind','dataset','siglum','witnessKind','localId'])&&version(v.dataset)&&text(v.siglum)&&text(v.witnessKind)&&text(v.localId))return Object.freeze({kind:v.kind,dataset:Object.freeze({...v.dataset}),siglum:v.siglum,witnessKind:v.witnessKind,localId:v.localId});break;
    case 'named-work':
      if(exact(v,['kind','dataset','authorSiglum','authorId','workId','workNotation'])&&version(v.dataset)&&text(v.authorSiglum)&&text(v.authorId)&&text(v.workId)&&text(v.workNotation))return Object.freeze({kind:v.kind,dataset:Object.freeze({...v.dataset}),authorSiglum:v.authorSiglum,authorId:v.authorId,workId:v.workId,workNotation:v.workNotation});break;
    case 'work':
      if(exact(v,['kind','dataset','authorSiglum','authorId','workId'])&&version(v.dataset)&&text(v.authorSiglum)&&text(v.authorId)&&text(v.workId))return Object.freeze({kind:v.kind,dataset:Object.freeze({...v.dataset}),authorSiglum:v.authorSiglum,authorId:v.authorId,workId:v.workId});break;
  }
  return reject('invalid target');
}

/**
 * Validate the optional profile-owned binding set as a unit against the loaded edition.
 * Most links are support metadata. Explicit consumption validates only the supported fields;
 * it never mutates source evidence, promotes review status or derives executable rules from prose.
 */
export function bindEditionEvidence(profile:SyntaxProfile,datasets:readonly ReferenceDataset[],registry:EvidenceRegistry):EvidenceBindings|undefined {
  const config=profile.evidenceBindings;
  if(config===undefined)return;
  if(!record(config)||!exact(config,['version','status','sourceEditionId','entries'])||config.version!=='1'||config.status!=='draft'||config.sourceEditionId!==registry.editionId||!Array.isArray(config.entries)||config.entries.length===0||config.entries.length>10000)return reject('invalid declaration or source edition mismatch');
  const semantic=readSemanticRules(profile.semantics,profile);
  if(!semantic)return reject('semantic rules required');
  const declarations=readReferenceDeclarations(profile.references??[]);
  for(const d of datasets)validateReferenceDataset(d,profile.edition,declarations);
  function dataset(ref:VersionRef):ReferenceDataset {
    const found=datasets.filter(d=>same(d,ref));
    if(found.length!==1)return reject(`missing or duplicate operational dataset ${ref.id}@${ref.version}`);
    return found[0]!;
  }
  // P06g.3 binds exact leading terminals only. Multi-token/aliased markers need explicit
  // future composition evidence, not a search through arbitrary descendant grammar rules.
  function leadingLiteral(rule:string,notation:string):boolean {
    return profile.grammar.rules.find(r=>r.name===rule)?.alternatives.some(a=>{
      const s=a[0];if(s?.kind!=='token')return false;
      if(s.literal!==undefined)return s.literal===notation;
      if(s.literals!==undefined)return s.literals.includes(notation);
      return profile.lexicalRules.some(l=>l.tokenKind===s.tokenKind&&(!s.ruleId||s.ruleId===l.id)&&l.match.kind==='literal'&&l.match.value===notation);
    })??false;
  }
  function targetLabel(t:EvidenceBindingTarget):string {
    switch(t.kind){
      case 'editorial': {
        const rule=profile.grammar.rules.find(r=>r.name===t.rule);
        if(!rule)return reject('missing editorial marker rule');
        const literal=(s:typeof rule.alternatives[number][number],value:string)=>s.kind==='token'&&(s.literal===value||s.literals?.includes(value));
        const direct=rule.alternatives.some(a=>a.some(s=>literal(s,t.notation)));
        if(t.scope==='lemma-occurrence'){
          if(semantic!.lemmaForms?.occurrenceRule!==t.rule||semantic!.lemmaForms.lastLiteral!==t.notation||!direct)return reject('invalid lemma occurrence marker');
        }else if(t.scope==='note'){
          if(!semantic!.structuredNotes?.some(n=>n.rule===t.rule)||!direct)return reject('invalid structured note marker');
        }else{
          const clauses=semantic!.counterEvidence?.clauses??[];
          const parts=t.notation.split(' ');
          const whole=rule.alternatives.some(a=>a.length===2*parts.length-1&&a.every((s,i)=>i%2===0?literal(s,parts[i/2]!):s.kind==='token'&&s.tokenKind==='whitespace'));
          if(!clauses.length||!whole||!clauses.every(name=>profile.grammar.rules.find(r=>r.name===name)?.alternatives.every(a=>a.some(s=>s.kind==='rule'&&s.name===t.rule))))return reject('invalid counter-attestation marker');
        }
        return t.notation;
      }
      case 'qualification':
        if(!semantic!.qualificationMeanings.some(q=>q.notation===t.notation&&q.meaning===t.meaning))return reject('unknown or changed qualification target');return t.notation;
      case 'note':
        if(!semantic!.noteMeanings.some(n=>n.notation===t.notation&&n.meanings.includes(t.meaning)))return reject('unknown or changed note target');return t.notation;
      case 'operation':
        if(!semantic!.operations.some(o=>o.rule===t.rule&&o.meaning===t.meaning)||!leadingLiteral(t.rule,t.notation))return reject('unknown or changed operation target/notation');return t.notation;
      case 'compound':
        if(t.meaning==='version-exclusion'?semantic!.versionExclusion?.rule!==t.rule:semantic!.linkedWitnessRule!==t.rule||!semantic!.witnessSets||(t.meaning==='conjunction'?!semantic!.witnessSets.linked.conjunction:!semantic!.witnessSets.linked.groupExclusion))return reject('unknown or changed compound target');return t.notation;
      case 'remainder':
        if(semantic!.remainder?.rule!==t.rule||!leadingLiteral(t.rule,t.notation))return reject('unknown or changed remainder target/notation');return t.notation;
      case 'reference': {
        const found=dataset(t.dataset).assertions.filter(a=>a.siglum===t.siglum&&a.witness.kind===t.witnessKind&&a.witness.id.localId===t.localId);
        if(found.length!==1)return reject('missing or nonunique reference assertion');return t.siglum;
      }
      case 'named-work': case 'work': {
        const d=dataset(t.dataset);
        const authors=d.assertions.filter(a=>a.siglum===t.authorSiglum&&a.witness.kind==='patristic-source'&&a.witness.id.localId===t.authorId);
        const works=(d.works??[]).filter(w=>w.author.localId===t.authorId&&w.work.localId===t.workId);
        if(authors.length!==1||works.length!==1)return reject('missing or nonunique author/work assertion');
        if(t.kind==='named-work'&&works[0]!.notation!==t.workNotation)return reject('named work notation differs from assertion');return t.kind==='named-work'?t.workNotation:t.authorSiglum;
      }
    }
  }
  const index=new Map<string,EvidenceBinding>();
  for(const entry of config.entries){
    if(!record(entry)||!(exact(entry,['target','references','consume','context'])&&entry.consume==='qualification-definition'||exact(entry,['target','references','consume','namedWorkSource'])&&entry.consume==='named-work-definition'||exact(entry,['target','references'])||exact(entry,['target','references','consume'])&&(entry.consume==='qualification-definition'||entry.consume==='manuscript-definition'||entry.consume==='version-definition'||entry.consume==='author-definition'||entry.consume==='work-definition'||entry.consume==='operation-definition'||entry.consume==='compound-definition'||entry.consume==='editorial-definition'))||!Array.isArray(entry.references)||entry.references.length===0||entry.references.length>64)return reject('invalid entry');
    const target=readTarget(entry.target),id=key(target),label=targetLabel(target);
    let namedWorkSource:{sourceLabel:string;authorSourceLabel:string;authorHeadingId:string}|undefined;
    if(entry.consume==='named-work-definition'){
      const x=entry.namedWorkSource;
      if(target.kind!=='named-work'||!record(x)||!exact(x,['sourceLabel','authorSourceLabel','authorHeadingId'])||!text(x.sourceLabel)||!text(x.authorSourceLabel)||!text(x.authorHeadingId)||!(x.sourceLabel===target.workNotation||x.sourceLabel.startsWith(target.workNotation+' ('))||!(x.authorSourceLabel===target.authorSiglum||x.authorSourceLabel.startsWith(target.authorSiglum+' (')))return reject('invalid explicit named-work source address');
      namedWorkSource={sourceLabel:x.sourceLabel,authorSourceLabel:x.authorSourceLabel,authorHeadingId:x.authorHeadingId};
    }else if(target.kind==='named-work')return reject('named-work target requires explicit consumption');
    // Context is explicit, never inferred from a substring search of the source prose.
    let context:QualificationContext|undefined;
    if(entry.context!==undefined){
      const x=entry.context;
      if(target.kind!=='qualification'||entry.consume!=='qualification-definition'||!record(x)||!exact(x,['sourceNotation','example','uncertaintyScope'])||!text(x.sourceNotation)||!text(x.example)||!text(x.uncertaintyScope)||label===x.sourceNotation||!label.includes(x.sourceNotation)||!x.example.endsWith(label)||x.example.length<=label.length)return reject('invalid contextual qualification declaration');
      context=Object.freeze({notation:label,sourceNotation:x.sourceNotation,example:x.example,uncertaintyScope:x.uncertaintyScope,meaning:target.meaning});
    }
    if(target.kind==='compound'&&target.qualifiedParts&&entry.consume!=='compound-definition')return reject('qualified compound must explicitly consume a definition');
    if(index.has(id))return reject('duplicate target');
    const seen=new Set<string>(),records:EvidenceRecordLocation[]=[];
    for(const ref of entry.references){
      // Explicit expected source kind (null for untyped records) and exact label protect
      // against stale or accidentally cross-linked records. No selection by label alone.
      if(!record(ref)||!exact(ref,['file','recordId','recordKind'])||!text(ref.file)||!text(ref.recordId)||!(ref.recordKind===null||text(ref.recordKind)))return reject('invalid record reference');
      const refKey=JSON.stringify([ref.file,ref.recordId]);
      if(seen.has(refKey))return reject('duplicate record reference');seen.add(refKey);
      const location=registry.getRecord({file:ref.file,recordId:ref.recordId});
      if(!location)return reject(`missing record ${ref.file}#${ref.recordId}`);
      if((location.record.kind??null)!==ref.recordKind||!registry.findByNotation(context?.sourceNotation??namedWorkSource?.sourceLabel??label,ref.file).includes(location))return reject(`incompatible record kind or written label ${ref.file}#${ref.recordId} for ${label}`);
      records.push(location);
    }
    let editorial:EditorialReferenceUse|undefined;
    if(entry.consume==='editorial-definition'){
      if(target.kind!=='editorial'||records.length!==1)return reject('editorial consumption requires one abbreviation record');
      const r=records[0]!.record;
      if(r.kind!=='abbreviation'||r.notation!==target.notation||typeof r.definition!=='string'||!r.definition.trim()||r.definition.length>2048)return reject('unsupported editorial definition or exact notation');
      editorial=editorialProvenance(records[0]!,Object.freeze({scope:target.scope,rule:target.rule,notation:target.notation,description:r.definition,recordKind:'abbreviation'}));
    }
    let qualificationDefinition:QualificationDefinition|undefined;
    if(entry.consume==='qualification-definition'){
      if(target.kind!=='qualification'||records.length!==1)return reject('qualification consumption requires one qualification record');
      const r=records[0]!.record, kinds:readonly WitnessKind[]=['manuscript','group','version','printed-edition','patristic-source'];
      // Direct definitions and explicitly declared contextual marker examples only.
      // No prose, observations, apparatus-dependent definitions or manuscript subtypes become rules.
      if(typeof r.meaning!=='string'||!r.meaning.trim()||!Array.isArray(r.appliesTo)||!r.appliesTo.length||!r.appliesTo.every(k=>kinds.includes(k))||new Set(r.appliesTo).size!==r.appliesTo.length)return reject('unsupported qualification definition or applicability');
      if(context&&(r.kind!==undefined||r.uncertaintyScope!==context.uncertaintyScope||!Array.isArray(r.notations)||!r.notations.includes(context.sourceNotation)||!Array.isArray(r.examples)||!r.examples.some(x=>record(x)&&x.written===context!.example)||r.appliesTo.length!==1||r.appliesTo[0]!=='manuscript'))return reject('unsupported contextual qualification source example or scope');
      qualificationDefinition=Object.freeze({meaning:r.meaning,appliesTo:Object.freeze([...r.appliesTo] as WitnessKind[]),...(context?{context}:{})});
    }
    let manuscript:ManuscriptReferenceUse|undefined;
    if(entry.consume==='manuscript-definition'){
      if(target.kind!=='reference'||target.witnessKind!=='manuscript'||records.length!==1)return reject('manuscript consumption requires one manuscript reference record');
      const r=records[0]!.record;
      if(r.notation!==target.siglum||(r.kind!=='uncial'&&r.kind!=='minuscule'))return reject('unsupported manuscript definition or exact notation');
      manuscript=manuscriptProvenance(records[0]!,Object.freeze({notation:r.notation,manuscriptKind:r.kind}),target.dataset,target.localId);
    }
    let versionUse:VersionReferenceUse|undefined;
    if(entry.consume==='version-definition'){
      if(target.kind!=='reference'||target.witnessKind!=='version'||records.length!==1)return reject('version consumption requires one version reference record');
      const r=records[0]!.record;
      const description=r.kind==='translation'?r.definition:r.kind==='version-source'?r.description:undefined;
      if(r.notation!==target.siglum||(r.kind!=='translation'&&r.kind!=='version-source')||typeof description!=='string'||!description.trim()||description.length>2048)return reject('unsupported version definition or exact notation');
      versionUse=versionProvenance(records[0]!,Object.freeze({notation:target.siglum,description,recordKind:r.kind}),target.dataset,target.localId);
    }
    let citation:CitationReferenceUse|undefined;
    if(entry.consume==='named-work-definition'){
      if(target.kind!=='named-work'||!namedWorkSource||records.length!==1)return reject('named work requires one catalogue work record');
      const r=records[0]!.record,heading=registry.getRecord({file:records[0]!.ref.file,recordId:namedWorkSource.authorHeadingId})?.record;
      const work=dataset(target.dataset).works!.find(w=>w.author.localId===target.authorId&&w.work.localId===target.workId)!;
      if(r.kind!=='latin-work-label'||r.writtenLabel!==namedWorkSource.sourceLabel||r.labelTypography!=='italic'||r.precedingAuthorHeadingCandidate!==namedWorkSource.authorHeadingId||heading?.kind!=='latin-author-or-source-label'||heading.writtenLabel!==namedWorkSource.authorSourceLabel||heading.source.documentId!==r.source.documentId||typeof r.description!=='string'||!r.description.trim()||r.description.length>2048||r.description!==work.title)return reject('named work source label, title or author heading mismatch');
      citation=citationProvenance(records[0]!,Object.freeze({notation:target.workNotation,description:r.description,recordKind:'latin-work-label',authorNotation:target.authorSiglum,...namedWorkSource}),target.dataset,target.authorId,target.workId);
    }
    if(entry.consume==='author-definition'||entry.consume==='work-definition'){
      const authorTarget=entry.consume==='author-definition'&&target.kind==='reference'&&target.witnessKind==='patristic-source';
      const workTarget=entry.consume==='work-definition'&&target.kind==='work';
      if((!authorTarget&&!workTarget)||records.length!==1)return reject('citation consumption requires one matching author or work record');
      const r=records[0]!.record;
      if(r.kind!=='greek-author-or-work'||r.notation!==label||typeof r.description!=='string'||!r.description.trim()||r.description.length>2048)return reject('unsupported citation definition or exact notation');
      const definition=Object.freeze({notation:label,description:r.description,recordKind:r.kind});
      if(target.kind==='reference')citation=citationProvenance(records[0]!,definition,target.dataset,target.localId);
      else if(target.kind==='work'){
        // The linked catalogue label is an author siglum, not an explicit work alias.
        const work=dataset(target.dataset).works!.find(w=>w.author.localId===target.authorId&&w.work.localId===target.workId)!;
        if(work.notation!==undefined)return reject('citation work consumption supports only explicitly bound default works');
        citation=citationProvenance(records[0]!,definition,target.dataset,target.authorId,target.workId);
      }
    }
    let operation:OperationReferenceUse|undefined;
    if(entry.consume==='operation-definition'){
      if(target.kind!=='operation'||records.length!==1)return reject('operation consumption requires one operation record');
      const r=records[0]!.record;
      const sign=r.kind===undefined&&Array.isArray(r.notations)&&r.notations.includes(target.notation);
      const abbreviation=r.kind==='abbreviation'&&r.notation===target.notation;
      const description=sign?r.meaning:abbreviation?r.definition:undefined;
      if(typeof description!=='string'||!description.trim()||description.length>2048)return reject('unsupported operation definition or exact notation');
      operation=operationProvenance(records[0]!,Object.freeze({notation:target.notation,rule:target.rule,meaning:target.meaning,description,recordKind:sign?'sign':'abbreviation'}));
    }
    let compound:CompoundReferenceUse|undefined;
    if(entry.consume==='compound-definition'){
      if(target.kind!=='compound'||records.length!==1)return reject('compound consumption requires one compound sign record');
      const r=records[0]!.record;
      if(r.kind!==undefined||!Array.isArray(r.notations)||!r.notations.includes(target.notation)||typeof r.meaning!=='string'||!r.meaning.trim()||r.meaning.length>2048)return reject('unsupported compound definition or exact notation');
      compound=compoundProvenance(records[0]!,Object.freeze({notation:target.notation,rule:target.rule,meaning:target.meaning,description:r.meaning,recordKind:'sign',...(target.qualifiedParts?{qualifiedParts:true as const}:{})}));
    }
    index.set(id,Object.freeze({target,records:Object.freeze(records),...(editorial?{editorialProvenance:editorial}:{}),...(compound?{compoundProvenance:compound}:{}),...(operation?{operationProvenance:operation}:{}),...(citation?{citationProvenance:citation}:{}),...(manuscript?{manuscriptProvenance:manuscript}:{}),...(versionUse?{versionProvenance:versionUse}:{}),...(qualificationDefinition?{qualificationDefinition,qualificationProvenance:qualificationProvenance(records[0]!,qualificationDefinition)}:{})}));
  }
  const validated=validateSyntaxProfile(profile);
  if(validated.status!=='complete')return reject('invalid syntax profile');
  const snapshot=JSON.stringify([validated.profile,datasets]);
  return Object.freeze({editionId:profile.edition.id,sourceEditionId:registry.editionId,version:'1',entries:Object.freeze([...index.values()]),matches:(p:SyntaxProfile,d:readonly ReferenceDataset[])=>JSON.stringify([p,d])===snapshot,get:(target:EvidenceBindingTarget)=>index.get(key(target))});
}
