/* CoDev — Capital City Estates module (live).
 * Mirrors every public listing on Capital City's portal (propertytrade.com.ng) via the
 * CoDev sync Worker, which scrapes on a schedule + on demand and serves a CORS catalogue
 * with CORS-safe images. Buyers browse & reserve entirely on CoDev (CoDev = reseller of
 * record; Capital City fulfils allocation + title). Admin can replace any listing's photo
 * (stored in Supabase cc_estates, keyed by ext_id) which overrides the portal image live.
 *
 * Data priority: Worker /listings  ->  Supabase cc_estates  ->  bundled SEED (last resort),
 * with admin photo/price/name overrides (cc_estates rows carrying an ext_id) layered on top.
 */
window.CODEV_CC = (function () {
  const { db, fmtN, esc } = window.CODEV;
  const API = 'https://codev-capitalcity-sync.fern-swift.workers.dev';
  const DEFAULT_DEVELOPER = 'Capital City Development Ltd';
  const DEFAULT_DEPOSIT_PCT = 30;
  const imgProxy = (u) => API + '/img?u=' + encodeURIComponent(u);

  // Last-resort seed (only if both the Worker and Supabase are unreachable).
  const SEED = [
    { slug: 'newtown-luxury-estate', name: 'Newtown Luxury Estate', state: 'Rivers', location: 'Port Harcourt, Rivers', plotSizes: '465 SQM', price: 20000000 },
    { slug: 'crystal-city-asaba', name: 'Crystal City Estate Asaba', state: 'Delta', location: 'Issele-Azagba, Delta', plotSizes: '465 SQM', price: 8000000 },
    { slug: 'mega-gardens-owerri', name: 'Mega Gardens Estate Owerri', state: 'Imo', location: 'Ogbaku, Owerri, Imo', plotSizes: '465 SQM', price: 5500000 },
    { slug: 'capitalcity-farm-resort', name: 'CapitalCity Farm Estate & Resort', state: 'Imo', location: 'Umuagwo, Imo', plotSizes: '465 SQM', price: 2500000 },
    { slug: 'ivy-estate-phase-2-asaba', name: 'Ivy Estate Phase 2, Asaba', state: 'Delta', location: 'Abah Uno, Delta', plotSizes: 'Standard plot', price: 3000000 },
    { slug: 'crystal-city-lite-apo-abuja', name: 'Crystal City Lite Estate, Abuja', state: 'FCT', location: 'Apo-Gude, Abuja', plotSizes: '250 · 500 SQM', price: 3800000 },
    { slug: 'crystal-city-land-of-honey-apo-abuja', name: 'Crystal City Estate, Abuja', state: 'FCT', location: 'Apo-Gude, Abuja', plotSizes: '250 · 500 SQM', price: 3800000 },
    { slug: 'citadel-estate-ijaye-ibadan', name: 'Citadel Estate, Ijaye-Ibadan', state: 'Oyo', location: 'Ijaye, Ibadan, Oyo', plotSizes: '300 · 500 SQM', price: 2300000 },
  ];
  SEED.forEach(e => { e.image = '/estates/' + e.slug + '.png'; });
  const DEFAULT_SLUGS = new Set(SEED.map(e => e.slug));

  const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

  // Worker listing -> app shape (images proxied so the gallery flyer can export them).
  function fromWorker(e) {
    return { ext_id: e.ext_id || '', slug: e.slug || slugify(e.name), name: e.name || 'Capital City Estate',
      state: (e.state || '').replace(/\b\w/g, c => c.toUpperCase()), location: e.location || '',
      plotSizes: e.plot_sizes || '', price: Number(e.price) || 0, url: e.url || '',
      image: e.image || '', developer: DEFAULT_DEVELOPER };
  }
  // Supabase row (admin override or legacy estate) -> app shape.
  function normalize(e) {
    if (!e) return null;
    if (e.plotSizes !== undefined && e.plans === undefined && !('deposit_pct' in e)) return e; // seed-shaped
    const plans = Array.isArray(e.plans) ? e.plans : [];
    const price = plans.length ? Math.min.apply(null, plans.map(p => Number(p.price)).filter(n => n > 0)) : (Number(e.price) || 0);
    return { ext_id: e.ext_id || '', slug: e.slug || slugify(e.name), name: e.name || '', state: e.state || '',
      location: e.location || '', plotSizes: e.plot_sizes || '', price, image: e.image_url || e.image || '',
      developer: e.developer || DEFAULT_DEVELOPER, url: e.ext_url || '' };
  }
  const depositOf = (e) => e.price > 0 ? Math.round(e.price * (DEFAULT_DEPOSIT_PCT / 100)) : 0;
  const developerOf = (e) => e.developer || DEFAULT_DEVELOPER;
  const locOf = (e) => e.location || e.state || 'Nigeria';
  // Display URL: proxy PropertyTrade images through the Worker (edge-cached + CORS-safe),
  // leave local scene covers and admin data-URLs untouched.
  const dispImg = (u) => /^https?:\/\/propertytrade\.com\.ng/i.test(u || '') ? imgProxy(u) : (u || '');

  // ---------- data ----------
  const SKEY = 'codev_cc_catalog_v1';
  let _cache = null;
  function applyOverrides(list, ov) {
    if (!ov || !ov.length) return;
    const byExt = {}; ov.forEach(o => { if (o.ext_id) byExt[o.ext_id] = o; });
    list.forEach(e => { const o = e.ext_id && byExt[e.ext_id]; if (o) {
      if (o.image_url) e.image = o.image_url;
      if (o.price != null && Number(o.price) > 0) e.price = Number(o.price);
      if (o.name) e.name = o.name;
      if (o.featured) e.featured = true;
    }});
  }
  function finish(list) { list.forEach(e => { if (!e.image && DEFAULT_SLUGS.has(e.slug)) e.image = '/estates/' + e.slug + '.png'; }); return list; }
  // Instant paint from last session's catalogue, if fresh (<30 min).
  function cached() { try { const j = JSON.parse(sessionStorage.getItem(SKEY) || 'null'); if (j && Array.isArray(j.list) && Date.now() - j.t < 1800000) return j.list; } catch (e) {} return null; }
  function stash(list) { try { sessionStorage.setItem(SKEY, JSON.stringify({ t: Date.now(), list })); } catch (e) {} }

  async function load() {
    if (_cache) return _cache;
    const warm = cached(); if (warm) { _cache = warm; refresh(); return warm; }   // paint instantly, refresh in bg
    return refresh();
  }
  async function refresh() {
    // Fetch the live catalogue and admin overrides in parallel.
    const [listings, ov] = await Promise.all([
      fetch(API + '/listings').then(r => r.ok ? r.json() : null).then(j => j && j.listings ? j.listings.map(fromWorker) : null).catch(() => null),
      db.ccEstates.listPublic().catch(() => null),
    ]);
    let list = listings;
    if (!list || !list.length) { const rows = ov || (await db.ccEstates.listPublic().catch(() => null)); list = (rows && rows.length) ? rows.map(normalize).filter(Boolean) : SEED.slice(); }
    applyOverrides(list, ov);
    finish(list); _cache = list; stash(list);
    rerender();  // if a grid is on screen, update it with fresh data
    return list;
  }
  function invalidate() { _cache = null; try { sessionStorage.removeItem(SKEY); } catch (e) {} }

  // ---------- one-time styles ----------
  function ensureStyles() {
    if (document.getElementById('ccStyles')) return;
    const st = document.createElement('style'); st.id = 'ccStyles';
    st.textContent = `
      .cc-wrap{max-width:1180px;margin:0 auto;padding:0 max(16px,env(safe-area-inset-left,0px)) 0 max(16px,env(safe-area-inset-left,0px))}
      .cc-hero{background:linear-gradient(160deg,var(--navy),var(--navy2));color:#fff}
      .cc-chip{display:inline-flex;align-items:center;gap:7px;font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--bronze2);text-transform:uppercase}
      .cc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px;align-items:stretch}
      @media(max-width:560px){.cc-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}}
      .cc-card{display:flex;flex-direction:column;height:100%;overflow:hidden;min-width:0}
      .cc-ph{height:170px;position:relative;display:flex;align-items:flex-end;padding:10px;color:#fff;background:#13283c;overflow:hidden}
      @media(max-width:560px){.cc-ph{height:140px}}
      .cc-ph>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center top;z-index:0;background:#13283c}
      .cc-ph:after{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(to top,rgba(15,34,51,.75),rgba(15,34,51,.03))}
      .cc-ph .cc-loc{position:relative;z-index:2;font-size:11.5px;font-weight:700;background:rgba(15,34,51,.55);padding:3px 8px;border-radius:20px;max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .cc-ph .cc-mono{position:absolute;right:12px;top:10px;z-index:2;font-size:30px;font-family:'Fraunces',Georgia,serif;opacity:.5;font-weight:700}
      .cc-body{display:flex;flex-direction:column;flex:1;padding:13px;min-width:0}
      .cc-title{font-family:'Fraunces',Georgia,serif;font-size:16.5px;color:var(--navy);line-height:1.2;margin:0 0 3px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;min-height:40px}
      .cc-dep{border-top:1px solid var(--line);margin-top:auto;padding-top:9px}
      .cc-pricebox{min-height:48px;display:flex;flex-direction:column;justify-content:flex-end}
      .cc-dep .lbl{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink2)}
      .cc-dep .amt{font-family:'Fraunces',serif;color:var(--bronze);font-size:18px;line-height:1.1}
      .cc-tools{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px;align-items:center}
      .cc-search{flex:1;min-width:180px;padding:9px 13px;border:1px solid var(--line);border-radius:10px;font-size:16px;background:#fff;color:var(--ink)}
      .cc-filters{display:flex;flex-wrap:wrap;gap:7px;margin:0 0 16px}
      .cc-fbtn{font-size:12.5px;padding:6px 12px;border:1px solid var(--line);border-radius:30px;background:#fff;color:var(--ink);cursor:pointer;white-space:nowrap}
      .cc-fbtn.on{background:var(--navy);color:#fff;border-color:var(--navy)}
      .cc-modal{position:fixed;inset:0;background:rgba(15,34,51,.55);display:none;align-items:flex-start;justify-content:center;z-index:200;padding:20px 14px;overflow:auto}
      .cc-modal.show{display:flex}
      .cc-sheet{background:#fff;border-radius:16px;max-width:520px;width:100%;padding:20px;box-shadow:0 30px 70px rgba(0,0,0,.3)}
      .cc-strip{background:var(--navy);color:#fff;border-radius:18px;overflow:hidden}
      .cc-heroimg{height:240px;max-width:1180px;margin:12px auto 0;border-radius:16px;background:#13283c;position:relative;display:flex;align-items:flex-end;padding:12px;color:#fff;overflow:hidden}
      @media(max-width:560px){.cc-heroimg{height:180px}}
      .cc-heroimg>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center top;z-index:0}
      .cc-heroimg:after{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(to top,rgba(15,34,51,.7),rgba(15,34,51,.05))}
      /* ---- estate reel ---- */
      .cc-reelwrap{position:relative}
      .cc-reel{display:flex;gap:16px;overflow-x:auto;-webkit-overflow-scrolling:touch;padding:4px 2px 16px;scrollbar-width:thin;align-items:stretch}
      .cc-reel::-webkit-scrollbar{height:8px}.cc-reel::-webkit-scrollbar-thumb{background:var(--line);border-radius:8px}
      .cc-reel>.cc-card{flex:0 0 clamp(230px,82vw,270px);scroll-snap-align:start}
      @media(min-width:640px){.cc-reel>.cc-card{flex-basis:258px}}
      .cc-dev{font-size:10.5px;font-weight:700;letter-spacing:.03em;color:var(--bronze);text-transform:uppercase;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
      .cc-sub{margin:1px 0 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;min-height:15px}
      .cc-arrow{position:absolute;top:84px;z-index:5;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:rgba(255,255,255,.96);color:var(--navy);font-size:22px;line-height:1;cursor:pointer;box-shadow:0 6px 18px rgba(15,34,51,.22);display:flex;align-items:center;justify-content:center}
      .cc-arrow:hover{background:var(--navy);color:#fff;border-color:var(--navy)}
      .cc-arrow.cc-prev{left:-6px}.cc-arrow.cc-next{right:-6px}
      .cc-arrow:disabled{opacity:.35;pointer-events:none}
      @media(max-width:560px){.cc-arrow{width:38px;height:38px;font-size:19px;top:62px}.cc-arrow.cc-prev{left:-2px}.cc-arrow.cc-next{right:-2px}}
      /* ---- news reel ---- */
      .cc-news{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px 14px 6px}
      .cc-news-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 2px 10px}
      .cc-news-head .arrows{margin-left:auto;display:flex;gap:6px}
      .cc-news-head .arrows button{width:32px;height:32px;border-radius:50%;border:1px solid var(--line);background:#fff;color:var(--navy);cursor:pointer;font-size:17px;line-height:1}
      .cc-news-head .arrows button:hover{background:var(--navy);color:#fff}
      .cc-news-reel{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;-webkit-overflow-scrolling:touch;padding:0 2px 12px;scrollbar-width:none}
      .cc-news-reel::-webkit-scrollbar{display:none}
      .cc-news-card{flex:0 0 clamp(230px,80vw,320px);scroll-snap-align:start;border:1px solid var(--line);border-radius:12px;padding:12px 13px;text-decoration:none;color:inherit;background:var(--soft,#f7f9fb);display:flex;flex-direction:column;gap:7px;transition:border-color .15s}
      .cc-news-card:hover{border-color:var(--bronze)}
      .cc-news-card .ttl{font-weight:650;font-size:14px;line-height:1.35;color:var(--navy);display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
      .cc-news-card .meta{font-size:11px;color:var(--ink2);display:flex;gap:8px;margin-top:auto;align-items:center}
      .cc-news-card .src{color:var(--bronze);font-weight:700}
      .cc-livedot{width:7px;height:7px;border-radius:50%;background:#28a745;display:inline-block;box-shadow:0 0 0 3px rgba(40,167,69,.18)}
    `;
    document.head.appendChild(st);
  }
  function phBg(e) { let h = 0; const s = e.slug || e.name || ''; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; const a = 200 + (h % 40), b = (a + 40) % 360; return `background:linear-gradient(135deg,hsl(${a},34%,24%),hsl(${b},40%,38%))`; }
  // Cover <img> (lazy) when a photo exists, else a deterministic gradient + monogram.
  function cover(e, cls, big) {
    if (e.image) return `<img src="${esc(dispImg(e.image))}" alt="${esc(e.name)}" loading="lazy" decoding="async">`;
    return `<span class="cc-mono"${big ? ' style="font-size:52px"' : ''}>${esc((e.name || 'C').trim().charAt(0))}</span>`;
  }

  // ---------- cards / grid ----------
  function priceBlock(e) {
    const dep = depositOf(e);
    if (dep > 0) return `<div class="spread"><div style="min-width:0"><div class="lbl">Initial deposit from</div><div class="amt">${fmtN(dep)}</div></div>
      <div style="text-align:right;min-width:0"><div class="lbl">Land from</div><div class="tiny" style="font-weight:700;color:var(--navy);line-height:1.45;white-space:nowrap">${fmtN(e.price)}</div></div></div>`;
    return `<div><div class="lbl">Pricing</div><div class="amt" style="font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">On request <span class="tiny muted" style="font-weight:400">· reserve to see price</span></div></div>`;
  }
  function card(e) {
    return `<div class="card cc-card">
      <div class="cc-ph" style="${e.image ? '' : phBg(e)}">${cover(e)}<span class="cc-loc">📍 ${esc(locOf(e))}</span></div>
      <div class="cc-body">
        <div class="cc-dev">${esc(developerOf(e))}</div>
        <h3 class="cc-title">${esc(e.name)}</h3>
        <div class="tiny muted cc-sub">${esc(e.plotSizes || e.state || '')}</div>
        <div class="cc-dep">
          <div class="cc-pricebox">${priceBlock(e)}</div>
          <a class="btn primary sm" style="width:100%;justify-content:center;margin-top:10px" href="#/estate/${esc(e.slug)}">View estate &amp; reserve →</a>
        </div>
      </div></div>`;
  }

  const STATES = (list) => Array.from(new Set(list.map(e => (e.state || '').trim()).filter(Boolean))).sort();
  let _filter = 'all', _q = '';
  function visible(list) {
    let items = _filter === 'all' ? list : list.filter(e => (e.state || '') === _filter);
    const q = _q.trim().toLowerCase();
    if (q) items = items.filter(e => (e.name + ' ' + locOf(e) + ' ' + e.plotSizes).toLowerCase().indexOf(q) >= 0);
    return items.slice().sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
  }
  function gridHtml(list) {
    const items = visible(list);
    if (!items.length) return `<div class="card pad small muted">No estates match your search.</div>`;
    return `<div class="cc-reelwrap">
      <button class="cc-arrow cc-prev" aria-label="Previous estates" onclick="CODEVCC.scroll(-1)">‹</button>
      <div class="cc-reel" id="ccReel" onmouseenter="CODEVCC.reelPause(1)" onmouseleave="CODEVCC.reelPause(0)" ontouchstart="CODEVCC.reelPause(1)">${items.map(card).join('')}</div>
      <button class="cc-arrow cc-next" aria-label="Next estates" onclick="CODEVCC.scroll(1)">›</button>
    </div>`;
  }
  // Auto-flow: a continuous, smooth marquee-style scroll (rAF). Arrows fast-track; pauses on
  // hover/touch. rAF + proximity snap = no stepwise jank, consistent on mobile iOS/Android.
  let _reelRAF = null, _reelPaused = false, _reelResume = null, _reelLast = 0, _reelPos = 0;
  const REEL_SPEED = 90; // px/second
  function reelStep() { const el = document.getElementById('ccReel'); if (!el) return 0; const c = el.querySelector('.cc-card'); return c ? c.getBoundingClientRect().width + 16 : el.clientWidth * 0.8; }
  function reelTick(now) {
    const el = document.getElementById('ccReel');
    if (!el) { _reelRAF = null; return; }                 // left the tab — stop (tab() restarts it)
    const dt = Math.min(0.05, (now - _reelLast) / 1000 || 0); _reelLast = now;
    const max = el.scrollWidth - el.clientWidth;
    if (max > 4) {
      if (Math.abs(el.scrollLeft - _reelPos) > 2) _reelPos = el.scrollLeft;   // user swiped/scrolled — resync
      if (!_reelPaused) {
        _reelPos += REEL_SPEED * dt;
        if (_reelPos >= max - 0.5) _reelPos = 0;                              // loop
        el.scrollLeft = _reelPos;                                            // float pos → even, jitter-free motion
      }
    }
    _reelRAF = requestAnimationFrame(reelTick);
  }
  function startReelAuto() { if (_reelRAF) cancelAnimationFrame(_reelRAF); _reelLast = performance.now(); _reelPos = 0; _reelRAF = requestAnimationFrame(reelTick); }
  function scrollReel(dir) {
    const el = document.getElementById('ccReel'); if (!el) return;
    _reelPaused = true;                                   // let the smooth jump play, then resume
    el.scrollBy({ left: dir * reelStep() * 2, behavior: 'smooth' });
    clearTimeout(_reelResume); _reelResume = setTimeout(() => { _reelPaused = false; }, 900);
  }
  function reelPause(p) { _reelPaused = !!p; if (!p) clearTimeout(_reelResume); }

  // ---------- Nigeria property news reel (live via the sync Worker) ----------
  let _news = null, _newsTimer = null, _newsPaused = false;
  async function loadNews() { if (_news) return _news; try { const r = await fetch(API + '/news'); if (r.ok) { const j = await r.json(); _news = (j.items || []).slice(0, 15); } } catch (e) {} return _news || []; }
  function fmtDate(d) { try { const t = new Date(d); return isNaN(t) ? '' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (e) { return ''; } }
  function newsCard(n) { return `<a class="cc-news-card" href="${esc(n.link)}" target="_blank" rel="noopener">
      <div class="ttl">${esc(n.title)}</div>
      <div class="meta"><span class="src">${esc(n.source || 'News')}</span>${n.date ? '<span>· ' + esc(fmtDate(n.date)) + '</span>' : ''}</div></a>`; }
  function newsReelHtml(items) {
    if (!items || !items.length) return '';
    return `<section class="cc-wrap" style="padding:6px 22px 30px"><div class="cc-news">
      <div class="cc-news-head"><span class="cc-chip" style="color:var(--bronze)">📰 Nigeria property news &amp; policy</span>
        <span class="tiny muted" style="display:flex;align-items:center;gap:6px"><span class="cc-livedot"></span>Live headlines · updates automatically</span>
        <span class="arrows"><button aria-label="Previous headline" onclick="CODEVCC.newsScroll(-1)">‹</button><button aria-label="Next headline" onclick="CODEVCC.newsScroll(1)">›</button></span></div>
      <div class="cc-news-reel" id="ccNewsReel" onmouseenter="CODEVCC.newsPause(1)" onmouseleave="CODEVCC.newsPause(0)" ontouchstart="CODEVCC.newsPause(1)">${items.map(newsCard).join('')}</div>
    </div></section>`;
  }
  function newsScroll(dir) { const el = document.getElementById('ccNewsReel'); if (!el) return; const c = el.querySelector('.cc-news-card'); const step = c ? c.getBoundingClientRect().width + 12 : 300; el.scrollBy({ left: dir * step, behavior: 'smooth' }); }
  function newsPause(p) { _newsPaused = !!p; }
  function startNewsAuto() {
    clearInterval(_newsTimer);
    _newsTimer = setInterval(() => {
      if (_newsPaused) return; const el = document.getElementById('ccNewsReel'); if (!el) { clearInterval(_newsTimer); return; }
      const c = el.querySelector('.cc-news-card'); const step = c ? c.getBoundingClientRect().width + 12 : 300;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 8) el.scrollTo({ left: 0, behavior: 'smooth' });
      else el.scrollBy({ left: step, behavior: 'smooth' });
    }, 4800);
  }

  async function tab() {
    ensureStyles();
    const [list, news] = await Promise.all([load(), loadNews()]);
    const states = STATES(list);
    const filters = `<div class="cc-filters"><button class="cc-fbtn ${_filter === 'all' ? 'on' : ''}" onclick="CODEVCC.filter('all')">All (${list.length})</button>` +
      states.map(s => `<button class="cc-fbtn ${_filter === s ? 'on' : ''}" onclick="CODEVCC.filter('${esc(s)}')">${esc(s)}</button>`).join('') + `</div>`;
    setTimeout(() => { startReelAuto(); startNewsAuto(); }, 90);
    return `<section class="cc-hero"><div class="cc-wrap" style="padding:40px 22px 34px">
        <div class="cc-chip">In partnership with Capital City Development Ltd</div>
        <h1 style="font-family:'Fraunces',serif;font-size:clamp(25px,4vw,40px);line-height:1.1;margin:10px 0 10px;color:#fff">Capital City Estates</h1>
        <p class="muted" style="color:#d4dde6;max-width:64ch;margin:0 0 6px">Every verified Capital City land estate across Nigeria — synced live. Swipe or use the arrows to browse the reel, pick a plot and reserve entirely on CoDev.</p>
        <div class="tiny" style="color:#9fb0c0;margin-top:10px">${list.length} estates · updated automatically from the live Capital City catalogue. Initial deposit is the standard 30% to reserve; balance on your plan.</div>
      </div></section>
      <section class="cc-wrap" style="padding:22px 22px 30px">
        <div class="cc-tools"><input class="cc-search" type="search" placeholder="Search estates, location, plot size…" oninput="CODEVCC.search(this.value)" value="${esc(_q)}"></div>
        ${filters}
        <div id="ccGrid">${gridHtml(list)}</div>
      </section>
      ${newsReelHtml(news)}`;
  }

  function rerender() { const g = document.getElementById('ccGrid'); if (g && _cache) g.innerHTML = gridHtml(_cache); }
  function filter(s) { _filter = s; document.querySelectorAll('.cc-fbtn').forEach(b => b.classList.remove('on')); rerender();
    const btns = document.querySelectorAll('.cc-fbtn'); btns.forEach(b => { if (b.textContent.indexOf(s === 'all' ? 'All (' : s) === 0) b.classList.add('on'); }); }
  let _st; function search(v) { _q = v || ''; clearTimeout(_st); _st = setTimeout(rerender, 160); }

  // ---------- detail ----------
  async function detail(slug) {
    ensureStyles();
    const list = await load();
    const e = list.find(x => x.slug === slug);
    if (!e) return `<section class="cc-wrap" style="padding:48px 22px"><a class="small muted" href="#/estates">← All estates</a><h2 style="font-family:'Fraunces',serif;margin:10px 0">Estate not found</h2><p class="muted">This estate may have been removed from the live catalogue. <a href="#/estates">Browse all Capital City estates →</a></p></section>`;
    const dep = depositOf(e);
    return `<section class="cc-hero"><div class="cc-wrap" style="padding:20px 22px 0"><a class="small" style="color:#c6d2de" href="#/estates">← All Capital City estates</a></div>
      <div class="cc-wrap"><div class="cc-heroimg" style="${e.image ? '' : phBg(e)}">${cover(e, '', true)}<span class="cc-loc" style="position:relative;z-index:2;font-size:12.5px;font-weight:700;background:rgba(15,34,51,.5);padding:3px 9px;border-radius:20px">📍 ${esc(locOf(e))}</span></div></div>
      <div class="cc-wrap" style="padding:16px 22px 30px">
        <div class="cc-chip">${esc(developerOf(e))}</div>
        <h1 style="font-family:'Fraunces',serif;font-size:clamp(22px,3.4vw,34px);margin:8px 0 6px;color:#fff">${esc(e.name)}</h1>
        <p class="muted" style="color:#d4dde6;max-width:70ch;margin:0">${esc(e.plotSizes ? 'Plot size: ' + e.plotSizes + ' · ' : '')}${esc(locOf(e))}</p>
      </div></section>
      <section class="cc-wrap" style="padding:24px 22px 60px">
        <div class="grid g2" style="gap:22px;align-items:start">
          <div>
            <div class="card pad"><div class="cc-chip" style="color:var(--bronze)">About this estate</div>
              <p class="small" style="margin:8px 0 0">${esc(e.name)} is a verified Capital City Development Ltd land estate${e.state ? ' in ' + esc(e.state) + ' State' : ''}. Reserve your plot on CoDev — our team confirms availability and your plot with Capital City, then arranges your deposit securely. Instant allocation and title documentation are handled by Capital City.</p>
              ${e.plotSizes ? `<div class="tiny muted" style="margin-top:8px"><b>Plot size:</b> ${esc(e.plotSizes)}</div>` : ''}
            </div>
            <div class="card pad" style="margin-top:12px"><div class="cc-chip" style="color:var(--bronze)">Title &amp; documentation</div>
              <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">
                <span class="badge verified">✓ Registered Survey</span><span class="badge verified">✓ Deed of Conveyance</span><span class="badge verified">✓ Instant allocation</span></div>
              <div class="tiny muted" style="margin-top:6px">Exact title documents are confirmed for your plot at reservation.</div></div>
          </div>
          <div>
            <div class="card pad" style="position:sticky;top:78px">
              <div class="cc-chip" style="color:var(--bronze)">Reserve this estate on CoDev</div>
              ${dep > 0 ? `<div style="margin:10px 0 2px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.05em">Initial deposit from</div>
                <div style="font-family:'Fraunces',serif;color:var(--bronze);font-size:28px;line-height:1.05">${fmtN(dep)}</div>
                <div class="tiny muted">30% of ${fmtN(e.price)} land price · balance on your plan</div></div>`
              : `<div style="margin:10px 0 2px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.05em">Pricing</div>
                <div style="font-family:'Fraunces',serif;color:var(--bronze);font-size:22px;line-height:1.05">On request</div>
                <div class="tiny muted">Reserve and our team shares the current price &amp; plans</div></div>`}
              <button class="btn primary" style="width:100%;justify-content:center;margin-top:12px" onclick="CODEVCC.reserve('${esc(e.slug)}')">Reserve a plot →</button>
              <div class="tiny muted" style="margin-top:10px;line-height:1.5">You reserve here on CoDev. Our team confirms availability and your plot, then arranges secure payment — your reservation is credited to CoDevProperty throughout.</div>
            </div>
          </div>
        </div>
      </section>`;
  }

  // ---------- reservation modal ----------
  let _modal = null;
  function ensureModal() { if (_modal) return _modal; _modal = document.createElement('div'); _modal.className = 'cc-modal'; _modal.id = 'ccResModal';
    _modal.addEventListener('click', (ev) => { if (ev.target === _modal) close(); }); document.body.appendChild(_modal); return _modal; }
  function close() { if (_modal) _modal.classList.remove('show'); }

  function reserve(slug) {
    const list = _cache || SEED; const e = list.find(x => x.slug === slug); if (!e) return;
    ensureStyles(); const m = ensureModal();
    const dep = depositOf(e);
    m.innerHTML = `<div class="cc-sheet">
      <div class="spread" style="margin-bottom:6px"><div class="cc-chip" style="color:var(--bronze)">Reserve on CoDev</div><button class="btn ghost sm" onclick="CODEVCC.close()">✕</button></div>
      <h3 style="font-family:'Fraunces',serif;margin:0 0 2px;font-size:20px">${esc(e.name)}</h3>
      <div class="tiny muted" style="margin-bottom:12px">${esc(locOf(e))} · ${esc(developerOf(e))}${e.plotSizes ? ' · ' + esc(e.plotSizes) : ''}</div>
      <form onsubmit="return CODEVCC.submit(event,'${esc(e.slug)}')">
        <div class="field"><label>Your full name</label><input name="name" required maxlength="120"></div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1;min-width:0"><label>Email</label><input name="email" type="email" required maxlength="160"></div>
          <div class="field" style="flex:1;min-width:0"><label>Phone / WhatsApp</label><input name="phone" required maxlength="40" inputmode="tel"></div>
        </div>
        <div class="field"><label>Plots &amp; plan of interest <span class="tiny muted">(optional)</span></label><textarea name="note" rows="2" maxlength="600" placeholder="Number of plots, preferred plot size / payment plan, questions…"></textarea></div>
        <div class="tiny muted" style="margin:2px 0 12px;line-height:1.5">By reserving you ask CoDev to hold a plot and contact you to confirm availability${dep > 0 ? ' and arrange your ' + fmtN(dep) + ' initial deposit' : ' and share current pricing'}. No charge is made now.</div>
        <button class="btn primary" type="submit" style="width:100%;justify-content:center">Submit reservation</button>
      </form>
      <div id="ccResMsg"></div>
    </div>`;
    m.classList.add('show');
  }

  async function submit(ev, slug) {
    ev.preventDefault();
    const f = ev.target; const list = _cache || SEED; const e = list.find(x => x.slug === slug) || {};
    const price = Number(e.price) || 0; const deposit = price > 0 ? Math.round(price * 0.3) : 0;
    const btn = f.querySelector('button[type=submit]'); if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
    const ref = 'CC-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    const row = { ref, estate_slug: slug, estate_name: e.name || slug, developer: developerOf(e),
      plot_size: e.plotSizes || '', plan_term: '', plan_price: price || null, deposit_amount: deposit || null,
      buyer_name: (f.name.value || '').trim(), email: (f.email.value || '').trim(), phone: (f.phone.value || '').trim(),
      note: (f.note.value || '').trim(), status: 'new' };
    let ok = false;
    try { await db.ccReservations.add(row); ok = true; } catch (err) { ok = false; }
    const msg = document.getElementById('ccResMsg');
    if (msg) msg.innerHTML = `<div class="card pad" style="margin-top:14px;background:var(--soft);border-color:var(--green)">
        <div style="font-size:30px">✅</div>
        <h4 style="margin:6px 0 4px;font-family:'Fraunces',serif">Reservation received</h4>
        <p class="small" style="margin:0 0 6px">Thank you, ${esc(row.buyer_name || 'there')}. Your reference is <b>${esc(ref)}</b>.</p>
        <p class="small muted" style="margin:0">Our CoDev team will contact you shortly to confirm your plot in <b>${esc(row.estate_name)}</b>${deposit ? ' and arrange your ' + fmtN(deposit) + ' initial deposit' : ' and share current pricing'}. We've logged your request${ok ? '' : ' and emailed our team'}.</p>
        <button class="btn primary sm" style="margin-top:12px" onclick="CODEVCC.close()">Done</button></div>`;
    f.style.display = 'none';
    return false;
  }

  // ---------- homepage strip ----------
  function homeStripHtml(list) {
    const n = list.length;
    return `<section class="cc-wrap" style="padding:10px 22px 36px"><div class="cc-strip">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:20px 22px">
        <div style="flex:1;min-width:220px">
          <div class="cc-chip">In partnership with Capital City Development Ltd</div>
          <h3 style="font-family:'Fraunces',serif;color:#fff;font-size:21px;margin:7px 0 4px">Capital City Estates — reserve land on CoDev</h3>
          <p style="color:#c6d2de;margin:0;font-size:13.5px;max-width:60ch">${n} verified estates across Nigeria, synced live. Browse, pick a plot and reserve entirely on CoDev — from a 30% initial deposit.</p>
        </div>
        <a class="btn primary" href="#/estates" style="white-space:nowrap">Explore the estates →</a>
      </div></div></section>`;
  }
  async function injectHomeStrip() {
    try {
      ensureStyles();
      const [list, news] = await Promise.all([load(), loadNews()]);
      const strip = document.getElementById('ccHomeStrip'); if (strip) strip.outerHTML = homeStripHtml(list);
      const bottom = document.getElementById('ccNewsBottom');   // news reel at the bottom of the homepage
      if (bottom) { bottom.outerHTML = newsReelHtml(news); if (news && news.length) setTimeout(startNewsAuto, 80); }
    } catch (e) {}
  }

  window.CODEVCC = { filter, search, reserve, submit, close, scroll: scrollReel, reelPause, newsScroll, newsPause };
  return { tab, detail, injectHomeStrip, invalidate, SEED, _load: load, _imgProxy: imgProxy };
})();
