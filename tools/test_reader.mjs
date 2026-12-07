// Exercise only an invented local artwork and a temporary door store.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'public-reader-'));
process.env.ABE_SITE_DIR = tmp;
process.env.ABE_MEDIA_DIR = path.join(tmp, 'media');
process.env.ABE_LOCAL_STORE = path.join(tmp, 'store');
async function put(file, obj) {
  const name = path.join(tmp, file);
  await fs.mkdir(path.dirname(name), {recursive:true});
  await fs.writeFile(name, JSON.stringify(obj));
}
function load(file) { return import(pathToFileURL(path.join(root, 'door/api', file))); }
function response() { return { setHeader(){}, end(s){ this.result = JSON.parse(s); } }; }
try {
  await put('data/veiled.json',{ids:{s001:'veiled','r001.0001':'veiled','t-retired':'veiled'}});
  await put('data/seeds-2021.json',[{id:'s001',text:'Withdrawn fixture'},{id:'s002',text:'Open fixture'}]);
  await put('data/open.json',{lines:[{id:'s001',text:'Withdrawn fixture'},{id:'s002',text:'Open fixture'}]});
  await put('data/config.json',{open:true});
  await put('data/archive.json',{images:[],media:'https://example.invalid/',recordings:{r001:4}});
  await put('data/people.json',{people:[]});
  await put('data/wingbeats.json',{wingbeats:[]});
  await put('data/themes.json',{themes:[{id:'t-retired',title:'Withdrawn fixture',items:['s001']},{id:'t-through-the-night',title:'Open theme',items:['s001','s002']}]});
  await put('media/r/r001/voice.json',{segs:[[0,2,'open sound'],[60,65,'withdrawn sound']]});
  const mcp=(await load('mcp.js')).default;
  async function call(name,args) {
    const res=response();
    await mcp({method:'POST',headers:{},body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}},res);
    return JSON.parse(res.result.result.content[0].text);
  }
  assert.deepEqual((await call('listen',{})).open_lines.map(i=>i.id),['s002']);
  assert.deepEqual((await call('look',{id:'t-through-the-night'})).items,['s002']);
  assert.equal((await call('look',{id:'r001',open_sensitive:true})).heard,'open sound');
  assert.equal((await call('look',{id:'r001'})).heard,undefined);
  assert.ok((await call('look',{id:'s001'})).error);
  const mark=await call('say',{hears:'t-through-the-night',by:'ai',text:'An open theme.'});
  assert.equal(mark.status,202);
  const other=response();
  await (await load('say.js')).default({method:'POST',headers:{},body:{hears:'s002',by:'ai',text:'An open line.'}},other);
  assert.equal(other.statusCode,429);
  const {body}=await load('_lib.js');
  const normal=JSON.stringify({by:'ai',text:'A normal line.'});
  const stream=Readable.from([Buffer.from(normal.slice(0,8)),Buffer.from(normal.slice(8))]);stream.headers={};
  assert.deepEqual(await body(stream,response()),JSON.parse(normal));
  for (const raw of [JSON.stringify({text:'a'.repeat(20001)}),{text:'a'.repeat(20001)}]) {
    const res=response(); assert.equal(await body({body:raw,headers:{}},res),null);assert.equal(res.statusCode,413);
  }
  console.log('Local MCP reads, minute visibility, opt-in, long theme IDs, shared pacing, stream parsing and request byte bounds passed.');
} finally { await fs.rm(tmp,{recursive:true,force:true}); }
