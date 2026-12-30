#!/usr/bin/env node
// Qualifies the in-tree MNIST example (examples/mnist) inside one published,
// signed, digest-selected PrismPM SDK image. Run by the dispatch-only workflow
// .github/workflows/mnist-example.yml; described in scripts/release-phases.md.
//
//   node scripts/mnist-example-qualify.mjs run
//   node scripts/mnist-example-qualify.mjs agree AMD64_EVIDENCE ARM64_EVIDENCE OUTPUT
//
// `run` reads SDK_IMAGE, SDK_REVISION, QUALIFICATION_MODE (render | check),
// QUALIFICATION_ARCHITECTURE and EVIDENCE_DIRECTORY from the environment.
//
// It records what ran. It grants no SDK acceptance, publishes nothing and
// changes no committed file: render leaves its output in the evidence
// directory for review, and check refuses a tree its commands changed.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync,
  writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PROJECT = 'examples/mnist';
export const SDK_IMAGE = /^ghcr\.io\/uor-foundation\/prismpm-sdk@sha256:[0-9a-f]{64}$/;
export const REVISION = /^[0-9a-f]{40}$/;
export const MODES = Object.freeze(['render', 'check']);
export const TRUSTED_ROOT = 'standards/trust/sigstore-trusted-root-cosign-3.1.3.json';
// The repository's own image verifier, run as a separate process with `image-verify`.
export const SIGNATURE_VERIFIER = 'scripts/release-phases.mjs';
// v0.5.0 sdk-image.txt and sdk-provenance.sigstore.json. Never accept
// caller-supplied signer identities or retry with a different identity.
const releaseImage = 'ghcr.io/uor-foundation/prismpm-sdk@sha256:2fe53e71b6b6238b2c1d4dcc5a235fabee537fdcac32cb20338b440590190aa7';
const releaseRevision = '5a36dc03a8d61f2ddd580bdc9af771c36d40cff7';
function signer(image) {
  return image === releaseImage
    ? { ref: 'refs/heads/release/v0.5', event: 'push' }
    : { ref: 'refs/heads/main', event: 'workflow_dispatch' };
}

// Published SDK indexes this example must never be bound to, whatever their
// signatures say. PrismPM 0.4.0 predates the example's lexlean/project/2 BLAKE3
// identity; its digest is the v0.4.0 release's sdk-image.txt.
export const REFUSED_IMAGES = Object.freeze({
  'sha256:d6c263a733a6bc36e0458c3f5b9a1f5ea9c14dfbe8c257d3f650a960b5fe633c':
    'the PrismPM 0.4.0 SDK cannot build the migrated example (#194)',
});

// The universal policy of the example is byte-identical to this commit of the
// template repository, so this, not a PrismPM commit, is its template revision
// (examples/mnist/TEMPLATE-CONTRACT.md, "Rendering").
export const TEMPLATE_REPOSITORY = 'https://github.com/UOR-Foundation/template';
export const TEMPLATE_REVISION = '1bea460bac6ea50bae53a7eeb674589d7900e6cb';
// What the downstream update route copies from the snapshot, the workflow that
// defines that route, and the renderer it runs. They must already be the
// example's own bytes: this job proposes locks, never a policy change.
export const POLICY_IDENTITY_PATHS = Object.freeze([
  '.github/workflows/bootstrap.yml',
  '.github/workflows/template-update.yml',
  'AGENTS.md',
  'VERIFICATION.md',
  'bootstrap/render.mjs',
  'bootstrap/standards-lock.mjs',
  'template-contract.json',
]);
// Everything the renderer may write, relative to the example.
export const RENDERED_PATHS = Object.freeze([
  '.devcontainer/devcontainer.json',
  '.github/workflows/prismpm.yml',
  'prismpm.lock',
  'standards.lock',
  'template.lock',
]);
// The acceptance contract, in order. Deadlines only bound a hung command so
// that its transcript and a failing receipt are still retained.
export const ACCEPTANCE = Object.freeze([
  Object.freeze({ id: 'template-check', argv: Object.freeze(['prismpm', 'template', 'check']), deadline_minutes: 30 }),
  Object.freeze({ id: 'lock-check', argv: Object.freeze(['prismpm', 'lock', 'check']), deadline_minutes: 10 }),
  Object.freeze({ id: 'vv', argv: Object.freeze(['just', 'vv']), deadline_minutes: 120 }),
]);
export const RECEIPT_SCHEMA = 'prismpm/mnist-example-qualification/1';
export const CLAIM = 'Records one run of the listed commands inside the named SDK image. '
  + 'It is not an SDK acceptance receipt and does not accept a release.';

