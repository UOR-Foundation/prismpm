import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, {describe} from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateConfig, validateEnvironment, validateEvidence, validateModelCheck, validateTamper } from './sdk-candidate.mjs';
import { BUILD_VARIANT_OMITTED, lexleanVersion, validateLexleanInventory, compilerRevision, encodeInventory, omitBuildVariantArtifacts, validateAuthorityMetadata } from '../sdk/inventory-metadata.mjs';
import './sdk-candidate-sbom.test.mjs';
import { workspaceVersion } from './workspace-version.mjs';

const revision = 'a'.repeat(40);
const digest = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const standardsFixture = () => {
  const standards = Buffer.from(JSON.stringify({schema: 'prismpm/standards-lock/1',
    authorities: [{id: 'fixture-authority'}], oracles: [{id: 'fixture-oracle'}]}));
  const inventory = Buffer.from(JSON.stringify({schema: 'prismpm/sdk-inventory/1',
    commands: [{command: 'prismpm'}], artifacts: [{id: 'standards-and-oracles', digest: digest(standards)}]}));
  const authority = Buffer.from(`${JSON.stringify({schema: 'prismpm/authority-result/1',
    lock_digest: digest(standards), path: 'standards.lock', authorities: 1, oracles: 1, unchanged: true})}\n`);
  return {standards, inventory, authority};
};
// As `prismpm --json completion bash` refuses a shadowed SDK tool: one line.
const tamperEvidence = () => `${JSON.stringify({schema: 'prismpm/error-result/1', diagnostic: {code: 'PP5401'}})}\n`;
const config = () => ({architecture: 'amd64', os: 'linux', rootfs: {type: 'layers', diff_ids: []},
  config: {Labels: {'org.opencontainers.image.revision': revision,
    'org.opencontainers.image.source': 'https://github.com/UOR-Foundation/prismpm',
    'org.opencontainers.image.version': workspaceVersion(),
    'org.opencontainers.image.created': '1970-01-01T00:00:00Z'}}});

test('final runtime inventory is canonical after appending measured browser artifacts', () => {
  const artifact = {id: 'playwright-headless-shell', kind: 'oracle', version: '1.62.1',
    digest: `sha256:${'a'.repeat(64)}`};
  const command = {sha256: 'b'.repeat(64), executable: '/usr/local/bin/prismpm', command: 'prismpm'};
  const value = {schema: 'prismpm/sdk-inventory/1', commands: [command], artifacts: [artifact]};
  const expected = `{"artifacts":[{"digest":"sha256:${'a'.repeat(64)}","id":"playwright-headless-shell","kind":"oracle","version":"1.62.1"}],"commands":[{"command":"prismpm","executable":"/usr/local/bin/prismpm","sha256":"${'b'.repeat(64)}"}],"schema":"prismpm/sdk-inventory/1"}\n`;
  assert.equal(encodeInventory(value), expected);
  assert.deepEqual(JSON.parse(expected), value, 'canonicalization must not change measured facts');
  assert.equal(encodeInventory(JSON.parse(expected)), expected, 'encoding must be idempotent');
  assert.notEqual(`${JSON.stringify(value)}\n`, expected, 'the former insertion-order writer must fail');
  const generator = readFileSync(new URL('../sdk/generate-inventory.mjs', import.meta.url), 'utf8');
  assert.ok(generator.includes("await writeFile(output, encodeInventory(value), { flag: 'wx', mode: 0o444 })"),
    'both generator modes must use the checked canonical writer');
});

test('artifact-only inventory has the same canonical framing without reordering artifact arrays', () => {
  const artifacts = [{version: '2', kind: 'binary', id: 'z', digest: `sha256:${'c'.repeat(64)}`},
    {version: '1', kind: 'binary', id: 'a', digest: `sha256:${'d'.repeat(64)}`}];
  const value = {schema: 'prismpm/sdk-artifact-inventory/1', artifacts};
  const encoded = encodeInventory(value);
  assert.ok(encoded.startsWith('{"artifacts":[{"digest":'));
  assert.ok(encoded.endsWith('"schema":"prismpm/sdk-artifact-inventory/1"}\n'));
  assert.deepEqual(JSON.parse(encoded).artifacts, artifacts, 'array order is validated by the inventory gate, not repaired');
});

