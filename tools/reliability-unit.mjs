import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read = name => readFileSync(name, 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
function searchHarness(fetch, document = {}) {
  const window = {};
  runInNewContext(read('public/js/search.js'), {window, document, fetch, URLSearchParams, setTimeout, clearTimeout});
  return window.enSearch;
}
const word = {slug:'pay-stub', en:'pay stub', title:'pay stub', zh:'工资条', aliases:['工资单'], cat:['work']};
const response = url => ({ok:true, json:async()=>url.includes('.words.') ? [word] : []});
let calls = 0;
const search = searchHarness(async url => {calls++; return response(url)});
for (const q of ['pay','pay stub','PAY-STUB','paystub','工资条','工资单','ＰＡＹ　ＳＴＵＢ']) {
  assert.equal((await search.searchAll(q))[0]?.item.slug,'pay-stub',q);
}
assert.equal((await search.searchAll('pay stub','housing')).length,0);
assert.equal(calls,3,'one shared set of index requests');
let failed = true;
const retry = searchHarness(async url=> failed ? {ok:false} : response(url));
await assert.rejects(retry.searchAll('pay')); failed=false;
assert.equal((await retry.searchAll('pay stub')).length,1);

let unlock;
const pending = new Promise(r=>unlock=r);
const listeners={};
const input={value:'',addEventListener:(name,fn)=>listeners[name]=fn};
let open=false;
const results={innerHTML:'',classList:{add(){open=true},remove(){open=false}},contains(){return false}};
const delayed=searchHarness(async url=>{await pending;return response(url)}, {addEventListener(){}});
delayed.wireSearch(input,results);
input.value='pay';listeners.input();
await wait(240);
input.value='';listeners.input();unlock();
await wait(20);
assert.equal(open,false,'late result must not reopen cleared suggestions');
assert.equal(results.innerHTML,'');
console.log('Search normalization, shared request, retry and stale-response checks passed');

// Exercise the actual service worker with an isolated in-memory cache and network.
const handlers={}, stores=new Map();
function openCache(name) {
  if(!stores.has(name)) stores.set(name,new Map());
  const data=stores.get(name);
  return {match:async(req,opt)=>{const exact=data.get(req.url);if(exact)return exact.clone();
    if(opt?.ignoreSearch){for(const [url,res] of data)if(new URL(url).pathname===new URL(req.url).pathname)return res.clone();}
  },put:async(req,res)=>{data.set(req.url,res.clone())}};
}
const cacheApi={keys:async()=>[...stores.keys()],open:async name=>openCache(name),delete:async name=>stores.delete(name)};
openCache('openaa-en-v1');openCache('unrelated-cache');
let online=true;
runInNewContext(read('public/sw.js'),{
  self:{location:{origin:'https://en.openaa.com'},addEventListener:(n,f)=>handlers[n]=f,skipWaiting:async()=>{},clients:{claim:async()=>{}}},
  caches:cacheApi,URL,Response,fetch:async()=>{if(!online)throw Error('offline');return new Response('cached content');}
});
let activated;handlers.activate({waitUntil:p=>activated=p});await activated;
assert.equal(stores.has('unrelated-cache'),true);assert.equal(stores.has('openaa-en-v1'),false);
function request(path,mode='navigate'){
  let response;let background;
  handlers.fetch({request:{url:new URL(path,'https://en.openaa.com').href,method:'GET',mode},respondWith:p=>response=p,waitUntil:p=>background=p});
  return {response,background};
}
assert.equal(await (await request('/search/').response).text(),'cached content');
assert.equal(await (await request('/search-index.words.json','cors').response).text(),'cached content');
online=false;
assert.equal(await (await request('/search/?q=pay').response).text(),'cached content');
assert.equal(await (await request('/search-index.words.json','cors').response).text(),'cached content');
assert.equal((await request('/unvisited/').response).status,503);
const miss=await request('/search-index.phrases.json','cors').response;
assert.equal(miss.status,503);assert.equal((await miss.json()).error,'offline');
assert.equal(request('https://openaa.com/analytics/tracker.js','cors').response,undefined);
console.log('Offline cache hits/misses, index status, scope and unrelated cache preservation passed');