const sha256 = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

/** Refuses anything but an immutable, permitted SDK index and exact revisions. */
export function validateInputs({ sdkImage, sdkRevision, mode }) {
  assert.equal(typeof sdkImage, 'string', 'sdk_image is required');
  assert.match(sdkImage, SDK_IMAGE,
    'sdk_image must be ghcr.io/uor-foundation/prismpm-sdk@sha256:<64 lowercase hex>; a tag or another repository is not immutable evidence');
  const digest = sdkImage.slice(sdkImage.indexOf('@') + 1);
  assert.ok(!Object.hasOwn(REFUSED_IMAGES, digest), `sdk_image is refused: ${REFUSED_IMAGES[digest]}`);
  assert.equal(typeof sdkRevision, 'string', 'sdk_revision is required');
  assert.match(sdkRevision, REVISION, 'sdk_revision must be the full lowercase commit the SDK was built and signed from');
  if (sdkImage === releaseImage) assert.equal(sdkRevision, releaseRevision, 'v0.5.0 requires its published SDK source revision');
  assert.ok(MODES.includes(mode), 'mode must be render or check');
  return { sdkImage, digest, sdkRevision, mode, templateRevision: TEMPLATE_REVISION,
    actionReference: `UOR-Foundation/PrismPM/action@${sdkRevision}` };
}

/** The exact index bytes must be the pinned digest and name both native platforms. */
export function indexPlatforms(bytes, sdkImage) {
  assert.match(sdkImage, SDK_IMAGE);
  assert.equal(sha256(bytes), sdkImage.slice(sdkImage.indexOf('@') + 1), 'SDK index bytes disagree with the pinned digest');
  const index = JSON.parse(bytes);
  assert.ok(Array.isArray(index.manifests), 'SDK reference is not an image index');
  return ['amd64', 'arm64'].map(architecture => {
    const rows = index.manifests.filter(row => row.platform?.os === 'linux' && row.platform.architecture === architecture);
    assert.equal(rows.length, 1, `SDK index must contain exactly one linux/${architecture}`);
    assert.match(rows[0].digest, /^sha256:[0-9a-f]{64}$/);
    return { architecture, digest: rows[0].digest };
  });
}

/**
 * The committed (or freshly rendered) bindings must select exactly this image,
 * this template revision and this action commit. `files` maps each rendered
 * path to its bytes, or undefined when the file is absent.
 */
