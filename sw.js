// Only public, same-directory interface files. Never intercept Sheets, credentials or user activity.
const prefix='pathology-cbt-ui-';
const version=prefix+'20261216-lecture-target-2';
const root=self.registration.scope;
const paths=['','index.html','app.js','admin.js','study.js','concept-layout.js','lecture-links.js','sync.js','exam.js','recall.js','review.js','style.css',
 'assets/micrograph.webp','assets/colon.webp','assets/correct.svg','assets/incorrect.svg','assets/icons.woff'];
const shell=new Set(paths.map(p=>new URL(p,root).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(version);
 await cache.addAll(paths.map(path=>new Request(new URL(path,root),{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==version)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const r=event.request;
 if(r.method!=='GET')return;
 const url=new URL(r.url);
 url.search='';url.hash='';
 if(!shell.has(url.href))return;
 event.respondWith((async()=>{
  const cache=await caches.open(version);
  const cached=await cache.match(url.href);
  return cached||fetch(r);
 })());
});
