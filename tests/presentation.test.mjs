import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisStatus, editionStatus, interpretationLabel, displayStatus, diagnosticGroups, diagnosticGroup, mainTextDisplayEdits, displaySourceSlice} from '../web/presentation.js';

test('presentation distinguishes analysis completeness, source-only and failure', () => {
  assert.deepEqual(analysisStatus('complete', 'complete'), {label:'Interpretation complete',tone:'complete'});
  assert.deepEqual(analysisStatus('partial', 'complete'), {label:'Partially interpreted',tone:'partial'});
  assert.deepEqual(analysisStatus('not-configured', 'complete'), {label:'Source only',tone:'neutral'});
  assert.deepEqual(analysisStatus('complete', 'failed'), {label:'Analysis failed',tone:'failed'});
  assert.equal(analysisStatus('failed', 'complete').tone, 'failed');
  assert.equal(analysisStatus('future', 'complete').tone, 'neutral');
});
test('edition readiness does not confuse incomplete reference support with a failed load', () => {
  assert.equal(editionStatus({phase:'loading'}).tone, 'neutral');
  assert.equal(editionStatus({phase:'choose'}).tone, 'neutral');
  assert.equal(editionStatus({phase:'failed'}).tone, 'failed');
  assert.equal(editionStatus({phase:'ready',draft:true}).tone, 'neutral');
  assert.match(editionStatus({phase:'ready',draft:true}).label, /provisional profile/);
  assert.equal(editionStatus({phase:'ready',limited:true,draft:true}).tone, 'partial');
});
test('semantic labels preserve the underlying resolution distinctions', () => {
  const states=['resolved','ambiguous','unresolved','invalid'];
  assert.deepEqual(states.map(interpretationLabel), ['Resolved','Ambiguous','Unresolved','Invalid']);
  const node={textContent:'stale',dataset:{state:'failed'}};
  displayStatus(node,analysisStatus('not-configured','complete'));
  assert.deepEqual(node,{textContent:'Source only',dataset:{state:'neutral'}});
});


test('diagnostic groups are presentation-only and unknown codes retain a fallback', () => {
  const examples = [
    ['SEM_LEMMA_UNRESOLVED',0], ['SEM_HEADER_CONTEXT',1], ['SEM_CITATION_EXTENT_UNRESOLVED',2],
    ['SEM_OPERATION_UNRESOLVED',3], ['PARSE_BOUNDARY_UNCERTAIN',4], ['LEX_UNKNOWN',4],
    ['DOCUMENT_UNKNOWN',5], ['INGEST_INVALID_UTF8',5], ['PARSE_LIMIT_CONFIG',6],
    ['SEM_REFERENCE_UNRESOLVED',6], ['INTERCHANGE',7], ['UNRECOGNIZED_FUTURE_CODE',8]
  ];
  for(const [code,index] of examples)assert.equal(diagnosticGroup(code),diagnosticGroups[index]);
  assert.equal(new Set(diagnosticGroups).size,diagnosticGroups.length);
});


test('main-text reading projection hides only pilcrows and leading marker padding', () => {
  const raw='¶ \tἘν ἀρχῇ\r\n  ¶  λόγος ¶ φωνή\nα¶β 𝔐 §';
  const edits=mainTextDisplayEdits(raw);
  const display=displaySourceSlice(raw,0,raw.length,edits);
  assert.equal(display,'Ἐν ἀρχῇ\r\nλόγος  φωνή\nα β 𝔐 §');
  // Projection is compositional even when a hidden span is partitioned.
  assert.equal([...Array(raw.length).keys()].map(i=>displaySourceSlice(raw,i,i+1,edits)).join(''),display);
  assert.equal(displaySourceSlice(raw,0,raw.length),raw); // apparatus/raw source
  const anchor=raw.indexOf('λόγος');
  assert.equal(displaySourceSlice(raw,anchor,anchor+5,edits),'λόγος');
  assert.equal(displaySourceSlice('¶',0,1,mainTextDisplayEdits('¶')),'');
  assert.equal(displaySourceSlice('α § β',0,5,mainTextDisplayEdits('α § β')),'α § β');
});
