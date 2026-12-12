import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'ultimate-e2e-'));
const children = new Set();
const logs = [];
const isDemo=process.argv.includes('--demo');
const bin=process.env.N8N_BIN ? resolve(process.env.N8N_BIN) : 'n8n';
const n8nIsJS=process.env.N8N_BIN_IS_JS==='true';
const startN8n=label=>n8nIsJS?start(label,process.execPath,[bin,'start']):start(label,bin,['start']);
const reserve=async()=>await new Promise((ok,fail)=>{
 const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});
 s.on('error',fail);
});
const hubPort=await reserve(), n8nPort=await reserve(), brokerPort=await reserve();
const hub='http://127.0.0.1:'+hubPort, n8n='http://127.0.0.1:'+n8nPort;
const secret=randomBytes(32).toString('hex');
const env = {
 ...process.env, AI_MODE:'demo', ALLOW_PAID_AI:'false', RESEARCH_LIVE:'false',
 OPENAI_API_KEY:'', HUB_ENGINE:isDemo?'demo':'n8n',
 PORT:String(hubPort), HUB_HOST:'127.0.0.1', DB_PATH:join(dir,'hub.sqlite'),
 N8N_BASE_URL:n8n, HUB_WEBHOOK_SECRET:secret, HUB_INTERNAL_URL:hub,
 N8N_USER_FOLDER:join(dir,'n8n'), N8N_HOST:'127.0.0.1', N8N_PORT:String(n8nPort),
 N8N_LISTEN_ADDRESS:'127.0.0.1', N8N_PROTOCOL:'http', N8N_SECURE_COOKIE:'false',
 N8N_RUNNERS_BROKER_PORT:String(brokerPort), N8N_BLOCK_ENV_ACCESS_IN_NODE:'true',
 N8N_DIAGNOSTICS_ENABLED:'false', N8N_VERSION_NOTIFICATIONS_ENABLED:'false',
 N8N_TEMPLATES_ENABLED:'false', N8N_PERSONALIZATION_ENABLED:'false',
 N8N_DISABLED_MODULES:'mcp-registry',
 N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS:'true',
 EXECUTIONS_DATA_SAVE_ON_SUCCESS:'none', EXECUTIONS_DATA_SAVE_ON_ERROR:'none',
 EXECUTIONS_DATA_SAVE_ON_PROGRESS:'false', EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS:'false',
 N8N_SSRF_PROTECTION_ENABLED:'true', N8N_SSRF_ALLOWED_IP_RANGES:'127.0.0.1/32',
 N8N_BIN:bin,
};
await mkdir(env.N8N_USER_FOLDER,{recursive:true});
const start=(label,command,args,extra={})=>{
 const p=spawn(command,args,{cwd:root,env:{...env,...extra},stdio:['ignore','pipe','pipe']});
 children.add(p);
 const put=b=>logs.push(`[${label}] `+String(b).replaceAll(secret,'[redacted]'));
 p.stdout.on('data',put); p.stderr.on('data',put);
 p.on('error',e=>logs.push(`[${label}] ${e.message}`));
 return p;
};
const waitExit=async p=>await new Promise((ok,fail)=>{
 if(p.exitCode!==null||p.signalCode!==null)return ok(p.exitCode);
 p.once('exit',ok);p.once('error',fail);
});
const stop=async p=>{
 if(!p||p.exitCode!==null||p.signalCode!==null)return;
 p.kill('SIGTERM');
 await Promise.race([waitExit(p).catch(()=>{}),delay(4000,{ref:false})]);
 if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');
};
const waitURL=async(url,p)=>{
 for(let i=0;i<100;i++){
  if(p.exitCode!==null||p.signalCode!==null) throw Error('Process terminated before readiness: '+url);
  try{const r=await fetch(url,{signal:AbortSignal.timeout(700)}); if(r.ok)return;}catch{}
  await delay(350);
 }
 throw Error('Readiness timed out: '+url);
};
const waitForAuth=async()=>{
 for(let i=0;i<80;i++){
  const r=await fetch(n8n+'/webhook/ultimate-support',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(1000)});
  await r.body?.cancel();
  if (r.status===401||r.status===403) return;
  if (r.status!==404) throw Error('A webhook without credentials returned HTTP '+r.status);
  await delay(350);
 }
 throw Error('n8n started but workflow activation did not expose a protected webhook.');
};
const req=async(method,path,body)=>{
 const response=await fetch(hub+path,{method,signal:AbortSignal.timeout(45000),
  ...(body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
 const data=await response.json().catch(()=>({}));
 return {code:response.status,data};
};
const get=async path=>{const r=await req('GET',path);assert.equal(r.code,200,JSON.stringify(r.data));return r.data;};
const post=async(path,body)=>{const r=await req('POST',path,body);assert(r.code>=200&&r.code<300,JSON.stringify(r.data));return r.data;};
const awaited=async r=>{
 assert.ok(r?.id,'Run id is required');
 for(let i=0;r.status==='running'&&i<80;i++){await delay(400);r=(await get('/api/runs/'+r.id)).run;}
 assert.notEqual(r.status,'running');
 return r;
};
const labels=[];
let hubProc, n8nProc;
try {
 if(!isDemo) {
  const script=resolve(root,'workflows/import-publish.mjs');
  const boot=start('import',process.execPath,[script]);
  assert.equal(await waitExit(boot),0,'n8n import/publish succeeded');
  n8nProc=startN8n('n8n');
  await waitURL(n8n+'/healthz',n8nProc);
  await waitForAuth();
  labels.push('n8n CLI import + publish and native JWT auth');
  if(process.argv.includes('--native-guards')){
   const {verifyWebhooks}=await import('../workflows/verify-webhooks.mjs');
   const verified=await verifyWebhooks({n8n,hub,secret,userFolder:env.N8N_USER_FOLDER});
   labels.push('n8n native negative and positive checks: '+JSON.stringify(verified));
  }
 }
 hubProc=start('hub',process.execPath,['server/index.mjs']);
 await waitURL(hub+'/api/health',hubProc);
 const health=await get('/api/health');
 assert.equal(health.engine,isDemo?'demo':'n8n');
 const i=await req('POST','/internal/process',{runId:'wrong',workflowId:'support',input:{text:'test'}});
 assert(i.code===401||i.code===403,'internal endpoint requires a secret');
 let perf;
 const {automations}=await get('/api/automations');
 assert.deepEqual(automations.map(x=>x.id).sort(),['documents','email','monitor','research','sales','support']);
 let answer={};
 for(const a of automations){
  const payload={workflowId:a.id,input:a.example,idempotencyKey:'test-'+a.id+'-01'};
  const r=await awaited((await post('/api/runs',payload)).run);
  assert.equal(r.workflowId,a.id);
  assert.equal(r.engine,isDemo?'demo':'n8n');
  assert(r.output&&typeof r.output==='object',JSON.stringify(r));
  assert(['succeeded','pending_approval'].includes(r.status),JSON.stringify(r));
  answer[a.id]=r;
 }
 assert.equal(answer.support.status,'succeeded');
 assert.match(answer.support.output.draft,/14 календарных дней/);
 assert(answer.support.output.sources.some(x=>x.id==='returns'));
 assert.equal(answer.sales.output.lead.email,'anna@example.org');
 assert((await get('/api/crm')).leads.some(x=>x.email==='anna@example.org'));
 assert.equal(answer.documents.output.fields.number,'INV-1042');
 assert.equal(answer.documents.output.fields.amount,145000.5);
 assert((await get('/api/documents')).documents.length>=1);
 assert(answer.research.output.facts.length>=1 && answer.research.output.sources.length>=1);
 const humanSupport=await awaited((await post('/api/runs',{workflowId:'support',input:{text:'Срочно, списали дважды. Помогите решить вопрос.'},idempotencyKey:'test-urgent-support'})).run);
 assert.equal(humanSupport.status,'pending_approval');
 labels.push('six workflows execute through '+health.engine+'; verified cited support answer, urgency, CRM, invoice extraction and research sources');
 const sp=automations.find(a=>a.id==='support');
 const pl={workflowId:'support',input:sp.example,idempotencyKey:'test-support-01'};
 const duplicate=await Promise.all([post('/api/runs',pl),post('/api/runs',pl)]);
 assert(duplicate.every(x=>x.run.id===answer.support.id),'duplicates return same id');
 const conflict=await req('POST','/api/runs',{...pl,input:{...pl.input,text:pl.input.text+' Иное содержание.'}});
 assert.equal(conflict.code,409);
 const inval=await req('POST','/api/runs',{workflowId:'support',input:{text:' '},idempotencyKey:'test-invalid-01'});
 assert.equal(inval.code,400);
 labels.push('input validation, identical retry idempotency, 409 payload conflict');
 const email=answer.email;
 assert.equal(email.status,'pending_approval','email must wait for human');
 const beforeOutbox=await get('/api/outbox');
 const outCount=(x)=>Object.values(x).find(Array.isArray)?.length??0;
 await post('/api/runs/'+email.id+'/decision',{decision:'approve'});
 const duplicateDecision=await req('POST','/api/runs/'+email.id+'/decision',{decision:'approve'});
 assert([200,409].includes(duplicateDecision.code),'repeated approval never adds another effect');
 const out=await get('/api/outbox');
 assert.equal(outCount(out),outCount(beforeOutbox)+1,'one approved draft creates one demo outbox row');
 assert.equal((await get('/api/runs/'+email.id)).run.status,'approved');
 const second=await awaited((await post('/api/runs',{workflowId:'email',input:automations.find(a=>a.id==='email').example,idempotencyKey:'test-email-reject-01'})).run);
 assert.equal((await post('/api/runs/'+second.id+'/decision',{decision:'reject'})).run.status,'rejected');
 assert.equal(outCount(await get('/api/outbox')),outCount(out));
 labels.push('human approval exactly once and rejection creates no outbox action');
 if(!isDemo){
  await stop(n8nProc);
  const failed=await awaited((await post('/api/runs',{workflowId:'support',input:sp.example,idempotencyKey:'test-outage-001'})).run);
  assert.equal(failed.status,'failed','real mode fails visibly when n8n is down');
  n8nProc=startN8n('n8n-restart');
  await waitURL(n8n+'/healthz',n8nProc);
  await waitForAuth();
  const rr=await awaited((await post('/api/runs/'+failed.id+'/retry',{})).run);
  assert.notEqual(rr.id,failed.id);
  assert(['succeeded','pending_approval'].includes(rr.status),JSON.stringify(rr));
  assert.equal((await get('/api/runs/'+failed.id)).run.status,'failed');
  const monitor=await awaited((await post('/api/runs',{workflowId:'monitor',input:automations.find(a=>a.id==='monitor').example,idempotencyKey:'test-monitor-post-restart'})).run);
  assert(monitor.output.incidents.some(x=>x.id===failed.id&&x.recommendation));
  labels.push('engine outage, restart persistence, incident diagnosis and operator-initiated retry');
 }
 if(process.argv.includes('--benchmark')){
  const count=10;
  const started=performance.now();
  const elapsed=await Promise.all(Array.from({length:count},async(_,i)=>{
   const tick=performance.now();
   const r=await awaited((await post('/api/runs',{workflowId:'support',input:sp.example,idempotencyKey:'bench-support-'+i})).run);
   assert.equal(r.status,'succeeded',JSON.stringify(r));
   return Math.round(performance.now()-tick);
  }));
  elapsed.sort((a,b)=>a-b);
  perf={parallelRequests:count,elapsedMs:Math.round(performance.now()-started),medianMs:(elapsed[4]+elapsed[5])/2,maxMs:elapsed.at(-1),aiMode:'demo',sample:'single local support batch'};
 }
 await stop(hubProc);
 hubProc=start('hub-restart',process.execPath,['server/index.mjs']);
 await waitURL(hub+'/api/health',hubProc);
 assert.equal((await get('/api/runs/'+email.id)).run.status,'approved');
 assert.equal(outCount(await get('/api/outbox')),outCount(out));
 assert((await get('/api/runs')).runs.length>=8);
 assert(Array.isArray((await get('/api/knowledge')).documents));
 await get('/api/stats');
 labels.push('SQLite run + approval + outbox survive server restart');
 const checksByWorkflow=Object.fromEntries(Object.entries(answer).map(([id,r])=>[id,{status:r.status,durationMs:r.durationMs??null,outputKeys:Object.keys(r.output||{})}]));
 const result={ok:true,engine:health.engine,workflowCount:6,checks:labels,checksByWorkflow,...(perf?{perf}:{})};
 if(process.env.HUB_TEST_REPORT) await writeFile(process.env.HUB_TEST_REPORT,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
} catch(error) {
 console.error(error);
 console.error(logs.join('').slice(-16000));
 process.exitCode=1;
} finally {
 await Promise.all([...children].map(stop));
 if(!process.env.HUB_TEST_KEEP)await rm(dir,{recursive:true,force:true});
}
