// Read-only browser build of the actual stable Notch. Never writes source repos.
import {build} from '../../node_modules/esbuild/lib/main.js';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {transform as svgTransform} from '@svgr/core';
import {createRequire} from 'node:module';
const here=path.dirname(fileURLToPath(import.meta.url));
const lab=path.dirname(here),next=path.dirname(lab),workspace=path.dirname(next);
const original=path.join(workspace,'bloom-publish');
const requireFromNext=createRequire(path.join(next,'package.json'));
const runtime=path.join(here,'runtime.mjs');
const out=path.join(lab,'assets/v03');
await mkdir(out,{recursive:true});
const result=await build({
  absWorkingDir:lab,entryPoints:[path.join(here,'entry.tsx')],outfile:path.join(out,'notch-reference.js'),
  bundle:true,format:'esm',platform:'browser',target:['chrome110'],jsx:'automatic',minify:true,
  nodePaths:[path.join(next,'node_modules')],metafile:true,legalComments:'linked',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false','import.meta.env.PROD':'true'},
  plugins:[{name:'browser-only-boundaries',setup(b){
    b.onResolve({filter:/^bloom-original$/},()=>({path:path.join(original,'src/App.tsx')}));
    b.onResolve({filter:/^(react|react-dom)(\/.*)?$/},args=>({path:requireFromNext.resolve(args.path)}));
    b.onResolve({filter:/^(@tauri-apps\/|@crabnebula\/)/},()=>({path:runtime}));
    b.onResolve({filter:/\.svg\?react$/},args=>({path:path.resolve(args.resolveDir,args.path.replace(/\?react$/,'')),namespace:'svg-react'}));
    b.onLoad({filter:/.*/,namespace:'svg-react'},async args=>({contents:await svgTransform(await readFile(args.path,'utf8'),{plugins:['@svgr/plugin-jsx'],jsxRuntime:'automatic',svgo:false}),loader:'jsx',resolveDir:path.dirname(args.path)}));
    b.onLoad({filter:/\.css$/},async({path:cssPath})=>({
      contents:(await readFile(cssPath,'utf8')).replace(/@import\s+url\("https:\/\/fonts\.googleapis\.com[^"]+"\);/g,''),
      loader:'css',resolveDir:path.dirname(cssPath)
    }));
  }}]
});
const source=[];
for(const input of Object.keys(result.metafile.inputs)){
  const abs=path.resolve(lab,input.replace(/^svg-react:/,''));
  if(abs.startsWith(path.join(original,'src')+path.sep))source.push({path:path.relative(workspace,abs).replaceAll('\\','/'),sha256:createHash('sha256').update(await readFile(abs)).digest('hex')});
}
const manifest={builtFrom:'bloom-publish/src/App.tsx (read-only)',sourceFiles:source,
  adaptations:['All Tauri/plugin imports resolved to a local mock runtime.','Remote Google Fonts @import omitted in generated CSS only; local Inter or Segoe UI fallback.','Virtual per-frame storage, mocked battery/network/media; no native/network operations.'],
  existingDependenciesOnly:['react','react-dom','framer-motion','lucide-react','esbuild'],
  outputSizes:result.metafile.outputs};
await writeFile(path.join(lab,'evidence-v03/notch-source-manifest.json'),JSON.stringify(manifest,null,2));
console.log(`Browser-only Notch reference built from ${source.length} unchanged source files.`);
