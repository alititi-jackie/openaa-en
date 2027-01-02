#!/usr/bin/env node
/**
 * openaa-en 构建产物校验：页面数、死链、SEO 要素、搜索索引、sitemap。
 * 失败时非零退出，CI 直接拦下。
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const errors = [];
const warns = [];

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (e.endsWith('.html')) out.push(p);
  }
  return out;
}

if (!existsSync(dist)) {
  console.error('FAIL: dist/ 不存在，先跑 npm run build');
  process.exit(1);
}

const pages = walk(dist).filter(p => !/baidu_verify_[^/]*\.html$/.test(p));
console.log(`pages: ${pages.length}`);

// 1. 必备文件
for (const f of ['sitemap-index.xml', 'sitemap.xml', 'CNAME', 'robots.txt',
                 'search-index.words.json', 'search-index.phrases.json', 'search-index.scenes.json']) {
  if (!existsSync(join(dist, f))) errors.push(`缺失 dist/${f}`);
}
// robots.txt must advertise the canonical sitemap.xml URL.
const robotsTxt = existsSync(join(dist, 'robots.txt')) ? readFileSync(join(dist, 'robots.txt'), 'utf8') : '';
if (!/Sitemap:\s*https:\/\/en\.openaa\.com\/sitemap\.xml\s*(?:\r?\n|$)/i.test(robotsTxt)) {
  errors.push('robots.txt 未指向 https://en.openaa.com/sitemap.xml');
}
const directSitemap = existsSync(join(dist, 'sitemap.xml')) ? readFileSync(join(dist, 'sitemap.xml'), 'utf8') : '';
if (!directSitemap.includes('<urlset') && !directSitemap.includes('<sitemapindex')) {
  errors.push('dist/sitemap.xml 不是有效的 sitemap XML');
}

// sitemap 子文件
const smIndex = existsSync(join(dist, 'sitemap-index.xml')) ? readFileSync(join(dist, 'sitemap-index.xml'), 'utf8') : '';
for (const m of smIndex.matchAll(/<loc>(.*?)<\/loc>/g)) {
  const u = new URL(m[1]);
  if (!existsSync(join(dist, u.pathname))) errors.push(`sitemap 指向不存在的文件: ${u.pathname}`);
}

// 2. 每页 SEO 要素 + 死链
const urlToFile = new Map();
for (const p of pages) {
  const rel = p.slice(dist.length).replace(/\\/g, '/');
  const url = rel.endsWith('/index.html') ? rel.slice(0, -10) || '/' : rel;
  urlToFile.set(url, p);
}
// Search results are generated in JS, so normal HTML href validation alone misses them.
for (const kind of ['words', 'phrases', 'scenes']) {
  const file = join(dist, 'search-index.' + kind + '.json');
  if (!existsSync(file)) continue;
  try {
    const items = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(items)) throw new Error('not an array');
    const seen = new Set();
    for (const item of items) {
      if (typeof item?.slug !== 'string' || !item.slug || seen.has(item.slug) ||
          !Array.isArray(item.aliases) || !Array.isArray(item.cat)) {
        errors.push(kind + ': 无效或重复搜索记录 ' + item?.slug); continue;
      }
      seen.add(item.slug);
      if (!urlToFile.has('/' + kind + '/' + encodeURIComponent(item.slug) + '/'))
        errors.push(kind + ': 搜索结果无详情页 ' + item.slug);
    }
    console.log(kind + ' search entries: ' + seen.size);
  } catch (error) { errors.push(kind + ': 无效搜索索引 ' + error.message); }
}
let checkedLinks = 0;
for (const p of pages) {
  const html = readFileSync(p, 'utf8');
  const rel = p.slice(dist.length);
  if (!rel.endsWith('/404.html') && html.includes('class="oa-header"') && html.split('src="https://openaa.com/analytics/tracker.js"').length - 1 !== 1) errors.push(`${rel}: 页面统计脚本缺失或重复`);
  if (!/<title>[^<]{6,}<\/title>/.test(html)) errors.push(`${rel}: 缺 title`);
  if (!/<meta name="description" content="[^"]{20,}"/.test(html)) warns.push(`${rel}: description 缺失或过短`);
  if (!/<link rel="canonical" href="https:\/\/en\.openaa\.com[^"]*"/.test(html))
    errors.push(`${rel}: canonical 缺失或域名错误`);
  if (/www\.openaa\.com/.test(html)) errors.push(`${rel}: 含 www.openaa.com（必须用裸域名）`);
  for (const m of html.matchAll(/href="(\/[^"#?]*?)"/g)) {
    const href = m[1];
    if (/\.(css|js|png|jpg|jpeg|svg|ico|json|xml|webmanifest)$/.test(href)) {
      if (!existsSync(join(dist, href))) errors.push(`${rel}: 静态资源 404 ${href}`);
      continue;
    }
    checkedLinks++;
    const key = href.endsWith('/') ? href : href + '/';
    if (!urlToFile.has(key) && !urlToFile.has(href))
      errors.push(`${rel}: 死链 ${href}`);
  }
}
console.log(`internal links checked: ${checkedLinks}`);

for (const route of ['index.html', 'privacy/index.html']) {
  const html = readFileSync(join(dist, route), 'utf8');
  if (html.split('src="https://openaa.com/analytics/tracker.js"').length - 1 !== 1) errors.push(`${route}: 页面统计脚本缺失或重复`);
  if (route.includes('privacy') && !html.includes('网站访问统计')) errors.push('隐私统计声明缺失');
}

// 3. 404 页
if (!existsSync(join(dist, '404.html'))) warns.push('缺 404.html');

console.log(`\nerrors: ${errors.length}, warnings: ${warns.length}`);
for (const w of warns) console.log('WARN:', w);
for (const e of errors) console.log('ERROR:', e);
process.exit(errors.length ? 1 : 0);
