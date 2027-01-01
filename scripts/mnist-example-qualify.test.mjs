import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { ACCEPTANCE, PROJECT, RENDERED_PATHS, POLICY_IDENTITY_PATHS, REFUSED_IMAGES, SIGNATURE_VERIFIER, TEMPLATE_REVISION,
  acceptanceArguments, agree, agreement, indexArguments, indexPlatforms, lockBindings, receipt, renderArguments,
  renderedChanges, run, statusPaths, summary, updateArguments, validateInputs } from './mnist-example-qualify.mjs';

const { load } = createRequire('/opt/prismpm/oracles/package.json')('js-yaml');
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sha256 = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const digest = letter => `sha256:${letter.repeat(64)}`;
const image = `ghcr.io/uor-foundation/prismpm-sdk@${digest('a')}`;
const revision = 'b'.repeat(40);
const inputs = validateInputs({ sdkImage: image, sdkRevision: revision, mode: 'check' });

test('only an immutable PrismPM SDK index, an exact source commit and a known mode are accepted', () => {
  assert.deepEqual(inputs, { sdkImage: image, digest: digest('a'), sdkRevision: revision, mode: 'check',
    templateRevision: TEMPLATE_REVISION, actionReference: `UOR-Foundation/PrismPM/action@${revision}` });
  assert.equal(validateInputs({ sdkImage: image, sdkRevision: revision, mode: 'render' }).mode, 'render');
  for (const sdkImage of [undefined, '', 'ghcr.io/uor-foundation/prismpm-sdk:0.5.0', 'ghcr.io/uor-foundation/prismpm-sdk:latest',
    `ghcr.io/uor-foundation/prismpm-sdk:0.5.0@${digest('a')}`, 'ghcr.io/uor-foundation/prismpm-sdk',
    `ghcr.io/uor-foundation/prismpm-sdk@sha256:${'a'.repeat(63)}`, `ghcr.io/uor-foundation/prismpm-sdk@sha256:${'a'.repeat(65)}`,
    `ghcr.io/uor-foundation/prismpm-sdk@sha256:${'A'.repeat(64)}`, `ghcr.io/uor-foundation/prismpm-sdk@sha512:${'a'.repeat(64)}`,
    `ghcr.io/UOR-Foundation/prismpm-sdk@${digest('a')}`, `ghcr.io/uor-foundation/prismpm-runtime@${digest('a')}`,
    `ghcr.io/uor-foundation/prismpm-sdk-build@${digest('a')}`, `ghcr.io/someone-else/prismpm-sdk@${digest('a')}`,
    `docker.io/uor-foundation/prismpm-sdk@${digest('a')}`, `ghcrXio/uor-foundation/prismpm-sdk@${digest('a')}`,
    `${image}\n`, ` ${image}`, `${image} --privileged`, `example.invalid/ghcr.io/uor-foundation/prismpm-sdk@${digest('a')}`]) {
    assert.throws(() => validateInputs({ sdkImage, sdkRevision: revision, mode: 'check' }), /sdk_image/, String(sdkImage));
  }
  for (const sdkRevision of [undefined, '', 'main', 'b'.repeat(39), 'b'.repeat(41), 'B'.repeat(40), `${revision}\n`, 'v0.5.0']) {
    assert.throws(() => validateInputs({ sdkImage: image, sdkRevision, mode: 'check' }), /sdk_revision/, String(sdkRevision));
  }
  for (const mode of [undefined, '', 'Render', 'check ', 'publish']) {
    assert.throws(() => validateInputs({ sdkImage: image, sdkRevision: revision, mode }), /mode must be render or check/);
  }
});

test('the PrismPM 0.4.0 SDK is refused in both modes even though its reference is immutable', () => {
  const released = 'sha256:d6c263a733a6bc36e0458c3f5b9a1f5ea9c14dfbe8c257d3f650a960b5fe633c';
  assert.deepEqual(Object.keys(REFUSED_IMAGES), [released]);
  // The same digest the Prism Code journey names as the 0.4.0 release.
  assert.ok(read('sdk/npm/prism-code/src/journey/sdk.mjs').includes(`ghcr.io/uor-foundation/prismpm-sdk@${released}`));
  for (const mode of ['render', 'check']) {
    assert.throws(() => validateInputs({ sdkImage: `ghcr.io/uor-foundation/prismpm-sdk@${released}`, sdkRevision: revision, mode }),
      /sdk_image is refused: the PrismPM 0\.4\.0 SDK/);
  }
});

