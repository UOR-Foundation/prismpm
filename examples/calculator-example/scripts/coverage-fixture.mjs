// For verifier tests only. Never write fixtures to a projection or evidence store.
import {readFileSync} from 'node:fs';

const {candidate} = JSON.parse(readFileSync(new URL('./coverage-register.json', import.meta.url)));
export const standardsBytes = readFileSync(new URL('../standards.lock', import.meta.url));
export const standards = JSON.parse(standardsBytes);
export function fixture(model_digest) {
  return {
    model_digest,
    schema: 'prismpm/capability-coverage/1',
    features: candidate.ids.rows.map(([feature_id, suite, statement]) => {
      const ids = standards.authorities.filter(row => row.realized_by?.includes(feature_id))
        .map(row => row.id).sort();
      return {
        feature_id, suite, statement, visibility: 'public',
        command: `prismpm-conformance --feature ${feature_id}`,
        generated_outputs: [`projections/capability-coverage.json#feature=${feature_id}`],
        model_source: `model/ids.toml#${feature_id}`,
        negative_evidence: `production-acceptance://feature/${feature_id}#planted-defect`,
        negative_scenario: `${feature_id.toLowerCase()}-negative`,
        positive_evidence: `production-acceptance://feature/${feature_id}#positive`,
        positive_scenario: `${feature_id.toLowerCase()}-positive`,
        standard_authorities: ids.length ? {kind: 'present', ids} :
          {kind: 'none', reason: 'Prism-owned behavior; no adopted external standard owns this capability'},
      };
    }),
    diagnostics: candidate.errors.rows.map(([code, category, statement]) => ({
      class: category, code, statement, visibility: 'public',
      command: `prismpm-conformance --diagnostic ${code}`,
      evidence: `production-acceptance://diagnostic/${code}`,
      generated_outputs: [`projections/capability-coverage.json#diagnostic=${code}`],
      model_source: `model/errors.toml#${code}`,
      scenario: `diagnostic-${code.toLowerCase()}`,
      standard_authorities: {
        kind: 'none', reason: 'Prism-owned diagnostic contract; no external standard owns this error code',
      },
    })),
  };
}
