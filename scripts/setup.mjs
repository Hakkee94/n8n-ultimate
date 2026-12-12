import {readFile, writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const template=await readFile(resolve(root,'.env.example'),'utf8');
try {
 await writeFile(resolve(root,'.env'),template.replace('generate-with-node-scripts-setup',randomBytes(32).toString('hex')),{flag:'wx',mode:0o600});
 console.log('Created .env with a fresh local webhook secret. AI_MODE=demo; no paid calls.');
} catch (error) {
 if(error.code!=='EEXIST') throw error;
 console.log('.env already exists; left unchanged.');
}
