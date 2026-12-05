/** Minimal Gecko host for exercising the addon scripts under Node, without bundling them. */
import fs from 'node:fs/promises';
import nodeFS from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function reader(stream) {
  stream.setEncoding('utf8');
  const iterator = stream[Symbol.asyncIterator]();
  return { async readString() { const {value,done} = await iterator.next(); return done ? '' : value.toString('utf8'); } };
}
export function nativeSubprocess() {
  return {
    async pathSearch(name) {
      for (const folder of process.env.PATH.split(path.delimiter)) {
        const file=path.resolve(folder,name);try{await fs.access(file,nodeFS.constants.X_OK);return file;}catch{}
      }
      throw new Error('Not found: '+name);
    },
    async call(options) {
      const env={...process.env};for(const [key,value]of Object.entries(options.environment||{})){if(value===null)delete env[key];else env[key]=value;}
      const child=spawn(options.command,options.arguments,{cwd:options.workdir,env,stdio:['pipe','pipe','pipe']});
      const wait=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({exitCode:code??-1,signal}));});
      return {stdin:{write:value=>new Promise((resolve,reject)=>child.stdin.write(value,error=>error?reject(error):resolve())),close:()=>new Promise(resolve=>child.stdin.end(resolve))},
        stdout:reader(child.stdout),stderr:reader(child.stderr),wait:()=>wait,kill:async()=>{child.kill('SIGTERM');}};
    },
  };
}
export async function loadRuntime({directory,subprocess=nativeSubprocess(),preferences={}}={}) {
  directory ||= await fs.mkdtemp(path.join(os.tmpdir(),'zhi-js-'));
  const IOUtils={
    async exists(p){try{await fs.access(p);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}},
    readUTF8:p=>fs.readFile(p,'utf8'),writeUTF8:(p,text)=>fs.writeFile(p,text),copy:(a,b)=>fs.copyFile(a,b),move:(a,b)=>fs.rename(a,b),
    async makeDirectory(p){await fs.mkdir(p,{recursive:true});},setPermissions:(p,mode)=>fs.chmod(p,mode),
    remove:(p,options={})=>fs.rm(p,{force:options.ignoreAbsent,recursive:!!options.recursive}),
    getChildren:async p=>(await fs.readdir(p)).map(n=>path.join(p,n)),
    async stat(p){const s=await fs.stat(p);return {lastModified:s.mtimeMs,size:s.size};},
  };
  const PathUtils={join:path.join,parent:path.dirname,filename:path.basename,isAbsolute:path.isAbsolute};
  const Zotero={DataDirectory:{dir:directory},isWin:false,isMac:false,logError:()=>{},
    File:{pathToFile:p=>({isSymlink:()=>nodeFS.lstatSync(p).isSymbolicLink(),get target(){return nodeFS.realpathSync(p);}}),
      getResourceAsync:url=>fs.readFile(fileURLToPath(url),'utf8')},
  };
  const context=vm.createContext({console,TextEncoder,Uint8Array,Map,Set,Date,JSON,Promise,IOUtils,PathUtils,Zotero,
    Services:{env:{get:name=>process.env[name]||''},uuid:{generateUUID:()=>'{'+randomUUID()+'}'},dirsvc:{get:()=>({path:os.homedir()})}},
    Cc:{'@mozilla.org/security/hash;1':{createInstance:()=>{let hash;return {init(){hash=createHash('sha1');},update(bytes){hash.update(bytes);},finish(){return hash.digest('latin1');}};} }},
    Ci:{nsIFile:{},nsICryptoHash:{SHA1:1}},
    ChromeUtils:{importESModule:uri=>uri.includes('Subprocess')?{Subprocess:subprocess}:{setTimeout,clearTimeout}},
  });
  for(const file of ['platform.js','context.js','clients/codex.js','clients/dsh.js','clients/opencode.js','clients/index.js','bridge.js']){
    vm.runInContext(await fs.readFile(path.join(root,'addon/content',file),'utf8'),context,{filename:file});
  }
  const plugin={version:'0.1.0',rootURI:new URL('../addon/',import.meta.url).href,clients:['codex-desktop','codex-cli','dsh-desktop','opencode-desktop','opencode-cli'],
    getPref:key=>preferences[key]||'',setPref:(key,value)=>preferences[key]=value,t:(key,args)=>key+':'+JSON.stringify(args||{})};
  const bridge=new context.HarnessBridge(plugin);
  return {context,bridge,plugin,directory,IOUtils,PathUtils};
}
