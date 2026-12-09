import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisStatus, editionStatus, interpretationLabel, displayStatus} from '../web/presentation.js';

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