export function lockBindings(files, { sdkImage, templateRevision, actionReference }) {
  const text = path => {
    assert.ok(files[path] !== undefined, `${PROJECT}/${path} is absent: commit the rendered files first`);
    return Buffer.from(files[path]).toString('utf8');
  };
  const sdkLock = JSON.parse(text('prismpm.lock'));
  assert.equal(sdkLock.schema, 'prismpm/sdk-lock/2', 'prismpm.lock is not a two-platform SDK lock');
  assert.equal(sdkLock.sdk_image, sdkImage, 'prismpm.lock selects a different SDK image');
  assert.equal(sdkLock.standards_lock, sha256(Buffer.from(files['standards.lock'] ?? assert.fail(`${PROJECT}/standards.lock is absent`))),
    'prismpm.lock binds different standards.lock bytes');
  const templateLock = JSON.parse(text('template.lock'));
  assert.equal(templateLock.schema, 'uor/template-lock/1');
  assert.equal(templateLock.sdk_image, sdkImage, 'template.lock selects a different SDK image');
  assert.equal(templateLock.template_repository, TEMPLATE_REPOSITORY);
  assert.equal(templateLock.template_revision, templateRevision, 'template.lock names a different template revision');
  assert.equal(JSON.parse(text('.devcontainer/devcontainer.json')).image, sdkImage, 'the devcontainer selects a different SDK image');
  const pins = text('.github/workflows/prismpm.yml').split('\n').filter(line => line.includes('# prismpm-action-input'));
  assert.ok(pins.length > 0, 'the reusable pipeline has no shared PrismPM action input');
  for (const line of pins) {
    assert.equal(line.trim(), `uses: ${actionReference} # prismpm-action-input`, 'the reusable pipeline pins a different PrismPM action');
  }
  return { sdk_image: sdkImage, template_revision: templateRevision, action_reference: actionReference, action_inputs: pins.length };
}

/** Paths of `git status --porcelain=v1 -z --untracked-files=all` output. */
export function statusPaths(output) {
  const fields = output.toString('utf8').split('\0');
  const paths = [];
  for (let at = 0; at < fields.length; at += 1) {
    const field = fields[at];
    if (field === '') continue;
    assert.ok(field.length > 3 && field[2] === ' ', 'unrecognized git status record');
    paths.push(field.slice(3));
    // A rename or copy record is followed by its source path.
    if (field[0] === 'R' || field[0] === 'C') { at += 1; paths.push(fields[at]); }
  }
  return paths.sort();
}

/** The renderer may only have touched its own outputs, inside the example. */
export function renderedChanges(paths) {
  const allowed = RENDERED_PATHS.map(path => `${PROJECT}/${path}`);
  const foreign = paths.filter(path => !allowed.includes(path));
  assert.deepEqual(foreign, [], 'rendering changed files outside its declared outputs');
  for (const required of ['prismpm.lock', 'template.lock']) {
    assert.ok(paths.includes(`${PROJECT}/${required}`), `rendering did not produce ${required}`);
  }
  return paths;
}

