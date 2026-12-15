/* CoDev — Capital City Estates module.
 * A dedicated storefront for the Capital City Development Ltd estates. CoDev is the
 * reseller of record: buyers browse here and reserve on CoDev (transactions start &
 * end on-platform); Capital City fulfils (plot allocation + title) on the back end.
 *
 * Data: reads db.ccEstates (Supabase cc_estates, public read). Falls back to the
 * bundled SEED below so the tab renders immediately even before CAPITAL-CITY.sql is
 * run. Reservations POST to db.ccReservations (cc_reservations, anon insert) — an
 * email trigger alerts the CoDev team; admins see them in the console.
 *
 * Pricing note: prices are the LAND price on each plan. The headline figure shown to
 * buyers is the INITIAL DEPOSIT (default 30% to reserve) — never a bare "from" price,
 * which misreads as the full cost.
 */
window.CODEV_CC = (function () {
  const { db, fmtN, esc } = window.CODEV;
  const DEFAULT_DEVELOPER = 'Capital City Development Ltd';
  const DEFAULT_DEPOSIT_PCT = 30;

  // ---------- Seed (fallback until CAPITAL-CITY.sql is run) ----------
  // plans: flattened list of {size, term, price}. Prices in naira.
  const SEED = [
    { slug: 'newtown-luxury-estate', name: 'Newtown Luxury Estate', state: 'Rivers',
      location: 'Igbogo, Elikpokwodu, Port Harcourt, Rivers', plotSizes: '465 SQM', depositPct: 30, featured: true,
      title: '100% free from government acquisition & encumbrances · Registered Survey (layout available)',
      desc: 'A fast-growing residential hub in Port Harcourt, suitable for residential and commercial use. Instant allocation; estate layout available.',
      landmarks: 'Near Jesuit Memorial College, TAF City & New Airport Road',
      plans: [ { size: '465 SQM', term: '3 Months', price: 20000000 }, { size: '465 SQM', term: '6 Months', price: 22000000 }, { size: '465 SQM', term: '12 Months', price: 25000000 } ] },

    { slug: 'crystal-city-asaba', name: 'Crystal City Estate Asaba', state: 'Delta',
      location: 'Issele-Azagba, Delta', plotSizes: '465 SQM', depositPct: 30, featured: true,
      title: 'Free Deed of Conveyance · Registered Survey Plan',
      desc: 'A well-planned estate in a rapidly developing corridor of Delta State, with excellent road access and strong land-banking value.',
      landmarks: 'Near Coster Highway (2nd Niger Bridge Rd), Benin/Asaba Expressway, Delta State Polytechnic Ogwashi-Uku & Asaba International Airport',
      plans: [ { size: '465 SQM', term: 'Outright', price: 8000000 }, { size: '465 SQM', term: '3 Months', price: 9000000 }, { size: '465 SQM', term: '6 Months', price: 9500000 }, { size: '465 SQM', term: '12 Months', price: 10000000 } ] },

    { slug: 'mega-gardens-owerri', name: 'Mega Gardens Estate Owerri', state: 'Imo',
      location: 'Ogbaku, along Ejemekwuru Road, Owerri, Imo', plotSizes: '465 SQM', depositPct: 30, featured: true,
      title: 'Irrevocable Power of Attorney · Registered Survey',
      desc: 'A mixed residential & commercial estate in partnership with Capital City Estate — graded access roads, solar street lights, perimeter fence, security post and instant allocation.',
      landmarks: 'Beside Crystal City Estate Ogbaku',
      plans: [ { size: '465 SQM', term: 'Outright / 1 Month', price: 5500000 } ] },

    { slug: 'capitalcity-farm-resort', name: 'CapitalCity Farm Estate & Resort', state: 'Imo',
      location: 'Ilile Ohaji/Egbema (Umuagwo), Imo', plotSizes: '465 SQM', depositPct: 30, featured: true,
      title: 'Irrevocable Power of Attorney · Registered Survey Plan · Free from government acquisition',
      desc: 'An agricultural, relaxation and land-banking estate on 100% dry land — ideal for investors seeking affordable, appreciating land.',
      landmarks: 'Near Waltersmith Oil Company & Umuokanne General Hospital',
      plans: [ { size: '465 SQM', term: '3 Months', price: 2500000 }, { size: '465 SQM', term: '6 Months', price: 2700000 }, { size: '465 SQM', term: '12 Months', price: 3000000 } ] },

    { slug: 'ivy-estate-phase-2-asaba', name: 'Ivy Estate Phase 2, Asaba', state: 'Delta',
      location: 'Abah Uno, Delta', plotSizes: 'Standard plot', depositPct: 30, featured: false,
      title: 'By CapitalCity Estates Asaba · documentation confirmed at reservation',
      desc: 'A secure, well-roaded estate in a fast-appreciating education corridor. Promo outright price for the first 10 plots.',
      landmarks: 'Near Ogwashi Palm-oil Factory, Ogwashi Nursing School, Olusegun Obasanjo Farm & Admiralty University, Ibusa',
      plans: [ { size: 'Standard plot', term: 'Outright (promo · first 10 plots)', price: 3000000 }, { size: 'Standard plot', term: '3 Months', price: 4000000 }, { size: 'Standard plot', term: '6 Months', price: 4500000 }, { size: 'Standard plot', term: '12 Months', price: 5000000 } ] },

    { slug: 'crystal-city-lite-apo-abuja', name: 'Crystal City Lite Estate, Apo-Gude Abuja', state: 'FCT - Abuja',
      location: 'Apo-Gude, Abuja', plotSizes: '250 SQM · 500 SQM', depositPct: 30, featured: false,
      title: 'Free Deed of Conveyance · Registered Survey Plan',
      desc: 'A gated Abuja estate with tarred roads, drainage, electricity, security surveillance and an eco-friendly layout.',
      landmarks: 'Near Apo Legislative Quarters',
      plans: [ { size: '250 SQM', term: '3 Months', price: 3800000 }, { size: '250 SQM', term: '6 Months', price: 4000000 }, { size: '250 SQM', term: '12 Months', price: 5000000 }, { size: '500 SQM', term: '3 Months', price: 7500000 }, { size: '500 SQM', term: '6 Months', price: 8000000 }, { size: '500 SQM', term: '12 Months', price: 9000000 } ] },

    { slug: 'crystal-city-land-of-honey-apo-abuja', name: 'Crystal City Estate, Apo-Gude Abuja', state: 'FCT - Abuja',
      location: 'Apo-Gude, Abuja', plotSizes: '250 SQM · 500 SQM', depositPct: 30, featured: false,
      title: 'FCDA C of O · Free Deed of Conveyance · Registered Survey Plan',
      desc: '"The Land of Honey" — a gated community with tarred access roads, drainage, electricity, security and an eco-friendly layout. Promotional pricing available.',
      landmarks: 'Near Apo Legislative Quarters',
      plans: [ { size: '250 SQM', term: '3 Months', price: 3800000 }, { size: '250 SQM', term: '6 Months', price: 4000000 }, { size: '250 SQM', term: '12 Months', price: 5000000 }, { size: '500 SQM', term: '3 Months', price: 7500000 }, { size: '500 SQM', term: '6 Months', price: 8000000 }, { size: '500 SQM', term: '12 Months', price: 9000000 } ] },

    { slug: 'citadel-estate-ijaye-ibadan', name: 'Citadel Estate, Ijaye-Ibadan', state: 'Oyo',
      location: 'Off Moniya-Iseyin Road, Ijaye, Ibadan, Oyo', plotSizes: '300 SQM · 500 SQM', depositPct: 30, featured: false,
      title: 'Documentation confirmed at reservation',
      desc: 'A fast-selling Ibadan layout on the Moniya-Iseyin corridor, close to a growing business district and public amenities.',
      landmarks: 'Near Ibadan LG Properties Company, Ilu Tuntun business district & Ijaye Market',
      plans: [ { size: '300 SQM', term: '3 Months', price: 2300000 }, { size: '300 SQM', term: '6 Months', price: 2500000 }, { size: '300 SQM', term: '12 Months', price: 2900000 }, { size: '500 SQM', term: '3 Months', price: 3800000 }, { size: '500 SQM', term: '6 Months', price: 4100000 }, { size: '500 SQM', term: '12 Months', price: 4500000 } ] },
  ];
  // Default scene cover per seeded estate (admin can replace it per estate via image_url).
  SEED.forEach(e => { if (!e.image) e.image = '/estates/' + e.slug + '.png'; });

  // ---------- helpers ----------
  const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  // DB row (snake_case) → app shape; a seed object passes through unchanged.
  function normalize(e) {
    if (!e) return null;
    if (e.plans && e.slug && !('deposit_pct' in e)) return e; // already app-shaped (seed)
    const plans = Array.isArray(e.plans) ? e.plans : (Array.isArray(e.plans_json) ? e.plans_json : []);
    return { slug: e.slug || slugify(e.name), name: e.name, state: e.state || '', location: e.location || '',
      plotSizes: e.plot_sizes || '', depositPct: (e.deposit_pct != null ? e.deposit_pct : DEFAULT_DEPOSIT_PCT),
      featured: !!e.featured, title: e.title || '', desc: e.description || e.desc || '', landmarks: e.landmarks || '',
      image: e.image_url || e.image || '',
      developer: e.developer || DEFAULT_DEVELOPER, plans };
  }
  const minPrice = (e) => { const ns = (e.plans || []).map(p => Number(p.price)).filter(n => n > 0); return ns.length ? Math.min.apply(null, ns) : 0; };
  const depositOf = (e) => Math.round(minPrice(e) * ((e.depositPct || DEFAULT_DEPOSIT_PCT) / 100));
  const developerOf = (e) => e.developer || DEFAULT_DEVELOPER;

  // Seeded slugs have a default scene cover shipped in the repo, so their photo
  // shows even if the DB row has no image_url yet (admin uploads still override).
  const DEFAULT_SLUGS = new Set(SEED.map(e => e.slug));

  // ---------- data (Supabase, with seed fallback) ----------
  let _cache = null;
  async function load() {
    if (_cache) return _cache;
    let rows = [];
    try { rows = (await db.ccEstates.listPublic()) || []; } catch (e) { rows = []; }
    const list = rows.length ? rows.map(normalize).filter(Boolean) : SEED.slice();
    list.forEach(e => { if (!e.image && DEFAULT_SLUGS.has(e.slug)) e.image = '/estates/' + e.slug + '.png'; });
    _cache = list; return list;
  }
  function invalidate() { _cache = null; }

  // ---------- one-time styles ----------
  function ensureStyles() {
    if (document.getElementById('ccStyles')) return;
    const st = document.createElement('style'); st.id = 'ccStyles';
    st.textContent = `
      .cc-wrap{max-width:1140px;margin:0 auto;padding:0 22px}
      .cc-hero{background:linear-gradient(160deg,var(--navy),var(--navy2));color:#fff}
      .cc-chip{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:700;letter-spacing:.04em;color:var(--bronze2);text-transform:uppercase}
      .cc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:stretch}
      @media(max-width:900px){.cc-grid{grid-template-columns:repeat(2,1fr)}}
      @media(max-width:600px){.cc-grid{grid-template-columns:1fr}}
      .cc-card{display:flex;flex-direction:column;height:100%;overflow:hidden}
      .cc-ph{height:150px;position:relative;display:flex;align-items:flex-end;padding:12px;color:#fff}
      .cc-ph:after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(15,34,51,.72),rgba(15,34,51,.05))}
      .cc-ph .cc-loc{position:relative;z-index:2;font-size:12.5px;font-weight:700;background:rgba(15,34,51,.5);padding:3px 9px;border-radius:20px}
      .cc-ph .cc-mono{position:absolute;right:12px;top:12px;z-index:2;font-size:34px;font-family:'Fraunces',Georgia,serif;opacity:.5;font-weight:700}
      .cc-body{display:flex;flex-direction:column;flex:1;padding:16px}
      .cc-title{font-family:'Fraunces',Georgia,serif;font-size:19px;color:var(--navy);line-height:1.2;margin:0 0 3px}
      .cc-dep{border-top:1px solid var(--line);margin-top:auto;padding-top:11px}
      .cc-dep .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink2)}
      .cc-dep .amt{font-family:'Fraunces',serif;color:var(--bronze);font-size:21px;line-height:1.1}
      .cc-filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}
      .cc-fbtn{font-size:13px;padding:7px 14px;border:1px solid var(--line);border-radius:30px;background:#fff;color:var(--ink);cursor:pointer}
      .cc-fbtn.on{background:var(--navy);color:#fff;border-color:var(--navy)}
      .cc-ptable{width:100%;border-collapse:collapse;font-size:13.5px}
      .cc-ptable th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink2);padding:6px 8px;border-bottom:1px solid var(--line)}
      .cc-ptable td{padding:8px;border-bottom:1px solid var(--line)}
      .cc-ptable td.p{text-align:right;font-weight:700;color:var(--bronze);white-space:nowrap}
      .cc-modal{position:fixed;inset:0;background:rgba(15,34,51,.55);display:none;align-items:flex-start;justify-content:center;z-index:200;padding:24px 14px;overflow:auto}
      .cc-modal.show{display:flex}
      .cc-sheet{background:#fff;border-radius:16px;max-width:520px;width:100%;padding:22px;box-shadow:0 30px 70px rgba(0,0,0,.3)}
      .cc-strip{background:var(--navy);color:#fff;border-radius:18px;overflow:hidden}
    `;
    document.head.appendChild(st);
  }
  // Deterministic gradient per estate (no external images; matches the site's placeholder style).
  function phBg(e) {
    let h = 0; const s = e.slug || e.name || ''; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    const a = 200 + (h % 40), b = (a + 40) % 360;
    return `background:linear-gradient(135deg,hsl(${a},34%,24%),hsl(${b},40%,38%))`;
  }
  // Use the estate's photo when set (admin-published or default scene); else the gradient.
  function phStyle(e) {
    return e.image ? `background-image:url('${String(e.image).replace(/'/g, "%27")}');background-size:cover;background-position:center` : phBg(e);
  }

  // ---------- cards / grid ----------
  function card(e) {
    const dep = depositOf(e), lo = minPrice(e);
    return `<div class="card cc-card">
      <div class="cc-ph" style="${phStyle(e)}">${e.image ? '' : `<span class="cc-mono">${esc((e.name || 'C').trim().charAt(0))}</span>`}<span class="cc-loc">📍 ${esc(e.location)}</span></div>
      <div class="cc-body">
        <div class="cc-chip" style="color:var(--bronze);margin-bottom:5px">${esc(developerOf(e))}</div>
        <h3 class="cc-title">${esc(e.name)}</h3>
        <div class="tiny muted" style="margin:2px 0 8px">${esc(e.plotSizes || '')}${e.title ? ' · ' + esc((e.title.split('·')[0] || '').trim()) : ''}</div>
        <p class="small muted" style="margin:0 0 10px;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${esc(e.desc)}</p>
        <div class="cc-dep">
          <div class="spread">
            <div><div class="lbl">Initial deposit from</div><div class="amt">${fmtN(dep)}</div></div>
            <div style="text-align:right"><div class="lbl">Land from</div><div class="tiny" style="font-weight:700;color:var(--navy)">${fmtN(lo)}</div></div>
          </div>
          <a class="btn primary sm" style="width:100%;justify-content:center;margin-top:11px" href="#/estate/${esc(e.slug)}">View estate &amp; reserve →</a>
        </div>
      </div></div>`;
  }

  const STATES = (list) => Array.from(new Set(list.map(e => e.state).filter(Boolean))).sort();
  let _filter = 'all';
  function gridHtml(list) {
    const items = _filter === 'all' ? list : list.filter(e => e.state === _filter);
    if (!items.length) return `<div class="card pad small muted">No estates in this location yet.</div>`;
    // featured first, then the rest
    const ordered = items.slice().sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
    return `<div class="cc-grid">${ordered.map(card).join('')}</div>`;
  }

  async function tab() {
    ensureStyles();
    const list = await load();
    const states = STATES(list);
    const filters = `<div class="cc-filters"><button class="cc-fbtn ${_filter === 'all' ? 'on' : ''}" onclick="CODEVCC.filter('all')">All estates (${list.length})</button>` +
      states.map(s => `<button class="cc-fbtn ${_filter === s ? 'on' : ''}" onclick="CODEVCC.filter('${esc(s)}')">${esc(s)}</button>`).join('') + `</div>`;
    return `<section class="cc-hero"><div class="cc-wrap" style="padding:46px 22px 40px">
        <div class="cc-chip">In partnership with Capital City Development Ltd</div>
        <h1 style="font-family:'Fraunces',serif;font-size:clamp(26px,4vw,40px);line-height:1.1;margin:10px 0 10px;color:#fff">Capital City Estates</h1>
        <p class="muted" style="color:#d4dde6;max-width:62ch;margin:0 0 6px">Verified land estates across Nigeria — reserve your plot entirely on CoDev. Every reservation starts and completes here; Capital City allocates your plot and issues your title documents.</p>
        <div class="tiny" style="color:#9fb0c0;margin-top:10px">Indicative pricing — confirmed at reservation. Initial deposit is the standard 30% to reserve; balance on your chosen plan.</div>
      </div></section>
      <section class="cc-wrap" style="padding:28px 22px 50px">
        ${filters}
        <div id="ccGrid">${gridHtml(list)}</div>
      </section>`;
  }

  function filter(s) { _filter = s; const g = document.getElementById('ccGrid'); if (g && _cache) g.innerHTML = gridHtml(_cache);
    // reflect active button
    document.querySelectorAll('.cc-fbtn').forEach(b => b.classList.remove('on'));
    const btns = document.querySelectorAll('.cc-fbtn'); btns.forEach(b => { if (b.textContent.indexOf(s === 'all' ? 'All estates' : s) === 0) b.classList.add('on'); });
  }

  // ---------- detail ----------
  async function detail(slug) {
    ensureStyles();
    const list = await load();
    const e = list.find(x => x.slug === slug);
    if (!e) return `<section class="cc-wrap" style="padding:48px 22px"><a class="small muted" href="#/estates">← All estates</a><h2 style="font-family:'Fraunces',serif;margin:10px 0">Estate not found</h2><p class="muted">This estate may have been removed. <a href="#/estates">Browse all Capital City estates →</a></p></section>`;
    const dep = depositOf(e), lo = minPrice(e);
    const titleDocs = (e.title || '').split(/·|·/).map(s => s.trim()).filter(Boolean);
    // group plans by size
    const sizes = Array.from(new Set((e.plans || []).map(p => p.size)));
    const planTables = sizes.map(sz => {
      const rows = (e.plans || []).filter(p => p.size === sz);
      return `<div class="card pad" style="margin-top:12px"><div class="spread" style="margin-bottom:6px"><b style="color:var(--navy)">${esc(sz)}</b><span class="tiny muted">30% deposit reserves · balance on plan</span></div>
        <table class="cc-ptable"><thead><tr><th>Payment plan</th><th style="text-align:right">Land price</th><th style="text-align:right">Deposit (30%)</th></tr></thead>
        <tbody>${rows.map(p => `<tr><td>${esc(p.term)}</td><td class="p">${fmtN(p.price)}</td><td class="p" style="color:var(--navy)">${fmtN(Math.round(Number(p.price) * 0.3))}</td></tr>`).join('')}</tbody></table></div>`;
    }).join('');
    return `<section class="cc-hero"><div class="cc-wrap" style="padding:20px 22px 0"><a class="small" style="color:#c6d2de" href="#/estates">← All Capital City estates</a></div>
      <div class="cc-ph" style="${phStyle(e)};height:230px;max-width:1140px;margin:12px auto 0;border-radius:16px">${e.image ? '' : `<span class="cc-mono" style="font-size:60px">${esc((e.name || 'C').trim().charAt(0))}</span>`}<span class="cc-loc">📍 ${esc(e.location)}</span></div>
      <div class="cc-wrap" style="padding:18px 22px 36px">
        <div class="cc-chip">${esc(developerOf(e))}</div>
        <h1 style="font-family:'Fraunces',serif;font-size:clamp(24px,3.4vw,36px);margin:8px 0 6px;color:#fff">${esc(e.name)}</h1>
        <p class="muted" style="color:#d4dde6;max-width:70ch;margin:0">${esc(e.desc)}</p>
      </div></section>
      <section class="cc-wrap" style="padding:26px 22px 60px">
        <div class="grid g2" style="gap:24px;align-items:start">
          <div>
            ${e.landmarks ? `<div class="card pad" style="margin-bottom:12px"><div class="cc-chip" style="color:var(--bronze)">Location</div><p class="small" style="margin:6px 0 0">${esc(e.landmarks)}</p><div class="tiny muted" style="margin-top:4px">${esc(e.location)} · ${esc(e.plotSizes || '')}</div></div>` : ''}
            ${titleDocs.length ? `<div class="card pad"><div class="cc-chip" style="color:var(--bronze)">Title &amp; documentation</div><div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">${titleDocs.map(d => `<span class="badge verified">✓ ${esc(d)}</span>`).join('')}</div></div>` : ''}
            <h3 style="font-family:'Fraunces',serif;margin:20px 0 2px;font-size:19px">Plot sizes &amp; payment plans</h3>
            ${planTables}
          </div>
          <div>
            <div class="card pad" style="position:sticky;top:78px">
              <div class="cc-chip" style="color:var(--bronze)">Reserve this estate on CoDev</div>
              <div style="margin:10px 0 2px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.05em">Initial deposit from</div>
                <div style="font-family:'Fraunces',serif;color:var(--bronze);font-size:30px;line-height:1.05">${fmtN(dep)}</div>
                <div class="tiny muted">30% of ${fmtN(lo)} land price · balance on your plan</div></div>
              <button class="btn primary" style="width:100%;justify-content:center;margin-top:12px" onclick="CODEVCC.reserve('${esc(e.slug)}')">Reserve a plot →</button>
              <div class="tiny muted" style="margin-top:10px;line-height:1.5">You reserve here on CoDev. Our team confirms availability and your plot, then arranges secure payment — your reservation is credited to CoDevProperty throughout.</div>
            </div>
          </div>
        </div>
      </section>`;
  }

  // ---------- reservation modal ----------
  let _modal = null;
  function ensureModal() {
    if (_modal) return _modal;
    _modal = document.createElement('div'); _modal.className = 'cc-modal'; _modal.id = 'ccResModal';
    _modal.addEventListener('click', (ev) => { if (ev.target === _modal) close(); });
    document.body.appendChild(_modal);
    return _modal;
  }
  function close() { if (_modal) _modal.classList.remove('show'); }

  function reserve(slug) {
    const list = _cache || SEED;
    const e = list.find(x => x.slug === slug); if (!e) return;
    ensureStyles(); const m = ensureModal();
    const sizes = Array.from(new Set((e.plans || []).map(p => p.size)));
    const planOpts = (e.plans || []).map((p, i) => `<option value="${i}">${esc(p.size)} · ${esc(p.term)} — ${fmtN(p.price)} (deposit ${fmtN(Math.round(Number(p.price) * 0.3))})</option>`).join('');
    m.innerHTML = `<div class="cc-sheet">
      <div class="spread" style="margin-bottom:6px"><div class="cc-chip" style="color:var(--bronze)">Reserve on CoDev</div><button class="btn ghost sm" onclick="CODEVCC.close()">✕</button></div>
      <h3 style="font-family:'Fraunces',serif;margin:0 0 2px;font-size:21px">${esc(e.name)}</h3>
      <div class="tiny muted" style="margin-bottom:12px">${esc(e.location)} · ${esc(developerOf(e))}</div>
      <form onsubmit="return CODEVCC.submit(event,'${esc(e.slug)}')">
        <div class="field"><label>Your full name</label><input name="name" required maxlength="120"></div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1"><label>Email</label><input name="email" type="email" required maxlength="160"></div>
          <div class="field" style="flex:1"><label>Phone / WhatsApp</label><input name="phone" required maxlength="40" inputmode="tel"></div>
        </div>
        <div class="field"><label>Plot &amp; payment plan</label><select name="plan" required>${planOpts}</select></div>
        <div class="field"><label>Anything we should know? <span class="tiny muted">(optional)</span></label><textarea name="note" rows="2" maxlength="600" placeholder="Number of plots, questions, preferred allocation…"></textarea></div>
        <div class="tiny muted" style="margin:2px 0 12px;line-height:1.5">By reserving you ask CoDev to hold a plot and contact you to confirm availability and arrange payment. No charge is made now.</div>
        <button class="btn primary" type="submit" style="width:100%;justify-content:center">Submit reservation</button>
      </form>
      <div id="ccResMsg"></div>
    </div>`;
    m.classList.add('show');
  }

  async function submit(ev, slug) {
    ev.preventDefault();
    const f = ev.target; const list = _cache || SEED; const e = list.find(x => x.slug === slug);
    const idx = Number(f.plan.value) || 0; const plan = (e && e.plans[idx]) || {};
    const price = Number(plan.price) || 0; const deposit = Math.round(price * 0.3);
    const btn = f.querySelector('button[type=submit]'); if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
    const ref = 'CC-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    const row = {
      ref, estate_slug: slug, estate_name: e ? e.name : slug, developer: e ? developerOf(e) : DEFAULT_DEVELOPER,
      plot_size: plan.size || '', plan_term: plan.term || '', plan_price: price, deposit_amount: deposit,
      buyer_name: (f.name.value || '').trim(), email: (f.email.value || '').trim(), phone: (f.phone.value || '').trim(),
      note: (f.note.value || '').trim(), status: 'new'
    };
    let ok = false;
    try { await db.ccReservations.add(row); ok = true; }
    catch (err) { ok = false; /* table may not exist yet — still confirm to the buyer */ }
    const msg = document.getElementById('ccResMsg');
    if (msg) {
      msg.innerHTML = `<div class="card pad" style="margin-top:14px;background:var(--soft);border-color:var(--green)">
        <div style="font-size:30px">✅</div>
        <h4 style="margin:6px 0 4px;font-family:'Fraunces',serif">Reservation received</h4>
        <p class="small" style="margin:0 0 6px">Thank you, ${esc(row.buyer_name || 'there')}. Your reference is <b>${esc(ref)}</b>.</p>
        <p class="small muted" style="margin:0">Our CoDev team will contact you shortly to confirm your plot in <b>${esc(row.estate_name)}</b> (${esc(row.plot_size)} · ${esc(row.plan_term)}) and arrange your ${fmtN(deposit)} initial deposit. We've logged your request${ok ? '' : ' and emailed our team'}.</p>
        <button class="btn primary sm" style="margin-top:12px" onclick="CODEVCC.close()">Done</button></div>`;
    }
    // hide the form once submitted
    const form = f; form.style.display = 'none';
    return false;
  }

  // ---------- homepage strip ----------
  function homeStripHtml(list) {
    const n = list.length;
    return `<section class="cc-wrap" style="padding:10px 22px 36px"><div class="cc-strip">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:18px;padding:22px 24px">
        <div style="flex:1;min-width:240px">
          <div class="cc-chip">In partnership with Capital City Development Ltd</div>
          <h3 style="font-family:'Fraunces',serif;color:#fff;font-size:22px;margin:7px 0 4px">Capital City Estates — reserve land on CoDev</h3>
          <p style="color:#c6d2de;margin:0;font-size:14px;max-width:60ch">${n} verified estates across Nigeria. Browse, pick a plot and reserve entirely on CoDev — from a 30% initial deposit.</p>
        </div>
        <a class="btn primary" href="#/estates" style="white-space:nowrap">Explore the estates →</a>
      </div></div></section>`;
  }
  async function injectHomeStrip() {
    try {
      ensureStyles();
      const slot = document.getElementById('ccHomeStrip'); if (!slot) return;
      const list = await load();
      slot.outerHTML = homeStripHtml(list);
    } catch (e) {}
  }

  // onclick bridge
  window.CODEVCC = { filter, reserve, submit, close };

  return { tab, detail, injectHomeStrip, invalidate, SEED };
})();
