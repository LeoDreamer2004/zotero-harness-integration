/** Exercise OpenCode's two-part GUI handoff with the actual queue implementation. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
(async () => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'zhi-opencode-gui-'));
  let cleanup;
  try {
    const code=fs.readFileSync(path.join(__dirname,'../addon/content/adapters/opencode/gui-experimental.cjs'),'utf8')
      .replace('"__ZHI_QUEUE_DIRECTORY__"',JSON.stringify(root));
    const exports={exports:{}};let handlers,selected,focused=false,requests=0;
    vm.runInNewContext(code,{module:exports,require:name=>{
      if(name==='@opencode/plugin/gui')return {Plugin:{define:config=>config},Ipc:{define:config=>config}};
      if(name==='effect')return {Schema:{Unknown:{}}};
      return require(name);
    },console,setInterval,clearInterval,setTimeout});
    const plugin=exports.exports.default;
    const win={id:'window',isDestroyed:()=>false,isMinimized:()=>false,show(){},focus(){focused=true;}};
    plugin.main({provide(_bridge,impl){handlers=impl;},windows:{list:()=>[win],focused:()=>win,get:()=>win}});
    const queue=path.join(root,'requests'), responses=path.join(root,'responses');fs.mkdirSync(queue);fs.mkdirSync(responses);
    const id=randomUUID(),sessionId='ses_zoteroSmoke';
    fs.writeFileSync(path.join(queue,id+'.json'),JSON.stringify({id,sessionId,expires:Date.now()+5000}));
    const signal=new AbortController().signal;
    cleanup=plugin.setup({signal,main:()=>({next:()=>handlers.next(null,{window:'window'}),finish:value=>handlers.finish(value,{window:'window'})}),
      servers:{list:()=>['local'],get:()=>({id:'local',builtin:true,local:true,connected:true,client:{session:{async get({sessionID}){assert.equal(sessionID,sessionId);requests++;}}}})},
      router:{routing:()=>false},tabs:{open(value){selected=value.id;}},sessions:{current:()=>({id:selected})}});
    for(let i=0;i<100&&!fs.existsSync(path.join(responses,id+'.json'));i++)await new Promise(r=>setTimeout(r,20));
    assert.equal(JSON.parse(fs.readFileSync(path.join(responses,id+'.json'),'utf8')).opened,true);
    assert.equal(selected,sessionId);assert.equal(requests,1);assert.equal(focused,true);
    assert.equal(fs.existsSync(path.join(queue,id+'.json')),false);
    console.log('OpenCode GUI exact-session selection, acknowledgment and queue cleanup passed');
  }finally{cleanup?.();fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
