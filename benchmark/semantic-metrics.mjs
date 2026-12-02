// A target's state and exact UTF-16 spans are evaluated separately from structural coverage.
// This P01 cohort contains only single contiguous target candidates.
export function targetObservation(target){
 if(!target)return {state:'not-projected',spans:[]};
 const candidates=target.state==='resolved'?[target.selected]:target.candidates;
 return {state:target.state,spans:candidates.map(c=>c.value.kind==='segments'&&c.value.segments.length===1?[c.value.segments[0].start,c.value.segments[0].end]:null)};
}
export function scoreCases(rows){
 const counts={cases:rows.length,expectedResolved:0,resolved:0,correctResolved:0,falseResolved:0,missedResolved:0,expectedNonResolved:0,correctNonResolved:0,stateMatches:0,spanCases:0,spanMatches:0,fullMatches:0};
 for(const {expected,actual} of rows){
  const state=expected.state===actual.state;
  const spans=expected.spans===undefined||JSON.stringify(expected.spans)===JSON.stringify(actual.spans);
  if(expected.state==='resolved')counts.expectedResolved++;else counts.expectedNonResolved++;
  if(actual.state==='resolved'){counts.resolved++;if(expected.state==='resolved'&&spans)counts.correctResolved++;else counts.falseResolved++;}
  if(expected.state==='resolved'&&actual.state!=='resolved')counts.missedResolved++;
  if(expected.state!=='resolved'&&state)counts.correctNonResolved++;
  if(state)counts.stateMatches++;
  if(expected.spans!==undefined){counts.spanCases++;if(spans)counts.spanMatches++;}
  if(state&&spans)counts.fullMatches++;
 }
 return counts;
}

export function validateCases(manifest){
 if(manifest.version!=='1'||manifest.status!=='synthetic-engineering-expectations-not-scholarly-gold'||!Array.isArray(manifest.cases)||!manifest.cases.length||new Set(manifest.cases.map(c=>c.id)).size!==manifest.cases.length)throw Error('Invalid synthetic case manifest');
 const boundary=(s,n)=>Number.isSafeInteger(n)&&n>=0&&n<=s.length&&!(n>0&&n<s.length&&/[\uD800-\uDBFF]/.test(s[n-1])&&/[\uDC00-\uDFFF]/.test(s[n]));
 for(const c of manifest.cases){
  const e=c.expected;
  if(typeof c.id!=='string'||!c.id||typeof c.main!=='string'||typeof c.apparatus!=='string'||!e||!['resolved','ambiguous','unresolved','invalid','not-projected'].includes(e.state))throw Error('Invalid synthetic case');
  if(e.spans!==undefined&&(!Array.isArray(e.spans)||e.spans.some(s=>!Array.isArray(s)||s.length!==2||!s.every(n=>boundary(c.main,n))||s[0]>=s[1])||new Set(e.spans.map(s=>JSON.stringify(s))).size!==e.spans.length))throw Error(`Invalid expected spans: ${c.id}`);
  if(e.state==='resolved'&&e.spans?.length!==1||e.state==='ambiguous'&&!(e.spans?.length>=2)||e.state==='not-projected'&&e.spans?.length!==0)throw Error(`Invalid expected state/span combination: ${c.id}`);
 }
}

// Comparison intentionally refuses a changing entry cohort. A later grammar change
// should establish a new cohort or an explicit source pairing, not compare unlike totals.
export function compareCorpora(before,after){
 const a=before.corpus,b=after.corpus;
 if(before.format!=='astags-semantic-benchmark'||after.format!==before.format||before.version!==after.version||before.synthetic.sha256!==after.synthetic.sha256||!a||!b||JSON.stringify(a.inputs)!==JSON.stringify(b.inputs)||a.cohortHash!==b.cohortHash||a.entryCohortHash!==b.entryCohortHash||a.entries.length!==b.entries.length)throw Error('Incomparable semantic reports (version, inputs, cases or cohort differ)');
 const transitions={},changes=[];let priorResolved=0,unchangedResolved=0;
 for(let i=0;i<a.entries.length;i++){
  const x=a.entries[i],y=b.entries[i];
  const key=e=>JSON.stringify([e.record,e.start,e.end,e.notation]);
  if(key(x)!==key(y))throw Error('Semantic entry pairing mismatch');
  const k=`${x.actual.state}->${y.actual.state}`;transitions[k]=(transitions[k]??0)+1;
  const same=JSON.stringify(x.actual)===JSON.stringify(y.actual);
  if(x.actual.state==='resolved'){priorResolved++;if(same)unchangedResolved++;}
  if(!same)changes.push({record:y.record,start:y.start,end:y.end,notation:y.notation,before:x.actual,after:y.actual});
 }
 return {status:'engine-differences-not-accuracy',baselineEngine:before.engine,baselineProfile:before.profile,priorResolved,unchangedResolved,transitions,changes};
}
