import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { verifyTransparency } from '../src/index.mjs';
import { verifyTransparency as browserVerify } from '../browser.js';
import { verifyTransparency as consumerVerify } from '../../prism-code/src/vendor/verify.mjs';
const read = name => JSON.parse(readFileSync(new URL('./fixtures/sigstore-rekor1/' + name, import.meta.url), 'utf8'));
const bundle = () => read('rekor1-dsse-happy-path/bundle.sigstore.json');
const root = () => read('trusted_root.json');
const entry = b => b.verificationMaterial.tlogEntries[0];
const checks = r => r.reasons.map(x=>x.check);
const at = '2024-12-16T18:42:56.000Z';

test('production Rekor v1 SET preimage verifies independently using Node crypto', () => {
  const e = entry(bundle()), l = root().tlogs.find(l=>l.logId.keyId===e.logId.keyId);
  const key = createPublicKey({key:Buffer.from(l.publicKey.rawBytes,'base64'),format:'der',type:'spki'});
  const preimage = Buffer.from(JSON.stringify({body:e.canonicalizedBody,integratedTime:Number(e.integratedTime),logID:Buffer.from(e.logId.keyId,'base64').toString('hex'),logIndex:Number(e.logIndex)}));
  assert.equal(verifySignature('sha256',preimage,key,Buffer.from(e.inclusionPromise.signedEntryTimestamp,'base64')),true);
});
test('production v1 DSSE obtains a trusted time only from the authenticated SET', async () => {
  const result = await verifyTransparency(bundle(), root(), {timestamps:0});
  assert.equal(result.passed,true,JSON.stringify(result.reasons));
  assert.equal(result.time,at);
  assert.ok(result.checks.some(x=>x.check==='tlog.set'&&x.passed));
  assert.ok(result.checks.some(x=>x.check==='certificate.chain'&&x.passed));
  assert.deepEqual(await browserVerify(bundle(),root(),{timestamps:0}),result);
});
test('default RFC 3161 policy is not changed by a valid SET', async () => {
  const result = await verifyTransparency(bundle(),root());
  assert.equal(result.passed,false);
  assert.deepEqual(checks(result),['timestamp.count']);
  assert.equal(result.time,at);
});
for (const [name, mutate] of [
  ['bit-flipped timestamp signature',e=>{const s=Buffer.from(e.inclusionPromise.signedEntryTimestamp,'base64');s[5]^=1;e.inclusionPromise.signedEntryTimestamp=s.toString('base64');}],
  ['missing promise',e=>delete e.inclusionPromise],
  ['missing signed entry timestamp',e=>delete e.inclusionPromise.signedEntryTimestamp],
  ['unsigned replacement time',e=>e.integratedTime=String(Number(e.integratedTime)+1)],
  ['unsigned replacement global index',e=>e.logIndex=String(Number(e.logIndex)+1)],
  ['noncanonical time',e=>e.integratedTime='0'+e.integratedTime],
  ['time as a JSON number',e=>e.integratedTime=Number(e.integratedTime)],
  ['out of safe range time',e=>e.integratedTime='9999999999999999999'],
  ['out of safe range index',e=>e.logIndex='9999999999999999999'],
  ['malformed signature',e=>e.inclusionPromise.signedEntryTimestamp='bad!'],
]) {
  test('SET rejects '+name,async()=>{
    const b=bundle();mutate(entry(b));const r=await verifyTransparency(b,root(),{timestamps:0});
    assert.equal(r.passed,false);
    assert.equal(r.time,null);
    assert.ok(checks(r).includes('tlog.set'),JSON.stringify(r.reasons));
    assert.ok(checks(r).includes('certificate.chain'));
    assert.deepEqual(await browserVerify(b,root(),{timestamps:0}),r);
  });
}
test('SET cannot substitute for a missing or changed Merkle proof',async()=>{
  for(const mutate of [e=>delete e.inclusionProof,e=>e.inclusionProof.rootHash=Buffer.alloc(32,4).toString('base64'),e=>e.inclusionProof.checkpoint.envelope=e.inclusionProof.checkpoint.envelope.replace('rekor.sigstore.dev','wrong.example')]){
    const b=bundle();mutate(entry(b));const r=await verifyTransparency(b,root(),{timestamps:0});
    assert.equal(r.passed,false);assert.equal(r.time,null);assert.ok(checks(r).includes('certificate.chain'));
  }
});
test('SET may not place the certificate at a time outside the pinned log key validity',async()=>{
  const r=root();r.tlogs.find(l=>l.logId.keyId===entry(bundle()).logId.keyId).publicKey.validFor.start='2025-01-01T00:00:00Z';
  const result=await verifyTransparency(bundle(),r,{timestamps:0});
  assert.equal(result.passed,false);assert.equal(result.time,null);assert.ok(checks(result).includes('tlog.set'));
});
test('a SET cannot authenticate a changed DSSE signature or certificate',async()=>{
  const b=bundle();const s=Buffer.from(b.dsseEnvelope.signatures[0].sig,'base64');s[5]^=1;b.dsseEnvelope.signatures[0].sig=s.toString('base64');
  const r=await verifyTransparency(b,root(),{timestamps:0});assert.equal(r.passed,false);assert.equal(r.time,null);assert.ok(checks(r).includes('tlog.body'));
  const c=bundle();const cert=Buffer.from(c.verificationMaterial.certificate.rawBytes,'base64');cert[cert.length-5]^=1;c.verificationMaterial.certificate.rawBytes=cert.toString('base64');
  const q=await verifyTransparency(c,root(),{timestamps:0});assert.equal(q.passed,false);assert.equal(q.time,null);
});


test('official GitHub CLI provenance fixture from actions/attest-build-provenance verifies; one-byte SET mutant fails', async () => {
  const raw = readFileSync(new URL('./fixtures/github-cli-rekor1/bundle.sigstore.json', import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'), '88e35c3496fc9b9bd29629b69271bd32738e170f0d85a12d67da0c72c743f3bd');
  const b = JSON.parse(raw);
  const trusted = root();
  const verdict = await verifyTransparency(b, trusted, { timestamps: 0 });
  assert.equal(verdict.passed, true, JSON.stringify(verdict.reasons));
  assert.equal(verdict.time, '2024-05-24T19:14:24.000Z');
  assert.ok(verdict.checks.some(c => c.check === 'tlog.set' && c.passed));
  assert.deepEqual(await browserVerify(b, trusted, { timestamps: 0 }), verdict);
  assert.deepEqual(await consumerVerify(b, trusted, { timestamps: 0 }), verdict);
  const sig = Buffer.from(entry(b).inclusionPromise.signedEntryTimestamp, 'base64');
  sig[0] ^= 1;
  entry(b).inclusionPromise.signedEntryTimestamp = sig.toString('base64');
  const refused = await verifyTransparency(b, trusted, { timestamps: 0 });
  assert.equal(refused.passed, false);
  assert.equal(refused.time, null);
  assert.ok(checks(refused).includes('tlog.set'));
  assert.deepEqual(await browserVerify(b, trusted, { timestamps: 0 }), refused);
  assert.deepEqual(await consumerVerify(b, trusted, { timestamps: 0 }), refused);
});