test('SDK inventory compiler metadata follows the exact authoritative register, never a stale literal', () => {
  const source = readFileSync(new URL('../model/dependencies.toml', import.meta.url), 'utf8');
  const revision = compilerRevision(source);
  const artifacts = [{id: 'lean4-prod', version: revision}, {id: 'conformance-corpus', version: 'prismpm/ids/1'}];
  validateAuthorityMetadata(artifacts, revision);
  assert.throws(() => validateAuthorityMetadata([{...artifacts[0], version: '2bda53877490e7dc032128b472a4a6e0ef07d7d2'}, artifacts[1]], revision));
  assert.throws(() => validateAuthorityMetadata([artifacts[0], {...artifacts[1], version: '148-features-83-diagnostics'}], revision));
  const changed = source.replace(`revision = "${revision}"`, `revision = "${'f'.repeat(40)}"`);
  assert.equal(compilerRevision(changed), 'f'.repeat(40));
  for (const invalid of [source.replace(`revision = "${revision}"`, 'revision = "main"'),
    source.replace('id = "lean4-prod"', 'id = "absent"'),
    source.replace(`revision = "${revision}"`, `revision = "${revision}"\nrevision = "${revision}"`),
    source.replace('spec = "prismpm/dependencies/1"', 'spec = "other/1"')]) {
    assert.throws(() => compilerRevision(invalid));
  }
  const generator = readFileSync(new URL('../sdk/generate-inventory.mjs', import.meta.url), 'utf8');
  assert.ok(generator.includes("compilerRevision(register)"));
  assert.ok(generator.includes('validateAuthorityMetadata(artifacts, revision)'));
  assert.ok(generator.includes("version: id === 'lean4-prod' ? revision : version"));
  assert.ok(generator.includes("['conformance-corpus', 'test-corpus', 'prismpm/ids/1'"));
  assert.ok(!/\d+-features-\d+-diagnostics/.test(generator));
  const browserAdapter = readFileSync(new URL('../adapters/github-pages-browser.json', import.meta.url));
  const descriptor = JSON.parse(browserAdapter);
  assert.equal(descriptor.id, 'github-pages-browser');
  assert.equal(descriptor.model_api, 'prismpm/system-model/2');
  assert.equal(descriptor.target_api, 'github-pages-artifact@v4');
  assert.equal(generator.split("['adapter-github-pages-browser', 'adapter', 'github-pages-artifact@v4', 'adapters/github-pages-browser.json']").length, 2,
    'the exact browser-system target descriptor must be measured once in the installed SDK inventory');
});

test('candidate ORAS native pins match the production SDK and official 1.5.0 release checksums', () => {
  const helper = readFileSync(new URL('./sdk-candidate.sh', import.meta.url), 'utf8');
  const recipe = readFileSync(new URL('../sdk/Dockerfile', import.meta.url), 'utf8');
  for (const [machine, architecture, checksum] of [
    ['x86_64', 'amd64', 'a3f9600ede822fa0eacc1160cb27243c1253f62cf2ddada7bebe203c551e6bb6'],
    ['aarch64', 'arm64', '26a0cc897d9237b828c997b767d096798cdb46184183e20765d623edaf3eba95'],
  ]) {
    assert.ok(helper.includes(`${machine}) architecture=${architecture}; checksum=${checksum}`));
    assert.ok(recipe.includes(`${architecture}) oras_arch=${architecture}; oras_sha=${checksum};`));
  }
});

test('candidate source identity and native platform are exact', () => {
  validateConfig(config(), 'amd64', revision);
  assert.throws(() => validateConfig(config(), 'arm64', revision));
  assert.throws(() => validateConfig(config(), 'amd64', 'b'.repeat(40)));
  const changed = config(); changed.config.Labels['org.opencontainers.image.version'] = 'latest';
  assert.throws(() => validateConfig(changed, 'amd64', revision));
});