const sandbox = (uid, gid) => ['--user', `${uid}:${gid}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];

/** Lists the two child images of the index, offline, with the image's own parser. */
export function indexArguments({ image, uid, gid }) {
  return ['run', '--rm', '--interactive', ...sandbox(uid, gid), '--network', 'none', '--entrypoint', 'node',
    image, '/opt/prismpm/platform-lock.mjs', 'index', image];
}

/**
 * The downstream update route of the template: the snapshot's own renderer,
 * read-only, offline, against the example as /workspace.
 */
export function renderArguments({ image, project, snapshot, platforms, uid, gid, actionReference, templateRevision }) {
  return ['run', '--rm', ...sandbox(uid, gid), '--network', 'none',
    '--volume', `${project}:/workspace`,
    '--volume', `${snapshot}:/template-policy:ro`,
    '--volume', `${platforms}:/sdk-platforms:ro`,
    '--workdir', '/workspace', '--entrypoint', 'node', image,
    '/template-policy/bootstrap/render.mjs', image, actionReference, templateRevision, '/sdk-platforms'];
}

/**
 * The image's own offline recomputation of template.lock, as the example's
 * update workflow asks for it; it proposes and never writes.
 */
export function updateArguments({ image, project, uid, gid, templateRevision }) {
  return ['run', '--rm', ...sandbox(uid, gid), '--network', 'none', '--volume', `${project}:/workspace`, '--workdir', '/workspace',
    image, 'prismpm', '--json', 'template', 'update', '--sdk-image', image, '--template-revision', templateRevision];
}

/**
 * One acceptance command through the image's own entrypoint, as the invoking
 * user. Only the example is mounted, at its own path: no parent repository,
 * no container socket and no registry credential reach the container. /tmp is
 * runner disk because Cargo's seeded home, the template check's staging copy
 * and the scratch release build do not fit the 2 GiB tmpfs of small projects.
 * The network stays on: `cargo deny` reads the live advisory database.
 */
export function acceptanceArguments({ image, project, scratch, uid, gid, name, argv }) {
  assert.match(image, SDK_IMAGE);
  return ['run', '--rm', '--name', name, ...sandbox(uid, gid),
    '--env', 'HOME=/tmp/prismpm-home', '--env', 'PRISMPM_EPHEMERAL_HOME=1',
    '--volume', `${scratch}:/tmp`,
    '--volume', `${project}:${project}`, '--workdir', project,
    image, ...argv];
}

const commandStatus = command => command.exit_code === null && !command.deadline_exceeded ? 'not run'
  : command.exit_code === 0 && !command.deadline_exceeded ? 'passed' : 'failed';

/** A receipt passes only when every stage and every acceptance command did. */
export function receipt(facts) {
  const commands = ACCEPTANCE.map(({ id, argv, deadline_minutes }) => {
    const ran = facts.commands?.find(row => row.id === id);
    const row = { id, argv: [...argv], deadline_minutes, exit_code: ran?.exit_code ?? null,
      deadline_exceeded: ran?.deadline_exceeded ?? false, stdout: ran?.stdout ?? null, stderr: ran?.stderr ?? null,
      started_at: ran?.started_at ?? null, finished_at: ran?.finished_at ?? null };
    return { ...row, status: commandStatus(row) };
  });
  const failure = facts.failure ?? null;
  const passed = failure === null && facts.signature_verified === true && commands.every(row => row.status === 'passed')
    && (facts.mode === 'check' ? facts.tree_clean === true : Array.isArray(facts.rendered) && facts.rendered.length > 0);
  return { schema: RECEIPT_SCHEMA, claim: CLAIM, result: passed ? 'passed' : 'failed', failure,
    mode: facts.mode, project: PROJECT, repository: facts.repository ?? null, revision: facts.revision ?? null,
    ref: facts.ref ?? null, run_id: facts.run_id ?? null, run_attempt: facts.run_attempt ?? null,
    architecture: facts.architecture ?? null,
    sdk: { image: facts.sdk_image ?? null, revision: facts.sdk_revision ?? null,
      signature_verified: facts.signature_verified === true,
      signer: `https://github.com/UOR-Foundation/prismpm/.github/workflows/release.yml@${signer(facts.sdk_image).ref}`,
      signer_event: signer(facts.sdk_image).event, trusted_root: TRUSTED_ROOT, platforms: facts.platforms ?? null },
    template: { repository: TEMPLATE_REPOSITORY, revision: TEMPLATE_REVISION },
    action_reference: facts.action_reference ?? null,
    bindings: facts.bindings ?? null,
    rendered: facts.rendered ?? null,
    tree_clean: facts.tree_clean ?? null,
    stages: facts.stages ?? [],
    commands };
}

/** The step summary: only what the receipt records, in its words. */
export function summary(record) {
  const lines = [`### MNIST example ${record.mode}: ${record.result} (linux/${record.architecture})`, '',
    `- Tree: \`${record.revision}\` (${record.ref})`,
    `- SDK image: \`${record.sdk.image}\``,
    `- Signature (release.yml on ${record.sdk.signer.split("@refs/heads/").at(-1)}, source \`${record.sdk.revision}\`): ${record.sdk.signature_verified ? 'verified' : 'not verified'}`,
    '', '| Command | Result | Exit code |', '| --- | --- | --- |'];
  for (const row of record.commands) {
    const code = row.exit_code === null ? '' : String(row.exit_code);
    lines.push(`| \`${row.argv.join(' ')}\` | ${row.status}${row.deadline_exceeded ? ` (stopped after ${row.deadline_minutes} minutes)` : ''} | ${code} |`);
  }
  lines.push('');
  if (record.mode === 'check') {
    lines.push(`- Working tree after the commands: ${record.tree_clean === null ? 'not examined' : record.tree_clean ? 'clean' : 'changed'}`);
  } else if (record.rendered) {
    lines.push('- Rendered for review, not committed:');
    for (const file of record.rendered) lines.push(`  - \`${PROJECT}/${file.path}\` ${file.sha256}`);
  } else {
    lines.push('- Nothing was rendered.');
  }
  if (record.failure) lines.push(`- Stopped: ${record.failure}`);
  lines.push('', record.claim, '');
  return lines.join('\n');
}

