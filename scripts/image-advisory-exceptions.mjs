#!/usr/bin/env node
// Reads image advisory scan records and proposes entries for
// model/image-advisory-exceptions.json. It approves nothing and writes no file:
// a proposed entry lacks its approver, dates, evidence and tracking issue, and
// the gate refuses a list that holds one as printed.
//
//   node scripts/image-advisory-exceptions.mjs propose <scan.json>...
//
// A scan record is `.prism/cache/advisory-scans/sha256/<sdk image>/linux-<arch>.json`
// as `prismpm fetch --locked` writes it. Only `result` is trusted, after its
// digest is checked: every finding is derived from it again here, and the record
// is refused if its own findings disagree. crates/prismpm/src/supply_chain.rs and
// crates/prismpm/src/sdk/advisory_exceptions.rs hold the rules this repeats; the
// gate, not this script, decides whether an entry holds.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const scanSchema='prismpm/image-advisory-scan/2';
export const canonical=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)
 ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
export const sha=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const list=value=>Array.isArray(value)?value:[];
const text=value=>typeof value==='string'?value:'';
const strings=value=>list(value).filter(item=>typeof item==='string');
const unique=values=>[...new Set(values)].sort();

// The decimal forms Rust's f64 parser reads. `Number` alone would also read
// hexadecimal, blanks and padded text, which the gate does not.
const decimal=/^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
export function ratingIsRejected(rating){
 const value=rating.slice(rating.lastIndexOf(':')+1).toLowerCase();
 return value==='high'||value==='critical'||(decimal.test(value)&&Number.isFinite(Number(value))&&Number(value)>=7);
}
function vulnerabilityRatings(vulnerability){
 const ratings=list(vulnerability?.severity).filter(row=>typeof row?.type==='string'&&typeof row?.score==='string').map(row=>row.type+':'+row.score);
 for(const affected of list(vulnerability?.affected))if(typeof affected?.ecosystem_specific?.urgency==='string')ratings.push('vendor:'+affected.ecosystem_specific.urgency);
 if(text(vulnerability?.database_specific?.severity))ratings.push('vendor:'+vulnerability.database_specific.severity);
 return ratings;
}

const ecosystemParts=value=>{const [name,...release]=value.split(':');return{name,release:release.filter(part=>part!=='Pro'&&part!=='LTS')};};
// A record's ecosystem names the scanned one when the names agree and the
// releases do not disagree; `Pro` and `LTS` are not part of a release.
export function ecosystemMatches(scanned,recorded){
 const left=ecosystemParts(scanned),right=ecosystemParts(recorded);
 return left.name===right.name&&(left.release.length===0||right.release.length===0||canonical(left.release)===canonical(right.release));
}
const ubuntuPro=recorded=>{const [name,...rest]=recorded.split(':');return name==='Ubuntu'&&rest.includes('Pro');};

// Whether the records of one finding state a fixed version for its package:
// `no-fixed-version`, `pro-only-fix`, `fix-stated` or `unverifiable`, with the
// versions they state. See `fix_state` in advisory_exceptions.rs.
export function fixState(pkg,ids){
 const name=pkg?.package?.name,ecosystem=pkg?.package?.ecosystem,fixes=[];
 if(typeof name!=='string'||typeof ecosystem!=='string')return{state:'unverifiable',fixes};
 let stated=false,statedForPro=false,unverifiable=ids.length===0;
 for(const id of ids){
  const records=list(pkg.vulnerabilities).filter(record=>record?.id===id);
  if(records.length!==1){unverifiable=true;continue;}
  let applicable=0;
  for(const affected of list(records[0]?.affected)){
   const recorded=affected?.package?.ecosystem;
   if(affected?.package?.name!==name||typeof recorded!=='string'||!ecosystemMatches(ecosystem,recorded))continue;
   applicable+=1;const pro=ubuntuPro(recorded),ranges=list(affected.ranges);
   if(ranges.length===0)unverifiable=true;
   for(const range of ranges){
    const events=list(range?.events);
    if(events.length===0||(range?.type!=='ECOSYSTEM'&&range?.type!=='SEMVER'))unverifiable=true;
    for(const event of events){
     const keys=event&&typeof event==='object'&&!Array.isArray(event)?Object.keys(event).sort():[];
     for(const key of keys)if(key==='fixed'||key==='last_affected'||key==='limit')fixes.push({ecosystem:recorded,event:key,version:event[key]});
     if(pro&&keys.length===1&&keys[0]==='fixed'&&typeof event.fixed==='string'&&event.fixed.includes('esm'))statedForPro=true;
     else if(keys.some(key=>key==='fixed'||key==='last_affected'||key==='limit'))stated=true;
     else if(keys.length!==1||keys[0]!=='introduced'||typeof event.introduced!=='string')unverifiable=true;
    }
   }
  }
  if(applicable===0)unverifiable=true;
 }
 const state=stated||(statedForPro&&unverifiable)?'fix-stated':statedForPro?'pro-only-fix':unverifiable?'unverifiable':'no-fixed-version';
 return{state,fixes:unique(fixes.map(canonical)).map(row=>JSON.parse(row))};
}

