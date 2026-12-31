import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { logFirst } from './log-first.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trialfuse.js');
const INIT = ['init','--version','2','--project','field-round2','--scope','local validation','--question','Q','--proof','P','--test','T','--baseline-method','B','--metric','points','--direction','higher','--min-score','0','--max-score','100','--min-gain','15','--too-small','5','--drop-mode','gain','--max-overhead','2','--require-cost','no','--require-evidence','yes','--aggregation','one pair','--validity-checks','control','--opportunity','one','--min-exposure','1','--max-hours','2h','--max-usd','0','--max-extend-hours','0','--max-extend-usd','0','--max-extend-days','0','--follow-up','none','--drop-if','harm','--reopen-when','new','--next-investment','review'];
const SCORE = ['result','--baseline','50','--with-it','80','--baseline-time','10','--with-it-time','10','--used','yes','--validity','valid','--validity-reason','control agreed','--assigned','1','--completed','1','--evidence','proof.txt','--note','pair'];
const set = (args, flag, value) => args.map((x,i) => args[i-1] === flag ? value : x);
let cwd;
const run = (args, opts={}) => { logFirst(BIN,cwd,args); return spawnSync(process.execPath, [BIN,...args], {cwd,encoding:'utf8',maxBuffer:4*1024*1024,...opts}); };
const ok = args => { const r=run(args); assert.equal(r.status,0,r.stdout+r.stderr);return r; };
const state = async () => JSON.parse(await readFile(join(cwd,'trialfuse.json'),'utf8'));
async function calibration(){ await writeFile(join(cwd,'proof.txt'),'proof'); ok(['calibrate','--status','pass','--note','control','--evidence','proof.txt']); }
function asyncRun(args, {env=process.env, delay=0}={}) {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,args,{cwd,env,stdio:['ignore','pipe','pipe']});
    let out='',err=''; child.stderr.on('data',d=>err+=d);
    // Attach the listener immediately: on Windows child exit may resume stdio
    // before a delayed listener is installed, discarding otherwise valid output.
    if(delay) child.stdout.pause();
    child.stdout.on('data',d=>out+=d);
    if(delay) setTimeout(()=>child.stdout.resume(),delay);
    child.on('error',reject); child.on('close',status=>resolve({status,out,err}));
  });
}

describe('0.2.1 field round robustness', () => {
  beforeEach(async()=>{cwd=await mkdtemp(join(tmpdir(),'trialfuse-round2-'));});
  afterEach(async()=>{await rm(cwd,{recursive:true,force:true});});

  it('does not silently round a score into a winning gain or accept an unrepresentable threshold',async()=>{
    const init=set(set(set(INIT,'--max-score','8590000010'),'--min-gain','0.000002'),'--too-small','0');
    assert.equal(run(set(init,'--max-score','8590000000.000001')).status,4);
    ok(init); await calibration(); ok(['log','1m']);
    const before=await readFile(join(cwd,'trialfuse.json'),'utf8');
    const bad=run(set(set(SCORE,'--baseline','8590000000'),'--with-it','8590000000.000001'));
    assert.equal(bad.status,4,bad.stdout+bad.stderr); assert.match(bad.stderr,/cannot be stored exactly/);
    assert.equal(await readFile(join(cwd,'trialfuse.json'),'utf8'),before);
    ok(set(set(SCORE,'--baseline','8590000000'),'--with-it','8590000000.000002'));
    assert.equal(run(['check']).status,0);
  });

  it('refuses non-roundtrippable cents and time before changing state',async()=>{
    assert.equal(run(set(INIT,'--max-usd','85900000000000.01')).status,4);
    ok(INIT);await calibration();ok(['log','1m']);
    const before=await readFile(join(cwd,'trialfuse.json'),'utf8');
    for(const args of [ ['log','1m','--usd','85900000000000.01'],set(SCORE,'--baseline-time','8590000000.000001') ]){
      const r=run(args);assert.equal(r.status,4,r.stdout+r.stderr);assert.match(r.stderr,/cannot be stored exactly/);
      assert.equal(await readFile(join(cwd,'trialfuse.json'),'utf8'),before);
    }
  });

  it('a failed calibration visibly consumes an invalid attempt',async()=>{
    ok(INIT); ok(['log','1m']); const r=ok(['calibrate','--status','fail','--note','control disagreed']);
    assert.match(r.stdout,/Trial: INVALID; Calibration failed: control disagreed.*attempt is used/);
    assert.equal(run(['check']).status,5);
  });

  it('writes a complete receipt even when its pipe reader is slow',async()=>{
    ok(INIT);
    // Large but well-formed state fixture, without platform argv-size limits.
    const initial=await state();
    initial.spend=[{at:initial.createdAt,hours:1/60,usd:0,note:'x'.repeat(1_000_000)}];
    await writeFile(join(cwd,'trialfuse.json'),JSON.stringify(initial));
    const expected=ok(['receipt']).stdout;
    const piped=await asyncRun([BIN,'receipt'],{delay:250});
    assert.equal(piped.status,0,piped.err); assert.deepEqual(JSON.parse(piped.out),JSON.parse(expected));
  });

  it('rejects non-regular evidence promptly and warns on a historical file replaced by a FIFO', {skip:process.platform==='win32'}, async()=>{
    ok(INIT);
    const fifo=join(cwd,'proof.txt');
    assert.equal(spawnSync('mkfifo',[fifo]).status,0);
    const before=await readFile(join(cwd,'trialfuse.json'),'utf8');
    const rejected=run(['calibrate','--status','pass','--note','control','--evidence','proof.txt'],{timeout:3000});
    assert.equal(rejected.status,4,rejected.stdout+rejected.stderr);assert.match(rejected.stderr,/regular file/);
    assert.equal(await readFile(join(cwd,'trialfuse.json'),'utf8'),before);
    await rm(fifo);await calibration();ok(SCORE); const terminal=await readFile(join(cwd,'trialfuse.json'),'utf8');
    await rm(fifo);assert.equal(spawnSync('mkfifo',[fifo]).status,0);
    const check=run(['check'],{timeout:3000});assert.equal(check.status,0,check.stderr);assert.match(check.stdout,/Evidence file unreadable/);
    assert.equal(await readFile(join(cwd,'trialfuse.json'),'utf8'),terminal);
  });

  it('does not recommend starting a historical KEEP investment when its evidence is missing',async()=>{
    ok(INIT);await calibration();ok(SCORE);
    const before=await readFile(join(cwd,'trialfuse.json'),'utf8');
    assert.equal(JSON.parse(ok(['receipt']).stdout).next,'review');
    await rm(join(cwd,'proof.txt'));
    const receipt=JSON.parse(ok(['receipt']).stdout);
    assert.equal(receipt.action,'KEEP');assert.match(receipt.next,/do not start the next investment until resolved/);
    assert.equal(await readFile(join(cwd,'trialfuse.json'),'utf8'),before);
    await writeFile(join(cwd,'proof.txt'),'proof');
    assert.equal(JSON.parse(ok(['receipt']).stdout).next,'review');
  });

  it('two stale-lock recoverers cannot lose either successful budget log',async()=>{
    ok(INIT);
    // Delay actual filesystem operations to reproduce the stale-removal race.
    // No file contents, arguments, return values or error codes are changed.
    const scheduler=join(cwd,'scheduler.mjs');
    await writeFile(scheduler, SCHEDULER);
    await writeFile(join(cwd,'trialfuse.json.lock'),JSON.stringify({pid:2147483647,at:0,token:'dead'}));
    const results=await Promise.all(['a','b'].map(role=>asyncRun(['--import',pathToFileURL(scheduler).href,BIN,'log','1m','--note',role],{env:{...process.env,TF_ROLE:role}})));
    for(const r of results) assert.equal(r.status,0,r.out+r.err);
    assert.deepEqual((await state()).spend.map(x=>x.note).sort(),['a','b']);
    assert.equal(JSON.parse(ok(['receipt']).stdout).spent.minutes,2);
  });
});

