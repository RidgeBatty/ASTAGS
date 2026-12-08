// Reconstruct the frozen Build 57 profile, removing only the Build 58 opt-ins.
export function build57Profile(profile){
 const p=structuredClone(profile);p.version='0.23';p.semantics.version='0.18';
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
