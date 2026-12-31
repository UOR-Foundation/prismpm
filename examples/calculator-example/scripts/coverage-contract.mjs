import {features, diagnostics} from './coverage-profile.mjs';

const byteCompare = (left, right) => Buffer.from(left).compare(Buffer.from(right));
const forbidden = /(?:not[- ]applicable|not[- ]executed|skipped|placeholder|todo)/i;

const exactKeys = (value, expected, label) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      JSON.stringify(Object.keys(value).sort(byteCompare)) !==
        JSON.stringify([...expected].sort(byteCompare))) {
    throw new Error(`${label} has missing or unknown fields`);
  }
};

const sortedUnique = (values, label) => {
  if (!Array.isArray(values) || values.length === 0 ||
      new Set(values).size !== values.length ||
      JSON.stringify(values) !== JSON.stringify([...values].sort(byteCompare))) {
    throw new Error(`${label} is not a nonempty byte-sorted unique array`);
  }
};

const authorityIds = (standards) => {
  if (standards?.schema !== 'prismpm/standards-lock/1' ||
      !Array.isArray(standards.authorities)) {
    throw new Error('standards.lock does not contain the authoritative authority set');
  }
  const ids = standards.authorities.map((row) => row?.id);
  if (ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) {
    throw new Error('standards.lock authority IDs are malformed or duplicated');
  }
  return new Set(ids);
};

const validateAuthorities = (binding, known, label) => {
  if (binding?.kind === 'present') {
    exactKeys(binding, ['ids', 'kind'], label);
    sortedUnique(binding.ids, `${label}.ids`);
    for (const id of binding.ids) {
      if (!known.has(id)) throw new Error(`${label} names unknown authority ${id}`);
    }
    return;
  }
  if (binding?.kind === 'none') {
    exactKeys(binding, ['kind', 'reason'], label);
    if (typeof binding.reason !== 'string' || binding.reason.length === 0 ||
        binding.reason.length > 1024 || forbidden.test(binding.reason)) {
      throw new Error(`${label}.reason is absent, oversized, or evasive`);
    }
    return;
  }
  throw new Error(`${label} is not an explicit present/none authority binding`);
};

const requireText = (row, fields, label) => {
  for (const field of fields) {
    if (typeof row[field] !== 'string' || row[field].length === 0) {
      throw new Error(`${label} has no ${field}`);
    }
  }
};

export function validateCoverage(document, standards, modelDigest) {
  exactKeys(document, ['diagnostics', 'features', 'model_digest', 'schema'], 'coverage');
  if (document.schema !== 'prismpm/capability-coverage/1') {
    throw new Error('unexpected public feature coverage schema');
  }
  if (document.model_digest !== modelDigest || !/^sha256:[0-9a-f]{64}$/.test(document.model_digest ?? '')) {
    throw new Error('public feature coverage has no exact model digest');
  }
  const knownAuthorities = authorityIds(standards);
  if (!Array.isArray(document.features) || document.features.length !== features.size) {
    throw new Error(`public feature coverage has ${document.features?.length ?? 0} rows instead of ${features.size}`);
  }
  const featureIds = document.features.map((row) => row.feature_id);
  sortedUnique(featureIds, 'public feature IDs');
  for (const row of document.features) {
    const label = `feature ${row.feature_id ?? '<unknown>'}`;
    exactKeys(row, [
      'command', 'feature_id', 'generated_outputs', 'model_source', 'negative_evidence',
      'negative_scenario', 'positive_evidence', 'positive_scenario', 'standard_authorities',
      'statement', 'suite', 'visibility',
    ], label);
    const registered = features.get(row.feature_id);
    if (!registered) throw new Error(`invalid feature ID: ${row.feature_id}`);
    requireText(row, [
      'command', 'negative_evidence', 'negative_scenario', 'positive_evidence',
      'positive_scenario', 'statement', 'suite',
    ], label);
    if (row.visibility !== 'public') throw new Error(`${label} is not public`);
    if (row.model_source !== `model/ids.toml#${row.feature_id}`) {
      throw new Error(`${label} model_source is not its exact registered model row`);
    }
    const output = `projections/capability-coverage.json#feature=${row.feature_id}`;
    if (JSON.stringify(row.generated_outputs) !== JSON.stringify([output])) {
      throw new Error(`${label} generated_outputs does not bind its exact projection row`);
    }
    const id = row.feature_id;
    if (row.suite !== registered.category || row.statement !== registered.statement ||
        row.command !== `prismpm-conformance --feature ${id}` ||
        row.positive_scenario !== `${id.toLowerCase()}-positive` ||
        row.negative_scenario !== `${id.toLowerCase()}-negative` ||
        row.positive_evidence !== `production-acceptance://feature/${id}#positive` ||
        row.negative_evidence !== `production-acceptance://feature/${id}#planted-defect`) {
      throw new Error(`${label} differs from the registered feature or executable evidence`);
    }
    const binding = row.standard_authorities;
    validateAuthorities(binding, knownAuthorities, `${label}.standard_authorities`);
    const ids = standards.authorities.filter(a => Array.isArray(a.realized_by) && a.realized_by.includes(id))
      .map(a => a.id).sort(byteCompare);
    if (ids.length ? binding.kind !== 'present' || JSON.stringify(binding.ids) !== JSON.stringify(ids)
      : binding.kind !== 'none' ||
        binding.reason !== 'Prism-owned behavior; no adopted external standard owns this capability') {
      throw new Error(`${label} differs from the locked authority mapping`);
    }
  }

  if (!Array.isArray(document.diagnostics) || document.diagnostics.length !== diagnostics.size) {
    throw new Error(`expected ${diagnostics.size} registered diagnostics`);
  }
  const codes = document.diagnostics.map((row) => row.code);
  sortedUnique(codes, 'diagnostic codes');
  for (const row of document.diagnostics) {
    const label = `diagnostic ${row.code ?? '<unknown>'}`;
    exactKeys(row, [
      'class', 'code', 'command', 'evidence', 'generated_outputs', 'model_source',
      'scenario', 'standard_authorities', 'statement', 'visibility',
    ], label);
    const registered = diagnostics.get(row.code);
    if (!registered) throw new Error(`invalid diagnostic code: ${row.code}`);
    requireText(row, ['class', 'command', 'evidence', 'scenario', 'statement'], label);
    if (row.visibility !== 'public') throw new Error(`${label} is not public`);
    if (row.model_source !== `model/errors.toml#${row.code}`) {
      throw new Error(`${label} model_source is not its exact registered model row`);
    }
    const output = `projections/capability-coverage.json#diagnostic=${row.code}`;
    if (JSON.stringify(row.generated_outputs) !== JSON.stringify([output])) {
      throw new Error(`${label} generated_outputs does not bind its exact projection row`);
    }
    const binding = row.standard_authorities;
    validateAuthorities(binding, knownAuthorities, `${label}.standard_authorities`);
    if (row.class !== registered.category || row.statement !== registered.statement ||
        row.command !== `prismpm-conformance --diagnostic ${row.code}` ||
        row.scenario !== `diagnostic-${row.code.toLowerCase()}` ||
        row.evidence !== `production-acceptance://diagnostic/${row.code}` ||
        binding.kind !== 'none' ||
        binding.reason !== 'Prism-owned diagnostic contract; no external standard owns this error code') {
      throw new Error(`${label} differs from the registered diagnostic or executable evidence`);
    }
  }
}
