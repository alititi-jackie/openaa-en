/* OpenAA EN 本地搜索：懒加载索引，中文子串 + 英文前缀匹配 */
(function () {
  'use strict';

  var IDX = null;
  var pendingIndex = null;
  var KIND_LABEL = { words: '词典', phrases: '常用句子', scenes: '情景英语' };
  var KIND_PATH = { words: 'words', phrases: 'phrases', scenes: 'scenes' };

  function loadSearchIndex() {
    if (IDX) return Promise.resolve(IDX);
    if (pendingIndex) return pendingIndex;
    pendingIndex = Promise.all(['words', 'phrases', 'scenes'].map(function (kind) {
      return fetch('/search-index.' + kind + '.json').then(function (r) {
        if (!r.ok) throw new Error('搜索索引加载失败');
        return r.json();
      }).then(function (items) {
        if (!Array.isArray(items) || items.some(function (item) {
          return !item || typeof item.slug !== 'string' || !Array.isArray(item.cat) || !Array.isArray(item.aliases);
        })) throw new Error('搜索索引格式错误');
        return items;
      });
    })).then(function (parts) {
      IDX = { words: parts[0], phrases: parts[1], scenes: parts[2] };
      return IDX;
    }).finally(function () { pendingIndex = null; });
    return pendingIndex;
  }

  function normalize(s) {
    return String(s || '').normalize('NFKC').toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  function compact(s) { return s.replace(/ /g, ''); }
  function matchScore(field, query) {
    var f = normalize(field);
    if (!f) return 0;
    if (f === query) return 100;
    if (f.startsWith(query)) return 60;
    if (f.includes(query)) return 40;
    if (compact(f) === compact(query)) return 35;
    if (compact(f).includes(compact(query))) return 20;
    if (query.split(' ').every(function (part) { return f.includes(part); })) return 10;
    return 0;
  }
  function scoreItem(item, query) {
    var scores = [
      matchScore(item.title, query),
      matchScore(item.en, query),
      matchScore(item.zh, query),
    ];
    (item.aliases || []).forEach(function (alias) { scores.push(matchScore(alias, query)); });
    return Math.max.apply(null, scores);
  }
  function searchAll(query, catFilter) {
    var nq = normalize(query);
    if (!nq) return Promise.resolve([]);
    return loadSearchIndex().then(function (idx) {
      var out = [];
      ['words', 'phrases', 'scenes'].forEach(function (kind) {
        idx[kind].forEach(function (item) {
          if (catFilter && item.cat.indexOf(catFilter) < 0) return;
          var score = scoreItem(item, nq);
          if (score > 0) out.push({ kind: kind, item: item, score: score });
        });
      });
      out.sort(function (a, b) { return b.score - a.score; });
      return out;
    });
  }

  function itemUrl(kind, item) {
    return '/' + KIND_PATH[kind] + '/' + encodeURIComponent(item.slug) + '/';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- 首页下拉联想 ---------- */
  function wireSearch(inputEl, resultsEl) {
    if (!inputEl || !resultsEl) return;
    var timer = null;
    var seq = 0;
    function close() {
      ++seq; clearTimeout(timer); timer = null;
      resultsEl.classList.remove('open'); resultsEl.innerHTML = '';
    }
    inputEl.addEventListener('input', function () {
      close();
      var q = inputEl.value.trim();
      if (!q) return;
      var my = ++seq;
      timer = setTimeout(function () {
        searchAll(q).then(function (hits) {
          if (my !== seq) return; /* 过期请求直接丢弃 */
          var top = hits.slice(0, 8);
          if (!top.length) {
            resultsEl.innerHTML = '<a href="/search/?q=' + encodeURIComponent(q) + '">没有直接匹配，去搜索页看看相关分类 →</a>';
          } else {
            resultsEl.innerHTML = top.map(function (h) {
              return '<a href="' + itemUrl(h.kind, h.item) + '">' +
                '<span class="r-en">' + escapeHtml(h.item.title) + '</span>' +
                '<span class="r-tag">' + KIND_LABEL[h.kind] + '</span><br>' +
                '<span class="r-zh">' + escapeHtml(h.item.zh || '') + '</span></a>';
            }).join('');
          }
          resultsEl.classList.add('open');
        }).catch(function () {
          if (my !== seq) return;
          resultsEl.innerHTML = '<a href="/search/?q=' + encodeURIComponent(q) + '">搜索加载失败，请重试</a>';
          resultsEl.classList.add('open');
        });
      }, 200);
    });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        window.location.href = '/search/?q=' + encodeURIComponent(inputEl.value.trim());
      } else if (e.key === 'Escape') { close(); }
    });
    document.addEventListener('click', function (e) {
      if (!resultsEl.contains(e.target) && e.target !== inputEl) close();
    });
  }

  /* ---------- /search/ 结果页 ---------- */
  function renderSearchPage() {
    var input = document.getElementById('search-input');
    var box = document.getElementById('search-results-full');
    var count = document.getElementById('search-count');
    var empty = document.getElementById('search-empty');
    if (!input || !box) return;
    var params = new URLSearchParams(window.location.search);
    var q = (params.get('q') || '').trim();
    input.value = q;

    var activeCat = null, seq = 0, timer = null;
    document.querySelectorAll('[data-cat-filter]').forEach(function (pill) {
      pill.addEventListener('click', function (e) {
        e.preventDefault();
        document.querySelectorAll('[data-cat-filter]').forEach(function (p) { p.classList.remove('on'); });
        if (activeCat === pill.getAttribute('data-cat-filter')) {
          activeCat = null;
        } else {
          activeCat = pill.getAttribute('data-cat-filter');
          pill.classList.add('on');
        }
        commitQuery();
      });
    });

    function commitQuery() {
      clearTimeout(timer); timer = null;
      q = input.value.trim();
      window.history.replaceState(null, '', '/search/?q=' + encodeURIComponent(q));
      run();
    }
    input.addEventListener('input', function () {
      ++seq;
      clearTimeout(timer);
      if (!input.value.trim()) { commitQuery(); return; }
      box.innerHTML = '';
      if (count) count.textContent = '';
      if (empty) empty.hidden = true;
      timer = setTimeout(commitQuery, 200);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commitQuery(); }
    });

    function run() {
      var my = ++seq;
      box.innerHTML = '';
      if (count) count.textContent = '';
      if (!q) {
        if (empty) empty.hidden = false;
        return;
      }
      if (empty) empty.hidden = true;
      searchAll(q, activeCat).then(function (hits) {
        if (my !== seq) return;
        if (!hits.length) {
          box.innerHTML = '';
          if (count) count.textContent = '没有找到与“' + q + '”相关的内容';
          if (empty) empty.hidden = false;
          return;
        }
        if (empty) empty.hidden = true;
        if (count) count.textContent = '找到 ' + hits.length + ' 条与“' + q + '”相关的内容';
        var groups = { words: [], phrases: [], scenes: [] };
        hits.forEach(function (h) { groups[h.kind].push(h); });
        box.innerHTML = ['words', 'phrases', 'scenes'].map(function (kind) {
          if (!groups[kind].length) return '';
          return '<section class="section"><h2>' + KIND_LABEL[kind] + '（' + groups[kind].length + '）</h2>' +
            groups[kind].slice(0, 30).map(function (h) {
              return '<div class="say-row"><div class="en">' + escapeHtml(h.item.title) + '</div>' +
                '<div class="zh">' + escapeHtml(h.item.zh || '') + '</div>' +
                '<div class="ops"><a class="oa-btn-secondary oa-btn-sm" href="' + itemUrl(h.kind, h.item) + '">查看详情 →</a>' +
                '<button type="button" class="oa-btn-secondary oa-btn-sm" data-speak="' + escapeHtml(h.item.en || h.item.title) + '">🔊 朗读</button></div></div>';
            }).join('') + '</section>';
        }).join('');
        if (window.enUI) window.enUI.refreshControls();
      }).catch(function () {
        if (my !== seq) return;
        if (count) count.textContent = '搜索加载失败，请刷新重试';
      });
    }
    run();
  }

  window.enSearch = {
    loadSearchIndex: loadSearchIndex,
    searchAll: searchAll,
    wireSearch: wireSearch,
    renderSearchPage: renderSearchPage,
  };
})();