// Every finding of a scan result as the gate derives it, before any exception.
// Each row also carries `fixes`, which the gate's rows do not.
export function findingRows(result){
 const rows=[];
 for(const source of list(result?.results)){
  const location=text(source?.source?.path),sourceType=text(source?.source?.type);
  for(const pkg of list(source?.packages)){
   const base={ecosystem:text(pkg?.package?.ecosystem),location,package:text(pkg?.package?.name),source_type:sourceType,version:text(pkg?.package?.version)};
   const row=(ids,ratings,extra)=>{
    const sorted=unique(ratings),rejected=sorted.some(ratingIsRejected),fix=fixState(pkg,ids);
    rows.push({finding:{...base,...extra,disposition:rejected?'rejected':'accepted',fix_state:fix.state,ratings:sorted,rejected},fixes:fix.fixes});
   };
   const groups=list(pkg?.groups);
   if(groups.length===0)for(const vulnerability of list(pkg?.vulnerabilities))
    row(typeof vulnerability?.id==='string'?[vulnerability.id]:[],vulnerabilityRatings(vulnerability),{id:vulnerability?.id??null});
   for(const group of groups){
    const ids=strings(group?.ids),ratings=text(group?.max_severity)?['scanner:'+group.max_severity]:[];
    for(const vulnerability of list(pkg?.vulnerabilities))if(typeof vulnerability?.id==='string'&&ids.includes(vulnerability.id))ratings.push(...vulnerabilityRatings(vulnerability));
    row(ids,ratings,{aliases:strings(group?.aliases),id:ids[0]??'',ids});
   }
  }
 }
 const order=({finding})=>[finding.ecosystem,finding.package,finding.version,finding.location,text(finding.id),canonical(finding)];
 const compare=(left,right)=>{const a=order(left),b=order(right);for(let index=0;index<a.length;index+=1)if(a[index]!==b[index])return a[index]<b[index]?-1:1;return 0;};
 return rows.sort(compare).filter((row,index,all)=>index===0||canonical(row.finding)!==canonical(all[index-1].finding));
}

// A record's own finding as it stood before the publisher's list was applied.
const beforeExceptions=({exception,...finding})=>finding.disposition==='excepted'?{...finding,disposition:'rejected',rejected:true}:finding;
const linkedModule=finding=>finding.source_type==='artifact'&&(finding.ecosystem==='Go'||finding.ecosystem==='crates.io');
const ownerSupplies=Object.freeze(['approved','approver','evidence','expires','tracking']);

