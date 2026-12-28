import '../helpers/environment.mjs';
import {appRequire} from '../../dependencies.mjs';
const {build} = appRequire('esbuild');
import {createServer} from 'node:http';
import {loadTs} from '../helpers/load-ts.mjs';
const {processDiagram}=await loadTs('src/lib/erd-server.ts');
const result=await build({entryPoints:['../scripts/tests/app/ui-fixture.tsx'],nodePaths:['node_modules'],bundle:true,write:false,outdir:'test-output',jsx:'automatic',tsconfig:'tsconfig.json',alias:{'next/navigation':'../scripts/tests/app/next-navigation-stub.ts'},define:{'process.env':'{}','process.env.NODE_ENV':'"development"'}});
const outputs=new Map(result.outputFiles.map(f=>[f.path.endsWith('.css')?'/ui.css':'/ui.js',f.contents]));
const wav=Buffer.alloc(44+8000*2*3);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
createServer(async (req,res)=>{
 if(req.url==='/api/erd'&&req.method==='POST'){
  res.setHeader('Content-Type','application/json');
  try{
   let body='';
   for await(const chunk of req)body+=chunk;
   res.end(JSON.stringify(await processDiagram(JSON.parse(body))));
  }catch{res.statusCode=400;res.end('{}');}
  return;
 }
 if(req.url==='/test-image.svg'){res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="red"/></svg>');return;}if(req.url==='/tone.wav'){res.setHeader('Content-Type','audio/wav');res.setHeader('Accept-Ranges','bytes');const range=req.headers.range?.match(/bytes=(\d+)-(\d*)/);if(range){const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),wav.length-1):wav.length-1;res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${wav.length}`);res.setHeader('Content-Length',end-start+1);res.end(wav.subarray(start,end+1));}else{res.setHeader('Content-Length',wav.length);res.end(wav);}return;}if(outputs.has(req.url)){res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(outputs.get(req.url));return;}if(req.url?.startsWith('/api/')){res.setHeader('Content-Type','application/json');res.end(req.url.includes('referenced')?' {"ids":[]}':'[]');return;}res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css"></head><body><div id="root"></div><script src="/ui.js"></script></body></html>');}).listen(3107,'127.0.0.1');
