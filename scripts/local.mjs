import {spawn} from 'node:child_process';
import {mkdir, writeFile, access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
const runtime=path.join(root,'.local','runtime');
const web=path.join(root,'web');
const n8n=path.join(runtime,'node_modules','n8n','bin','n8n');
const next=path.join(web,'node_modules','next','dist','bin','next');
const mode=process.argv[2]||'start';
const posix=process.platform!=='win32';
const kids=new Set();
let stopping=false;
function stopAll(){
 if(stopping)return;
 stopping=true;
 for(const p of kids) if(p.exitCode===null&&p.signalCode===null)p.kill('SIGTERM');
}
process.once('SIGINT',stopAll);process.once('SIGTERM',stopAll);
function launch(bin,args,opts={}){
 const p=spawn(bin,args,{cwd:root,stdio:'inherit',...opts});
 kids.add(p);
 return p;
}
async function result(p,name){
 await new Promise((ok,fail)=>{
   p.once('exit',(c,s)=>c===0?ok():fail(Error(name+' ('+(s||c)+')')));
   p.once('error',fail);
 });
}
const requiredNode=Number(process.versions.node.split('.')[0]);
const runNpm=(args,cwd)=>posix?launch('npm',args,{cwd}):launch('npm.cmd',args,{cwd,shell:true});
async function mustExist(file,label){try{await access(file);}catch{throw Error('Missing '+label+'. Run node scripts/local.mjs install first.');}}
async function free(port){
 await new Promise((ok,fail)=>{
  const s=net.createServer().listen(port,'127.0.0.1',()=>s.close(ok));
  s.once('error',()=>fail(Error('Local port '+port+' is in use. Stop that service or choose a different HUB_WEB_PORT / N8N_LOCAL_PORT.')));
 });
}
async function ready(url,p){
 for(let i=0;i<100&&!stopping;i++){
   if(p.exitCode!==null||p.signalCode!==null)break;
   try{if((await fetch(url,{signal:AbortSignal.timeout(800)})).ok)return;}catch{}
   await delay(400);
 }
 throw Error('Could not start '+url);
}
async function waitForPublishedWebhook(url,p){
 for(let i=0;i<60&&!stopping;i++){
   if(p.exitCode!==null||p.signalCode!==null)break;
   let status;
   try{
    const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(1000)});
    status=r.status;
    await r.body?.cancel();
   }catch{}
   if(status===401||status===403)return;
   if(status&&status!==404)throw Error('n8n returned '+status+' for a request without credentials. Expected a protected webhook.');
   await delay(350);
 }
 throw Error('n8n is reachable but its published webhook did not become ready.');
}
try {
 if(requiredNode<24)throw Error('Node.js 24 is required.');
 if(mode==='install'){
   await mkdir(runtime,{recursive:true});
   const spec={name:'ultimate-local-n8n',private:true,dependencies:{n8n:'2.49.9'}};
   await writeFile(path.join(runtime,'package.json'),JSON.stringify(spec,null,2)+'\n');
   await result(runNpm(['install','--no-audit','--fund=false'],runtime),'n8n installation');
   await result(runNpm(['ci','--no-audit'],web),'Web installation');
   console.log('Installed locally in this project. Run node scripts/local.mjs start.');
 } else if(mode==='start'){
   await result(launch(process.execPath,['scripts/setup.mjs']),'Generate local .env');
   process.loadEnvFile(path.join(root,'.env'));
   await mustExist(n8n,'n8n runtime');
   await mustExist(next,'Next.js runtime');
   const wp=Number(process.env.HUB_WEB_PORT||3000), np=Number(process.env.N8N_LOCAL_PORT||5678), hp=4310;
   for(const port of [wp,np,hp]) if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port.');
   if(new Set([wp,np,hp]).size!==3)throw Error('Web, n8n and hub ports must be different.');
   for(const port of [wp,np,hp]) await free(port);
   const env={...process.env,HUB_API_URL:'http://127.0.0.1:'+hp,PORT:String(hp),
    HUB_HOST:'127.0.0.1',DB_PATH:path.join(root,'.local','hub.sqlite'),
    HUB_ENGINE:process.env.HUB_ENGINE||'n8n',N8N_BASE_URL:'http://127.0.0.1:'+np,
    N8N_PORT:String(np),N8N_HOST:'127.0.0.1',N8N_LISTEN_ADDRESS:'127.0.0.1',
    N8N_USER_FOLDER:path.join(root,'.local','n8n'),
    N8N_PROTOCOL:'http',N8N_SECURE_COOKIE:'false',N8N_BLOCK_ENV_ACCESS_IN_NODE:'true',
    N8N_DIAGNOSTICS_ENABLED:'false',N8N_VERSION_NOTIFICATIONS_ENABLED:'false',
    N8N_TEMPLATES_ENABLED:'false',N8N_PERSONALIZATION_ENABLED:'false',
    N8N_DISABLED_MODULES:'mcp-registry',N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS:'true',
    EXECUTIONS_DATA_SAVE_ON_SUCCESS:'none',EXECUTIONS_DATA_SAVE_ON_ERROR:'none',
    EXECUTIONS_DATA_SAVE_ON_PROGRESS:'false',EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS:'false',
    N8N_SSRF_PROTECTION_ENABLED:'true',N8N_SSRF_ALLOWED_IP_RANGES:'127.0.0.1/32',
    NEXT_TELEMETRY_DISABLED:'1',
    N8N_BIN:n8n,N8N_BIN_IS_JS:"true",HUB_INTERNAL_URL:'http://127.0.0.1:'+hp,
    OLLAMA_BASE_URL:(process.env.OLLAMA_BASE_URL||'').replace('host.docker.internal','127.0.0.1')||'http://127.0.0.1:11434/v1'};
   const infraEnv={...env};
   for(const name of ['OPENAI_API_KEY','OPENAI_BASE_URL','ALLOW_PAID_AI','AI_MODEL','OLLAMA_BASE_URL','AI_MODE','RESEARCH_LIVE'])delete infraEnv[name];
   const viewerEnv={...infraEnv};
   delete viewerEnv.HUB_WEBHOOK_SECRET;
   await mkdir(env.N8N_USER_FOLDER,{recursive:true});
   await result(launch(process.execPath,[next,'build','--webpack'],{cwd:web,env:viewerEnv}),'Next.js build');
   if(env.HUB_ENGINE==='n8n'){
    await result(launch(process.execPath,['workflows/import-publish.mjs',...(process.argv.includes('--force')?['--force']:[])],{env:infraEnv}),'Import and publish');
    const n=launch(process.execPath,[n8n,'start'],{env:viewerEnv});
    await ready(env.N8N_BASE_URL+'/healthz',n);
    await waitForPublishedWebhook(env.N8N_BASE_URL+'/webhook/ultimate-support',n);
   }
   const h=launch(process.execPath,['server/index.mjs'],{env});
   await ready(env.HUB_API_URL+'/api/health',h);
   const w=launch(process.execPath,[next,'start','-H','127.0.0.1','-p',String(wp)],{cwd:web,env:{...viewerEnv,PORT:String(wp)}});
   await ready('http://127.0.0.1:'+wp,w);
   console.log('Hub: http://127.0.0.1:'+wp+' — stop with Ctrl+C. Data stays in .local.');
   await new Promise(resolve=>{for(const p of kids)if(p.exitCode===null&&p.signalCode===null)p.once('exit',resolve);});
 } else throw Error('Usage: node scripts/local.mjs install|start');
} catch(error){console.error(error.message);process.exitCode=1;}
finally{stopAll();}