test('candidate publication requires a main-only environment and respects optional reviewers', () => {
  const environment = {name: 'sdk-candidate', deployment_branch_policy: {
    custom_branch_policies: true, protected_branches: false}, protection_rules: [
    {type: 'required_reviewers', prevent_self_review: true, reviewers: [{id: 1}]}]};
  const branches = {total_count: 1, branch_policies: [{name: 'main', type: 'branch'}]};
  validateEnvironment(environment, branches);
  validateEnvironment({...environment, protection_rules: []}, branches);
  assert.throws(() => validateEnvironment({...environment, deployment_branch_policy: null}, branches));
  assert.throws(() => validateEnvironment(environment, {...branches,
    branch_policies: [{name: 'main', type: 'tag'}]}));
  assert.throws(() => validateEnvironment(environment, {...branches,
    total_count: 2, branch_policies: [...branches.branch_policies, {name: '*', type: 'branch'}]}));
});

test('candidate evidence refuses stale, swapped, incomplete or accepted claims', () => {
  const {inventory, standards, authority} = standardsFixture();
  const subject = `sha256:${'b'.repeat(64)}`;
  const evidence = {source_revision: revision, platform: 'linux/amd64', manifest_digest: subject,
    inventory_digest: digest(inventory), development_only: true, production_accepted: false,
    standards_lock_digest: digest(standards), authority_result_digest: digest(authority),
    checks: ['non-root', 'inventory', 'standards-lock', 'model-check', 'shadowed-tool-rejected']};
  const check = value => validateEvidence(value, 'amd64', revision, subject, inventory, standards, authority);
  check(evidence);
  for (const mutation of [{platform: 'linux/arm64'}, {source_revision: 'c'.repeat(40)},
    {inventory_digest: digest(Buffer.from('other'))}, {authority_result_digest: digest(Buffer.from('other'))},
    {standards_lock_digest: digest(Buffer.from('other'))}, {production_accepted: true},
    {checks: ['non-root']}, {extra: true}]) assert.throws(() => check({...evidence, ...mutation}));
});

