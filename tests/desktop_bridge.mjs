/** Exercise the real DSH backend queue and navigation receipt without a model or desktop. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { apply } from '../addon/content/adapters/dsh/index.mjs';
const root = await mkdtemp(join(tmpdir(), 'zhi-dsh-'));
const routes = new Map(), disposers = [], calls = [];
let ctx = {
  connection: {fetch: {register(route) { routes.set(route.path, route.fetch); return () => routes.delete(route.path); }}},
  effect(factory) { let cleanup = factory(); if (typeof cleanup === 'function') disposers.push(cleanup); },
  workspaceController: {async create(input) { calls.push(input); return {created: true, workspace: {workspaceId: 'workspace-1'}}; }, async rename() {}},
  sessionController: {async create(input) { calls.push(input); return {sessionId: input.sessionId}; }, async rename() {}},
};
async function until(check) {
  for (let i=0;i<150;i++) { let value = await check(); if (value) return value; await new Promise(r=>setTimeout(r,20)); }
  throw new Error('Bridge response timed out');
}
try {
  const queue = join(root, 'queue'), workspace = join(root, 'paper');await mkdir(workspace);
  await writeFile(join(workspace, 'paper.pdf'), '%PDF-1.7');await writeFile(join(workspace, 'metadata.json'), '{}');
  await writeFile(join(workspace, 'context.json'), JSON.stringify({schema_version:2,sources:[
    {kind:'pdf',path:join(workspace,'paper.pdf')},{kind:'metadata',path:join(workspace,'metadata.json')}]}));
  await apply(ctx, {directory:queue});
  const status = JSON.parse(await readFile(join(queue,'status.json'),'utf8'));
  async function request(data) {
    let id=randomUUID(), request={id,instance:status.instance,expires:Date.now()+5000,...data};
    let target=join(queue,'requests',id+'.json');await writeFile(target+'.tmp',JSON.stringify(request));await rename(target+'.tmp',target);
    return {id, result:()=>until(async()=>{try{return JSON.parse(await readFile(join(queue,'responses',id+'.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}})};
  }
  const sessionId=randomUUID();
  let create=await request({action:'create',workspace,sessionId,title:'Test paper'});assert.equal((await create.result()).value.sessionId,sessionId);
  assert.ok(calls.some(c=>c.workspaceId==='workspace-1'&&c.sessionId===sessionId));
  let repeat=await request({action:'create',workspace,sessionId,title:'Test paper'});await repeat.result();assert.equal(calls.length,2);
  let next=routes.get('/api/zotero-harness-integration/next')(new Request('http://localhost/api/zotero-harness-integration/next',{method:'POST',body:JSON.stringify({after:0,instance:status.instance})}));
  let open=await request({action:'open',sessionId});let navigation=await (await next).json();assert.equal(navigation.sessionId,sessionId);
  await routes.get('/api/zotero-harness-integration/ack')(new Request('http://localhost/api/zotero-harness-integration/ack',{method:'POST',body:JSON.stringify({id:navigation.id})}));
  assert.equal((await open.result()).value.opened,true);
  await writeFile(join(workspace,'context.json'),JSON.stringify({schema_version:2,sources:[{kind:'pdf',path:join(root,'elsewhere.pdf')},{kind:'metadata',path:join(workspace,'metadata.json')}]}));
  let invalid=await request({action:'create',workspace,sessionId:randomUUID(),title:'Bad reference'});assert.equal((await invalid.result()).ok,false);
  console.log('DSH queue creation, duplicate prevention, workspace placement, navigation receipt and file validation passed');
} finally {
  for (const dispose of disposers.reverse()) await dispose();
  await rm(root,{recursive:true,force:true});
}
