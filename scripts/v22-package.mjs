import fs from 'node:fs';
import path from 'node:path';
const base='review-v22';
fs.copyFileSync('BLOOM_NEXT_DESIGN_SYSTEM.md',path.join(base,'DESIGN_SYSTEM.md'));
fs.copyFileSync('LICENSE',path.join(base,'LICENSE'));
const sources=path.join(base,'authoring');fs.mkdirSync(sources,{recursive:true});
for(const name of fs.readdirSync('scripts').filter(n=>n.startsWith('v22-')))fs.copyFileSync('scripts/'+name,path.join(sources,name));
for(const name of ['main.tsx','model.ts','style.css'])fs.copyFileSync('ux-concept-lab/v22/'+name,path.join(sources,name));
const settings=JSON.parse(fs.readFileSync(path.join(base,'after/verification.json'),'utf8'));
const concepts=JSON.parse(fs.readFileSync(path.join(base,'concepts/verification.json'),'utf8'));
const summary={
 settingsRenders:settings.length,contrastSamples:settings.reduce((n,r)=>n+r.contrast.samples.length,0),
 minTextContrast:Math.min(...settings.flatMap(r=>r.contrast.samples.filter(s=>s.text).map(s=>s.ratio))),
 minIconContrast:Math.min(...settings.flatMap(r=>r.contrast.samples.filter(s=>!s.text).map(s=>s.ratio))),
 overflowCases:settings.filter(r=>r.geometry.scrollWidth>r.geometry.clientWidth+1).map(r=>r.name),
 conceptRenderCases:concepts.length,conceptChecks:concepts.reduce((n,r)=>n+(r.checks?.length||0),0),
 conceptFailures:concepts.flatMap(r=>r.checks?.filter(c=>!c.pass)||[]),
 validation:{frontendBuild:'PASS',productionTypeScript:'PASS',conceptTypeScript:'PASS',settingsContracts:'5 PASS',targetedNodeTests:'14 PASS',typeScriptIsolated:'160 PASS / 24 processes',combinedTypeScript:'159 PASS / 1 FAIL: existing read-only window mock contamination',native:'NOT RUN; no Rust changes',productVisualAcceptance:'PENDING'}
};
if(summary.overflowCases.length||summary.conceptFailures.length||summary.minTextContrast<4.5||summary.minIconContrast<3)throw Error('Verification gate failed');
fs.writeFileSync(path.join(base,'VALIDATION.json'),JSON.stringify(summary,null,2));
fs.writeFileSync(path.join(base,'README.txt'),`BLOOM NEXT — V2.2 PRODUCT REVIEW\nExtract the whole ZIP, then open index.html in Edge or Chrome. No server, installation or network is required. Files must stay together.\n\nConcepts use synthetic data only. No real apps, OS settings or clipboard are accessed. Nothing persists across page reload. Runtime bundles/assets are included. authoring/ contains source and reproducibility scripts for use in the original checkout with its existing dependencies; those scripts are not required to review this package.\n\nReports: REPORT_AR.html (Arabic), ARCHITECTURE.md, DESIGN_SYSTEM.md, VALIDATION.json.\nScreenshots: gallery.html; before/ and after/ are actual Settings source with mocked boundaries; concepts/ contains isolated A/B/C.\n\nNative acceptance and Product Owner visual acceptance remain pending. No performance claims are measured from these mockups.\n\nThird-party code bundled from the existing project: React/ReactDOM (MIT), Lucide icons (ISC), Tauri API mocks (MIT/Apache-2.0), Framer Motion (MIT); Bloom assets and derivative source follow the project LICENSE (GPL-3.0-only). No new dependency was installed.\n`);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
fs.writeFileSync(path.join(base,'REPORT_AR.html'),`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>تقرير Bloom Next</title><style>body{max-width:1000px;margin:40px auto;padding:20px;background:#16181c;color:#f5f5f7;font:16px/1.9 'Segoe UI',sans-serif}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}a{color:#91c2ff}</style><a href="index.html">المقارنة التفاعلية</a><pre>${escape(fs.readFileSync(path.join(base,'REPORT_AR.md'),'utf8'))}</pre></html>`);
const images=['before','after','concepts'].flatMap(dir=>fs.readdirSync(path.join(base,dir)).filter(n=>n.endsWith('.png')&&!n.startsWith('bloom')&&n!=='windows-11.png').map(n=>[dir,n]));
fs.writeFileSync(path.join(base,'gallery.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>Bloom Next · Evidence gallery</title><style>body{background:#16181c;color:#f5f5f7;font:14px 'Segoe UI';margin:30px}a{color:#91c2ff}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:24px}img{max-width:100%;max-height:550px;object-fit:contain}figure{margin:0}figcaption{margin:10px 0}</style><a href="index.html">Interactive comparison</a><h1>Source-backed Settings and synthetic concepts</h1><p>Native Windows acceptance remains pending. ${images.length} screenshots; generated source mock boundaries are documented in reports.</p><div class="grid">${images.map(([d,n])=>`<figure><figcaption>${d} / ${n}</figcaption><a href="${d}/${n}"><img loading="lazy" alt="${d} ${n}" src="${d}/${n}"></a></figure>`).join('')}</div></html>`);
const entry=fs.readFileSync(path.join(base,'index.html'),'utf8').replace('href="REPORT_AR.md"','href="REPORT_AR.html"').replace('<a href="DESIGN_SYSTEM.md">','<a href="gallery.html">Screenshot gallery</a><a href="DESIGN_SYSTEM.md">');fs.writeFileSync(path.join(base,'index.html'),entry);
console.log(JSON.stringify(summary,null,2));