/** Both native renders must be the same passing proposal, byte for byte. */
export function agreement(amd64, arm64) {
  for (const [architecture, record] of [['amd64', amd64], ['arm64', arm64]]) {
    assert.equal(record.schema, RECEIPT_SCHEMA);
    assert.equal(record.mode, 'render', 'only render receipts carry a proposal');
    assert.equal(record.architecture, architecture);
    assert.equal(record.result, 'passed', `the linux/${architecture} render did not pass`);
  }
  for (const key of ['revision', 'ref', 'run_id', 'run_attempt', 'action_reference']) {
    assert.deepEqual(amd64[key], arm64[key], `the two renders disagree on ${key}`);
  }
  assert.deepEqual(amd64.sdk, arm64.sdk, 'the two renders used different SDK identities');
  assert.deepEqual(amd64.rendered, arm64.rendered, 'the two architectures rendered different bytes');
  assert.deepEqual(amd64.rendered.map(file => file.path), [...RENDERED_PATHS], 'the proposal is not the complete rendered set');
  return { schema: 'prismpm/mnist-example-render-agreement/1', claim: CLAIM, revision: amd64.revision, ref: amd64.ref,
    run_id: amd64.run_id, run_attempt: amd64.run_attempt, sdk: amd64.sdk, template: amd64.template,
    action_reference: amd64.action_reference, project: PROJECT, rendered: amd64.rendered };
}

// ---- Execution. The host tools below drive git, cosign and docker on a runner; ----
// ---- the unit test replaces them to exercise the same ordering without either. ----

function capture(tool, args, options = {}) {
  const result = spawnSync(tool, args, { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'], ...options });
  assert.equal(result.error, undefined, `${tool} could not start`);
  assert.equal(result.status, 0, `${tool} ${args[0]} exited ${result.status ?? result.signal}`);
  return result.stdout;
}

const fileFact = (directory, name) => {
  const bytes = readFileSync(join(directory, name));
  return { file: name, sha256: sha256(bytes), bytes: bytes.length };
};

/** Runs one container to completion, keeping complete separate output streams. */
function execute({ args, name, label, deadlineMinutes, stdoutPath, stderrPath }) {
  const stdout = openSync(stdoutPath, 'wx');
  const stderr = openSync(stderrPath, 'wx');
  // Container output is repeated in the job log as text, never as workflow commands.
  const token = randomUUID();
  process.stdout.write(`::group::${label}\n::stop-commands::${token}\n`);
  return new Promise((resolveRun, rejectRun) => {
    let exceeded = false;
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      exceeded = true;
      spawnSync('docker', ['kill', name], { stdio: 'ignore' });
    }, deadlineMinutes * 60_000);
    child.stdout.on('data', chunk => { writeSync(stdout, chunk); process.stdout.write(chunk); });
    child.stderr.on('data', chunk => { writeSync(stderr, chunk); process.stdout.write(chunk); });
    child.on('error', error => { clearTimeout(timer); rejectRun(error); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      closeSync(stdout); closeSync(stderr);
      process.stdout.write(`\n::${token}::\n::endgroup::\n`);
      resolveRun({ exit_code: code ?? (signal ? 128 : 1), deadline_exceeded: exceeded });
    });
  });
}

const hostTools = () => ({ root: REPOSITORY, capture, execute, uid: process.getuid(), gid: process.getgid(),
  architecture: { x64: 'amd64', arm64: 'arm64' }[process.arch], node: process.execPath, now: () => new Date().toISOString(),
  log: text => process.stdout.write(text) });