test('the index must be the pinned bytes and name exactly the two native platforms', () => {
  const manifest = (architecture, letter) => ({ mediaType: 'application/vnd.oci.image.manifest.v1+json', size: 1,
    digest: digest(letter), platform: { os: 'linux', architecture } });
  const bytes = rows => Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json', manifests: rows }));
  const pinned = body => `ghcr.io/uor-foundation/prismpm-sdk@${sha256(body)}`;
  const good = bytes([manifest('amd64', 'c'), manifest('arm64', 'd')]);
  assert.deepEqual(indexPlatforms(good, pinned(good)),
    [{ architecture: 'amd64', digest: digest('c') }, { architecture: 'arm64', digest: digest('d') }]);
  assert.throws(() => indexPlatforms(good, image), /disagree with the pinned digest/);
  for (const rows of [[manifest('amd64', 'c')], [manifest('arm64', 'd')], [manifest('amd64', 'c'), manifest('amd64', 'd'), manifest('arm64', 'e')],
    [manifest('amd64', 'c'), { ...manifest('arm64', 'd'), platform: { os: 'windows', architecture: 'arm64' } }]]) {
    const body = bytes(rows);
    assert.throws(() => indexPlatforms(body, pinned(body)), /exactly one linux\//);
  }
  const single = Buffer.from(JSON.stringify({ schemaVersion: 2, config: {}, layers: [] }));
  assert.throws(() => indexPlatforms(single, pinned(single)), /not an image index/);
});

function bindings(overrides = {}) {
  const standards = Buffer.from('standards\n');
  const pin = `        uses: ${inputs.actionReference} # prismpm-action-input`;
  return { 'standards.lock': standards,
    'prismpm.lock': JSON.stringify({ schema: 'prismpm/sdk-lock/2', sdk_image: image, standards_lock: sha256(standards) }),
    'template.lock': JSON.stringify({ schema: 'uor/template-lock/1', sdk_image: image,
      template_repository: 'https://github.com/UOR-Foundation/template', template_revision: TEMPLATE_REVISION }),
    '.devcontainer/devcontainer.json': JSON.stringify({ image }),
    '.github/workflows/prismpm.yml': `jobs:\n  a:\n    steps:\n${pin}\n${pin}\n`, ...overrides };
}

test('committed bindings must select exactly the dispatched image, template revision and action', () => {
  assert.deepEqual(lockBindings(bindings(), inputs), { sdk_image: image, template_revision: TEMPLATE_REVISION,
    action_reference: inputs.actionReference, action_inputs: 2 });
  for (const path of RENDERED_PATHS) {
    assert.throws(() => lockBindings(bindings({ [path]: undefined }), inputs), /is absent/, path);
  }
  const other = image.replace(/a{64}/, 'e'.repeat(64));
  const edit = (path, change) => bindings({ [path]: JSON.stringify({ ...JSON.parse(bindings()[path]), ...change }) });
  assert.throws(() => lockBindings(edit('prismpm.lock', { sdk_image: other }), inputs), /prismpm\.lock selects a different SDK image/);
  assert.throws(() => lockBindings(edit('prismpm.lock', { schema: 'prismpm/sdk-lock/1' }), inputs), /two-platform/);
  assert.throws(() => lockBindings(bindings({ 'standards.lock': Buffer.from('other\n') }), inputs), /different standards\.lock bytes/);
  assert.throws(() => lockBindings(edit('template.lock', { sdk_image: other }), inputs), /template\.lock selects a different SDK image/);
  assert.throws(() => lockBindings(edit('template.lock', { template_revision: revision }), inputs), /different template revision/);
  assert.throws(() => lockBindings(edit('template.lock', { template_repository: 'https://github.com/UOR-Foundation/prismpm' }), inputs));
  assert.throws(() => lockBindings(edit('.devcontainer/devcontainer.json', { image: other }), inputs), /devcontainer selects a different/);
  const pipeline = bindings()['.github/workflows/prismpm.yml'];
  assert.throws(() => lockBindings(bindings({ '.github/workflows/prismpm.yml': pipeline.replace(revision, 'c'.repeat(40)) }), inputs),
    /pins a different PrismPM action/);
  assert.throws(() => lockBindings(bindings({ '.github/workflows/prismpm.yml': 'jobs: {}\n' }), inputs), /no shared PrismPM action input/);
});

test('the example as committed carries every policy and marker the render route depends on', () => {
  for (const path of POLICY_IDENTITY_PATHS) assert.ok(read(`${PROJECT}/${path}`).length > 0, path);
  const contract = JSON.parse(read(`${PROJECT}/template-contract.json`));
  // Every universal policy path is either rendered here or required to equal the template's bytes.
  for (const path of contract.universal_policy_paths) {
    assert.ok(RENDERED_PATHS.includes(path) || POLICY_IDENTITY_PATHS.includes(path), path);
  }
  assert.ok(read(`${PROJECT}/.github/workflows/prismpm.yml`).includes('# prismpm-action-input'));
  // The downstream route this job follows is the one the example's own update workflow defines.
  const update = read(`${PROJECT}/.github/workflows/template-update.yml`);
  assert.ok(update.includes('/template-policy/bootstrap/render.mjs "$SDK_IMAGE" "$ACTION_REFERENCE" "$TEMPLATE_REVISION" /sdk-platforms'));
  assert.ok(update.includes('/opt/prismpm/platform-lock.mjs index "$SDK_IMAGE"'));
});

test('git status records are read exactly, and rendering may change only its declared outputs', () => {
  assert.deepEqual(statusPaths(Buffer.from('')), []);
  assert.deepEqual(statusPaths(Buffer.from(`?? ${PROJECT}/template.lock\0 M ${PROJECT}/.github/workflows/prismpm.yml\0`)),
    [`${PROJECT}/.github/workflows/prismpm.yml`, `${PROJECT}/template.lock`]);
  assert.deepEqual(statusPaths(Buffer.from('R  new name\0old name\0?? x\0')), ['new name', 'old name', 'x']);
  assert.throws(() => statusPaths(Buffer.from('garbage\0')), /unrecognized git status record/);
  const all = RENDERED_PATHS.map(path => `${PROJECT}/${path}`);
  assert.deepEqual(renderedChanges(all), all);
  assert.throws(() => renderedChanges([...all, `${PROJECT}/Cargo.lock`]), /outside its declared outputs/);
  assert.throws(() => renderedChanges([...all, `${PROJECT}/.github/workflows/bootstrap.yml`]), /outside its declared outputs/);
  assert.throws(() => renderedChanges([...all, 'prismpm.lock']), /outside its declared outputs/);
  assert.throws(() => renderedChanges(all.filter(path => !path.endsWith('template.lock'))), /did not produce template\.lock/);
  assert.throws(() => renderedChanges(all.filter(path => !path.endsWith('prismpm.lock'))), /did not produce prismpm\.lock/);
});

test('acceptance runs the three commands unchanged, in the digest-selected image, with only the example mounted', () => {
  assert.deepEqual(ACCEPTANCE.map(command => command.argv), [['prismpm', 'template', 'check'], ['prismpm', 'lock', 'check'], ['just', 'vv']]);
  // The same contract the rendered devcontainer runs on creation.
  assert.ok(read(`${PROJECT}/bootstrap/render.mjs`).includes(
    `postCreateCommand: "${ACCEPTANCE.map(command => command.argv.join(' ')).join(' && ')}"`));
  const project = `/home/runner/work/prismpm/prismpm/${PROJECT}`;
  for (const command of ACCEPTANCE) {
    const args = acceptanceArguments({ image, project, scratch: '/home/runner/work/_temp/tmp', uid: 1001, gid: 118,
      name: 'n', argv: command.argv });
    // The image is the immutable reference itself, and the command follows it verbatim.
    assert.deepEqual(args.slice(args.indexOf(image)), [image, ...command.argv]);
    assert.equal(args.filter(argument => argument === image).length, 1);
    const volumes = args.flatMap((argument, at) => argument === '--volume' ? [args[at + 1]] : []);
    assert.deepEqual(volumes, ['/home/runner/work/_temp/tmp:/tmp', `${project}:${project}`]);
    assert.deepEqual(args.slice(args.indexOf('--user'), args.indexOf('--user') + 2), ['--user', '1001:118']);
    assert.deepEqual(args.slice(args.indexOf('--cap-drop'), args.indexOf('--cap-drop') + 4),
      ['--cap-drop', 'ALL', '--security-opt', 'no-new-privileges']);
    assert.deepEqual(args.slice(args.indexOf('--workdir'), args.indexOf('--workdir') + 2), ['--workdir', project]);
    // The image's own entrypoint and PATH stay in force; nothing privileged or host-owned is lent.
    for (const forbidden of ['--entrypoint', '--privileged', '--pid', '--cap-add', '--device', '--group-add', '--network']) {
      assert.ok(!args.includes(forbidden), forbidden);
    }
    assert.ok(!args.some(argument => /docker\.sock|\.docker|PATH=|DOCKER_|GITHUB_TOKEN/.test(argument)));
  }
  assert.throws(() => acceptanceArguments({ image: 'ghcr.io/uor-foundation/prismpm-sdk:latest', project, scratch: '/t', uid: 1, gid: 1,
    name: 'n', argv: ['just', 'vv'] }));
});

test('rendering follows the template update route: the snapshot renderer, read-only inputs, no network', () => {
  const args = renderArguments({ image, project: '/w/examples/mnist', snapshot: '/t/template-policy', platforms: '/t/sdk-platforms',
    uid: 1001, gid: 118, actionReference: inputs.actionReference, templateRevision: TEMPLATE_REVISION });
  assert.deepEqual(args.slice(args.indexOf(image)), [image, '/template-policy/bootstrap/render.mjs', image,
    `UOR-Foundation/PrismPM/action@${revision}`, TEMPLATE_REVISION, '/sdk-platforms']);
  const volumes = args.flatMap((argument, at) => argument === '--volume' ? [args[at + 1]] : []);
  assert.deepEqual(volumes, ['/w/examples/mnist:/workspace', '/t/template-policy:/template-policy:ro', '/t/sdk-platforms:/sdk-platforms:ro']);
  for (const list of [args, indexArguments({ image, uid: 1001, gid: 118 })]) {
    assert.deepEqual(list.slice(list.indexOf('--network'), list.indexOf('--network') + 2), ['--network', 'none']);
    assert.deepEqual(list.slice(list.indexOf('--entrypoint'), list.indexOf('--entrypoint') + 2), ['--entrypoint', 'node']);
    assert.ok(list.includes('--cap-drop') && list.includes('no-new-privileges') && list.includes('1001:118'));
  }
  // The template revision is the reviewed template commit, never a PrismPM commit of this repository.
  assert.match(TEMPLATE_REVISION, /^[0-9a-f]{40}$/);
  assert.ok(read(`${PROJECT}/TEMPLATE-CONTRACT.md`).replace(/\s+/g, ' ')
    .includes("never labels the downstream repository's own `HEAD` as a template revision"));
});

const ran = (id, exit_code, extra = {}) => ({ id, exit_code, deadline_exceeded: false, stdout: { file: `${id}.stdout`, sha256: digest('1'), bytes: 1 },
  stderr: { file: `${id}.stderr`, sha256: digest('2'), bytes: 0 }, started_at: 't0', finished_at: 't1', ...extra });
const facts = (overrides = {}) => ({ mode: 'check', repository: 'UOR-Foundation/prismpm', revision: 'c'.repeat(40), ref: 'refs/heads/main',
  run_id: '1', run_attempt: '1', architecture: 'amd64', sdk_image: image, sdk_revision: revision, signature_verified: true,
  action_reference: inputs.actionReference, bindings: {}, tree_clean: true, stages: ['inputs'],
  commands: ACCEPTANCE.map(command => ran(command.id, 0)), ...overrides });

test('a receipt passes only when the signature, all three commands and the final tree all did', () => {
  const passed = receipt(facts());
  assert.equal(passed.result, 'passed');
  assert.deepEqual(passed.commands.map(command => [command.id, command.status, command.exit_code]),
    [['template-check', 'passed', 0], ['lock-check', 'passed', 0], ['vv', 'passed', 0]]);
  assert.equal(passed.revision, 'c'.repeat(40));
  assert.equal(passed.sdk.image, image);
  assert.equal(passed.architecture, 'amd64');
  for (const overrides of [{ signature_verified: false }, { signature_verified: undefined }, { tree_clean: false }, { tree_clean: undefined },
    { failure: 'stopped' }, { commands: [] }, { commands: [ran('template-check', 0), ran('lock-check', 0)] },
    { commands: [ran('template-check', 0), ran('lock-check', 0), ran('vv', 2)] },
    { commands: [ran('template-check', 0), ran('lock-check', 0), ran('vv', 0, { deadline_exceeded: true })] },
    { mode: 'render' }, { mode: 'render', rendered: [] }]) {
    assert.equal(receipt(facts(overrides)).result, 'failed', JSON.stringify(Object.keys(overrides)));
  }
  assert.equal(receipt(facts({ mode: 'render', tree_clean: undefined, rendered: [{ path: 'prismpm.lock', sha256: digest('3'), bytes: 2 }] })).result, 'passed');
});

test('the summary reports a command that did not run as not run, and never as passed', () => {
  const stopped = receipt(facts({ commands: [ran('template-check', 1)], tree_clean: undefined, failure: 'prismpm template check exited 1' }));
  assert.deepEqual(stopped.commands.map(command => [command.status, command.exit_code]), [['failed', 1], ['not run', null], ['not run', null]]);
  const text = summary(stopped);
  assert.match(text, /### MNIST example check: failed \(linux\/amd64\)/);
  assert.match(text, /\| `prismpm template check` \| failed \| 1 \|/);
  assert.match(text, /\| `prismpm lock check` \| not run \|  \|/);
  assert.match(text, /\| `just vv` \| not run \|  \|/);
  assert.match(text, /Working tree after the commands: not examined/);
  assert.match(text, /Stopped: prismpm template check exited 1/);
  assert.ok(!/passed/.test(text.replace(/does not accept a release/, '')));
  const unverified = summary(receipt(facts({ signature_verified: undefined, commands: [], tree_clean: undefined, failure: 'cosign verify exited 1' })));
  assert.match(unverified, /Signature \(release\.yml on main, source `b{40}`\): not verified/);
  assert.equal((unverified.match(/not run/g) ?? []).length, 3);
  const good = summary(receipt(facts()));
  assert.match(good, /### MNIST example check: passed/);
  assert.match(good, /It is not an SDK acceptance receipt and does not accept a release\./);
  const deadline = summary(receipt(facts({ commands: [ran('template-check', 0), ran('lock-check', 0), ran('vv', 137, { deadline_exceeded: true })] })));
  assert.match(deadline, /\| `just vv` \| failed \(stopped after 120 minutes\) \| 137 \|/);
});

test('two native renders agree only when both passed with the same identities and the same bytes', () => {
  const rendered = RENDERED_PATHS.map((path, at) => ({ path, sha256: digest(String(at)), bytes: at + 1 }));
  const leg = (architecture, overrides = {}) => receipt(facts({ mode: 'render', architecture, tree_clean: undefined, rendered, ...overrides }));
  const agreed = agreement(leg('amd64'), leg('arm64'));
  assert.deepEqual(agreed.rendered, rendered);
  assert.equal(agreed.sdk.image, image);
  assert.throws(() => agreement(leg('amd64'), leg('amd64')));
  assert.throws(() => agreement(leg('amd64'), leg('arm64', { commands: [ran('template-check', 1)] })), /linux\/arm64 render did not pass/);
  assert.throws(() => agreement(leg('amd64'), leg('arm64', { rendered: rendered.map(file => file.path === 'prismpm.lock' ? { ...file, sha256: digest('f') } : file) })),
    /rendered different bytes/);
  assert.throws(() => agreement(leg('amd64'), leg('arm64', { revision: 'd'.repeat(40) })), /disagree on revision/);
  assert.throws(() => agreement(leg('amd64'), leg('arm64', { sdk_image: image.replace(/a{64}/, 'e'.repeat(64)) })), /different SDK identities/);
  assert.throws(() => agreement(leg('amd64', { rendered: rendered.slice(1) }), leg('arm64', { rendered: rendered.slice(1) })), /complete rendered set/);
  assert.throws(() => agreement(receipt(facts()), receipt(facts({ architecture: 'arm64' }))), /only render receipts/);
});

// One qualification with git, cosign and docker replaced: the real orchestration, receipts and
// evidence files, against a disposable copy of the example's policy files.
function harness(t, { mode, sdkRevision = revision, expectedEvent = 'workflow_dispatch', architecture = 'amd64', committed = mode === 'check', fail = {} }) {
  const base = mkdtempSync(join(tmpdir(), 'mnist-example-qualify-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'repository');
  const project = join(root, PROJECT);
  const put = (path, bytes) => { mkdirSync(dirname(join(project, path)), { recursive: true }); writeFileSync(join(project, path), bytes); };
  for (const path of [...POLICY_IDENTITY_PATHS, '.github/workflows/prismpm.yml', '.devcontainer/devcontainer.json']) put(path, read(`${PROJECT}/${path}`));
  mkdirSync(join(base, 'temp'));
  const index = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json', manifests: [
    { digest: digest('c'), platform: { os: 'linux', architecture: 'amd64' } }, { digest: digest('d'), platform: { os: 'linux', architecture: 'arm64' } }] }));
  const sdkImage = fail.image ?? `ghcr.io/uor-foundation/prismpm-sdk@${sha256(index)}`;
  const actionReference = `UOR-Foundation/PrismPM/action@${revision}`;
  const standards = Buffer.from('standards\n');
  const renderedFiles = () => ({ 'standards.lock': standards,
    'prismpm.lock': JSON.stringify({ schema: 'prismpm/sdk-lock/2', sdk_image: sdkImage, standards_lock: sha256(standards) }),
    'template.lock': JSON.stringify({ schema: 'uor/template-lock/1', sdk_image: sdkImage,
      template_repository: 'https://github.com/UOR-Foundation/template', template_revision: TEMPLATE_REVISION }),
    '.devcontainer/devcontainer.json': `${JSON.stringify({ image: sdkImage }, null, 2)}\n`,
    '.github/workflows/prismpm.yml': read(`${PROJECT}/.github/workflows/prismpm.yml`)
      .replace(/UOR-Foundation\/PrismPM\/action@[0-9a-f]{40}/g, () => actionReference) });
  let dirty = [];
  if (committed) for (const [path, bytes] of Object.entries(renderedFiles())) put(path, bytes);
  const calls = [];
  const capture = (tool, args, options = {}) => {
    const call = [tool === process.execPath ? 'node' : tool, ...args].join(' ');
    calls.push(call);
    if (tool === 'git' && args[1] === root) {
      if (args[2] === 'rev-parse') return Buffer.from(`${fail.head ?? 'c'.repeat(40)}\n`);
      if (args[2] === 'status') return Buffer.from(dirty.map(path => `?? ${path}\0`).join(''));
    } else if (tool === 'git') {
      assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');
      if (args[2] === 'checkout') {
        for (const path of POLICY_IDENTITY_PATHS) {
          mkdirSync(dirname(join(args[1], path)), { recursive: true });
          writeFileSync(join(args[1], path), path === fail.policy ? 'drifted\n' : read(`${PROJECT}/${path}`));
        }
      }
      return Buffer.from(args[2] === 'rev-parse' ? `${TEMPLATE_REVISION}\n` : '');
    } else if (tool === process.execPath) {
      assert.equal(options.env.GITHUB_EVENT_NAME, expectedEvent);
      if (fail.signature) throw new Error('cosign verify exited 1');
      return Buffer.from('[{"critical":{}}]\n');
    } else if (tool === 'docker') {
      if (args[0] === 'buildx') return index;
      if (args[0] === 'pull' || args[0] === 'rm') return Buffer.from('');
      if (args[0] === 'image') return Buffer.from('{}\n');
      if (args[0] === 'create') return Buffer.from('container\n');
      if (args[0] === 'cp') { writeFileSync(args[2], 'copied\n'); return Buffer.from(''); }
      if (args.includes('/opt/prismpm/platform-lock.mjs')) {
        assert.ok(options.input.equals(index));
        return Buffer.from(`amd64 ghcr.io/uor-foundation/prismpm-sdk@${digest('c')}\narm64 ghcr.io/uor-foundation/prismpm-sdk@${digest('d')}\n`);
      }
      if (args.includes('update')) {
        assert.deepEqual(args, updateArguments({ image: sdkImage, project, uid: 1001, gid: 118, templateRevision: TEMPLATE_REVISION }));
        return Buffer.from(`${JSON.stringify({ changed: fail.stale === true, schema: 'uor/template-update-result/1' })}\n`);
      }
      if (args.includes('/template-policy/bootstrap/render.mjs')) {
        for (const [path, bytes] of Object.entries(renderedFiles())) put(path, bytes);
        dirty = RENDERED_PATHS.map(path => `${PROJECT}/${path}`);
        if (fail.foreign) { put('Cargo.lock', 'changed\n'); dirty.push(`${PROJECT}/Cargo.lock`); }
        return null;
      }
    }
    throw new Error(`unexpected call: ${call}`);
  };
  const execute = async ({ args, label, stdoutPath, stderrPath }) => {
    calls.push(`accept ${label}`);
    assert.deepEqual(args.slice(args.indexOf(sdkImage) + 1), label.split(' '));
    writeFileSync(stdoutPath, `${label}: output\n`, { flag: 'wx' });
    writeFileSync(stderrPath, '', { flag: 'wx' });
    if (fail.touches === label) { put('CONFORMANCE.md', 'rewritten\n'); dirty = [...dirty, `${PROJECT}/CONFORMANCE.md`]; }
    return { exit_code: fail.exit?.[label] ?? 0, deadline_exceeded: fail.deadline === label };
  };
  const evidence = join(base, 'evidence');
  const environment = { EVIDENCE_DIRECTORY: evidence, RUNNER_TEMP: join(base, 'temp'), SDK_IMAGE: sdkImage, SDK_REVISION: sdkRevision,
    QUALIFICATION_MODE: mode, QUALIFICATION_ARCHITECTURE: fail.named ?? architecture, GITHUB_SHA: 'c'.repeat(40),
    GITHUB_REF: 'refs/heads/main', GITHUB_REPOSITORY: 'UOR-Foundation/prismpm', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_STEP_SUMMARY: join(base, 'summary.md') };
  const tools = { root, capture, execute, uid: 1001, gid: 118, architecture, node: process.execPath, now: () => 'time', log: () => {} };
  return { calls, evidence, project, sdkImage, base,
    go: async () => ({ code: await run(environment, tools), record: JSON.parse(readFileSync(join(evidence, 'receipt.json'), 'utf8')) }) };
}
const accepted = ['accept prismpm template check', 'accept prismpm lock check', 'accept just vv'];
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('check verifies the signature before touching the image, runs the three commands in order and keeps every transcript', async t => {
  const h = harness(t, { mode: 'check' });
  const { code, record } = await h.go();
  assert.equal(code, 0);
  assert.equal(record.result, 'passed');
  assert.deepEqual(record.stages, ['inputs', 'source', 'signature', 'index', 'acceptance', 'tree']);
  const verified = h.calls.findIndex(call => call.includes(`${basename(SIGNATURE_VERIFIER)} image-verify`));
  assert.ok(h.calls[verified].includes(`image-verify ${h.sdkImage} ${revision} refs/heads/main `));
  assert.ok(h.calls[verified].endsWith('sigstore-trusted-root-cosign-3.1.3.json'));
  assert.ok(verified >= 0 && h.calls.findIndex(call => call.startsWith('docker ')) > verified);
  assert.deepEqual(h.calls.filter(call => call.startsWith('accept ')), accepted);
  // check never fetches the template and never renders.
  assert.ok(!h.calls.some(call => /fetch|render\.mjs|platform-lock\.mjs|docker create/.test(call)));
  assert.deepEqual(readdirSync(h.evidence).sort(), ['image-verify.json', 'index.json', 'lock-check.stderr', 'lock-check.stdout',
    'receipt.json', 'summary.md', 'template-check.stderr', 'template-check.stdout', 'vv.stderr', 'vv.stdout']);
  assert.equal(record.tree_clean, true);
  assert.equal(record.rendered, null);
  assert.equal(record.revision, 'c'.repeat(40));
  assert.equal(record.architecture, 'amd64');
  assert.deepEqual(record.commands.map(command => command.exit_code), [0, 0, 0]);
  assert.equal(record.commands[2].stdout.sha256, sha256(Buffer.from('just vv: output\n')));
  assert.equal(readFileSync(join(h.base, 'summary.md'), 'utf8'), readFileSync(join(h.evidence, 'summary.md'), 'utf8'));
});

test('check stops before any verifier or container when the locks are absent, the inputs are refused or the checkout is wrong', async t => {
  const cases = [
    [{ mode: 'check', committed: false }, /prismpm\.lock is absent/, ['inputs']],
    [{ mode: 'check', fail: { image: 'ghcr.io/uor-foundation/prismpm-sdk@sha256:d6c263a733a6bc36e0458c3f5b9a1f5ea9c14dfbe8c257d3f650a960b5fe633c' } }, /refused/, []],
    [{ mode: 'check', fail: { image: 'ghcr.io/uor-foundation/prismpm-sdk:0.5.0' } }, /sdk_image must be/, []],
    [{ mode: 'check', fail: { named: 'arm64' } }, /not the architecture this job names/, []],
    [{ mode: 'check', fail: { head: 'e'.repeat(40) } }, /not the dispatched revision/, ['inputs']],
    [{ mode: 'publish' }, /mode must be render or check/, []],
  ];
  for (const [options, failure, stages] of cases) {
    const h = harness(t, options);
    const { code, record } = await h.go();
    assert.equal(code, 1);
    assert.equal(record.result, 'failed');
    assert.match(record.failure, failure);
    assert.deepEqual(record.stages, stages);
    assert.ok(!h.calls.some(call => /^docker |^node |^accept /.test(call)), h.calls.join('\n'));
    assert.equal(record.sdk.signature_verified, false);
    assert.deepEqual(record.commands.map(command => command.status), ['not run', 'not run', 'not run']);
  }
});

test('an unverified signature runs nothing from the image', async t => {
  for (const mode of ['check', 'render']) {
    const h = harness(t, { mode, fail: { signature: true } });
    const { code, record } = await h.go();
    assert.equal(code, 1);
    assert.equal(record.failure, 'cosign verify exited 1');
    assert.equal(record.sdk.signature_verified, false);
    assert.ok(!h.calls.some(call => /^docker |^accept /.test(call)));
    assert.ok(!existsSync(join(h.evidence, 'rendered')));
  }
});

test('a failing or overrunning command fails the run, and the commands after it are neither run nor reported', async t => {
  const first = harness(t, { mode: 'check', fail: { exit: { 'prismpm template check': 1 } } });
  const stopped = await first.go();
  assert.equal(stopped.code, 1);
  assert.deepEqual(first.calls.filter(call => call.startsWith('accept ')), accepted.slice(0, 1));
  assert.deepEqual(stopped.record.commands.map(command => [command.status, command.exit_code]), [['failed', 1], ['not run', null], ['not run', null]]);
  assert.equal(stopped.record.tree_clean, null);
  assert.ok(!existsSync(join(first.evidence, 'vv.stdout')));
  const last = harness(t, { mode: 'check', fail: { exit: { 'just vv': 2 } } });
  const failed = await last.go();
  assert.equal(failed.code, 1);
  assert.deepEqual(failed.record.commands.map(command => command.status), ['passed', 'passed', 'failed']);
  assert.equal(failed.record.failure, 'just vv exited 2');
  const slow = harness(t, { mode: 'check', fail: { deadline: 'just vv' } });
  const overran = await slow.go();
  assert.equal(overran.code, 1);
  assert.equal(overran.record.failure, 'just vv exceeded its deadline');
  assert.equal(overran.record.commands[2].status, 'failed');
});

test('check fails when the commands leave the checked-out tree changed', async t => {
  const h = harness(t, { mode: 'check', fail: { touches: 'just vv' } });
  const { code, record } = await h.go();
  assert.equal(code, 1);
  assert.deepEqual(record.commands.map(command => command.status), ['passed', 'passed', 'passed']);
  assert.equal(record.tree_clean, false);
  assert.equal(record.result, 'failed');
  assert.match(record.failure, /changed the checked-out tree/);
});

test('render follows the template route, retains the exact rendered bytes and then runs the same three commands', async t => {
  const h = harness(t, { mode: 'render' });
  const { code, record } = await h.go();
  assert.equal(code, 0);
  assert.deepEqual(record.stages, ['inputs', 'source', 'signature', 'index', 'template-snapshot', 'platform-bundle', 'render', 'acceptance', 'tree']);
  const at = pattern => h.calls.findIndex(call => pattern.test(call));
  assert.ok(at(/image-verify/) >= 0 && at(/image-verify/) < at(/^docker buildx imagetools inspect --raw/));
  assert.ok(at(new RegExp(`fetch --quiet --depth=1 ${escaped('https://github.com/UOR-Foundation/template')} ${TEMPLATE_REVISION}$`)) > at(/image-verify/));
  assert.ok(at(/platform-lock\.mjs index/) < at(/docker pull --quiet --platform linux\/amd64/));
  assert.ok(at(/docker pull --quiet --platform linux\/arm64/) < at(/render\.mjs/));
  assert.ok(h.calls[at(/render\.mjs/)].endsWith(
    `/template-policy/bootstrap/render.mjs ${h.sdkImage} UOR-Foundation/PrismPM/action@${revision} ${TEMPLATE_REVISION} /sdk-platforms`));
  const update = at(/prismpm --json template update --sdk-image/);
  assert.ok(at(/render\.mjs/) < update && update < at(/^accept prismpm template check/));
  assert.ok(h.calls[update].endsWith(`prismpm --json template update --sdk-image ${h.sdkImage} --template-revision ${TEMPLATE_REVISION}`));
  assert.ok(h.calls[update].includes('--network none'));
  assert.deepEqual(h.calls.filter(call => call.startsWith('accept ')), accepted);
  assert.deepEqual(record.rendered.map(file => file.path), [...RENDERED_PATHS]);
  for (const file of record.rendered) {
    const kept = readFileSync(join(h.evidence, 'rendered', PROJECT, file.path));
    assert.ok(kept.equals(readFileSync(join(h.project, file.path))));
    assert.equal(sha256(kept), file.sha256);
  }
  assert.equal(record.tree_clean, null);
  assert.match(readFileSync(join(h.evidence, 'summary.md'), 'utf8'), /Rendered for review, not committed:/);
});

test('render refuses policy that is not the template revision, foreign writes and a proposal the commands rewrite', async t => {
  const drift = harness(t, { mode: 'render', fail: { policy: 'AGENTS.md' } });
  const drifted = await drift.go();
  assert.equal(drifted.code, 1);
  assert.match(drifted.record.failure, /examples\/mnist\/AGENTS\.md is not the template's AGENTS\.md at 1bea460b/);
  assert.ok(!drift.calls.some(call => /render\.mjs|platform-lock\.mjs|^accept /.test(call)));
  assert.equal(drifted.record.rendered, null);
  const foreign = harness(t, { mode: 'render', fail: { foreign: true } });
  const strayed = await foreign.go();
  assert.equal(strayed.code, 1);
  assert.match(strayed.record.failure, /outside its declared outputs/);
  assert.ok(!foreign.calls.some(call => call.startsWith('accept ')));
  assert.ok(!existsSync(join(foreign.evidence, 'rendered')));
  const stale = harness(t, { mode: 'render', fail: { stale: true } });
  const disagreed = await stale.go();
  assert.equal(disagreed.code, 1);
  assert.match(disagreed.record.failure, /would propose a different template\.lock/);
  assert.ok(!stale.calls.some(call => call.startsWith('accept ')));
  assert.equal(disagreed.record.rendered, null);
  const rewritten = harness(t, { mode: 'render', fail: { touches: 'just vv' } });
  const changed = await rewritten.go();
  assert.equal(changed.code, 1);
  assert.match(changed.record.failure, /beyond the rendered proposal/);
});

test('the two native render artifacts join into one proposal only when their bytes are identical', async t => {
  const legs = [];
  for (const architecture of ['amd64', 'arm64']) {
    const h = harness(t, { mode: 'render', architecture });
    assert.equal((await h.go()).code, 0);
    legs.push(h);
  }
  const output = join(legs[0].base, 'proposal');
  const record = agree(legs[0].evidence, legs[1].evidence, output, {});
  assert.deepEqual(record.rendered.map(file => file.path), [...RENDERED_PATHS]);
  for (const file of record.rendered) assert.equal(sha256(readFileSync(join(output, PROJECT, file.path))), file.sha256);
  assert.deepEqual(JSON.parse(readFileSync(join(output, 'agreement.json'), 'utf8')), record);
  // A file that is not the bytes its receipt names is never copied into a proposal.
  writeFileSync(join(legs[1].evidence, 'rendered', PROJECT, 'template.lock'), '{}');
  assert.throws(() => agree(legs[0].evidence, legs[1].evidence, join(legs[0].base, 'second'), {}), /template\.lock is not the bytes its receipt names/);
  assert.throws(() => agree(legs[0].evidence, legs[0].evidence, join(legs[0].base, 'third'), {}));
});

const workflow = load(read('.github/workflows/mnist-example.yml'));
const workflowText = read('.github/workflows/mnist-example.yml');

test('the workflow is dispatch-only, read-only, bounded, and limited to the two native Linux runners', () => {
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(workflow.on.workflow_dispatch.inputs), ['sdk_image', 'sdk_revision', 'mode']);
  assert.deepEqual(workflow.on.workflow_dispatch.inputs.mode.options, ['render', 'check']);
  for (const input of Object.values(workflow.on.workflow_dispatch.inputs)) {
    assert.equal(input.required, true);
    assert.equal(input.default, undefined);
  }
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.concurrency, { group: 'mnist-example-${{ github.ref }}', 'cancel-in-progress': false });
  assert.deepEqual(Object.keys(workflow.jobs), ['qualify', 'rendered']);
  for (const job of Object.values(workflow.jobs)) {
    assert.deepEqual(job.permissions, { contents: 'read' });
    assert.ok(Number.isInteger(job['timeout-minutes']) && job['timeout-minutes'] > 0 && job['timeout-minutes'] <= 360);
    assert.equal(job.environment, undefined);
    assert.equal(job['continue-on-error'], undefined);
    for (const step of job.steps) assert.equal(step['continue-on-error'], undefined);
  }
  assert.deepEqual(workflow.jobs.qualify.strategy.matrix, { include: [{ runner: 'ubuntu-24.04', architecture: 'amd64' },
    { runner: 'ubuntu-24.04-arm', architecture: 'arm64' }] });
  assert.equal(workflow.jobs.qualify['runs-on'], '${{ matrix.runner }}');
  assert.equal(workflow.jobs.rendered['runs-on'], 'ubuntu-24.04');
  assert.equal(workflow.jobs.rendered.needs, 'qualify');
  assert.equal(workflow.jobs.rendered.if, "${{ inputs.mode == 'render' }}");
  // The acceptance deadlines leave room inside the job bound for verification and image transfer.
  assert.ok(ACCEPTANCE.reduce((total, command) => total + command.deadline_minutes, 0) <= workflow.jobs.qualify['timeout-minutes'] - 20);
  // No credential, signing identity, package scope or registry login is requested anywhere in the file.
  assert.ok(!/secrets\.|id-token|packages:|pull_request|workflow_run|docker login|GITHUB_TOKEN|github\.token/.test(workflowText));
});