export function readScan(path){
 const scan=JSON.parse(readFileSync(path,'utf8'));
 assert.equal(scan?.schema,scanSchema,path+': not a '+scanSchema+' record; run `prismpm fetch --locked` with this release');
 assert.equal(scan.subject_kind,'sdk-image',path+': exceptions apply to the SDK image only');
 assert.equal(sha(canonical(scan.result)),scan.result_digest,path+': result does not match its digest');
 const derived=findingRows(scan.result);
 assert.equal(canonical(list(scan.findings).map(beforeExceptions)),canonical(derived.map(row=>row.finding)),path+': the findings of the record disagree with its result; scan again');
 return{path,scan,rows:derived.map((row,index)=>({...row,recorded:scan.findings[index]}))};
}

// Sort every rejected finding of the given scans of one SDK image.
export function propose(scans){
 assert(scans.length>0,'at least one scan record');
 const [{scan:first}]=scans,platforms=scans.map(({scan})=>scan.platform);
 for(const {path,scan} of scans)assert(scan.subject===first.subject&&scan.reference===first.reference,path+': the records are of different images');
 assert.equal(new Set(platforms).size,platforms.length,'one record for each platform');
 const merged=new Map();
 for(const {scan,rows} of scans)for(const {finding,fixes,recorded} of rows){
  if(recorded.disposition==='accepted')continue;
  const key=canonical([beforeExceptions(recorded),recorded.exception??null]);
  if(!merged.has(key))merged.set(key,{finding,fixes,exception:recorded.exception??null,platforms:[]});
  merged.get(key).platforms.push(scan.platform);
 }
 const out={reference:first.reference,subject:first.subject,
  scans:scans.map(({path,scan})=>({path,platform:scan.platform,result_digest:scan.result_digest,exception_list_digest:scan.exception_list_digest,
   finding_count:scan.finding_count,rejected_count:scan.rejected_count,excepted_count:scan.excepted_count})),
  owner_supplies:ownerSupplies,candidates:[],fix_stated:[],unverifiable:[],excepted:[]};
 for(const {finding,fixes,exception,platforms:seen} of merged.values()){
  const named={advisory:finding.id,ids:finding.ids??[finding.id],aliases:finding.aliases??[],ecosystem:finding.ecosystem,package:finding.package,version:finding.version,
   location:finding.location,source_type:finding.source_type,platforms:seen.slice().sort(),ratings:finding.ratings};
  const entry=reason=>({advisory:finding.id,ecosystem:finding.ecosystem,location:finding.location,package:finding.package,platforms:named.platforms,reason,subject_kind:'sdk-image',version:finding.version});
  if(exception)out.excepted.push({...named,exception});
  else if(finding.fix_state==='no-fixed-version')out.candidates.push({entry:entry('no-fixed-version'),ids:named.ids,aliases:named.aliases,ratings:named.ratings});
  // The records show a fix for Ubuntu Pro alone. That no archive the image
  // build reaches serves it is the approver's statement, not this script's.
  else if(finding.fix_state==='pro-only-fix'&&finding.source_type==='os')out.candidates.push({entry:entry('no-fix-in-archive'),ids:named.ids,aliases:named.aliases,ratings:named.ratings,fixes});
  // A fix is stated. Fix it in the image; only a person can say that no
  // upstream release of a linked binary contains it (`no-upstream-release`).
  else if(finding.fix_state==='unverifiable')out.unverifiable.push(named);
  else out.fix_stated.push({...named,fix_state:finding.fix_state,fixes,linked_module:linkedModule(finding)});
 }
 const order=row=>canonical([(row.entry??row).ecosystem,(row.entry??row).package,(row.entry??row).version,(row.entry??row).location,(row.entry??row).advisory]);
 for(const key of ['candidates','fix_stated','unverifiable','excepted'])out[key].sort((left,right)=>order(left)<order(right)?-1:order(left)>order(right)?1:0);
 return out;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,...paths]=process.argv.slice(2);
 if(mode!=='propose'||paths.length===0){process.stderr.write('usage: image-advisory-exceptions.mjs propose <scan.json>...\n');process.exit(2);}
 try{process.stdout.write(JSON.stringify(propose(paths.map(readScan)),null,2)+'\n');}
 catch(error){process.stderr.write('image-advisory-exceptions: '+error.message+'\n');process.exit(1);}
}
