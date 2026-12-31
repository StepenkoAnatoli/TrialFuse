import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { logFirst } from './log-first.js';

const BIN=join(dirname(fileURLToPath(import.meta.url)),'..','bin','trialfuse.js');
const INIT=['init','--version','2','--project','accounting','--scope','local','--question','Q','--proof','P','--test','T','--baseline-method','B','--metric','points','--direction','higher','--min-score','0','--max-score','100','--min-gain','15','--too-small','5','--drop-mode','gain','--max-overhead','2','--require-cost','no','--require-evidence','yes','--aggregation','one pair','--validity-checks','control','--opportunity','one','--min-exposure','1','--max-hours','2m','--max-usd','0.10','--max-extend-hours','0','--max-extend-usd','0','--max-extend-days','0','--follow-up','none','--drop-if','harm','--reopen-when','new','--next-investment','review'];
const WIN=['result','--baseline','50','--with-it','80','--baseline-time','1','--with-it-time','1','--used','yes','--validity','valid','--validity-reason','control passed','--assigned','1','--completed','1','--evidence','proof.txt','--note','pair'];
const set=(args,flag,value)=>args.includes(flag)?args.map((x,i)=>args[i-1]===flag?value:x):[...args,flag,value];
const strip=(args,flags)=>args.filter((x,i)=>!flags.includes(x)&&!flags.includes(args[i-1]));
const v1=strip(INIT,['--version','--scope','--baseline-method','--drop-mode','--require-evidence','--validity-checks','--opportunity','--min-exposure','--follow-up','--reopen-when','--next-investment']);
const v1mid=strip(set(WIN,'--with-it','60'),['--validity','--validity-reason','--assigned','--completed','--evidence']);
let cwd;
const run=(args,d=cwd)=>{logFirst(BIN,d,args);return spawnSync(process.execPath,[BIN,...args],{cwd:d,encoding:'utf8'});};
const ok=(args,d=cwd)=>{const r=run(args,d);assert.equal(r.status,0,r.stdout+r.stderr);return r;};
const raw=(d=cwd)=>readFile(join(d,'trialfuse.json'),'utf8');
const receipt=(d=cwd)=>JSON.parse(ok(['receipt'],d).stdout);
async function cal(d=cwd){await writeFile(join(d,'proof.txt'),'proof');ok(['calibrate','--status','pass','--note','control','--evidence','proof.txt'],d);}

describe('accounting and numeric boundaries from the next 50',()=>{
 beforeEach(async()=>{cwd=await mkdtemp(join(tmpdir(),'trialfuse-round3-'));});
 afterEach(async()=>{await rm(cwd,{recursive:true,force:true});});
 it('records a cost-only bill at the exact time cap before the result, blocking an over-budget KEEP',async()=>{
  ok(INIT);await cal();ok(['log','2m']);
  assert.equal(receipt().actionIsPreview,true);
  assert.match(ok(['log','0m','--usd','0.11','--note','bill arrived']).stdout,/Budget exceeded/);
  assert.equal(receipt().spent.minutes,2);assert.equal(receipt().spent.cents,11);
  assert.equal(run(WIN).status,4);assert.equal(run(['check']).status,5);
  const before=await raw();assert.equal(run(['log','0m','--usd','0.01']).status,4);assert.equal(await raw(),before);
 });
 it('allows separately recorded exact-cap proof without fictitious minutes or zero-zero entries',async()=>{
  ok(INIT);await cal();assert.equal(run(['log','0m','--usd','0']).status,4);
  ok(['log','0m','--usd','0.05']);ok(['log','2m']);
  assert.match(ok(['log','0m','--usd','0.05']).stdout,/Budget reached/);
  ok(WIN);assert.equal(run(['check']).status,0);const r=receipt();assert.equal(r.spent.minutes,2);assert.equal(r.spent.cents,10);
  const before=await raw();assert.equal(run(['log','0m','--usd','0.01']).status,4);assert.equal(await raw(),before);
 });
 it('refuses a combined extension that rounds the frozen money cap upward',async()=>{
  const init=set(set(set(set(INIT,'--max-hours','10m'),'--max-usd','70368744177664'),'--max-extend-usd','0.01'),'--follow-up','repair');
  ok(init);await cal();ok(set(WIN,'--with-it','60'));assert.equal(run(['check']).status,3);
  const before=await raw();const bad=run(['extend','--eligible','yes','--reason','repair','--usd','0.01']);
  assert.equal(bad.status,4,bad.stdout+bad.stderr);assert.match(bad.stderr,/Combined budget USD cannot be stored exactly/);assert.equal(await raw(),before);
  ok(['extend','--eligible','yes','--reason','repair without extra funds']);await cal();ok(['log','1m']);ok(WIN);assert.equal(run(['check']).status,0);
 });
 it('refuses an aggregate spend that cannot round-trip before writing a broken spend receipt',async()=>{
  ok(set(set(INIT,'--max-hours','10m'),'--max-usd','70368744177664.02'));await cal();ok(['log','1m','--usd','70368744177664']);
  const before=await raw();const bad=run(['log','1m','--usd','0.01']);
  assert.equal(bad.status,4,bad.stdout+bad.stderr);assert.match(bad.stderr,/Total spend USD cannot be stored exactly/);assert.equal(await raw(),before);
  // If real accounting cannot be represented, stop: no pretend proof.
  ok(['park','--reason','Actual meter cannot be represented exactly']);assert.equal(run(['check']).status,5);
 });
 it('legacy fractional extension-day inputs cannot produce unreadable state',async()=>{
  const init=set(set(v1,'--max-hours','1h'),'--max-extend-days','1');
  for(const bad of ['0.5','1.000000000000000000001']) assert.equal(run(set(init,'--max-extend-days',bad)).status,4);
  await assert.rejects(raw(),{code:'ENOENT'});
  ok(init);ok(v1mid);assert.equal(run(['check']).status,3);
  const before=await raw();const extend=run(['extend','--days','0.5','--reason','repair']);assert.equal(extend.status,4,extend.stdout+extend.stderr);assert.equal(await raw(),before);
  ok(['extend','--days','1.0','--reason','repair']);assert.equal(run(['check']).status,3);
 });
 it('rejects a decimal hour which rounds to a whole minute but is not mathematically exact',async()=>{
  ok(set(INIT,'--max-hours','30m'));const before=await raw();
  for(const text of ['0.19999999999999998','0.3333333333333333333']){const r=run(['log',text]);assert.equal(r.status,4,r.stdout+r.stderr);assert.match(r.stderr,/whole minutes/);}
  assert.equal(await raw(),before);ok(['log','12m']);assert.equal(receipt().spent.minutes,12);
 });
});