test('inputs reach the script only as environment, and evidence is always retained', () => {
  const steps = workflow.jobs.qualify.steps;
  const qualify = steps.find(step => step.run === 'node scripts/mnist-example-qualify.mjs run');
  assert.deepEqual(qualify.env, { SDK_IMAGE: '${{ inputs.sdk_image }}', SDK_REVISION: '${{ inputs.sdk_revision }}',
    QUALIFICATION_MODE: '${{ inputs.mode }}', QUALIFICATION_ARCHITECTURE: '${{ matrix.architecture }}',
    EVIDENCE_DIRECTORY: '${{ runner.temp }}/mnist-example-evidence' });
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps) assert.ok(!/\$\{\{/.test(step.run ?? ''), 'an expression is interpolated into a shell script');
  }
  const upload = steps.at(-1);
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.path, qualify.env.EVIDENCE_DIRECTORY);
  assert.equal(upload.with['if-no-files-found'], 'error');
  assert.equal(upload.with['include-hidden-files'], true);
  // The verifier is installed before the script, and the checkout keeps no credential.
  assert.ok(steps.findIndex(step => /install-cosign/.test(step.run ?? '')) < steps.indexOf(qualify));
  for (const job of Object.values(workflow.jobs)) {
    assert.deepEqual(job.steps[0].with, { 'persist-credentials': false });
  }
});

