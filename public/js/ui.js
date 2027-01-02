/* OpenAA EN 客户端逻辑：toast / 复制 / 收藏 / 最近学习 / 朗读（Web Speech API） */
(function () {
  'use strict';

  var FAV_KEY = 'openaa-en:favs';
  var RECENT_KEY = 'openaa-en:recent';
  var RATE_KEY = 'openaa-en:speech-rate';
  var NORMAL_RATE = 0.9;
  var SLOW_RATE = 0.6;
  var KIND_PATH = { word: 'words', phrase: 'phrases', scene: 'scenes' };

  /* ---------- 语速偏好（持久化） ---------- */
  function loadRate() {
    try {
      var v = parseFloat(localStorage.getItem(RATE_KEY));
      if (v === NORMAL_RATE || v === SLOW_RATE) return v;
    } catch (e) { /* ignore */ }
    return NORMAL_RATE;
  }
  function saveRate(v) {
    if (v !== NORMAL_RATE && v !== SLOW_RATE) return;
    window.enSpeechRate = v;
    try { localStorage.setItem(RATE_KEY, String(v)); } catch (e) { toast('语速已切换，但无法保存偏好'); }
    paintSlowButtons();
  }
  window.enSpeechRate = loadRate();

  /* 慢速按钮状态反馈 */
  function paintSlowButtons() {
    var slow = window.enSpeechRate === SLOW_RATE;
    document.querySelectorAll('input[name="rate"]').forEach(function (r) { r.checked = Number(r.value) === window.enSpeechRate; });
    document.querySelectorAll('[data-speak-slow]').forEach(function (b) {
      b.setAttribute('aria-pressed', slow ? 'true' : 'false');
      b.classList.toggle('active', slow);
    });
  }

  /* ---------- toast：走 ui 的 .oa-toast（window.OpenAAUI.toast） ---------- */
  function toast(msg) {
    if (window.OpenAAUI && typeof window.OpenAAUI.toast === 'function') {
      window.OpenAAUI.toast(msg);
    }
  }

  /* ---------- storage helpers ---------- */
  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return null; }
  }
  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }

  /* ---------- 收藏 ---------- */
  function getFavs() {
    try {
      var f = JSON.parse(localStorage.getItem(FAV_KEY) || '{}');
      if (!f || typeof f !== 'object' || Array.isArray(f)) throw new Error('invalid favorites');
      return Object.fromEntries(Object.keys(KIND_PATH).map(function (kind) {
        var list = f[kind] == null ? [] : f[kind];
        if (!Array.isArray(list) || list.some(function (id) { return typeof id !== 'string'; })) throw new Error('invalid favorites');
        return [kind, list.slice()];
      }));
    } catch (e) { return null; }
  }
  function updateFav(kind, id, removeOnly) {
    var favs = getFavs();
    if (!favs || !Object.hasOwn(KIND_PATH, kind) || !id) {
      toast('无法读取收藏，请检查浏览器存储设置'); return false;
    }
    var list = favs[kind], on = list.indexOf(id) >= 0;
    if (on) favs[kind] = list.filter(function (entry) { return entry !== id; });
    else if (removeOnly) return true;
    else list.push(id);
    if (!writeJson(FAV_KEY, favs)) { toast('收藏修改失败，请重试'); return false; }
    toast(on ? '已取消收藏' : '已收藏');
    paintFavButtons();
    return true;
  }
  function clearFavs() {
    try { localStorage.removeItem(FAV_KEY); toast('已清空收藏'); return true; }
    catch (e) { toast('清空收藏失败，请重试'); return false; }
  }
  function paintFavButtons() {
    var favs = getFavs();
    if (!favs) return;
    document.querySelectorAll('[data-fav]').forEach(function (btn) {
      var kind = btn.getAttribute('data-kind') || 'phrase';
      var on = (favs[kind] || []).indexOf(btn.getAttribute('data-fav')) >= 0;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ---------- 最近学习 ---------- */
  function recordRecent() {
    var marker = document.querySelector('[data-recent]');
    if (!marker) return;
    var kind = marker.getAttribute('data-kind');
    var id = marker.getAttribute('data-id');
    var title = marker.getAttribute('data-title');
    if (!kind || !id || !title) return;
    var list = readJson(RECENT_KEY, []);
    if (!Array.isArray(list)) return;
    list = list.filter(function (r) { return r && !(r.kind === kind && r.id === id); });
    list.unshift({ kind: kind, id: id, title: title, ts: Date.now() });
    writeJson(RECENT_KEY, list.slice(0, 30));
  }
  function renderRecentHome() {
    var box = document.getElementById('recent-home');
    if (!box) return;
    var list = readJson(RECENT_KEY, []);
    if (!Array.isArray(list)) return;
    list = list.filter(function (r) { return r && typeof r.id === 'string' && typeof r.title === 'string' && Object.hasOwn(KIND_PATH, r.kind); });
    if (!list.length) return;
    var section = document.getElementById('recent-section');
    if (section) section.hidden = false;
    box.innerHTML = list.slice(0, 8).map(function (r) {
      var path = KIND_PATH[r.kind] || 'words';
      var href = '/' + path + '/' + encodeURIComponent(r.id) + '/';
      return '<a href="' + href + '">' + escapeHtml(r.title) + '</a>';
    }).join('');
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- 朗读 (Web Speech API) ---------- */
  var voices = [];
  var speechOK = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  var speechSeq = 0, speechTimer = null, utterance = null;

  function pickVoice() {
    if (!voices.length) return null;
    var us = voices.find(function (v) { return v.lang === 'en-US'; });
    if (us) return us;
    var en = voices.find(function (v) { return v.lang && v.lang.toLowerCase().indexOf('en') === 0; });
    return en || null;
  }
  function updateVoiceStatus() {
    var el = document.getElementById('voice-status');
    if (!el) return;
    if (!speechOK) {
      el.textContent = '当前浏览器不支持朗读功能，请使用 Chrome、Edge 或 Safari 访问。';
      return;
    }
    var v = pickVoice();
    if (v) {
      el.textContent = '当前语音：' + v.name + '（' + v.lang + '）';
    } else if (voices.length) {
      el.textContent = '当前设备没有美式英语语音，已使用系统默认语音，发音可能略有差异。';
    } else {
      el.textContent = '正在加载语音列表…';
    }
  }
  function loadVoices() {
    try { voices = window.speechSynthesis.getVoices(); } catch (e) { voices = []; }
    updateVoiceStatus();
  }
  function stopSpeech() {
    ++speechSeq;
    clearTimeout(speechTimer); speechTimer = null; utterance = null;
    if (speechOK) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  }
  function speak(text, rate, repeats) {
    if (!speechOK) { toast('当前浏览器不支持朗读'); return; }
    if (!text.trim()) return;
    stopSpeech();
    var my = speechSeq, remaining = repeats || 1;
    var selectedRate = rate || window.enSpeechRate || NORMAL_RATE;
    function next() {
      speechTimer = null;
      if (my !== speechSeq) return;
      try {
        var u = new SpeechSynthesisUtterance(text);
        utterance = u;
        var v = pickVoice();
        if (v) u.voice = v;
        u.lang = 'en-US'; u.rate = selectedRate;
        u.onend = function () {
          if (my !== speechSeq) return;
          utterance = null;
          if (--remaining > 0) speechTimer = setTimeout(next, 60);
        };
        u.onerror = function (e) {
          if (my !== speechSeq) return;
          utterance = null;
          if (e.error !== 'canceled' && e.error !== 'interrupted') toast('朗读失败，请重试');
        };
        window.speechSynthesis.speak(u);
      } catch (e) { utterance = null; toast('朗读失败，请重试'); }
    }
    // Preserve the existing delay after cancel for browser compatibility.
    speechTimer = setTimeout(next, 60);
  }

  function hideSpeakButtons() {
    document.querySelectorAll('[data-speak],[data-speak-slow],[data-speak-repeat]').forEach(function (b) {
      b.style.display = 'none';
    });
    var note = document.getElementById('speech-unsupported');
    if (note) note.hidden = false;
  }

  /* ---------- 全局点击委托 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element)) return;

    var shareBtn = t.closest('[data-share]');
    if (shareBtn) {
      handleShare();
      return;
    }

    var slowBtn = t.closest('[data-speak-slow]');
    if (slowBtn) {
      saveRate(SLOW_RATE);
      speak(slowBtn.getAttribute('data-speak-slow') || '', SLOW_RATE);
      return;
    }
    var speakBtn = t.closest('[data-speak]');
    if (speakBtn) {
      var rate = parseFloat(speakBtn.getAttribute('data-rate') || String(window.enSpeechRate || NORMAL_RATE)) || NORMAL_RATE;
      speak(speakBtn.getAttribute('data-speak') || '', rate);
      return;
    }
    var repeatBtn = t.closest('[data-speak-repeat]');
    if (repeatBtn) {
      var r2 = parseFloat(repeatBtn.getAttribute('data-rate') || String(window.enSpeechRate || NORMAL_RATE)) || NORMAL_RATE;
      var txt = repeatBtn.getAttribute('data-speak-repeat') || '';
      speak(txt, r2, 2);
      return;
    }
    var copyBtn = t.closest('[data-copy]');
    if (copyBtn) {
      var text = copyBtn.getAttribute('data-copy') || '';
      copyText(text, '已复制', '复制失败，请手动复制');
      return;
    }
    var favBtn = t.closest('[data-fav]');
    if (favBtn) {
      updateFav(favBtn.getAttribute('data-kind') || 'phrase', favBtn.getAttribute('data-fav'), false);
      return;
    }
    var unfavBtn = t.closest('[data-unfav]');
    if (unfavBtn) {
      if (updateFav(unfavBtn.getAttribute('data-kind') || 'phrase', unfavBtn.getAttribute('data-unfav'), true)) {
        if (window.enFavsChanged) window.enFavsChanged();
      }
      return;
    }
  });

  /* ---------- 安装到桌面 / 分享 ---------- */
  async function copyText(text, success, failure) {
    try {
      var ok = window.OpenAAUI && typeof window.OpenAAUI.copyText === 'function' && await window.OpenAAUI.copyText(text);
      toast(ok ? success : failure);
    } catch (e) { toast(failure); }
  }
  async function handleShare() {
    try {
      if (!window.OpenAAUI || typeof window.OpenAAUI.share !== 'function') throw new Error('share unavailable');
      await window.OpenAAUI.share({ title: document.title, url: window.location.href }, function (ok) {
        toast(ok ? '链接已复制' : '分享失败，请手动复制链接');
      });
    } catch (e) { toast('分享失败，请手动复制链接'); }
  }

  function refreshControls() {
    paintFavButtons(); paintSlowButtons();
    if (!speechOK) hideSpeakButtons();
  }
  window.enUI = { getFavs: getFavs, clearFavs: clearFavs, refreshControls: refreshControls };
  document.addEventListener('change', function (e) {
    if (e.target instanceof Element && e.target.matches('input[name="rate"]') && e.target.checked) {
      stopSpeech(); saveRate(Number(e.target.value));
    }
  });
  window.addEventListener('pagehide', stopSpeech);

  /* ---------- 初始化 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    refreshControls();
    recordRecent();
    renderRecentHome();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    }
    if (speechOK) {
      loadVoices();
      if ('onvoiceschanged' in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
      }
      setTimeout(loadVoices, 500);
    } else {
      hideSpeakButtons();
    }
    updateVoiceStatus();
  });
})();

/* OpenAA 家族站点下拉菜单 */
document.addEventListener('DOMContentLoaded', function () {
  var btn = document.querySelector('[data-sites-btn]');
  var menu = document.getElementById('sitesMenu');
  if (!btn || !menu) return;
  if (!window.OpenAAUI || typeof window.OpenAAUI.bindMenu !== 'function') return;
  var close = window.OpenAAUI.bindMenu(btn, menu);
  menu.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
});

/* 频道导航：窄屏时把当前频道滚入可视区 */
document.addEventListener('DOMContentLoaded', function () {
  var nav = document.querySelector('.oa-sitenav-in');
  if (!nav) return;
  var cur = nav.querySelector('a[aria-current="page"]');
  if (!cur) return;
  var navRect = nav.getBoundingClientRect();
  var curRect = cur.getBoundingClientRect();
  nav.scrollLeft += curRect.left - navRect.left - (nav.clientWidth - cur.offsetWidth) / 2;
});
