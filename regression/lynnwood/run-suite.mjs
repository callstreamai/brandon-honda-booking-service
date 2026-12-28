// From project root, with LYNNWOOD_PRIVATE_ARCHIVE and LYNNWOOD_AGENT_EXPORT.
// Offline only, including all expanded browser tests. Continue past failures.
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
for(const name of ['LYNNWOOD_PRIVATE_ARCHIVE','LYNNWOOD_AGENT_EXPORT'])assert.ok(process.env[name]&&existsSync(process.env[name]),name+' missing');
const failed=[];
function run(name,args,vars={}){
 console.log('SUITE',name);
 const env={...process.env,LYNNWOOD_OFFLINE:'true',LYNNWOOD_SPLIT:'',LYNNWOOD_PAIR:'first',...vars};
 delete env.BROWSERLESS_API_KEY;
 delete env.LYNNWOOD_REYNOLDS_URL;
 const result=spawnSync(process.execPath,args,{env,stdio:'inherit'});
 if(result.status!==0)failed.push(name);
}
const root='regression/lynnwood/';
run('unit',['--test']);
for(const test of ['archive','changes','email-excerpts','additions','preview'])run(test,[root+test+'.mjs']);
run('isolated submit',[root+'preview.mjs','d22b4eed','80e4b4f9','savedCorrection','7b587512','34283197','lateContact','savedFleet','04b2ff2f-saved'],{LYNNWOOD_SIMULATE_SUBMIT:'true'});
for(const shape of ['merged','delta']){
 run(shape,[root+'preview.mjs'],{LYNNWOOD_SPLIT:shape});
 run(shape+'-late',[root+'preview.mjs','80e4b4f9'],{LYNNWOOD_SPLIT:shape,LYNNWOOD_PAIR:'late'});
}
console.log('Groups with nonzero exit',JSON.stringify(failed));
if(failed.length)process.exitCode=1;
