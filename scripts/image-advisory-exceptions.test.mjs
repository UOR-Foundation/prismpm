import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {canonical,ecosystemMatches,findingRows,fixState,propose,ratingIsRejected,readScan,scanSchema,sha} from './image-advisory-exceptions.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const script=join(root,'scripts/image-advisory-exceptions.mjs');
// One synthetic scan of an SDK image. The gate's own unit test
// `checked_in_scan_record_is_what_this_gate_derives` reads the same file, so
// the findings below are the ones crates/prismpm derives.
const fixturePath=join(root,'tests/data/image-advisory-scan.json');
const fixture=()=>JSON.parse(readFileSync(fixturePath,'utf8'));
const workspace=t=>{const directory=mkdtempSync(join(tmpdir(),'prismpm-advisory-exceptions-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));return directory;};
const write=(directory,name,scan)=>{const path=join(directory,name);writeFileSync(path,JSON.stringify(scan));return path;};
// Give a changed record the findings, counts and digest its result now implies.
const rebind=scan=>{const findings=findingRows(scan.result).map(row=>row.finding);
 return Object.assign(scan,{findings,finding_count:findings.length,rejected_count:findings.filter(row=>row.rejected).length,result_digest:sha(canonical(scan.result))});};

test('the shipped exception list is in normal form, within its cap, and compiled into the product',()=>{
 const bytes=readFileSync(join(root,'model/image-advisory-exceptions.json'),'utf8'),value=JSON.parse(bytes);
 assert.deepEqual(Object.keys(value),['exceptions','schema']);assert.equal(value.schema,'prismpm/image-advisory-exceptions/1');
 // The gate's cap, the list schema and the scan record's copy of the list agree, and the list is within it.
 const cap=Number(/const MAX_ENTRIES: usize = ([0-9]+);/.exec(readFileSync(join(root,'crates/prismpm/src/sdk/advisory_exceptions.rs'),'utf8'))?.[1]);
 assert(Array.isArray(value.exceptions)&&value.exceptions.length<=cap);
 assert.equal(bytes.replace(/\s/g,''),canonical(value),'sorted members, no duplicates');
 assert(readFileSync(join(root,'crates/prismpm/Cargo.toml'),'utf8').includes('"model/**"'));
 assert(readFileSync(join(root,'crates/prismpm/src/sdk/advisory_exceptions.rs'),'utf8').includes('include_bytes!("../../model/image-advisory-exceptions.json")'));
 // The list schema and the scan record's copy of an entry are one definition.
 const listSchema=JSON.parse(readFileSync(join(root,'schemas/image-advisory-exceptions.schema.json'),'utf8'));
 const fetchSchema=JSON.parse(readFileSync(join(root,'schemas/fetch-result.schema.json'),'utf8'));
 assert.deepEqual(listSchema.$defs.exception,fetchSchema.$defs.exception);
 assert.equal(listSchema.properties.exceptions.maxItems,cap);assert.equal(fetchSchema.$defs.exceptionList.properties.exceptions.maxItems,cap);
 assert.equal(fetchSchema.$defs.imageAdvisory.properties.schema.const,scanSchema);
 assert.equal(fetchSchema.$defs.imageAdvisory.properties.policy.const,fixture().policy);
 // This file runs with the repository's other script tests.
 assert(readFileSync(join(root,'xtask/src/main.rs'),'utf8').includes('"scripts/image-advisory-exceptions.test.mjs",'));
});

test('findings are derived from the bound result exactly as the gate records them',()=>{
 const scan=fixture(),rows=findingRows(scan.result);
 assert.deepEqual(rows.map(row=>row.finding),scan.findings);
 assert.equal(scan.finding_count,13);assert.equal(scan.rejected_count,11);assert.equal(sha(canonical(scan.result)),scan.result_digest);
 assert.deepEqual(rows.map(({finding})=>[finding.id,finding.location,finding.disposition,finding.fix_state]),[
  ['GO-0000-0002','/usr/local/bin/tool-a','rejected','fix-stated'],
  ['GHSA-0000-0000-0011','/usr/local/bin/tool-a','rejected','fix-stated'],
  ['GO-0000-0001','/usr/local/bin/tool-a','rejected','no-fixed-version'],
  ['GO-0000-0001','/usr/local/bin/tool-b','rejected','no-fixed-version'],
  ['GHSA-0000-0000-0010','/usr/local/bin/tool-a','rejected','fix-stated'],
  ['UBUNTU-CVE-0000-0005','/var/lib/dpkg/status','rejected','fix-stated'],
  ['UBUNTU-CVE-0000-0006','/var/lib/dpkg/status','accepted','no-fixed-version'],
  ['UBUNTU-CVE-0000-0003','/var/lib/dpkg/status','rejected','no-fixed-version'],
  ['UBUNTU-CVE-0000-0012','/var/lib/dpkg/status','rejected','unverifiable'],
  ['UBUNTU-CVE-0000-0004','/var/lib/dpkg/status','rejected','pro-only-fix'],
  ['UBUNTU-CVE-0000-0007','/var/lib/dpkg/status','accepted','no-fixed-version'],
  ['GHSA-0000-0000-0008','/opt/tool/node_modules/.package-lock.json','rejected','unverifiable'],
  ['GHSA-0000-0000-0009','/opt/tool/node_modules/.package-lock.json','rejected','no-fixed-version'],
 ]);
});

test('ratings, ecosystems and fix states follow the gate, value by value',()=>{
 for(const [rating,rejected] of [['scanner:7.0',true],['scanner:6.9',false],['vendor:HIGH',true],['vendor:critical',true],['vendor:medium',false],['scanner:7',true],['scanner:1e1',true],
  ['scanner:+7.5',true],['scanner:0x10',false],['scanner: 9.8',false],['scanner:',false],['scanner:NaN',false],['scanner:Infinity',false],['CVSS_V3:CVSS:3.1/AV:N/A:H',false]])
  assert.equal(ratingIsRejected(rating),rejected,rating);
 for(const [scanned,recorded,matches] of [['Go','Go',true],['Ubuntu:24.04','Ubuntu:24.04:LTS',true],['Ubuntu:24.04','Ubuntu:Pro:24.04:LTS',true],['Ubuntu:24.04','Ubuntu:22.04:LTS',false],
  ['Ubuntu:24.04','Ubuntu:Pro:FIPS-updates:24.04:LTS',false],['Ubuntu:24.04','Ubuntu',true],['Debian','Debian:12',true],['Debian:12','Debian:13',false],['Debian:12','Ubuntu:12',false],['npm','Go',false]])
  assert.equal(ecosystemMatches(scanned,recorded),matches,scanned+' '+recorded);
 const affected=(ecosystem,events)=>({package:{ecosystem,name:'glibc'},ranges:[{type:'ECOSYSTEM',events}]});
 const pkg=rows=>({package:{ecosystem:'Ubuntu:24.04',name:'glibc',version:'2.39'},vulnerabilities:[{id:'UBUNTU-CVE-1',affected:rows}]});
 const open=affected('Ubuntu:24.04:LTS',[{introduced:'0'}]),pro=affected('Ubuntu:Pro:24.04:LTS',[{introduced:'0'},{fixed:'2.39+esm1'}]);
 for(const [rows,state] of [
  [[open],'no-fixed-version'],[[open,affected('Ubuntu:22.04:LTS',[{introduced:'0'},{fixed:'2.35-1'}])],'no-fixed-version'],
  [[open,pro],'pro-only-fix'],[[pro],'pro-only-fix'],[[affected('Ubuntu:Pro:24.04:LTS',[{introduced:'0'}])],'no-fixed-version'],
  [[affected('Ubuntu:Pro:24.04:LTS',[{introduced:'0'},{fixed:'2.39-0ubuntu8.1'}])],'fix-stated'],
  [[affected('Ubuntu:Pro:24.04:LTS',[{introduced:'0'},{last_affected:'2.39+esm1'}])],'fix-stated'],
  [[affected('Ubuntu:Pro:24.04:LTS',[{introduced:'0'},{fixed:'2.39+esm1',limit:'3'}])],'fix-stated'],
  [[affected('Ubuntu:24.04:LTS',[{introduced:'0'},{fixed:'2.39-0ubuntu8.1'}]),pro],'fix-stated'],
  [[{package:{ecosystem:'Ubuntu:24.04:LTS',name:'glibc'},versions:['2.39']},pro],'fix-stated'],
  [[open,affected('Ubuntu:Pro:FIPS-updates:24.04:LTS',[{introduced:'0'},{fixed:'2.39-0ubuntu8.1+fips1'}])],'no-fixed-version'],
  [[affected('Ubuntu:24.04:LTS',[{introduced:'0'},{last_affected:'2.39'}])],'fix-stated'],[[affected('Ubuntu:24.04:LTS',[{introduced:'0'},{limit:'3'}])],'fix-stated'],
  [[affected('Ubuntu:22.04:LTS',[{introduced:'0'}])],'unverifiable'],[[],'unverifiable'],[[{package:{ecosystem:'Ubuntu:24.04:LTS',name:'glibc'},versions:['2.39']}],'unverifiable'],
  [[{package:{ecosystem:'Ubuntu:24.04:LTS',name:'glibc'},ranges:[{type:'GIT',events:[{introduced:'0'}]}]}],'unverifiable'],
  [[affected('Ubuntu:24.04:LTS',[])],'unverifiable'],[[affected('Ubuntu:24.04:LTS',[{introduced:'0',note:'x'}])],'unverifiable'],
 ])assert.equal(fixState(pkg(rows),['UBUNTU-CVE-1']).state,state,JSON.stringify(rows));
 assert.equal(fixState(pkg([open]),[]).state,'unverifiable');assert.equal(fixState(pkg([open]),['CVE-ABSENT']).state,'unverifiable');
 const twice=pkg([open]);twice.vulnerabilities.push(structuredClone(twice.vulnerabilities[0]));assert.equal(fixState(twice,['UBUNTU-CVE-1']).state,'unverifiable');
 assert.deepEqual(fixState(pkg([open,pro]),['UBUNTU-CVE-1']).fixes,[{ecosystem:'Ubuntu:Pro:24.04:LTS',event:'fixed',version:'2.39+esm1'}]);
});

test('propose sorts rejected findings by what the scan result shows and approves nothing',t=>{
 const directory=workspace(t),amd64=fixture();
 // The other platform ships one binary fewer and has one finding of its own.
 const arm64=structuredClone(amd64);arm64.platform='linux/arm64';arm64.result.results=arm64.result.results.filter(row=>row.source.path!=='/usr/local/bin/tool-b');
 arm64.result.results[1].packages.push({package:{ecosystem:'Ubuntu:24.04',name:'pkg-arm',version:'7.0-1'},
  vulnerabilities:[{id:'UBUNTU-CVE-0000-0013',affected:[{package:{ecosystem:'Ubuntu:24.04:LTS',name:'pkg-arm'},ranges:[{type:'ECOSYSTEM',events:[{introduced:'0'}]}]}]}],
  groups:[{ids:['UBUNTU-CVE-0000-0013'],aliases:['CVE-0000-0013','UBUNTU-CVE-0000-0013'],max_severity:'9.0'}]});
 rebind(arm64);
 const out=propose([readScan(write(directory,'linux-amd64.json',amd64)),readScan(write(directory,'linux-arm64.json',arm64))]);
 assert.equal(out.subject,amd64.subject);assert.deepEqual(out.scans.map(row=>[row.platform,row.rejected_count]),[['linux/amd64',11],['linux/arm64',11]]);
 const both=['linux/amd64','linux/arm64'],entry=(advisory,ecosystem,location,pkg,platforms,reason,version)=>({advisory,ecosystem,location,package:pkg,platforms,reason,subject_kind:'sdk-image',version});
 assert.deepEqual(out.candidates.map(row=>row.entry),[
  entry('GO-0000-0001','Go','/usr/local/bin/tool-a','example.test/unfixed',both,'no-fixed-version','1.0.0'),
  entry('GO-0000-0001','Go','/usr/local/bin/tool-b','example.test/unfixed',['linux/amd64'],'no-fixed-version','1.0.0'),
  entry('UBUNTU-CVE-0000-0013','Ubuntu:24.04','/var/lib/dpkg/status','pkg-arm',['linux/arm64'],'no-fixed-version','7.0-1'),
  entry('UBUNTU-CVE-0000-0003','Ubuntu:24.04','/var/lib/dpkg/status','pkg-open',both,'no-fixed-version','1.0-1'),
  entry('UBUNTU-CVE-0000-0004','Ubuntu:24.04','/var/lib/dpkg/status','pkg-pro',both,'no-fix-in-archive','2.0-1'),
  entry('GHSA-0000-0000-0009','npm','/opt/tool/node_modules/.package-lock.json','example-ungrouped',both,'no-fixed-version','2.0.0'),
 ]);
 // A candidate is not an entry: the gate refuses a list missing any of these.
 assert.deepEqual(out.owner_supplies,['approved','approver','evidence','expires','tracking']);
 for(const row of out.candidates)for(const key of out.owner_supplies)assert(!Object.hasOwn(row.entry,key));
 assert.deepEqual(out.candidates[4].fixes,[{ecosystem:'Ubuntu:Pro:24.04:LTS',event:'fixed',version:'2.0-1ubuntu0.1~esm1'}]);
 // A stated fix is never proposed; whether a linked module qualifies for the
 // attested reason is a person's call.
 assert.deepEqual(out.fix_stated.map(row=>[row.advisory,row.linked_module,row.fixes.map(fix=>fix.version)]),[
  ['GO-0000-0002',true,['1.3.0']],['GHSA-0000-0000-0011',true,['2.0.1']],['GHSA-0000-0000-0010',true,['0.5.0']],['UBUNTU-CVE-0000-0005',false,['3.0-1ubuntu0.2']]]);
 assert.deepEqual(out.unverifiable.map(row=>row.advisory),['UBUNTU-CVE-0000-0012','GHSA-0000-0000-0008']);
 assert.deepEqual(out.excepted,[]);
 // Accepted and unrated findings appear nowhere.
 assert(!JSON.stringify(out).includes('UBUNTU-CVE-0000-0006')&&!JSON.stringify(out).includes('UBUNTU-CVE-0000-0007'));

 // A finding the record already shows as excepted is reported with its entry.
 const covered=structuredClone(amd64),index=covered.findings.findIndex(row=>row.id==='UBUNTU-CVE-0000-0003');
 const named={...entry('UBUNTU-CVE-0000-0003','Ubuntu:24.04','/var/lib/dpkg/status','pkg-open',['linux/amd64'],'no-fixed-version','1.0-1'),approved:'2026-12-23',approver:'owner',evidence:'https://example.test/a',expires:'2027-01-22',tracking:'https://github.com/UOR-Foundation/prismpm/issues/1'};
 Object.assign(covered.findings[index],{disposition:'excepted',exception:named,rejected:false});covered.rejected_count-=1;covered.excepted_count=1;
 const again=propose([readScan(write(directory,'covered.json',covered))]);
 assert.deepEqual(again.excepted.map(row=>[row.advisory,row.exception.expires]),[['UBUNTU-CVE-0000-0003','2027-01-22']]);
 assert(!again.candidates.some(row=>row.entry.advisory==='UBUNTU-CVE-0000-0003'));
});

test('propose refuses records it cannot bind to their result or to the SDK image',t=>{
 const directory=workspace(t);let count=0;
 const refused=(mutation,pattern)=>{const scan=fixture();mutation(scan);assert.throws(()=>readScan(write(directory,'scan-'+(count+=1)+'.json',scan)),pattern);};
 refused(scan=>scan.schema='prismpm/image-advisory-scan/1',/not a prismpm\/image-advisory-scan\/2 record/);
 refused(scan=>scan.subject_kind='component-image',/SDK image only/);
 refused(scan=>scan.result.results.pop(),/does not match its digest/);
 refused(scan=>{scan.result.results.pop();scan.result_digest=sha(canonical(scan.result));},/disagree with its result/);
 refused(scan=>scan.findings[0].rejected=false,/disagree with its result/);
 refused(scan=>scan.findings[2].fix_state='fix-stated',/disagree with its result/);
 refused(scan=>scan.findings[2].location='/usr/local/bin/other',/disagree with its result/);
 refused(scan=>scan.findings.pop(),/disagree with its result/);
 const other=fixture();other.subject='sha256:'+'9'.repeat(64);
 assert.throws(()=>propose([readScan(fixturePath),readScan(write(directory,'other.json',other))]),/different images/);
 assert.throws(()=>propose([readScan(fixturePath),readScan(fixturePath)]),/one record for each platform/);
 assert.throws(()=>propose([]),/at least one scan record/);
});

test('the scanner output allowance and the kept result are stated once and change no finding',()=>{
 const source=readFileSync(join(root,'crates/prismpm/src/supply_chain.rs'),'utf8'),spec=readFileSync(join(root,'SPEC.md'),'utf8').replace(/\s+/g,' ');
 assert(source.includes('const IMAGE_SCAN_OUTPUT_LIMIT: usize = 1024 * 1024 * 1024;'));
 assert.equal(source.match(/IMAGE_SCAN_OUTPUT_LIMIT/g).length,2,'one definition and one use');
 assert.match(source,/"osv-image-scan",[\s\S]{0,900}"900s",\s+IMAGE_SCAN_OUTPUT_LIMIT,/);
 assert(spec.includes('PrismPM accepts at most 1 GiB of scanner output for one image platform.'));
 // Exactly two members are removed, and only after the scanner result is parsed.
 const body=source.slice(source.indexOf('fn drop_unread_enumerations('),source.indexOf('\nfn finding_rows('));
 assert.deepEqual(body.match(/\.remove\("[a-z_]+"\)/g),['.remove("versions")','.remove("binaries")']);
 assert.match(source,/let mut result: Value = serde_json::from_str\(&scan\.stdout\)[\s\S]{0,400}drop_unread_enumerations\(&mut result\);/);
 assert(spec.includes('the `versions` of each `affected` entry and the `binaries` of its `ecosystem_specific`'));
 // Neither enumeration decides a finding: with or without them the fixture's findings are the same.
 const scan=fixture(),before=canonical(findingRows(scan.result));let entries=0;
 for(const source of scan.result.results)for(const row of source.packages)for(const record of row.vulnerabilities??[])for(const affected of record.affected??[]){
  entries+=1;affected.versions=['0','1'];affected.ecosystem_specific={...affected.ecosystem_specific,binaries:[{binary_name:'x',binary_version:'1'}]};}
 assert(entries>0);assert.equal(canonical(findingRows(scan.result)),before);
});

test('the command prints the proposal and fails closed on a bad record',t=>{
 const directory=workspace(t),run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8'});
 const good=run('propose',fixturePath);assert.equal(good.status,0,good.stderr);
 assert.deepEqual(JSON.parse(good.stdout),JSON.parse(JSON.stringify(propose([readScan(fixturePath)]))));
 const broken=fixture();broken.result_digest='sha256:'+'0'.repeat(64);
 const bad=run('propose',write(directory,'broken.json',broken));assert.equal(bad.status,1);assert.equal(bad.stdout,'');assert.match(bad.stderr,/does not match its digest/);
 for(const args of [[],['propose'],['approve',fixturePath]]){const usage=run(...args);assert.equal(usage.status,2);assert.match(usage.stderr,/^usage: /);}
});
