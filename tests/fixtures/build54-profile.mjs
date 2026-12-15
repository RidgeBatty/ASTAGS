// Restore the exact Build 72 semantic alignment configuration before older profile replays.
export function build72Profile(profile){
 const p=structuredClone(profile);if(p.version!=='0.30')return p;
 p.version='0.29';p.semantics.version='0.24';delete p.semantics.alignment.elision;return p;
}
// Undo the Build 72 extensions (including source-definition links) exactly.
export function build71Profile(profile){
 const p=build72Profile(profile);if(p.version!=='0.29')return p;
 p.version='0.28';p.semantics.version='0.23';
 const added=new Set(['eth-version-siglum','latin-psphilo-author','missale-source','abscission-notation','conjectural-variant-word','marked-lacuna-start','cross-passage-locator','lacuna-passage-range','parenthesized-passage-locator','cross-passage-lemma-range']);
 p.grammar.rules=p.grammar.rules.filter(r=>!added.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&added.has(x.name)));
 p.semantics.citation.additionalAuthorRules=p.semantics.citation.additionalAuthorRules.filter(n=>!added.has(n));
 p.semantics.variantNotationRules=p.semantics.variantNotationRules.filter(n=>!added.has(n));
 p.semantics.operations=p.semantics.operations.filter(x=>!added.has(x.rule));
 p.evidenceBindings.entries=p.evidenceBindings.entries.slice(0,115);
 return p;
}
// Undo the Build 71 grammar extensions without changing earlier profile data.
export function build70Profile(profile){
 const p=build71Profile(profile);if(p.version!=='0.28')return p;
 p.version='0.27';p.semantics.version='0.22';
 const added=new Set(['compound-version-siglum','local-omission-author','local-omission-citation','local-patristic-marked-source','local-patristic-counter-note','philo-marked-alternative','philo-marked-citation']);
 p.grammar.rules=p.grammar.rules.filter(r=>!added.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&added.has(x.name)));
 for(const n of ['qualification','linked-witnesses','linked-tail'])p.grammar.rules.find(r=>r.name===n).alternatives.pop();
 p.semantics.citation.additionalAuthorRules=p.semantics.citation.additionalAuthorRules.filter(n=>!added.has(n));
 p.semantics.citation.additionalCitationRules=p.semantics.citation.additionalCitationRules.filter(n=>!added.has(n));
 p.semantics.structuredNotes=p.semantics.structuredNotes.filter(x=>!added.has(x.rule));
 p.semantics.scopedNoteRules=p.semantics.scopedNoteRules.filter(n=>!added.has(n));
 return p;
}
// Reconstruct Build 60 by removing only the Build 61 grammar opt-ins.
export function build60Profile(profile){
 const p=build70Profile(profile);if(p.version!=='0.27')return p;
 p.version='0.26';p.semantics.version='0.21';
 const added=new Set(['discontinuous-lemma','written-ellipsis','foreign-counter-attachment','nested-prefixed-counter-sequence']);
 p.grammar.rules=p.grammar.rules.filter(r=>!added.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&added.has(x.name)));
 p.semantics.counterEvidence.attachments=p.semantics.counterEvidence.attachments.filter(x=>!added.has(x));
 return p;
}
// Reconstruct Build 59 by removing only the Build 60 grammar opt-ins.
export function build59Profile(profile){
 const p=build60Profile(profile);if(p.version!=='0.26')return p;
 p.version='0.25';p.semantics.version='0.20';
 const added=new Set(['spaced-citation-author','dialogue-spaced-locator','dialogue-spaced-locators','nested-counter-sequence']);
 p.grammar.rules=p.grammar.rules.filter(r=>!added.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&added.has(x.name)));
 p.semantics.citation.additionalAuthorRules=p.semantics.citation.additionalAuthorRules.filter(x=>!added.has(x));
 p.semantics.citation.additionalLocatorRules=p.semantics.citation.additionalLocatorRules.filter(x=>!added.has(x));
 return p;
}
// Reconstruct Build 58 by removing only the Build 59 grammar opt-ins.
export function build58Profile(profile){
 const p=build59Profile(profile);if(p.version!=='0.25')return p;
 p.version='0.24';p.semantics.version='0.19';
 p.grammar.rules=p.grammar.rules.filter(r=>r.name!=='local-qualified-alternative');
 const body=p.grammar.rules.find(r=>r.name==='reading-body');body.alternatives=body.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&x.name==='nested-variant-block'));
 const nested=p.grammar.rules.find(r=>r.name==='nested-reading');nested.alternatives=nested.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&['nested-variant-block','local-qualified-alternative','counter-group-attachment','counter-citation-attachment'].includes(x.name)));
 p.semantics.structuredNotes=p.semantics.structuredNotes.filter(x=>x.rule!=='local-qualified-alternative');
 p.semantics.scopedNoteRules=p.semantics.scopedNoteRules.filter(x=>x!=='local-qualified-alternative');
 return p;
}
// Reconstruct the frozen Build 57 profile, removing only the Build 58 opt-ins.
export function build57Profile(profile){
 const p=build58Profile(profile);p.version='0.23';p.semantics.version='0.18';
 p.evidenceBindings.entries=p.evidenceBindings.entries.filter(e=>!['editorial-definition','named-work-definition'].includes(e.consume));
 return p;
}
// Reconstruct the frozen Build 56 profile. All prior entries retain their original order.
export function build56Profile(profile){
 const p=build57Profile(profile);p.version='0.22';p.semantics.version='0.17';
 p.evidenceBindings.entries=p.evidenceBindings.entries.slice(0,50);
 for(const e of p.evidenceBindings.entries)if(e.target.kind==='reference'&&e.target.witnessKind==='version')delete e.consume;
 return p;
}
// Remove precisely the Build 55 profile additions for historical regression comparisons.
export function build54Profile(profile){
 const p=build56Profile(profile);p.version='0.21';p.semantics.version='0.16';
 const names=new Set(['philo-local-attribution','philo-local-variant','philo-local-citation']);
 p.grammar.rules=p.grammar.rules.filter(r=>!names.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&names.has(x.name)));
 delete p.semantics.citation.additionalCitationRules;
 p.semantics.variantNotationRules=p.semantics.variantNotationRules.filter(x=>!names.has(x));
 p.semantics.structuredNotes=p.semantics.structuredNotes.filter(x=>!names.has(x.rule));
 p.semantics.scopedNoteRules=p.semantics.scopedNoteRules.filter(x=>!names.has(x));
 return p;
}