test('every action is a full commit already used by another root workflow, or the local disk preparation', () => {
  // The release workflows are factory plumbing, which a test outside the plumbing must not read.
  const others = readdirSync(new URL('../.github/workflows/', import.meta.url))
    .filter(name => name !== 'mnist-example.yml' && !name.startsWith('release'))
    .map(name => read(`.github/workflows/${name}`)).join('\n');
  const uses = Object.values(workflow.jobs).flatMap(job => job.steps).map(step => step.uses).filter(Boolean);
  assert.equal(uses.length, 9);
  for (const reference of uses) {
    if (reference === './.github/actions/prepare-devcontainer-runner') continue;
    assert.match(reference, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/);
    assert.ok(others.includes(`uses: ${reference}`), `${reference} is not used by another workflow`);
  }
  assert.ok(read('.github/actions/prepare-devcontainer-runner/action.yml').includes('using: composite'));
});

test('the published v0.5.0 index alone selects the exact release push and source', async t => {
  const sdkImage = 'ghcr.io/uor-foundation/prismpm-sdk@sha256:2fe53e71b6b6238b2c1d4dcc5a235fabee537fdcac32cb20338b440590190aa7';
  const sdkRevision = '5a36dc03a8d61f2ddd580bdc9af771c36d40cff7';
  for (const mode of ['render', 'check']) {
    validateInputs({ sdkImage, sdkRevision, mode });
    assert.throws(() => validateInputs({ sdkImage, sdkRevision: revision, mode }), /published SDK source/);
  }
  const h = harness(t, { mode: 'render', sdkRevision, expectedEvent: 'push', fail: { image: sdkImage, signature: true } });
  const { record, code } = await h.go();
  assert.equal(code, 1);
  assert.ok(h.calls.some(call => call.includes(`image-verify ${sdkImage} ${sdkRevision} refs/heads/release/v0.5 `)));
  assert.equal(h.calls.filter(call => call.includes('image-verify')).length, 1);
  assert.ok(!h.calls.some(call => call.startsWith('docker ')));
  // Check the failed run against its receipt. The release-phase suite binds
  // both receipt identities and summaries to the verifier's exact policy.
  const expected = receipt(facts({ sdk_image: sdkImage, sdk_revision: sdkRevision }));
  assert.equal(record.sdk.signer, expected.sdk.signer);
  assert.ok(record.sdk.signer.endsWith('@refs/heads/release/v0.5'));
  assert.equal(record.sdk.signer_event, 'push');
  assert.ok(summary(record).includes(`on release/v0.5, source \`${sdkRevision}\``));
  const other = receipt(facts({ sdk_image: image, sdk_revision: sdkRevision }));
  assert.ok(other.sdk.signer.endsWith('@refs/heads/main'));
  assert.equal(other.sdk.signer_event, 'workflow_dispatch');
});
