import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { loadRuntime } from './runtime.mjs';
async function fixture(t) {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'zhi-core-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const runtime=await loadRuntime({directory});t.after(()=>runtime.bridge.shutdown());
  const input=path.join(directory,'paper.pdf'),web=path.join(directory,'web.html');await fs.writeFile(input,'%PDF-1.7 DO-NOT-EXTRACT');await fs.writeFile(web,'<h1>Saved source</h1>');
  const job={client:'codex-desktop',input,web_snapshot:web,workspace:path.join(directory,'context'),title:'Paper title',conversation_title:'Paper discussion',metadata:{DOI:'10.example/test'},paper:{key:'1/PAPER'}};
  return {...runtime,job};
}
test('file context keeps PDF opaque and includes metadata and the web snapshot',async t=>{
  const {bridge,job}=await fixture(t);const {bundle,warnings}=await bridge.context.prepare(job,()=>{});
  assert.equal(warnings.length,0);assert.deepEqual(Array.from(bundle.sources,s=>s.kind),['pdf','metadata','web']);
  const text=await fs.readFile(path.join(job.workspace,'context.json'),'utf8');assert.equal(text.includes('DO-NOT-EXTRACT'),false);
  assert.equal(await fs.readFile(path.join(job.workspace,'paper.pdf'),'utf8'),'%PDF-1.7 DO-NOT-EXTRACT');
  assert.equal(JSON.parse(await fs.readFile(path.join(job.workspace,'metadata.json'),'utf8')).DOI,'10.example/test');
});
test('missing optional snapshot preserves the PDF and source URL',async t=>{
  const {bridge,job}=await fixture(t);job.web_snapshot='/missing/source.html';job.web_url='https://example.com/paper';
  const {bundle,warnings}=await bridge.context.prepare(job,()=>{});assert.equal(bundle.sources.length,2);assert.equal(warnings.length,1);
});
test('creation retries reuse the saved ID and failed opens keep the record',async t=>{
  const {bridge,job,context}=await fixture(t);let created=0;
  context.HarnessAdapters.set('codex-desktop',class{async createConversation(_bundle,workspace){created++;return {client:'codex-desktop',conversation_id:'00000000-0000-4000-8000-000000000001',url:'',workspace};}async openConversation(){throw new Error('Missing desktop handler');}});
  const first=await bridge.run('create',job),second=await bridge.run('create',job);assert.equal(created,1);assert.equal(first.conversation.conversation_id,second.conversation.conversation_id);
  const before=await fs.readFile(path.join(job.workspace,'conversation.json'),'utf8');await assert.rejects(bridge.run('open',job),/Missing desktop/);
  assert.equal(await fs.readFile(path.join(job.workspace,'conversation.json'),'utf8'),before);
  await assert.rejects(bridge.run('open',{...job,client:'codex-cli'}),/another client/);
});
test('existing conversation.json format is recovered without migration',async t=>{
  const {bridge,job}=await fixture(t);const workspace=path.join(bridge.directory,'conversations','legacy');
  await fs.mkdir(workspace,{recursive:true});const record={client:'codex-desktop',workspace,paper:{key:'1/PAPER'},conversation:{client:'codex-desktop',workspace,conversation_id:'00000000-0000-4000-8000-000000000001',url:'codex://threads/00000000-0000-4000-8000-000000000001'}};
  await fs.writeFile(path.join(workspace,'conversation.json'),JSON.stringify(record));
  assert.equal((await bridge.history()).get('1/PAPER/codex-desktop').result.conversation.conversation_id,record.conversation.conversation_id);
});
test('OpenCode uses synthetic context without starting generation',async t=>{
  const {bridge,job,context}=await fixture(t);const {bundle}=await bridge.context.prepare(job,()=>{}),calls=[];
  const adapter=new context.HarnessOpenCodeCLIAdapter(bridge.platform,{client:'opencode-cli',opencode_path:'/opencode'});
  adapter.api={check:async()=>{},validID:id=>id,call:async(method,data)=>{calls.push({method,data});return {data:{id:'ses_test'}};}};
  const ref=await adapter.createConversation(bundle,job.workspace);assert.equal(ref.conversation_id,'ses_test');
  assert.deepEqual(calls.map(c=>c.method),['session.create','session.synthetic']);assert.equal(calls[1].data.resume,false);
});
test('Desktop and CLI keep separate backend and data-directory options',async t=>{
  const {bridge,plugin}=await fixture(t);plugin.getPref=key=>({codexPath:'/cli/codex',codexDesktopBackend:'/desktop/codex',codexDesktopHome:'/desktop/home'})[key]||'';
  bridge.executable=async key=>plugin.getPref(key);const desktop=await bridge.options('codex-desktop'),cli=await bridge.options('codex-cli');
  assert.equal(desktop.codex_desktop_backend,'/desktop/codex');assert.equal(desktop.codex_desktop_home,'/desktop/home');assert.equal(cli.codex_path,'/cli/codex');assert.equal(cli.codex_desktop_home,undefined);
});
test('DSH stable UUID stays compatible with existing deterministic identities',async t=>{
  const {bridge}=await fixture(t);assert.equal(bridge.platform.stableUUID('https://example.com'),'4fd35a71-71ef-5a55-a9d9-aa75c889a6d0');
});
test('process timeout stops the managed child',async t=>{
  const {bridge}=await fixture(t);await assert.rejects(bridge.platform.run(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:40,cwd:process.cwd()}),/timed out/);
});