const SCHEDULER = "// Test-only scheduler: delays unmodified filesystem calls to reproduce a legal\n// interleaving. Does not alter their arguments, results, or errors.\nimport fs from 'node:fs/promises';\nimport { syncBuiltinESMExports } from 'node:module';\nimport { basename } from 'node:path';\nconst role = process.env.TF_ROLE;\nconst base = process.cwd();\nconst orig = { readFile: fs.readFile, unlink: fs.unlink, rename: fs.rename, open: fs.open, writeFile: fs.writeFile, access: fs.access };\nconst signal = s => orig.writeFile(base + \"/\" + s, 'ready');\nasync function exists(s) { try { await orig.access(base + \"/\" + s); return true; } catch { return false; } }\nasync function wait(...signals) {\n const until=Date.now()+1500;\n while(Date.now()<until){\n  for(const s of signals) if(await exists(s)) return;\n  await new Promise(r=>setTimeout(r,10));\n }\n}\nlet recovered=false, captured=false;\nfs.unlink=async function(path,...args){\n if(basename(String(path))==='trialfuse.json.lock' && !recovered){\n   recovered=true;\n   await signal(role+'-stale-checked');\n   if(role==='a') await wait('b-stale-checked','b-guard-blocked');\n   else await wait('a-read','a-guard-blocked');\n }\n return orig.unlink(path,...args);\n};\nasync function afterStateRead(path,out){\n if(basename(String(path))==='trialfuse.json' && !captured){\n   captured=true;\n   await signal(role+'-read');\n   await wait(role==='a'?'b-read':'a-saved','a-guard-blocked','b-guard-blocked');\n }\n return out;\n}\nfs.readFile=async function(path,...args){ return afterStateRead(path,await orig.readFile(path,...args)); };\nfs.open=async function(path,...args){\n let handle;\n try { handle=await orig.open(path,...args); }\n catch(err) {\n  // A real EEXIST from the new exclusive recovery guard proves that the\n  // other recoverer cannot reach its stale unlink yet. Release that barrier\n  // rather than forcing a correct implementation to wait until lock timeout.\n  if(basename(String(path))==='trialfuse.json.lock.recover' && err.code==='EEXIST') await signal(role+'-guard-blocked');\n  throw err;\n }\n if(basename(String(path))==='trialfuse.json'){\n   const original=handle.readFile.bind(handle);\n   handle.readFile=async (...xs)=>afterStateRead(path,await original(...xs));\n }\n return handle;\n};\nfs.rename=async function(from,to,...args){\n const out=await orig.rename(from,to,...args);\n if(role==='a' && basename(String(to))==='trialfuse.json') await signal('a-saved');\n return out;\n};\nsyncBuiltinESMExports();\n";