function snapshotTemplate(directory, tools) {
  const environment = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https' };
  mkdirSync(directory);
  const git = args => tools.capture('git', ['-C', directory, ...args], { env: environment });
  git(['init', '--quiet', '--template=']);
  git(['fetch', '--quiet', '--depth=1', TEMPLATE_REPOSITORY, TEMPLATE_REVISION]);
  git(['checkout', '--quiet', '--detach', TEMPLATE_REVISION]);
  assert.equal(git(['rev-parse', 'HEAD']).toString().trim(), TEMPLATE_REVISION, 'the template snapshot is not the reviewed revision');
}

// Both exact children of the index, as examples/mnist/.github/workflows/template-update.yml collects them.
function platformBundle(directory, image, indexBytes, tools) {
  mkdirSync(directory);
  writeFileSync(join(directory, 'index.json'), indexBytes);
  const children = tools.capture('docker', indexArguments({ image, uid: tools.uid, gid: tools.gid }),
    { input: indexBytes, stdio: ['pipe', 'pipe', 'inherit'] }).toString().trim().split('\n').map(line => line.split(' '));
  assert.deepEqual(children.map(([architecture]) => architecture), ['amd64', 'arm64']);
  assert.deepEqual(children.map(([architecture, child]) => ({ architecture, digest: child.slice(child.indexOf('@') + 1) })),
    indexPlatforms(indexBytes, image), 'the image and this job read different children from the index');
  for (const [architecture, child] of children) {
    assert.match(child, SDK_IMAGE);
    mkdirSync(join(directory, architecture));
    tools.capture('docker', ['pull', '--quiet', '--platform', `linux/${architecture}`, child]);
    writeFileSync(join(directory, architecture, 'image.json'),
      tools.capture('docker', ['image', 'inspect', '--format', '{{json .}}', child]));
    const container = tools.capture('docker', ['create', '--platform', `linux/${architecture}`, child]).toString().trim();
    try {
      for (const name of ['inventory.json', 'standards.lock']) {
        tools.capture('docker', ['cp', `${container}:/opt/prismpm/share/${name}`, join(directory, architecture, name)]);
      }
    } finally {
      tools.capture('docker', ['rm', container]);
    }
  }
}