test('candidate publication requires a successful exact shipped standards-lock result', () => {
  const directory = mkdtempSync(join(tmpdir(), 'prismpm-candidate-standards-'));
  try {
    const {inventory, standards, authority} = standardsFixture();
    const subject = `sha256:${'b'.repeat(64)}`;
    writeFileSync(join(directory, 'inventory.json'), inventory);
    writeFileSync(join(directory, 'standards.lock'), standards);
    writeFileSync(join(directory, 'cli.json'), JSON.stringify({schema: 'prismpm/completion-result/1'}));
    writeFileSync(join(directory, 'model-check.json'), JSON.stringify({schema: 'prismpm/check-result/1',
      model_id: 'c'.repeat(64), semantic_id: 'd'.repeat(64), snapshot_id: 'e'.repeat(64)}));
    writeFileSync(join(directory, 'tamper.json'), tamperEvidence());
    const invoke = command => execFileSync(process.execPath, [
      new URL('./sdk-candidate.mjs', import.meta.url).pathname, command, directory, 'amd64', revision, subject], {stdio: 'pipe'});
    // Missing evidence must prevent both initial recording and publication.
    assert.throws(() => invoke('record'));
    writeFileSync(join(directory, 'authority-result.json'), authority);
    invoke('record'); invoke('verify');
    const evidence = JSON.parse(readFileSync(join(directory, 'candidate.json'), 'utf8'));
    assert.equal(evidence.authority_result_digest, digest(authority));
    assert.equal(evidence.standards_lock_digest, digest(standards));
    rmSync(join(directory, 'standards.lock'));
    assert.throws(() => invoke('record')); assert.throws(() => invoke('verify'));
    writeFileSync(join(directory, 'standards.lock'), standards);
    rmSync(join(directory, 'authority-result.json'));
    assert.throws(() => invoke('verify'));
    const passed = JSON.parse(authority);
    for (const value of [
      {schema: 'prismpm/error-result/1', diagnostic: {code: 'PP1101'}},
      {...passed, unchanged: false}, {...passed, lock_digest: `sha256:${'0'.repeat(64)}`},
      {...passed, path: 'other.lock'}, {...passed, authorities: 2}, {...passed, oracles: 0},
      {...passed, extra: true},
    ]) {
      writeFileSync(join(directory, 'authority-result.json'), JSON.stringify(value));
      assert.throws(() => invoke('record'));
      assert.throws(() => invoke('verify'));
    }
    writeFileSync(join(directory, 'authority-result.json'), authority);
    writeFileSync(join(directory, 'standards.lock'), Buffer.concat([standards, Buffer.from('\n')]));
    assert.throws(() => invoke('record')); assert.throws(() => invoke('verify'));
    writeFileSync(join(directory, 'standards.lock'), standards);
    const changed = JSON.parse(inventory); changed.artifacts[0].digest = `sha256:${'0'.repeat(64)}`;
    writeFileSync(join(directory, 'inventory.json'), JSON.stringify(changed));
    assert.throws(() => invoke('record')); assert.throws(() => invoke('verify'));
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

// SDK construction run 51110262800 recorded this semantic_id from the image's
// own `prismpm check`: LexLean 0.4.4 identities are `blake3:` kappa labels.
const hexId = digit => digit.repeat(64);
const kappaId = digit => `blake3:${digit.repeat(64)}`;
const legacyModelCheck = () => ({schema: 'prismpm/check-result/1', entity_count: 18,
  model_id: hexId('c'), semantic_id: hexId('d'), snapshot_id: hexId('e')});
const kappaModelCheck = () => ({...legacyModelCheck(),
  semantic_id: 'blake3:7cf7056eda701e533f267e3ffbd58301db77b12e40c89d0210e63deffe26b750', snapshot_id: kappaId('e')});
const refusedModelChecks = () => {
  const refused = [];
  for (const [name, base, other] of [['legacy', legacyModelCheck(), kappaId], ['kappa', kappaModelCheck(), hexId]]) {
    const change = (label, mutate) => { const value = structuredClone(base); mutate(value); refused.push([`${name}: ${label}`, value]); };
    change('other schema', value => { value.schema = 'prismpm/check-result/2'; });
    // PrismPM's own model identity never takes the compiler's form.
    change('kappa model_id', value => { value.model_id = kappaId('c'); });
    change('sha256-prefixed model_id', value => { value.model_id = `sha256:${hexId('c')}`; });
    change('uppercase model_id', value => { value.model_id = hexId('C'); });
    change('short model_id', value => { value.model_id = 'c'.repeat(63); });
    change('long model_id', value => { value.model_id = 'c'.repeat(65); });
    change('non-string model_id', value => { value.model_id = 7; });
    for (const field of ['semantic_id', 'snapshot_id']) {
      // One representation for the pair: neither member may use the other.
      change(`mixed ${field}`, value => { value[field] = other('a'); });
      change(`missing ${field}`, value => { delete value[field]; });
      change(`null ${field}`, value => { value[field] = null; });
      change(`array ${field}`, value => { value[field] = [base[field]]; });
      change(`uppercase ${field}`, value => { value[field] = base[field].replace(/[0-9a-f]{64}$/, hexId('A')); });
      change(`short ${field}`, value => { value[field] = base[field].slice(0, -1); });
      change(`long ${field}`, value => { value[field] = `${base[field]}0`; });
      change(`trailing newline ${field}`, value => { value[field] = `${base[field]}\n`; });
      change(`leading space ${field}`, value => { value[field] = ` ${base[field]}`; });
      for (const prefix of ['sha256:', 'blake2:', 'BLAKE3:', 'blake3:blake3:', 'blake3', ':']) {
        change(`${prefix} ${field}`, value => { value[field] = `${prefix}${hexId('a')}`; });
      }
    }
    // Both members changed together still cannot pick an unknown axis.
    change('sha256-prefixed pair', value => { value.semantic_id = `sha256:${hexId('d')}`; value.snapshot_id = `sha256:${hexId('e')}`; });
    change('uppercase axis pair', value => { value.semantic_id = `BLAKE3:${hexId('d')}`; value.snapshot_id = `BLAKE3:${hexId('e')}`; });
  }
  return refused;
};

test('model-check evidence takes one compiler identity form and refuses mixed or malformed identities', () => {
  validateModelCheck(legacyModelCheck());
  validateModelCheck(kappaModelCheck());
  const refused = refusedModelChecks();
  assert.equal(refused.length, 2 * (7 + 2 * 15 + 2));
  for (const [name, value] of refused) assert.throws(() => validateModelCheck(value), assert.AssertionError, name);
  for (const value of [undefined, null, [], 'prismpm/check-result/1']) assert.throws(() => validateModelCheck(value));
});

test('candidate recording accepts LexLean 0.4.4 kappa model-check identities and still refuses a mixed pair', () => {
  const directory = mkdtempSync(join(tmpdir(), 'prismpm-candidate-model-check-'));
  try {
    const {inventory, standards, authority} = standardsFixture();
    const subject = `sha256:${'b'.repeat(64)}`;
    writeFileSync(join(directory, 'inventory.json'), inventory);
    writeFileSync(join(directory, 'standards.lock'), standards);
    writeFileSync(join(directory, 'authority-result.json'), authority);
    writeFileSync(join(directory, 'cli.json'), JSON.stringify({schema: 'prismpm/completion-result/1'}));
    writeFileSync(join(directory, 'tamper.json'), tamperEvidence());
    const helper = fileURLToPath(new URL('./sdk-candidate.mjs', import.meta.url));
    const record = model => {
      rmSync(join(directory, 'candidate.json'), {force: true});
      // One canonical line, as `prismpm --json check` writes it.
      writeFileSync(join(directory, 'model-check.json'), `${JSON.stringify(model)}\n`);
      execFileSync(process.execPath, [helper, 'record', directory, 'amd64', revision, subject], {stdio: 'pipe'});
    };
    for (const model of [kappaModelCheck(), legacyModelCheck()]) {
      record(model);
      execFileSync(process.execPath, [helper, 'verify', directory, 'amd64', revision, subject], {stdio: 'pipe'});
    }
    for (const [name, model] of refusedModelChecks().filter(([name]) => /mixed|kappa model_id|sha256-prefixed pair/.test(name))) {
      assert.throws(() => record(model), /AssertionError/, name);
      assert.throws(() => readFileSync(join(directory, 'candidate.json')), {code: 'ENOENT'}, name);
    }
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('candidate recording takes the shadowed-tool refusal as one error result and nothing after it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'prismpm-candidate-tamper-'));
  try {
    const {inventory, standards, authority} = standardsFixture();
    const subject = `sha256:${'b'.repeat(64)}`;
    writeFileSync(join(directory, 'inventory.json'), inventory);
    writeFileSync(join(directory, 'standards.lock'), standards);
    writeFileSync(join(directory, 'authority-result.json'), authority);
    writeFileSync(join(directory, 'cli.json'), JSON.stringify({schema: 'prismpm/completion-result/1'}));
    writeFileSync(join(directory, 'model-check.json'), `${JSON.stringify(kappaModelCheck())}\n`);
    const helper = fileURLToPath(new URL('./sdk-candidate.mjs', import.meta.url));
    const record = tamper => {
      rmSync(join(directory, 'candidate.json'), {force: true});
      rmSync(join(directory, 'tamper.json'), {force: true});
      if (tamper !== undefined) writeFileSync(join(directory, 'tamper.json'), tamper);
      execFileSync(process.execPath, [helper, 'record', directory, 'amd64', revision, subject], {stdio: 'pipe'});
    };
    record(tamperEvidence());
    // What run 51154929652 found in the artifact: the owned-session retirement
    // record of the smoke container, appended from the host's stderr.
    const retirement = `${JSON.stringify({schema: 'prismpm/ci-owned-retirement/1', kind: 'container', id: 'f'.repeat(64),
      name: 'prismpm-sdk-1-2-3-smoke-7', exit_code: 4, oom_killed: false, exec_ids: null, absent: true})}\n`;
    for (const [name, tamper] of [
      ['retirement record appended', tamperEvidence() + retirement],
      ['retirement record first', retirement + tamperEvidence()],
      ['retirement record alone', retirement],
      ['another diagnostic', `${JSON.stringify({schema: 'prismpm/error-result/1', diagnostic: {code: 'PP0001'}})}\n`],
      ['a successful completion', `${JSON.stringify({schema: 'prismpm/completion-result/1'})}\n`],
      ['empty', ''],
      ['missing', undefined],
    ]) {
      assert.throws(() => record(tamper), name);
      assert.throws(() => readFileSync(join(directory, 'candidate.json')), {code: 'ENOENT'}, name);
    }
    assert.throws(() => validateTamper(undefined));
    assert.throws(() => validateTamper({schema: 'prismpm/error-result/1'}));
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('the smoke writes evidence from the SDK container alone, never from the host error stream', () => {
  const script = readFileSync(new URL('./sdk-candidate.sh', import.meta.url), 'utf8');
  const captures = [...script.matchAll(/> "\$evidence\/([a-z.-]+)"([^\n;]*)/g)];
  assert.deepEqual(captures.map(match => match[1]).sort(),
    ['authority-result.json', 'cli.json', 'inventory.json', 'model-check.json', 'standards.lock', 'tamper.json']);
  for (const [, name, rest] of captures) assert.doesNotMatch(rest, /2>/, name);
});

test('real ORAS inspection accepts exact OCI bytes and rejects blob tampering', () => {
  const directory = mkdtempSync(join(tmpdir(), 'prismpm-candidate-test-'));
  try {
    const layout = join(directory, 'layout');
    mkdirSync(join(layout, 'blobs', 'sha256'), {recursive: true});
    const put = value => {
      const bytes = Buffer.from(JSON.stringify(value));
      const hash = digest(bytes);
      writeFileSync(join(layout, 'blobs', 'sha256', hash.slice(7)), bytes);
      return {digest: hash, size: bytes.length};
    };
    const cfg = put(config());
    const manifest = put({schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config: {...cfg, mediaType: 'application/vnd.oci.image.config.v1+json'}, layers: []});
    writeFileSync(join(layout, 'oci-layout'), JSON.stringify({imageLayoutVersion: '1.0.0'}));
    writeFileSync(join(layout, 'index.json'), JSON.stringify({schemaVersion: 2, manifests: [
      {...manifest, mediaType: 'application/vnd.oci.image.manifest.v1+json'}]}));
    const archive = join(directory, 'fixture.tar');
    const pack = () => execFileSync('tar', ['-cf', archive, '-C', layout, 'index.json', 'oci-layout', 'blobs']);
    const inspect = architecture => execFileSync(process.execPath, [
      new URL('./sdk-candidate.mjs', import.meta.url).pathname, 'inspect', archive,
      architecture, revision, join(directory, 'evidence')], {stdio: 'pipe'});
    pack(); inspect('amd64');
    assert.equal(readFileSync(join(directory, 'evidence', 'digest.txt'), 'utf8').trim(), manifest.digest);
    const arm = config(); arm.architecture = 'arm64';
    const armConfig = put(arm);
    const armManifest = put({schemaVersion: 2, mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config: {...armConfig, mediaType: 'application/vnd.oci.image.config.v1+json'}, layers: []});
    const originalIndex = readFileSync(join(layout, 'index.json'));
    writeFileSync(join(layout, 'index.json'), JSON.stringify({schemaVersion: 2, manifests: [manifest, armManifest]
      .map(value => ({...value, mediaType: 'application/vnd.oci.image.manifest.v1+json'}))}));
    const indexPath = join(directory, 'multiarch.json');
    execFileSync('oras', ['manifest', 'index', 'create', '--oci-layout', layout,
      manifest.digest, armManifest.digest, '--output', indexPath], {stdio: 'pipe'});
    execFileSync(process.execPath, [new URL('./sdk-candidate.mjs', import.meta.url).pathname,
      'index', indexPath, manifest.digest, armManifest.digest], {stdio: 'pipe'});
    assert.throws(() => execFileSync(process.execPath, [new URL('./sdk-candidate.mjs', import.meta.url).pathname,
      'index', indexPath, armManifest.digest, manifest.digest], {stdio: 'pipe'}));
    const copy = join(directory, 'copy');
    execFileSync('oras', ['cp', '--from-oci-layout', '--to-oci-layout',
      `${archive}@${manifest.digest}`, `${copy}:candidate`], {stdio: 'pipe'});
    assert.deepEqual(readFileSync(join(copy, 'blobs', 'sha256', manifest.digest.slice(7))),
      readFileSync(join(layout, 'blobs', 'sha256', manifest.digest.slice(7))));
    assert.throws(() => inspect('arm64'));
    writeFileSync(join(layout, 'index.json'), originalIndex);
    writeFileSync(join(layout, 'blobs', 'sha256', cfg.digest.slice(7)), '{}');
    pack(); assert.throws(() => inspect('amd64'));
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

// Build-only SDK variant (`sdk-build` in sdk/Dockerfile): its inventory is the
// measured runtime inventory minus exactly BUILD_VARIANT_OMITTED.
const variantRow = id => ({id, kind: 'oracle', version: '1', digest: `sha256:${'0'.repeat(64)}`});
const variantKept = ['conformance-corpus', 'lean', 'lean4-prod', 'lexlean', 'prismpm'].map(variantRow);
const variantMeasured = [...variantKept, ...BUILD_VARIANT_OMITTED.map(variantRow)];

test('build variant keeps every row except the omitted release-acceptance runners', () => {
  const result = omitBuildVariantArtifacts(variantMeasured, new Set(['lean', 'lexlean', 'prismpm']));
  assert.deepEqual(result.map(row => row.id), variantKept.map(row => row.id));
});

test('build variant refuses to omit a row that was never measured', () => {
  const missing = variantMeasured.filter(row => row.id !== 'oci-runtime-validate');
  assert.throws(() => omitBuildVariantArtifacts(missing, new Set()), /unmeasured artifact: oci-runtime-validate/);
});

test('build variant refuses a duplicated measured row', () => {
  assert.throws(() => omitBuildVariantArtifacts([...variantMeasured, variantRow('openid-conformance')], new Set()),
    /unmeasured artifact: openid-conformance/);
});

test('build variant refuses when an omitted runner is still on PATH', () => {
  assert.throws(() => omitBuildVariantArtifacts(variantMeasured, new Set(['prismpm', 'prismpm-conformance'])),
    /omitted command on PATH: prismpm-conformance/);
});

test('build variant never omits what application builds need', () => {
  for (const id of ['lean', 'lean4-prod', 'lean4-prod-exporter', 'lean4-prod-exporter-seed', 'lexlean', 'prismpm',
    'conformance-corpus', 'playwright-headless-shell', 'spdx-validator']) {
    assert(!BUILD_VARIANT_OMITTED.includes(id), id);
  }
});

describe('LexLean SDK inventory', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const source = read('model/dependencies.toml');
  const version = read('vendor/lexlean/Cargo.toml').match(/^version = "([^"]+)"$/m)[1];
  const row = {id: 'lexlean', kind: 'binary', version};

  test('SDK inventory follows the vendored LexLean authority', () => {
    assert.equal(lexleanVersion(source), version);
    const generator = read('sdk/generate-inventory.mjs');
    assert.ok(generator.includes("['lexlean', 'binary', lexleanVersion(register), '/usr/local/bin/lexlean']"));
    assert.ok(generator.includes('validateLexleanInventory(artifacts, register)'));
    validateLexleanInventory([row], source);
  });

  test('stale, missing, duplicate, malformed and non-vendored LexLean identities fail', () => {
    for (const rows of [[], [row, row], [{...row, kind: 'schema'}], [{...row, version: '0.4.0'}]]) {
      assert.throws(() => validateLexleanInventory(rows, source));
    }
    const start = source.indexOf('id = "lexlean"');
    const mutate = (from, to) => source.slice(0, start) + source.slice(start).replace(from, to);
    for (const invalid of [mutate('lexlean', 'absent'), mutate(version, 'latest'), mutate('vendored', 'remote'),
      mutate(/revision = ".*"/, 'revision = "short"'), source + '\n[[dependency]]\nid = "lexlean"']) {
      assert.throws(() => lexleanVersion(invalid));
    }
    const future = mutate(version, '9.8.7');
    assert.equal(lexleanVersion(future), '9.8.7');
    assert.throws(() => validateLexleanInventory([row], future));
  });
});
