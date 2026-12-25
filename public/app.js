/* ============================================================
   影片盒子 · 前端逻辑
   无框架、无构建、无外部依赖。
   ============================================================ */
'use strict';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  movies: [],
  progress: {},
  categories: ['全部'],
  actors: [],
  actor: '全部',
  source: 'demo',
  movieDirs: [],
  category: '全部',
  genre: '全部',
  query: '',
  sort: 'recent',
  view: 'grid',
};

const LS_KEY = 'filmbox_progress_v1';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`;
}
function coverStyle(m) {
  return `--c1:${m.colors?.[0] || '#1b2033'};--c2:${m.colors?.[1] || '#3b4260'}`;
}
function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, ms);
}

/* ------------------------------------------------------------ 数据 */
function loadLocalProgress() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}');
  } catch { return {}; }
}
function saveLocalProgress(p) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch { /* 忽略 */ }
}
async function fetchJSON(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function initData() {
  try {
    const [movieData, serverProgress] = await Promise.all([
      fetchJSON('/api/movies'),
      fetchJSON('/api/progress'),
    ]);
    state.movies = movieData.movies || [];
    state.categories = movieData.categories || ['全部'];
    state.actors = movieData.actors || [];
    state.source = movieData.source;
    state.movieDirs = movieData.movieDirs || [];
    // 服务端与本地合并，本地更新更优先
    state.progress = { ...serverProgress, ...loadLocalProgress() };
  } catch (e) {
    console.error('加载数据失败', e);
    toast('无法连接到本地服务，请确认 server.js 正在运行');
  }
  renderAll();
}

async function pushProgress(id, position, duration, title, completed = false) {
  const item = {
    position, duration, title, completed, updatedAt: Date.now(),
  };
  state.progress[id] = { ...(state.progress[id] || {}), ...item };
  saveLocalProgress(state.progress);
  renderContinue();
  try {
    await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...item }),
    });
  } catch { /* 离线时仅保留本地 */ }
}

/* ------------------------------------------------------------ 渲染 */
function allGenres() {
  const set = new Set();
  state.movies.forEach((m) => (m.genres || []).forEach((g) => set.add(g)));
  return ['全部', ...set];
}

function filteredMovies() {
  const q = state.query.trim().toLowerCase();
  let list = state.movies.filter((m) => {
    if (state.category !== '全部' && m.category !== state.category) return false;
    if (state.genre !== '全部' && !(m.genres || []).includes(state.genre)) return false;
    if (state.actor !== '全部' && !(m.actors || []).includes(state.actor)) return false;
    if (q) {
      const text = `${m.title} ${m.original || ''} ${m.category} ${(m.genres || []).join(' ')} ${(m.actors || []).join(' ')} ${m.desc || ''}`.toLowerCase();
      if (!text.includes(q)) return false;
    }
    return true;
  });
  const by = {
    recent: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    title: (a, b) => a.title.localeCompare(b.title, 'zh-CN'),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0),
    size: (a, b) => (b.size || 0) - (a.size || 0),
    year: (a, b) => (b.year || 0) - (a.year || 0),
  };
  return list.sort(by[state.sort] || by.recent);
}

function renderCategories() {
  $('#categoryBar').innerHTML = state.categories.map((c) =>
    `<button class="chip ${c === state.category ? 'active' : ''}" data-category="${esc(c)}" type="button">${esc(c)}</button>`
  ).join('');
  const genres = allGenres();
  if (!genres.includes(state.genre)) state.genre = '全部';
  $('#genreBar').innerHTML = genres.map((g) =>
    `<button class="chip ${g === state.genre ? 'active' : ''}" data-genre="${esc(g)}" type="button">${esc(g)}</button>`
  ).join('');
  // 演员栏：有演员数据时才显示，人数多时横向滚动
  const actorBar = $('#actorBar');
  if (!state.actors.length) {
    actorBar.hidden = true;
  } else {
    if (!state.actors.includes(state.actor)) state.actor = '全部';
    actorBar.hidden = false;
    actorBar.innerHTML = `<span class="actor-label">演员</span>` + ['全部', ...state.actors].map((a) =>
      `<button class="chip ${a === state.actor ? 'active' : ''}" data-actor="${esc(a)}" type="button">${esc(a)}</button>`
    ).join('');
  }
}

function renderContinue() {
  const entries = Object.entries(state.progress)
    .filter(([, p]) => p && p.position > 5 && p.position < (p.duration || Infinity) * 0.98)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, 8);
  const section = $('#continueSection');
  if (!entries.length) { section.hidden = true; return; }
  section.hidden = false;
  $('#continueRow').innerHTML = entries.map(([id, p]) => {
    const m = state.movies.find((x) => x.id === id);
    const title = m?.title || p.title || '未知影片';
    const pct = Math.min(100, Math.round((p.position / (p.duration || 1)) * 100));
    const emoji = m?.emoji || '🎬';
    const style = m ? coverStyle(m) : '--c1:#1b2033;--c2:#3b4260';
    return `<div class="continue-card" data-play="${esc(id)}" role="button" tabindex="0">
      <div class="continue-thumb" style="${style}">${esc(emoji)}</div>
      <div class="continue-info">
        <strong>${esc(title)}</strong>
        <small>看到 ${fmtTime(p.position)} · 还剩 ${fmtTime((p.duration || 0) - p.position)}</small>
        <div class="mini-progress"><i style="width:${pct}%"></i></div>
      </div>
    </div>`;
  }).join('');
}

function episodeLabel(m) {
  return m.season && m.episode ? `S${String(m.season).padStart(2, '0')}E${String(m.episode).padStart(2, '0')}` : '';
}
function cardHTML(m) {
  const p = state.progress[m.id];
  const pct = p && p.duration ? Math.min(100, Math.round((p.position / p.duration) * 100)) : 0;
  const resume = pct > 0 && pct < 98 ? `<div class="card-resume">续播 ${fmtTime(p.position)}</div>` : '';
  const progress = pct > 0 && pct < 98 ? `<div class="card-progress"><i style="width:${pct}%"></i></div>` : '';
  const ep = episodeLabel(m);
  return `<article class="movie-card" data-id="${esc(m.id)}" tabindex="0">
    <div class="cover" style="${coverStyle(m)}">
      <span class="cover-emoji">${esc(m.emoji || '🎬')}</span>
      <div class="cover-shade"></div>
      ${ep ? `<span class="episode-badge">${esc(ep)}</span>` : ''}
      <div class="cover-title">${esc(m.title)}</div>
      <span class="category-badge">${esc(m.category || '影片')}</span>
      ${m.rating ? `<span class="rating-badge"><svg class="icon"><use href="#i-star"/></svg>${m.rating}</span>` : ''}
      <div class="hover-play"><span><svg class="icon"><use href="#i-play"/></svg></span></div>
      ${resume}${progress}
    </div>
    <div class="card-body">
      <div class="card-main">
        <strong>${ep ? `${esc(ep)} · ${esc(m.title)}` : esc(m.title)}</strong>
        <div class="card-meta">
          <span>${m.year || '—'}</span><span class="dot"></span>
          <span>${esc(m.durationText || '—')}</span><span class="dot"></span>
          <span>${esc(m.sizeText || '')}</span>
          ${m.demo ? '<span class="dot"></span><span>演示</span>' : ''}
        </div>
        <div class="card-genres">
          ${(m.actors || []).slice(0, 2).map((a) => `<span class="actor-tag" data-actor="${esc(a)}">${esc(a)}</span>`).join('')}
          ${(m.genres || []).slice(0, 2).map((g) => `<span>${esc(g)}</span>`).join('')}
        </div>
      </div>
      <div class="card-actions">
        <button class="play-act" data-act="play" type="button"><svg class="icon"><use href="#i-play"/></svg>播放</button>
        <button data-act="detail" type="button"><svg class="icon"><use href="#i-info"/></svg>详情</button>
      </div>
    </div>
  </article>`;
}

function renderMovies() {
  const list = filteredMovies();
  $('#movieCount').textContent = list.length;
  $('#emptyState').hidden = list.length > 0;
  $('#movieGrid').classList.toggle('list-view', state.view === 'list');
  $('#movieGrid').innerHTML = list.map(cardHTML).join('');
}

function renderAll() {
  renderCategories();
  renderContinue();
  renderMovies();
  if (state.source === 'demo') {
    const tip = $('#sourceTip');
    tip.hidden = false;
    tip.innerHTML = `<svg class="icon"><use href="#i-info"/></svg><span>当前为 <b>演示数据</b>（点击播放可体验完整交互）。将影片放入 <b>${esc(state.movieDirs.join(' / '))}</b> 后重启服务，即自动读取硬盘影片。</span>`;
  } else {
    $('#sourceTip').hidden = true;
  }
}

/* ------------------------------------------------------------ 详情 */
let detailTarget = null;
function openDetail(movie) {
  detailTarget = movie;
  $('#detailCover').textContent = movie.emoji || '🎬';
  $('#detailCover').style.cssText = coverStyle(movie);
  $('#detailTitle').textContent = movie.title;
  $('#detailOriginal').textContent = movie.original || '';
  const dep = episodeLabel(movie);
  $('#detailTags').innerHTML = [
    movie.category,
    ...(dep ? [dep] : []),
    ...(movie.actors || []).map((a) => `<span class="actor-tag" data-actor="${esc(a)}">👤 ${esc(a)}</span>`),
    ...(movie.genres || []),
  ].map((t) => (t.startsWith('<span') ? t : `<span>${esc(t)}</span>`)).join('');
  $('#detailStats').innerHTML = [
    ['年份', movie.year || '—'], ['时长', movie.durationText || '—'],
    ['大小', movie.sizeText || '—'], ['画质', movie.resolution || '—'],
    ['格式', (movie.format || '—').toUpperCase()],
    ...(movie.rating ? [['评分', movie.rating]] : []),
  ].map(([k, v]) => `<span>${k} <b>${esc(v)}</b></span>`).join('');
  $('#detailDesc').textContent = movie.desc || '暂无介绍';
  $('#detailPlayBtn').innerHTML = `<svg class="icon"><use href="#i-play"/></svg> ${movie.playable ? '立即播放' : '尝试播放（浏览器可能不支持该格式）'}`;
  $('#detailModal').hidden = false;
}
function closeDetail() { $('#detailModal').hidden = true; }

/* ------------------------------------------------------------ 演示播放引擎 */
class DemoEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.t = 0;
    this.duration = 1;
    this.playing = false;
    this.rate = 1;
    this.movie = null;
    this.last = 0;
    this.ontimeupdate = null;
    this.onended = null;
    this.onloaded = null;
    requestAnimationFrame((n) => this._loop(n));
  }
  load(movie) {
    this.movie = movie;
    this.duration = Math.max(1, movie.duration || 1);
    this.t = 0;
    this.playing = false;
    this.rate = 1;
    this._draw();
    this.onloaded?.();
  }
  play() { if (this.t >= this.duration) this.t = 0; this.playing = true; this.last = performance.now(); }
  pause() { this.playing = false; }
  seek(t) { this.t = Math.max(0, Math.min(t, this.duration)); this._draw(); }
  setRate(r) { this.rate = r; }
  get currentTime() { return this.t; }
  _loop(now) {
    if (this.playing) {
      const dt = Math.min((now - this.last) / 1000, 0.12);
      this.last = now;
      this.t += dt * this.rate;
      if (this.t >= this.duration) {
        this.t = this.duration;
        this.playing = false;
        this.onended?.();
      }
      this._draw();
      this.ontimeupdate?.();
    } else {
      this.last = now;
    }
    requestAnimationFrame((n) => this._loop(n));
  }
  _draw() {
    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth || 960, h = c.clientHeight || 540;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = this.movie || { colors: ['#16233b', '#4b6ea8'], emoji: '🎬', title: '影片' };
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, m.colors?.[0] || '#16233b');
    g.addColorStop(1, m.colors?.[1] || '#4b6ea8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 流动光斑
    const t = this.t;
    for (let i = 0; i < 6; i++) {
      const x = w * (0.5 + 0.42 * Math.sin(t * 0.22 + i * 1.7));
      const y = h * (0.5 + 0.38 * Math.cos(t * 0.17 + i * 2.3));
      const r = Math.min(w, h) * (0.22 + 0.1 * Math.sin(t * 0.4 + i));
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,0.16)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 漂浮粒子
    for (let i = 0; i < 36; i++) {
      const px = (i * 137.5 + t * 12 * (1 + (i % 3))) % w;
      const py = (i * 89.3 + Math.sin(t * 0.5 + i) * 30 + h) % h;
      ctx.fillStyle = `rgba(255,255,255,${0.08 + 0.14 * (i % 4) / 4})`;
      ctx.beginPath();
      ctx.arc(px, py, 1 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(Math.min(w, h) * 0.3)}px system-ui, sans-serif`;
    ctx.fillText(m.emoji || '🎬', w / 2, h * 0.40);
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.075)}px -apple-system, "PingFang SC", sans-serif`;
    ctx.fillText(m.title || '', w / 2, h * 0.66);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `${Math.round(Math.min(w, h) * 0.032)}px -apple-system, "PingFang SC", sans-serif`;
    ctx.fillText('演示画面 · 放入本地影片后显示真实视频', w / 2, h * 0.75);
    // 右上演示标
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = `${Math.round(Math.min(w, h) * 0.026)}px system-ui, sans-serif`;
    ctx.fillText('DEMO', w - 18, 26);
  }
}

/* ------------------------------------------------------------ 播放器控制 */
const player = {
  movie: null,
  engine: null,
  mode: null,       // 'video' | 'demo'
  rate: 1,
  lastReport: 0,
  init() {
    this.engine = new DemoEngine($('#demoCanvas'));
    this.engine.ontimeupdate = () => this.onTime();
    this.engine.onended = () => this.onEnded();
    const v = $('#videoEl');
    v.ontimeupdate = () => this.onTime();
    v.onended = () => this.onEnded();
    v.onloadedmetadata = () => { $('#playerLoading').hidden = true; this.updateUI(); };
    v.onprogress = () => this.updateBuffered();
  },
  open(movie) {
    this.movie = movie;
    this.rate = 1;
    $('#playerTitle').textContent = movie.title;
    $('#playerMeta').textContent = `${movie.year || ''} · ${movie.category || ''} · ${movie.durationText || ''}`;
    $('#playerModal').hidden = false;
    $('#playerLoading').hidden = true;
    const v = $('#videoEl');
    const canvas = $('#demoCanvas');

    if (movie.demo) {
      this.mode = 'demo';
      v.pause(); v.removeAttribute('src'); v.load(); v.hidden = true;
      canvas.hidden = false;
      this.engine.load(movie);
      this.engine.setRate(1);
    } else {
      this.mode = 'video';
      canvas.hidden = true;
      v.hidden = false;
      v.src = `/video/${encodeURIComponent(movie.id)}`;
      v.playbackRate = 1;
      $('#playerLoading').hidden = false;
      const saved = state.progress[movie.id];
      if (saved?.position > 5 && saved.position < (saved.duration || movie.duration || Infinity) * 0.98) {
        v.onloadedmetadata = () => {
          $('#playerLoading').hidden = true;
          try { v.currentTime = saved.position; } catch { /* 忽略 */ }
          this.updateUI();
        };
      } else {
        v.onloadedmetadata = () => { $('#playerLoading').hidden = true; this.updateUI(); };
      }
    }
    $('#speedBtn').textContent = '1.0×';
    this.updateUI();
    this.startReport();
  },
  close() {
    this.saveNow();
    this.pause();
    $('#videoEl').pause();
    $('#playerModal').hidden = true;
    this.stopReport();
  },
  play() {
    if (this.mode === 'demo') this.engine.play();
    else $('#videoEl').play().catch(() => {});
    $('#centerPlay').hidden = true;
    this.setPlayIcon(true);
  },
  pause() {
    if (this.mode === 'demo') this.engine.pause();
    else $('#videoEl').pause();
    this.setPlayIcon(false);
  },
  toggle() { this.isPlaying() ? this.pause() : this.play(); },
  isPlaying() { return this.mode === 'demo' ? this.engine.playing : !$('#videoEl').paused; },
  get current() { return this.mode === 'demo' ? this.engine.currentTime : $('#videoEl').currentTime; },
  get duration() { return this.mode === 'demo' ? this.engine.duration : ($('#videoEl').duration || this.movie?.duration || 1); },
  seek(t) {
    if (this.mode === 'demo') this.engine.seek(t);
    else { try { $('#videoEl').currentTime = t; } catch { /* 忽略 */ } }
    this.updateUI();
    this.saveNow();
  },
  skip(delta) { this.seek(this.current + delta); },
  setRate(r) {
    this.rate = r;
    if (this.mode === 'demo') this.engine.setRate(r);
    else $('#videoEl').playbackRate = r;
    $('#speedBtn').textContent = `${r.toFixed(1)}×`;
  },
  setVolume(v) {
    $('#videoEl').volume = v;
    $('#videoEl').muted = v === 0;
    $('#muteBtn').innerHTML = `<svg class="icon"><use href="#${v === 0 ? 'i-mute' : 'i-volume'}"/></svg>`;
  },
  onTime() {
    this.updateUI();
    const now = Date.now();
    if (now - this.lastReport > 4000 && this.isPlaying()) {
      this.lastReport = now;
      this.saveNow();
    }
  },
  onEnded() {
    this.setPlayIcon(false);
    if (this.movie) pushProgress(this.movie.id, this.duration, this.duration, this.movie.title, true);
    toast('播放完成');
  },
  saveNow() {
    if (!this.movie) return;
    const pos = this.current, dur = this.duration;
    if (pos > 0) pushProgress(this.movie.id, pos, dur, this.movie.title, pos >= dur * 0.98);
  },
  updateUI() {
    const cur = this.current, dur = this.duration || 1;
    const pct = Math.min(100, (cur / dur) * 100);
    $('#seekPlayed').style.width = `${pct}%`;
    $('#seekThumb').style.left = `${pct}%`;
    $('#timeLabel').textContent = `${fmtTime(cur)} / ${fmtTime(dur)}`;
    this.setPlayIcon(this.isPlaying());
  },
  updateBuffered() {
    const v = $('#videoEl');
    if (!v.buffered?.length || !v.duration) return;
    $('#seekBuffered').style.width = `${(v.buffered.end(v.buffered.length - 1) / v.duration) * 100}%`;
  },
  setPlayIcon(playing) {
    $('#playBtn').innerHTML = `<svg class="icon"><use href="#${playing ? 'i-pause' : 'i-play'}"/></svg>`;
    $('#centerPlay').hidden = playing;
  },
  startReport() {
    this.stopReport();
    this._reportTimer = setInterval(() => { if (this.isPlaying()) this.saveNow(); }, 5000);
  },
  stopReport() { if (this._reportTimer) clearInterval(this._reportTimer); },
};

/* ------------------------------------------------------------ 事件绑定 */
function bindEvents() {
  // 搜索（防抖）
  let timer;
  $('#searchInput').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = e.target.value;
      $('#clearSearch').hidden = !state.query;
      renderMovies();
    }, 140);
  });
  $('#clearSearch').addEventListener('click', () => {
    $('#searchInput').value = '';
    state.query = '';
    $('#clearSearch').hidden = true;
    renderMovies();
    $('#searchInput').focus();
  });
  // 分类 / 类型
  $('#categoryBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-category]');
    if (!b) return;
    state.category = b.dataset.category;
    renderCategories(); renderMovies();
  });
  $('#genreBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-genre]');
    if (!b) return;
    state.genre = b.dataset.genre;
    renderCategories(); renderMovies();
  });
  $('#actorBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-actor]');
    if (!b) return;
    state.actor = b.dataset.actor;
    renderCategories(); renderMovies();
  });
  $('#sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; renderMovies(); });
  $('#gridViewBtn').addEventListener('click', () => setView('grid'));
  $('#listViewBtn').addEventListener('click', () => setView('list'));
  function setView(v) {
    state.view = v;
    $('#gridViewBtn').classList.toggle('active', v === 'grid');
    $('#listViewBtn').classList.toggle('active', v === 'list');
    renderMovies();
  }

  // 卡片点击（事件委托）
  $('#movieGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.movie-card');
    if (!card) return;
    // 点击演员标签 → 按该演员筛选
    const actorTag = e.target.closest('.actor-tag');
    if (actorTag) {
      state.actor = actorTag.dataset.actor;
      renderCategories(); renderMovies();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const movie = state.movies.find((m) => m.id === card.dataset.id);
    if (!movie) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'detail') openDetail(movie);
    else if (act === 'play') { closeDetail(); player.open(movie); player.play(); }
    else openDetail(movie);
  });
  $('#movieGrid').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('movie-card')) {
      e.preventDefault();
      e.target.click();
    }
  });
  $('#continueRow').addEventListener('click', (e) => {
    const card = e.target.closest('[data-play]');
    if (!card) return;
    const movie = state.movies.find((m) => m.id === card.dataset.play);
    if (movie) { player.open(movie); player.play(); }
    else toast('该影片已不在当前列表中');
  });
  $('#clearHistoryBtn').addEventListener('click', async () => {
    if (!confirm('确定清除所有播放记录吗？')) return;
    state.progress = {};
    saveLocalProgress({});
    try {
      await fetch('/api/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch { /* 忽略 */ }
    renderContinue(); renderMovies();
    toast('播放记录已清除');
  });

  // 详情
  $('#closeDetail').addEventListener('click', closeDetail);
  $('#detailModal').addEventListener('click', (e) => {
    if (e.target === $('#detailModal')) return closeDetail();
    const actorTag = e.target.closest('.actor-tag');
    if (actorTag) {
      state.actor = actorTag.dataset.actor;
      closeDetail();
      renderCategories(); renderMovies();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  $('#detailPlayBtn').addEventListener('click', () => { closeDetail(); if (detailTarget) { player.open(detailTarget); player.play(); } });

  // 播放器
  $('#closePlayer').addEventListener('click', () => player.close());
  $('#centerPlay').addEventListener('click', () => player.play());
  $('#playBtn').addEventListener('click', () => player.toggle());
  $('#backBtn').addEventListener('click', () => player.skip(-10));
  $('#forwardBtn').addEventListener('click', () => player.skip(10));
  $('#muteBtn').addEventListener('click', () => {
    const v = $('#videoEl');
    player.setVolume(v.muted || v.volume === 0 ? Number($('#volumeSlider').value) || 0.8 : 0);
  });
  $('#volumeSlider').addEventListener('input', (e) => player.setVolume(Number(e.target.value)));
  $('#speedBtn').addEventListener('click', () => {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(player.rate) + 1) % rates.length];
    player.setRate(next);
  });
  $('#fullscreenBtn').addEventListener('click', () => {
    const shell = $('.player-shell');
    if (document.fullscreenElement) document.exitFullscreen();
    else shell.requestFullscreen?.().catch(() => toast('当前浏览器不支持全屏'));
  });

  // 进度条拖动 / 点击
  const seek = $('#seekBar');
  function seekFromEvent(e) {
    const rect = seek.getBoundingClientRect();
    const x = (e.touches?.[0]?.clientX ?? e.clientX) - rect.left;
    player.seek(Math.max(0, Math.min(1, x / rect.width)) * player.duration);
  }
  let dragging = false;
  seek.addEventListener('mousedown', (e) => { dragging = true; seekFromEvent(e); });
  window.addEventListener('mousemove', (e) => { if (dragging) seekFromEvent(e); });
  window.addEventListener('mouseup', () => { dragging = false; });
  seek.addEventListener('touchstart', (e) => { dragging = true; seekFromEvent(e); }, { passive: true });
  window.addEventListener('touchend', () => { dragging = false; });
  seek.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); player.skip(-10); }
    if (e.key === 'ArrowRight') { e.preventDefault(); player.skip(10); }
  });
  $('#stage').addEventListener('click', (e) => {
    if (e.target.closest('#centerPlay')) return;
    if (!player.isPlaying()) player.play();
  });

  // 键盘快捷键 / 离开保存
  document.addEventListener('keydown', (e) => {
    if (!$('#playerModal').hidden) {
      if (e.key === 'Escape') { player.close(); return; }
      if (e.key === ' ' && !['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) { e.preventDefault(); player.toggle(); }
      if (e.key === 'ArrowLeft' && !['INPUT', 'SELECT'].includes(e.target.tagName)) player.skip(-10);
      if (e.key === 'ArrowRight' && !['INPUT', 'SELECT'].includes(e.target.tagName)) player.skip(10);
    } else if (e.key === 'Escape' && !$('#detailModal').hidden) closeDetail();
    if (e.key === '/' && document.activeElement !== $('#searchInput')) {
      e.preventDefault(); $('#searchInput').focus();
    }
  });
  window.addEventListener('beforeunload', () => player.saveNow());
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.saveNow(); });
}

/* ------------------------------------------------------------ 启动 */
(async function main() {
  player.init();
  bindEvents();
  await initData();
})();
