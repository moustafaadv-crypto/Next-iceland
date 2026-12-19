import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
const root=path.resolve('logs/v22-portability'),edge=path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),profile=path.resolve("logs/v22-synthetic-edge-profile"),reports=[];
for(const option of ['A','B','C']){
 const r=spawnSync(edge,['--headless','--disable-gpu','--disable-background-networking','--no-first-run','--allow-file-access-from-files','--virtual-time-budget=9500','--dump-dom','--user-data-dir='+profile,pathToFileURL(path.join(root,'concepts/test.html')).href+'?'+new URLSearchParams({option,theme:'dark',size:'expanded'})],{encoding:'utf8',windowsHide:true,timeout:40000,maxBuffer:8*1024*1024});
 const match=r.stdout?.match(/<pre[^>]*id="smoke-report"[^>]*>([\s\S]*?)<\/pre>/);const checks=match?JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')):[];
 reports.push({option,checks:checks.length,pass:checks.length===23&&checks.every(c=>c.pass)});
}
const missing=[];for(const name of ['index.html','gallery.html','REPORT_AR.html','before/source.html','after/source.html','concepts/lab.html','concepts/test.html']){
 const file=path.join(root,name);for(const match of fs.readFileSync(file,'utf8').matchAll(/(?:src|href)="([^"]+)"/g)){
 const ref=match[1].split('?')[0];if(/^[a-z]+:/i.test(ref)||ref.startsWith('#'))continue;if(!fs.existsSync(path.resolve(path.dirname(file),ref)))missing.push([name,ref]);
 }
}
const report={reviewPath:'logs/v22-portability (extracted ZIP)',concepts:reports,missingLocalReferences:missing,networkRequired:false,serverRequired:false};
fs.writeFileSync('review-v22/PORTABILITY.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(missing.length||reports.some(r=>!r.pass))process.exitCode=1;
