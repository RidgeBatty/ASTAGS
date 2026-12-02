// P01 feasibility experiment only: pre-tokenized input, no recovery or semantics.
// Explore all alternatives, keep full-input candidates, fail closed on limits.
export function explore(grammar, tokens, { maxSteps = 10000, maxDepth = 64 } = {}) {
  const rules = new Map();
  for (const rule of grammar.rules) {
    if (rules.has(rule.name)) return { state: 'invalid', reason: 'duplicate-rule', candidates: [] };
    rules.set(rule.name, rule.alternatives);
  }
  if (!rules.has(grammar.start) || grammar.rules.some(rule => rule.alternatives.some(alt => alt.some(s => s.kind === 'rule' && !rules.has(s.name))))) {
    return { state: 'invalid', reason: 'unknown-rule', candidates: [] };
  }
  let steps = 0;
  const active = new Set();
  const tick = () => { if (++steps > maxSteps) throw new Error('step-limit'); };
  function match(name, pos, depth) {
    tick();
    if (depth > Math.min(maxDepth, 128)) throw new Error('depth-limit');
    const key = JSON.stringify([name, pos]);
    if (active.has(key)) throw new Error('non-consuming-recursion');
    active.add(key);
    try {
      const out = [];
      for (const alt of rules.get(name)) {
        tick();
        let states = [{ end: pos, children: [] }];
        for (const symbol of alt) {
          const next = [];
          for (const state of states) {
            tick();
            if (symbol.kind === 'rule') {
              for (const node of match(symbol.name, state.end, depth + 1)) {
                tick();
                next.push({ end: node.end, children: [...state.children, node] });
              }
            } else {
              const token = tokens[state.end];
              if (token && token.kind === symbol.tokenKind && (symbol.literal === undefined || token.raw === symbol.literal)) {
                next.push({ end: state.end + 1, children: [...state.children, { token: state.end }] });
              }
            }
          }
          states = next;
        }
        for (const state of states) { tick(); out.push({ rule: name, start: pos, ...state }); }
      }
      return out;
    } finally { active.delete(key); }
  }
  try {
    const candidates = match(grammar.start, 0, 0).filter(x => x.end === tokens.length);
    return { state: candidates.length > 1 ? 'ambiguous' : candidates.length === 1 ? 'matched' : 'unmatched', candidates, steps };
  } catch (error) {
    if (!(error instanceof Error) || !['step-limit', 'depth-limit', 'non-consuming-recursion'].includes(error.message)) throw error;
    return { state: 'incomplete', reason: error.message, candidates: [], steps };
  }
}
