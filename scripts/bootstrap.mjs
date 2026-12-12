import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
const root = fileURLToPath(new URL('../', import.meta.url));
const run=(bin,args,opts={}) => spawnSync(bin,args,{cwd:root,encoding:'utf8',stdio:'inherit',...opts});
const requireOkay=(result,label) => {
 if(result.status !== 0) throw new Error(result.error?.message ?? (label+' failed ('+result.status+')'));
 return result;
};
try {
 requireOkay(run(process.execPath,['scripts/setup.mjs']),'Setup');
 const cfg = await readFile(new URL('../.env', import.meta.url),'utf8');
 const secret = cfg.match(/^HUB_WEBHOOK_SECRET\s*=\s*(\S+)/m)?.[1]?.replace(/^['"]|['"]$/g,'');
 if(!secret || secret.length < 32 || secret==='generate-with-node-scripts-setup') throw new Error('Set a random HUB_WEBHOOK_SECRET (32+ characters) in this project .env.');
 requireOkay(run('docker',['compose','version']),'Docker Compose');
 const running=requireOkay(run('docker',['compose','ps','--status','running','-q','n8n'],{stdio:['ignore','pipe','inherit']}),'Check n8n');
 if(running.stdout.trim()) throw new Error('This project n8n is already running. For a deliberate workflow reimport, first run docker compose stop n8n. Existing data will not be deleted.');
 const env={...process.env,HUB_WEBHOOK_SECRET:secret};
 requireOkay(run('docker',['compose','run','--rm','--no-deps','-e','HUB_WEBHOOK_SECRET','--entrypoint','node','n8n','/ultimate-workflows/import-publish.mjs',...(process.argv.includes('--force')?['--force']:[])],{env}),'Import and publish');
 requireOkay(run('docker',['compose','up','-d','--build'],{env}),'Start');
 const urlPort=env.HUB_WEB_PORT??cfg.match(/^HUB_WEB_PORT\s*=\s*(\d+)/m)?.[1]??'3000';
 console.log('Hub: http://127.0.0.1:'+urlPort);
} catch(error) {
 console.error(error.message);
 process.exitCode=1;
}