/** One qualification on this runner. Always leaves a receipt; returns the process exit code. */
export async function run(environment, tools = hostTools()) {
  const evidence = resolve(environment.EVIDENCE_DIRECTORY ?? assert.fail('EVIDENCE_DIRECTORY is required'));
  mkdirSync(evidence, { recursive: true });
  const facts = { mode: environment.QUALIFICATION_MODE, repository: environment.GITHUB_REPOSITORY, revision: environment.GITHUB_SHA,
    ref: environment.GITHUB_REF, run_id: environment.GITHUB_RUN_ID, run_attempt: environment.GITHUB_RUN_ATTEMPT,
    architecture: tools.architecture, sdk_image: environment.SDK_IMAGE, sdk_revision: environment.SDK_REVISION, stages: [], commands: [] };
  const stage = async (id, body) => {
    tools.log(`mnist-example: ${id}\n`);
    await body();
    facts.stages.push(id);
  };
  const project = join(tools.root, PROJECT);
  const git = args => tools.capture('git', ['-C', tools.root, ...args]);
  const status = () => statusPaths(git(['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  const projectFiles = () => Object.fromEntries(RENDERED_PATHS.map(path =>
    [path, existsSync(join(project, path)) ? readFileSync(join(project, path)) : undefined]));
  const renderedFacts = () => RENDERED_PATHS.map(path => {
    const bytes = readFileSync(join(project, path));
    return { path, sha256: sha256(bytes), bytes: bytes.length };
  });
  try {
    let inputs;
    await stage('inputs', () => {
      inputs = validateInputs({ sdkImage: environment.SDK_IMAGE, sdkRevision: environment.SDK_REVISION, mode: environment.QUALIFICATION_MODE });
      facts.action_reference = inputs.actionReference;
      assert.ok(tools.architecture, 'unsupported runner architecture');
      assert.equal(tools.architecture, environment.QUALIFICATION_ARCHITECTURE, 'the runner is not the architecture this job names');
    });
    await stage('source', () => {
      assert.match(facts.revision ?? '', REVISION, 'GITHUB_SHA is required');
      assert.equal(git(['rev-parse', 'HEAD']).toString().trim(), facts.revision, 'the checkout is not the dispatched revision');
      assert.deepEqual(status(), [], 'the checkout is not clean');
      if (inputs.mode === 'check') facts.bindings = lockBindings(projectFiles(), inputs);
    });
    // Nothing from the image is pulled or run before its signature verifies.
    await stage('signature', () => {
      const output = tools.capture(tools.node, [join(tools.root, SIGNATURE_VERIFIER), 'image-verify', inputs.sdkImage,
        inputs.sdkRevision, signer(inputs.sdkImage).ref, join(tools.root, TRUSTED_ROOT)], { env: { ...process.env, GITHUB_EVENT_NAME: signer(inputs.sdkImage).event } });
      writeFileSync(join(evidence, 'image-verify.json'), output, { flag: 'wx' });
      facts.signature_verified = true;
    });
    let indexBytes;
    await stage('index', () => {
      indexBytes = tools.capture('docker', ['buildx', 'imagetools', 'inspect', '--raw', inputs.sdkImage]);
      facts.platforms = indexPlatforms(indexBytes, inputs.sdkImage);
      writeFileSync(join(evidence, 'index.json'), indexBytes, { flag: 'wx' });
      tools.capture('docker', ['pull', '--quiet', inputs.sdkImage]);
    });
    const work = resolve(environment.RUNNER_TEMP ?? assert.fail('RUNNER_TEMP is required'), `mnist-example-${process.pid}`);
    mkdirSync(work);
    if (inputs.mode === 'render') {
      const snapshot = join(work, 'template-policy');
      const platforms = join(work, 'sdk-platforms');
      await stage('template-snapshot', () => {
        snapshotTemplate(snapshot, tools);
        for (const path of POLICY_IDENTITY_PATHS) {
          assert.ok(readFileSync(join(snapshot, path)).equals(readFileSync(join(project, path))),
            `${PROJECT}/${path} is not the template's ${path} at ${TEMPLATE_REVISION}`);
        }
      });
      await stage('platform-bundle', () => platformBundle(platforms, inputs.sdkImage, indexBytes, tools));
      await stage('render', () => {
        tools.capture('docker', renderArguments({ image: inputs.sdkImage, project, snapshot, platforms, uid: tools.uid,
          gid: tools.gid, actionReference: inputs.actionReference, templateRevision: inputs.templateRevision }),
        { stdio: ['ignore', 'inherit', 'inherit'] });
        renderedChanges(status());
        facts.bindings = lockBindings(projectFiles(), inputs);
        const proposal = JSON.parse(tools.capture('docker', updateArguments({ image: inputs.sdkImage, project, uid: tools.uid,
          gid: tools.gid, templateRevision: inputs.templateRevision })));
        assert.equal(proposal.schema, 'uor/template-update-result/1');
        assert.equal(proposal.changed, false, 'the SDK would propose a different template.lock than the renderer wrote');
        renderedChanges(status());
        for (const path of RENDERED_PATHS) {
          mkdirSync(dirname(join(evidence, 'rendered', PROJECT, path)), { recursive: true });
          copyFileSync(join(project, path), join(evidence, 'rendered', PROJECT, path));
        }
        facts.rendered = renderedFacts();
      });
    }
    const before = status();
    await stage('acceptance', async () => {
      const scratch = join(work, 'tmp');
      mkdirSync(join(scratch, 'prismpm-home'), { recursive: true, mode: 0o700 });
      for (const command of ACCEPTANCE) {
        const name = `mnist-example-${command.id}-${process.pid}`;
        const started = tools.now();
        const outcome = await tools.execute({ name, label: command.argv.join(' '), deadlineMinutes: command.deadline_minutes,
          args: acceptanceArguments({ image: inputs.sdkImage, project, scratch, uid: tools.uid, gid: tools.gid, name, argv: command.argv }),
          stdoutPath: join(evidence, `${command.id}.stdout`), stderrPath: join(evidence, `${command.id}.stderr`) });
        facts.commands.push({ id: command.id, ...outcome, stdout: fileFact(evidence, `${command.id}.stdout`),
          stderr: fileFact(evidence, `${command.id}.stderr`), started_at: started, finished_at: tools.now() });
        // A later command is not run, and not reported, after a failure.
        assert.ok(outcome.exit_code === 0 && !outcome.deadline_exceeded,
          `${command.argv.join(' ')} ${outcome.deadline_exceeded ? 'exceeded its deadline' : `exited ${outcome.exit_code}`}`);
      }
    });
    await stage('tree', () => {
      const after = status();
      if (inputs.mode === 'check') {
        facts.tree_clean = after.length === 0;
        assert.deepEqual(after, [], 'the commands changed the checked-out tree');
      } else {
        assert.deepEqual(after, before, 'the commands changed files beyond the rendered proposal');
        assert.deepEqual(renderedFacts(), facts.rendered, 'the commands rewrote the rendered proposal');
      }
    });
  } catch (error) {
    facts.failure = String(error?.message ?? error).split('\n', 1)[0];
    tools.log(`mnist-example: ${error?.stack ?? error}\n`);
  }
  const record = receipt(facts);
  writeFileSync(join(evidence, 'receipt.json'), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(evidence, 'summary.md'), summary(record), { flag: 'wx' });
  if (environment.GITHUB_STEP_SUMMARY) appendFileSync(environment.GITHUB_STEP_SUMMARY, summary(record));
  tools.log(`mnist-example: ${record.result}\n`);
  return record.result === 'passed' ? 0 : 1;
}

/** Joins the two native render artifacts into the one proposal to commit. */
export function agree(amd64Directory, arm64Directory, output, environment = process.env) {
  const read = directory => JSON.parse(readFileSync(join(directory, 'receipt.json')));
  const record = agreement(read(amd64Directory), read(arm64Directory));
  mkdirSync(output, { recursive: true });
  for (const file of record.rendered) {
    const sources = [amd64Directory, arm64Directory].map(directory => readFileSync(join(directory, 'rendered', PROJECT, file.path)));
    for (const bytes of sources) assert.equal(sha256(bytes), file.sha256, `${file.path} is not the bytes its receipt names`);
    mkdirSync(dirname(join(output, PROJECT, file.path)), { recursive: true });
    writeFileSync(join(output, PROJECT, file.path), sources[0], { flag: 'wx' });
  }
  writeFileSync(join(output, 'agreement.json'), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  const lines = ['### MNIST example render: both architectures rendered the same files', '',
    `- Tree: \`${record.revision}\` (${record.ref})`, `- SDK image: \`${record.sdk.image}\``, '',
    'Commit these bytes unchanged, then dispatch `check` on the commit that carries them:', '',
    ...record.rendered.map(file => `- \`${PROJECT}/${file.path}\` ${file.sha256}`), '', record.claim, ''];
  if (environment.GITHUB_STEP_SUMMARY) appendFileSync(environment.GITHUB_STEP_SUMMARY, lines.join('\n'));
  return record;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'run' && args.length === 0) {
    process.exitCode = await run(process.env);
  } else if (command === 'agree' && args.length === 3) {
    agree(...args.map(path => resolve(path)));
  } else {
    process.stderr.write('usage: mnist-example-qualify.mjs run | agree AMD64_EVIDENCE ARM64_EVIDENCE OUTPUT\n');
    process.exitCode = 2;
  }
}
