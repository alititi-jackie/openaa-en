import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
const origin='http://127.0.0.1:8130';
const server=spawn('python3',['-m','http.server','8130','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
let browser;
async function ready(){
  for(let i=0;i<50;i++){
    try{if((await fetch(origin+'/')).ok)return;}catch{}
    await new Promise(r=>setTimeout(r,100));
  }
  throw Error('local server not ready');
}
const path='/words/pay-stub/';
async function contextFor(width, serviceWorkers='block'){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  return ctx;
}
const textIs=(page,selector,expected)=>page.waitForFunction(({selector,expected})=>document.querySelector(selector)?.textContent===expected,{selector,expected});
try{
  await ready();browser=await chromium.launch({channel:'chrome'});
  for(const width of [390,1280]){
    const ctx=await contextFor(width);
    try{
      // Mock speech and storage failures only in this disposable browser context.
      await ctx.addInitScript(()=>{
        window.__spoken=[];window.__denyWrites=false;window.__denyReads=false;
        Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{lang:'en-US',name:'Test US voice'}],cancel(){},speak(u){window.__spoken.push(u)}},configurable:true});
        window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
        const set=Storage.prototype.setItem,get=Storage.prototype.getItem,remove=Storage.prototype.removeItem;
        Storage.prototype.setItem=function(k,v){if(window.__denyWrites && k.startsWith('openaa-en:'))throw Error('blocked');return set.call(this,k,v);};
        Storage.prototype.getItem=function(k){if(window.__denyReads && k.startsWith('openaa-en:'))throw Error('blocked');return get.call(this,k);};
        Storage.prototype.removeItem=function(k){if(window.__denyWrites && k.startsWith('openaa-en:'))throw Error('blocked');return remove.call(this,k);};
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{if(!window.__copyOK)throw Error('denied')}},configurable:true});
        Object.defineProperty(navigator,'share',{value:undefined,configurable:true});
        document.execCommand=()=>false;
      });
      const page=await ctx.newPage();
      let release, started;
      const held=new Promise(r=>release=r), requested=new Promise(r=>started=r);
      await page.route('**/search-index.*.json',async route=>{started();await held;await route.continue()});
      await page.goto(origin+'/');
      await page.locator('#hero-search').fill('pay stub');await requested;
      await page.locator('#hero-search').fill('');release();
      await page.evaluate(()=>window.enSearch.loadSearchIndex());
      assert.equal(await page.locator('#hero-results').innerText(),'');
      for(const q of ['pay stub','PAY-STUB','paystub','工资条']){
        await page.locator('#hero-search').fill(q);
        await page.locator('#hero-results a[href="'+path+'"]').waitFor({state:'visible'});
      }
      await page.locator('#hero-search').press('Escape');
      assert.equal(await page.locator('#hero-results').innerText(),'');
      await page.unroute('**/search-index.*.json');
      await page.goto(origin+'/search/?q=pay%20stub');
      const hit=page.locator('#search-results-full a[href="'+path+'"]');
      await hit.waitFor({state:'visible'});
      await page.locator('[data-cat-filter="work"]').click();
      await page.locator('[data-cat-filter="housing"]').click();
      await page.waitForFunction(()=>!document.querySelector('#search-results-full a[href="/words/pay-stub/"]'));
      await page.locator('#search-input').fill('');
      assert.equal(await page.locator('#search-results-full').innerText(),'');
      await page.goto(origin+'/practice/');
      const slow=page.locator('input[name="rate"][value="0.6"]'), normal=page.locator('input[name="rate"][value="0.9"]');
      await slow.check();await page.reload();assert(await slow.isChecked());
      await normal.check();assert.equal(await page.evaluate(()=>localStorage.getItem('openaa-en:speech-rate')),'0.9');
      const repeat=page.locator('[data-speak-repeat]').first();
      await repeat.click();await page.waitForFunction(()=>window.__spoken.length===1);
      await page.waitForTimeout(1850);
      assert.equal(await page.evaluate(()=>window.__spoken.length),1,'must wait for end of long utterance');
      await page.evaluate(()=>window.__spoken[0].onend());
      await page.waitForFunction(()=>window.__spoken.length===2);
      assert.deepEqual(await page.evaluate(()=>window.__spoken.map(u=>[u.text,u.rate])),Array(2).fill([await repeat.getAttribute('data-speak-repeat'),0.9]));
      await repeat.click();await page.waitForFunction(()=>window.__spoken.length===3);
      const next=page.locator('[data-speak]').nth(1);
      await next.click();await page.waitForFunction(()=>window.__spoken.length===4);
      await page.evaluate(()=>window.__spoken[2].onend());
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(()=>window.__spoken.length),4,'stale repeat must not return');
      assert.equal(await page.evaluate(()=>window.__spoken[3].text),await next.getAttribute('data-speak'));
      await page.locator('[data-speak-slow]').first().click();assert(await slow.isChecked());
      await page.goto(origin+path);
      const fav=page.locator('[data-fav]').first();
      await page.evaluate(()=>{window.__denyReads=true;});
      await fav.click();await textIs(page,'.oa-toast','无法读取收藏，请检查浏览器存储设置');
      assert.equal(await fav.getAttribute('aria-pressed'),'false');
      await page.evaluate(()=>{window.__denyReads=false;window.__denyWrites=true;});
      await fav.click();await textIs(page,'.oa-toast','收藏修改失败，请重试');
      assert.equal(await fav.getAttribute('aria-pressed'),'false');
      await page.evaluate(()=>{window.__denyWrites=false;});
      await fav.click();await textIs(page,'.oa-toast','已收藏');
      assert.equal(await fav.getAttribute('aria-pressed'),'true');
      await page.locator('[data-copy]').first().click();await textIs(page,'.oa-toast','复制失败，请手动复制');
      await page.evaluate(()=>{window.__copyOK=true;});
      await page.locator('[data-copy]').first().click();await textIs(page,'.oa-toast','已复制');
      await page.evaluate(()=>{window.__copyOK=false;});
      await page.locator('[data-share]').click();await textIs(page,'.oa-toast','分享失败，请手动复制链接');
      await page.route('**/search-index.*.json',r=>r.fulfill({status:503,body:'offline'}));
      await page.goto(origin+'/favorites/');
      await page.getByText('收藏内容加载失败，收藏记录已保留。').waitFor();
      await page.unroute('**/search-index.*.json');await page.getByRole('button',{name:'重试',exact:true}).click();
      const row=page.locator('[data-fav-row]');await row.waitFor();
      await page.evaluate(()=>{window.__denyWrites=true;});
      await page.locator('[data-unfav]').click();await textIs(page,'.oa-toast','收藏修改失败，请重试');
      assert.equal(await row.count(),1);
      page.once('dialog',d=>d.accept());await page.locator('#fav-clear').click();await textIs(page,'.oa-toast','清空收藏失败，请重试');
      assert.equal(await row.count(),1);
      await page.evaluate(()=>{window.__denyWrites=false;});
      await page.locator('[data-unfav]').click();await page.locator('#fav-empty').waitFor({state:'visible'});
      assert.equal(await row.count(),0);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      console.log('Search, speech lifecycle, clipboard and favorites browser checks passed at '+width+'px');
    }finally{await ctx.close()}
  }
  // Real service worker + offline browsing. No audio or live user data is involved.
  const ctx=await contextFor(390,'allow');
  try{
    const page=await ctx.newPage();
    await page.goto(origin+'/');
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await page.goto(origin+path);
    await page.goto(origin+'/search/?q=pay%20stub');
    await page.locator('#search-results-full a[href="'+path+'"]').waitFor();
    await page.waitForFunction(async()=>!!await (await caches.open('openaa-en-v2')).match('/words/pay-stub/'));
    // Stop the isolated server as well: CDP's page offline switch alone may not
    // affect networking in a separate service worker process.
    assert.equal(await page.evaluate(async()=>!!await (await caches.open('openaa-en-v2')).match('/words/absence/',{ignoreSearch:true})),false,'chosen page must be uncached');
    const exited=once(server,'exit'); server.kill(); await exited;
    await ctx.setOffline(true);
    await page.goto(origin+'/search/?q=paystub');
    await page.locator('#search-results-full a[href="'+path+'"]').waitFor();
    await page.goto(origin+path);
    await page.locator('h1').waitFor();
    assert.match(await page.locator('h1').innerText(),/pay stub/i);
    const unavailable=await page.goto(origin+'/words/absence/');
    assert.equal(unavailable.status(),503);
    assert.match(await page.locator('h1').innerText(),/暂时离线/);
    console.log('Real service worker cached search/page and uncached offline response passed');
  }finally{await ctx.close()}
}finally{if(browser)await browser.close();server.kill()}
