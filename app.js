/* CoDev — public site, auth (Supabase or local), role portals, property submission */
(function () {
  const { CFG, auth, db, fmtN, grp, parseN, esc, unitIds } = window.CODEV;
  const fmtDate = (d) => { if (!d) return ''; const t = Date.parse(d); if (isNaN(t)) return d; return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

  // Live character counters for the listing forms (frontend limit + over-limit flag)
  function cc(el, max, id) { const n = (el.value || '').length; const c = document.getElementById(id); if (c) { c.textContent = n.toLocaleString() + '/' + Number(max).toLocaleString(); c.classList.toggle('over', n > max); } }
  // Summary/title are plain text: strip line breaks as the user types, then update the counter.
  function ccPlain(el, max, id) { const v = el.value || ''; const v2 = v.replace(/[\r\n]+/g, ' '); if (v2 !== v) { const s = el.selectionStart; el.value = v2; try { el.setSelectionRange(s, s); } catch (e) {} } cc(el, max, id); }

  // ---- Assurance & verification documents ----
  const DOC_STATUS_LABEL = { awaiting: 'Awaiting submission', under_review: 'Under review', cleared: 'Verified', rejected: 'Action required' };
  const docStatusBadge = (st) => { const c = st === 'cleared' ? 'verified' : st === 'under_review' ? 'pending' : st === 'rejected' ? 'rejected' : 'role'; return `<span class="badge ${c}">${esc(DOC_STATUS_LABEL[st] || 'Awaiting submission')}</span>`; };
  // Merge the required-doc template with whatever exists (by key), keeping any extra docs too.
  function mergeReqDocs(list, kf) {
    const m = {}; (list || []).forEach(d => { m[d[kf]] = d; });
    const rows = (CFG.REQUIRED_DOCS || []).map(t => ({ key: t.key, label: t.label, doc: m[t.key] || null }));
    (list || []).forEach(d => { if (!(CFG.REQUIRED_DOCS || []).some(t => t.key === d[kf])) rows.push({ key: d[kf], label: d.doc_label || d.label || d[kf], doc: d }); });
    return rows;
  }
  function fileToDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read file')); r.readAsDataURL(file); }); }
  // Listing card type/price summary (items-aware, with legacy single-field fallback).
  function cardTypeHtml(p) { const items = p.items || [];
    if (items.length) { const first = window.CODEV.itemLabel(items[0]); const more = items.length > 1 ? ` +${items.length - 1} more` : '';
      const r = window.CODEV.priceRange(items); const priceTxt = r ? (r.min === r.max ? fmtN(r.min) : 'from ' + fmtN(r.min)) : '';
      return `<div class="tiny muted" style="margin:0 0 5px">${esc(first + more)}</div>${priceTxt ? `<div class="tiny" style="margin:0 0 6px;font-weight:700;color:var(--navy)">${esc(priceTxt)}</div>` : ''}`; }
    const t = window.CODEV.propTypeLabel(p); const u = (p.units === 0 || p.units) ? (p.units + ' units') : ''; const s = [t, u].filter(Boolean).join(' · ');
    return `${s ? `<div class="tiny muted" style="margin:0 0 5px">${esc(s)}</div>` : ''}${(p.price === 0 || p.price) ? `<div class="tiny" style="margin:0 0 6px;font-weight:700;color:var(--navy)">Price ${fmtN(p.price)}</div>` : ''}`; }
  // Listing-detail properties table (each item with its price).
  function listingItemsHtml(p) { const items = p.items || []; if (!items.length) return '';
    const totUnits = items.reduce((s, it) => s + (Number(it && it.units) || 0), 0);
    const typeCount = items.filter(it => it && it.type).length;
    const totalLine = totUnits > 0
      ? `<div class="tiny muted" style="margin-top:8px;text-align:right">Total: <b style="color:var(--navy)">${totUnits} unit${totUnits === 1 ? '' : 's'}</b> across ${typeCount} propert${typeCount === 1 ? 'y type' : 'y types'}</div>`
      : '';
    return `<div class="card pad" style="margin-top:14px"><h3 style="margin:0 0 8px;font-size:15px">Properties in this development</h3>
      <table style="font-size:13px;width:100%"><tbody>${items.map(it => { const mu = window.CODEV.mapUrl(it.coords); const mapLink = mu ? `<br><a class="tiny" href="${mu}" target="_blank" rel="noopener" style="color:var(--bronze)">📍 ${esc(window.CODEV.coordsLabel(it.coords))} — view on map</a>` : ''; const soldTag = it.sold ? ' <span class="badge sold">SOLD</span>' : ''; const price = (it.price === 0 || it.price) ? fmtN(it.price) : '—'; return `<tr${it.sold ? ' style="opacity:.6"' : ''}><td>${esc(window.CODEV.itemLabel(it))}${soldTag}${mapLink}</td><td style="text-align:right;white-space:nowrap;font-weight:700;color:var(--bronze)">${it.sold ? `<s>${price}</s>` : price}</td></tr>`; }).join('')}</tbody></table>${totalLine}</div>`; }
  // ---- Legal report + queries + transactions (shared render) ----
  const DISPO_LBL = { cleared: 'Cleared', conditional: 'Conditionally cleared', material_issue: 'Material issue', rejected: 'Rejected' };
  const TX_TYPE_LBL = { reservation: 'Reservation', sale: 'Sale / purchase', subscription: 'SPV subscription', jv: 'Joint venture' };
  const TX_STATUS_LBL = { initiated: 'Initiated', documents_issued: 'Documents issued', buyer_signed: 'Buyer signed', countersigned: 'Countersigned', funded: 'Funded', completed: 'Completed', cancelled: 'Cancelled' };
  const txStatusBadge = (s) => { const c = s === 'completed' ? 'verified' : s === 'cancelled' ? 'rejected' : 'pending'; return `<span class="badge ${c}">${esc(TX_STATUS_LBL[s] || s)}</span>`; };
  function reportCardHtml(r) { if (!r) return ''; const c = r.disposition === 'cleared' ? 'verified' : r.disposition === 'conditional' ? 'pending' : 'rejected';
    return `<div class="card pad" style="margin-top:16px"><div class="spread"><h3 style="margin:0;font-size:16px">Counsel report <span class="tiny muted">v${r.version} · ${esc(fmtDate(r.issuedAt))}</span></h3><span class="badge ${c}">${esc(DISPO_LBL[r.disposition] || r.disposition)}</span></div>${r.scope ? `<div class="tiny muted" style="margin-top:6px"><b>Scope:</b> ${esc(r.scope)}</div>` : ''}${r.summary ? `<p class="small" style="margin:8px 0 0">${esc(r.summary)}</p>` : ''}${r.conditions ? `<div class="small" style="margin-top:8px"><b>Conditions:</b> ${esc(r.conditions)}</div>` : ''}</div>`; }
  function queryThreadHtml(qs) { if (!qs || !qs.length) return `<div class="tiny muted">No queries yet. CoDev's counsel will post any questions here during review.</div>`;
    return qs.map(q => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="tiny muted spread"><span><b>${q.authorKind === 'counsel' ? 'CoDev Counsel' : 'Developer'}</b> · ${esc(fmtDate(q.createdAt))}</span>${q.status === 'resolved' ? '<span class="badge verified">resolved</span>' : ''}</div><div class="small" style="margin-top:3px;white-space:pre-wrap">${esc(q.body)}</div></div>`).join(''); }
  async function postQuery(pid, kind) { const el = document.getElementById(kind === 'developer' ? 'devQuery' : 'clQuery'); const body = (el && el.value.trim()) || ''; if (!body) { toast('Enter a message'); return; }
    try { await db.legalQueries.add(pid, body, kind); toast('Sent'); route(); } catch (e) { toast((e && e.message) || 'Could not send'); } }
  const app = document.getElementById('app');
  const $ = (s, r = document) => r.querySelector(s);

  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2800); }
  // Shareable per-listing link (deep-links to the development detail) + copy-to-clipboard.
  function listingLink(id) { return location.origin + location.pathname + '#/opp/' + id; }
  function copyListingLink(ev, id) { if (ev) { ev.preventDefault(); ev.stopPropagation(); } const url = listingLink(id);
    const done = () => toast('Listing link copied — share it anywhere'); const fb = () => { const i = document.createElement('input'); i.value = url; document.body.appendChild(i); i.select(); try { document.execCommand('copy'); done(); } catch (e) { toast(url); } i.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done).catch(fb); else fb(); }
  function me() {
    const s = auth.session(); if (!s) return null;
    if (CFG.configured) { const p = s.profile || {}; return { name: p.name || (s.user && s.user.email) || 'You', email: p.email || (s.user && s.user.email), role: p.role || 'visitor', status: p.status || 'active' }; }
    return { name: s.name, email: s.email, role: s.role, status: 'active' };
  }

  function renderAuthArea() {
    const el = document.getElementById('authArea'); const u = me();
    if (!u) { el.innerHTML = `<button class="btn sm" onclick="CODEVAPP.openAuth('signin')">Sign in</button>
      <button class="btn primary sm" onclick="CODEVAPP.eoiChooser()">Register interest</button>`; return; }
    const home = u.role === 'developer' ? '#/developer' : u.role === 'investor' ? '#/investor' : '#/account';
    el.innerHTML = `<a class="btn sm" href="${home}">My portal</a>
      <span class="badge role">${esc((u.name || 'You').split(' ')[0])} · ${u.role}</span>
      <button class="btn ghost sm" onclick="CODEVAPP.logout()">Log out</button>`;
  }

  // ---- auth modal ----
  function openAuth(mode, then, prefillEmail) { CODEVAPP._afterAuth = then || null; $('#authTitle').textContent = mode === 'signup' ? 'Create your account' : 'Sign in'; $('#authBody').innerHTML = mode === 'signup' ? signupForm(prefillEmail) : signinForm(); $('#authModal').classList.add('show'); }
  function closeAuth() { $('#authModal').classList.remove('show'); }
  // Guidance + rule for passwords people create (sign-up, activation, reset).
  const PW_HINT = 'At least 8 characters, including a letter, a number and a special character (e.g. ! ? @ # $).';
  function pwError(pw) { pw = pw || '';
    if (pw.length < 8) return 'Password must be at least 8 characters long.';
    if (!/[A-Za-z]/.test(pw)) return 'Password must include at least one letter.';
    if (!/[0-9]/.test(pw)) return 'Password must include at least one number.';
    if (!/[^A-Za-z0-9]/.test(pw)) return 'Password must include at least one special character (e.g. ! ? @ # $).';
    return null; }
  // Password input with a show/hide eye toggle and optional guidance line below.
  function passField(label, name, extra, hint) { return `<div class="field"><label>${label}</label>
    <div style="position:relative">
      <input name="${name}" type="password" ${extra || ''} style="width:100%;padding-right:42px">
      <button type="button" tabindex="-1" aria-label="Show password" onclick="CODEVAPP.togglePass(this)"
        style="position:absolute;right:6px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;font-size:16px;line-height:1;padding:4px;opacity:.7">👁</button>
    </div>${hint ? `<p class="tiny muted" style="margin:6px 0 0">${hint}</p>` : ''}</div>`; }
  function togglePass(btn) { const i = btn.parentNode.querySelector('input'); if (!i) return; const show = i.type === 'password';
    i.type = show ? 'text' : 'password'; btn.textContent = show ? '🙈' : '👁'; btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); }
  function signinForm() { return `<form onsubmit="return CODEVAPP.doSignin(event)">
    <div class="field"><label>Email</label><input name="email" type="email" required></div>
    ${passField('Password', 'pass', 'required')}
    <div style="text-align:right;margin:2px 0 10px"><a href="#" class="tiny muted" onclick="CODEVAPP.forgotFromSignin();return false">Forgot password?</a></div>
    <button class="btn primary" style="width:100%" id="siBtn">Sign in</button>
    <p class="small muted center" style="margin-top:12px">New here? <a href="#" onclick="CODEVAPP.eoiChooser();return false">Register your interest</a></p></form>`; }
  function signupForm(prefillEmail) { return `<form onsubmit="return CODEVAPP.doSignup(event)">
    <div class="field"><label>Full name / company</label><input name="name" required></div>
    <div class="field"><label>Email</label><input name="email" type="email" required value="${prefillEmail ? esc(prefillEmail) : ''}"></div>
    <div class="field"><label>I am a…</label><select name="role">
      <option value="investor">Investor — co-develop verified property</option>
      <option value="developer">Developer — list &amp; raise co-development capital</option>
      <option value="visitor">Property owner — list my property</option></select></div>
    ${passField('Create a password', 'pass', 'minlength="8" required autocomplete="new-password"', PW_HINT)}
    <button class="btn primary" style="width:100%" id="suBtn">Create account</button>
    <p class="small muted center" style="margin-top:12px">Have an account? <a href="#" onclick="CODEVAPP.openAuth('signin');return false">Sign in</a></p></form>`; }

  // Friendly message when the mail provider (Supabase SMTP) can't deliver the code.
  function mailErr(err) { const m = (err && err.message) || '';
    if (/magic link|sending|smtp|rate limit|\(5\d\d\)|\(429\)/i.test(m)) return 'We couldn’t email your code right now. Please try again in a moment.';
    return m || 'Could not send code'; }

  async function doSignin(e) { e.preventDefault(); const f = e.target; const email = f.email.value.trim(); const btn = $('#siBtn'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      if (CFG.configured) {
        await auth.passwordCheck({ email, password: f.pass.value });          // factor 1: password (no session yet)
        btn.textContent = 'Emailing code…';
        const sent = await startEmailCode(email);                             // factor 2: emailed code
        if (!sent) { btn.disabled = false; btn.textContent = 'Sign in'; }
        return false;
      }
      await auth.signIn({ email, password: f.pass.value }); await afterAuth();
    } catch (err) { toast(err.message || 'Invalid email or password'); btn.disabled = false; btn.textContent = 'Sign in'; } return false; }
  async function doSignup(e) { e.preventDefault(); const f = e.target; const email = f.email.value.trim();
    const pwErr = pwError(f.pass.value); if (pwErr) { toast(pwErr); return false; }
    const btn = $('#suBtn'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      if (CFG.configured) {
        const d = await auth.startSignup({ name: f.name.value.trim(), email, role: f.role.value, password: f.pass.value });
        CODEVAPP._pendingSignup = d;                                         // keep the auto-confirmed session for the no-email fallback
        btn.textContent = 'Emailing code…';
        const sent = await startEmailCode(email, true);                      // verify via emailed code (signup = fallback allowed)
        if (!sent) {
          // Mailer is down — don't strand the client. The account is already created & auto-confirmed.
          if (d && d.access_token) { await auth.completeSignup(d); toast('Account created — welcome to CoDev!'); await afterAuth(); }
          else { toast('Your account was created, but the verification email is temporarily unavailable. Please try Sign in shortly.'); btn.disabled = false; btn.textContent = 'Create account'; }
        }
        return false;
      }
      await auth.signUp({ name: f.name.value.trim(), email, role: f.role.value, password: f.pass.value }); toast('Welcome to CoDev!'); await afterAuth();
    } catch (err) { toast(err.message || 'Sign up failed'); btn.disabled = false; btn.textContent = 'Create account'; } return false; }

  // ---- 2FA via emailed code (required for all public accounts) ----
  // Returns true if a code was sent and the entry form is shown; false if delivery failed.
  async function startEmailCode(email, canFallback) {
    try { await auth.sendEmailCode(email); }
    catch (err) { toast(mailErr(err)); return false; }
    $('#authTitle').textContent = 'Check your email';
    const fallback = canFallback
      ? `<p class="tiny muted center" style="margin-top:4px">Still no code after a minute? <a href="#" onclick="CODEVAPP.signupContinue();return false">Continue to your account →</a></p>`
      : '';
    $('#authBody').innerHTML = `<p class="small muted">We emailed a 6-digit verification code to <b>${esc(email)}</b>. Enter it to finish signing in.</p>
      <form onsubmit="return CODEVAPP.confirmCode(event,'${esc(email)}')">
        <div class="field"><label>6-digit code</label><input name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" required autofocus></div>
        <button class="btn primary" style="width:100%" id="ecBtn">Verify &amp; continue</button></form>
      <p class="tiny muted center" style="margin-top:10px">Didn't get it? <a href="#" onclick="CODEVAPP.resendCode('${esc(email)}');return false">Resend code</a> · also check spam.</p>${fallback}`;
    $('#authModal').classList.add('show');
    return true;
  }
  // No-email fallback for a brand-new signup: Supabase already auto-confirmed the account at signup,
  // so if the verification email doesn't arrive we can still let the new client straight in.
  async function signupContinue() {
    const d = CODEVAPP._pendingSignup;
    if (d && d.access_token) {
      try { await auth.completeSignup(d); CODEVAPP._pendingSignup = null; toast('Welcome to CoDev!'); await afterAuth(); return; }
      catch (err) { toast(err.message || 'Could not continue — please try Sign in.'); return; }
    }
    toast('Please sign in to continue.');
  }
  async function confirmCode(e, email) { e.preventDefault(); const code = e.target.code.value.trim(); const btn = $('#ecBtn'); btn.disabled = true; btn.textContent = 'Verifying…';
    try { await auth.verifyEmailCode({ email, code }); try { await auth.welcome(); } catch {} await afterAuth(); }
    catch (err) { toast(err.message || 'Invalid or expired code'); btn.disabled = false; btn.textContent = 'Verify & continue'; } return false; }
  async function resendCode(email) { try { await auth.sendEmailCode(email); toast('New code sent'); } catch (err) { toast(mailErr(err)); } }

  // ---- forgot / reset password (emailed 6-digit code) ----
  function forgotFromSignin() { const el = document.querySelector('#authBody input[name=email]'); forgotStart(el ? el.value.trim() : ''); }
  function forgotStart(prefill) {
    $('#authTitle').textContent = 'Reset your password';
    $('#authBody').innerHTML = `<form onsubmit="return CODEVAPP.doForgot(event)">
      <p class="small muted" style="margin:0 0 10px">Enter your account email and we'll send a 6-digit reset code.</p>
      <div class="field"><label>Email</label><input name="email" type="email" required value="${prefill ? esc(prefill) : ''}" autofocus></div>
      <button class="btn primary" style="width:100%" id="fpBtn">Send reset code</button>
      <p class="small muted center" style="margin-top:12px"><a href="#" onclick="CODEVAPP.openAuth('signin');return false">Back to sign in</a></p></form>`;
    $('#authModal').classList.add('show');
  }
  async function doForgot(e) { e.preventDefault(); const email = e.target.email.value.trim(); const btn = $('#fpBtn'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await auth.sendRecovery(email);
      $('#authTitle').textContent = 'Create a new password';
      $('#authBody').innerHTML = `<form onsubmit="return CODEVAPP.doReset(event,'${esc(email)}')">
        <p class="small muted" style="margin:0 0 10px">We emailed a 6-digit code to <b>${esc(email)}</b>. Enter it and choose a new password.</p>
        <div class="field"><label>6-digit code</label><input name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" required autofocus></div>
        ${passField('New password', 'pass', 'minlength="8" required autocomplete="new-password"', PW_HINT)}
        <button class="btn primary" style="width:100%" id="rpBtn">Update password &amp; sign in</button>
        <p class="tiny muted center" style="margin-top:10px">Didn't get it? <a href="#" onclick="CODEVAPP.resendRecovery('${esc(email)}');return false">Resend</a> · also check spam.</p></form>`;
    } catch (err) { toast(mailErr(err) || 'Could not send code'); btn.disabled = false; btn.textContent = 'Send reset code'; }
    return false; }
  async function doReset(e, email) { e.preventDefault(); const code = e.target.code.value.trim(); const password = e.target.pass.value;
    const pwErr = pwError(password); if (pwErr) { toast(pwErr); return false; }
    const btn = $('#rpBtn'); btn.disabled = true; btn.textContent = 'Updating…';
    try { await auth.resetPassword({ email, code, password }); toast("Password updated — you're signed in"); await afterAuth(); }
    catch (err) { toast(err.message || 'Invalid or expired code'); btn.disabled = false; btn.textContent = 'Update password & sign in'; }
    return false; }
  async function resendRecovery(email) { try { await auth.sendRecovery(email); toast('New code sent'); } catch (err) { toast(mailErr(err)); } }
  function mfaGate() { if (!CFG.configured || !me() || auth.mfaOk()) return false; startEmailCode(me().email); return true; }
  // ---- admin-verification gate: an account holder must be admin-approved before any platform access ----
  function isApproved(u) { u = u || me(); if (!u) return false; const st = String(u.status || '').toLowerCase(); return st === 'approved' || st === 'active'; }
  function needsApproval() { return CFG.configured && !!me() && !isApproved(me()); }
  function pendingScreen() {
    const st = String((me() || {}).status || 'pending').toLowerCase();
    const blocked = st === 'rejected' || st === 'suspended';
    return sec(
      blocked ? 'Account not approved' : 'Account pending verification',
      blocked
        ? 'Your account is not approved for platform access. Please contact the CoDev team at info@codevproperty.com if you believe this is a mistake.'
        : 'Thank you for signing up. An administrator is reviewing and verifying your account. As soon as it is approved you will be able to view opportunities, list a development and use the platform — we will email you when you are cleared. You are securely signed in; you can log out from the top right.',
      '');
  }
  async function afterAuth() {
    const u = me();
    if (u && u.status === 'suspended') { await auth.signOut(); renderAuthArea(); closeAuth(); toast('Account suspended — contact admin'); location.hash = '#/'; route(); return; }
    if (u && u.role === 'admin') { closeAuth(); toast('Admins use the Admin console'); location.href = 'admin.html'; return; }
    closeAuth(); renderAuthArea();
    try { await auth.refreshProfile(); } catch {}
    if (needsApproval()) { location.hash = '#/'; route(); return; }
    const then = CODEVAPP._afterAuth; CODEVAPP._afterAuth = null;
    if (then) then(); else { location.hash = u.role === 'developer' ? '#/developer' : u.role === 'investor' ? '#/investor' : '#/account'; } route();
  }
  async function logout() { await auth.signOut(); renderAuthArea(); toast('Logged out'); location.hash = '#/'; route(); }
  function requireLogin(then) { if (me()) return true; openAuth('signin', then); return false; }

  // ---- pieces ----
  function coverBg(p) { return (p.images && p.images[0]) ? `background-image:url('${p.images[0]}');background-size:cover;background-position:center;` : ''; }
  function oppCard(p) {
    const mc = (p.items || []).map(it => it && it.coords).find(c => window.CODEV.mapUrl(c));
    const mu = mc ? window.CODEV.mapUrl(mc) : '';
    return `<div class="card opp-card${p.sold ? ' is-sold' : ''}">
    <div class="ph"${p.images && p.images[0] ? ' data-cover="1"' : ''} style="${coverBg(p)}">${p.sold ? '<span class="soldtag">SOLD</span>' : '<span class="vb badge verified">✓ Verified</span>'}<span class="loc">📍 ${esc(p.location)}</span></div>
    <div class="opp-body"><div class="small muted" style="font-weight:600">${esc(p.developer)}</div>
      <h3 class="opp-title">${esc(p.title)}</h3>
      ${p.ref ? `<div class="tiny" style="font-family:monospace;color:var(--ink2);margin:0 0 4px">${esc(p.ref)}</div>` : ''}
      ${cardTypeHtml(p)}
      ${legalVerified(p) ? `<div style="margin:0 0 7px">${legalBadgeHtml(p)}</div>` : ''}
      <p class="opp-summary small muted">${esc(p.summary)}</p>
      ${mu ? `<a class="tiny" href="${mu}" target="_blank" rel="noopener" style="display:inline-block;margin:0 0 4px;color:var(--bronze);font-weight:600">📍 ${esc(window.CODEV.coordsLabel(mc))} — view on map</a>` : ''}
      ${fundingBar(p)}
      <div class="opp-foot"><div class="spread" style="border-top:1px solid var(--line);padding-top:11px;margin-top:10px">
        <div><div class="tiny muted">Participation from</div><div class="serif" style="color:var(--bronze);font-size:17px">${fmtN(p.priceFrom)}</div></div>
        <span class="tiny" style="font-weight:700;color:var(--navy)">${esc(p.stage)}</span></div>
      <div class="row" style="gap:8px;margin-top:12px;align-items:stretch">
        <a class="btn sm" style="flex:1;justify-content:center" href="#/opp/${p.id}">View development →</a>
        <button class="btn sm" title="Copy link to this listing" aria-label="Copy link to this listing" onclick="CODEVAPP.copyListingLink(event,'${p.id}')">🔗 Copy link</button>
      </div></div></div></div>`; }
  function funded(p) { return (p.milestones || []).filter(m => m.status === 'certified').reduce((n, m) => n + (Number(m.pct) || 0), 0); }
  function fundingBar(p) { const f = funded(p); return `<div style="margin-top:8px"><div class="tiny muted spread"><span>Funding released</span><span>${f}%</span></div>
    <div style="height:6px;background:var(--line2);border-radius:6px;overflow:hidden;margin-top:3px"><div style="height:100%;width:${f}%;background:var(--green)"></div></div></div>`; }

  // ---- co-developer marketing sections (ported from the demo, exact copy) ----
  function flowStrip() { return `<div class="flowstrip">${['Discover', 'Qualify', 'Verify', 'Deal Room', 'Commit', 'Fund', 'Build', 'Monitor', 'Own / Exit'].map(s => `<span>${s}</span>`).join('<i>›</i>')}</div>`; }
  function modelSection() { return `<section style="background:var(--soft);border-top:1px solid var(--line)"><div class="wrap" style="padding:48px 22px">
    <div class="center" style="margin-bottom:22px"><span class="eyebrow">The Model</span><h2 style="margin:6px 0 0;font-size:28px">A transparent path from discovery to ownership</h2></div>
    <div class="grid g4">${[['🔎', 'Discover & Qualify', 'Browse curated developments, then qualify privately — professional and selective, not a generic lead form.'], ['🛡️', 'Verify & Deal Room', 'Pass KYC, sign the NDA and enter a secure deal room with title, legal, QS and developer due-diligence.'], ['🏗️', 'Commit & Fund', 'Commit to a unit or SPV participation, e-sign the structure and fund on milestones through escrow.'], ['📈', 'Monitor & Own', 'Track certified construction evidence, payments and escrow releases to completion, title or exit.']].map(s => `<div class="card pad"><div style="font-size:26px;margin-bottom:8px">${s[0]}</div><h3 style="font-size:17px;margin:0 0 6px">${s[1]}</h3><p class="small muted" style="margin:0">${s[2]}</p></div>`).join('')}</div>
  </div></section>`; }
  function trustSection() { return `<section class="wrap" style="padding:48px 22px"><div class="grid g2" style="align-items:center;gap:30px">
    <div><span class="eyebrow">Trust as a product</span><h2 style="font-size:28px;margin:8px 0 12px">Professional governance at every step</h2>
      <p class="muted" style="margin-bottom:16px">Verified developers, a development approval committee, independent QS certification, and bank/escrow-controlled milestone releases — with a complete, immutable audit trail. Legal, banking and assurance are explicit participants, not afterthoughts.</p>
      <div class="row" style="gap:8px">${['Verified developers', 'Legal & title review', 'Bank / escrow control', 'Independent QS assurance', 'Immutable audit trail'].map(x => `<span class="badge verified">✓ ${x}</span>`).join('')}</div></div>
    <div class="card pad" style="background:var(--navy);color:#fff"><span class="eyebrow" style="color:var(--bronze2)">Milestone funding</span>
      <h3 style="color:#fff;font-size:19px;margin:6px 0 14px">You fund progress, not promises</h3>
      ${CFG.MILESTONE_TEMPLATE.map(m => `<div class="spread" style="font-size:13px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.1)"><span style="color:#c6d2de">${m.name}</span><b style="color:var(--bronze2)">${m.pct}%</b></div>`).join('')}
      <p class="tiny" style="color:#9fb0c0;margin-top:12px">Illustrative schedule — each development sets its own certified milestones.</p></div>
  </div></section>`; }
  function ctaSection() { return `<section style="background:var(--soft);border-top:1px solid var(--line)"><div class="wrap center" style="padding:48px 22px">
    <span class="eyebrow">Ready to explore?</span><h2 style="font-size:32px;margin:8px 0 8px">Qualify as a co-developer</h2>
    <p class="muted" style="max-width:560px;margin:0 auto 20px">Preview the full experience — enter the platform as an investor, developer, legal partner or administrator.</p>
    <a class="btn primary" href="#/investor">Enter the platform ↗</a>
  </div></section>`; }
  function partnersSection() {
    const partners = [
      { src: 'assets/partners/ag-mortgage.svg', name: 'AG Mortgage Bank', h: 38 },
      { src: 'assets/partners/parallex.svg', name: 'Parallex Bank', h: 44 },
      { src: 'assets/partners/fidelity.svg', name: 'Fidelity Bank', h: 44 }
    ];
    return `<section style="background:#fff;border-top:1px solid var(--line)"><div class="wrap center" style="padding:44px 22px">
      <span class="eyebrow">Banking &amp; financial partners</span>
      <h2 style="font-size:24px;margin:8px 0 6px">Working with established institutions</h2>
      <p class="muted" style="max-width:600px;margin:0 auto 26px">CoDev works alongside licensed banks and mortgage institutions for escrow, milestone funding and secure settlement — so capital moves safely from inception to completion.</p>
      <div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:stretch;gap:18px">
        ${partners.map(p => `<div class="card" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:20px 26px;min-width:190px;background:#fff">
          <div style="height:48px;display:flex;align-items:center;justify-content:center"><img src="${p.src}" alt="${esc(p.name)}" loading="lazy" style="max-height:${p.h}px;max-width:200px;width:auto;object-fit:contain"></div>
          <span class="tiny" style="font-weight:600;color:var(--ink2);letter-spacing:.02em">${esc(p.name)}</span>
        </div>`).join('')}
      </div>
    </div></section>`; }

  // ---- views (return HTML strings; data passed in) ----
  const V = {
    home() { return `<section class="hero"><div class="wrap" style="padding:60px 22px 52px;text-align:left">
      <span class="eyebrow" style="letter-spacing:.12em">🌍 Co-development · Property · Global access</span>
      <h1 style="font-size:clamp(28px,4.6vw,50px);line-height:1.08;margin:14px 0 14px;max-width:none">Co-develop <em style="font-style:italic;color:var(--bronze2)">exceptional</em> property.<br>Participate from the start.</h1>
      <p class="muted" style="font-size:17px;max-width:60ch;margin:0 0 24px">CoDev brings buyers, developers and capital together through a transparent, professionally governed platform — creating access to carefully selected property developments from inception to completion.</p>
      <div class="row" style="justify-content:flex-start;gap:10px"><a class="btn primary" href="#/opportunities">Explore Developments</a><a class="btn" href="#/how">How CoDev Works</a></div>
      <div class="row" style="justify-content:flex-start;gap:10px;margin-top:12px"><button class="btn primary" onclick="CODEVAPP.developerInterest()">Submit Developer Interest</button><button class="btn" onclick="CODEVAPP.buyerInterest()">Register Your Interest</button></div>
      <div style="display:flex;justify-content:flex-start">${flowStrip()}</div>
      <div class="hero-stats">
        <div><div class="n">Nationwide</div><div class="l">Prime markets across Nigeria<br><span style="opacity:.72">Lagos · Abuja · Port Harcourt &amp; beyond</span></div></div>
        <div><div class="n" id="stOpps">—</div><div class="l">Curated opportunities</div></div>
        <div><div class="n" id="stDevs">—</div><div class="l">Verified developers</div></div>
        <div><div class="n">Milestone</div><div class="l">Escrow-governed funding</div></div>
      </div></div></section>
      <section id="codevReelWrap" class="reel-band" style="display:none"><div class="wrap" style="padding:30px 22px 2px">
        <div class="center" style="max-width:620px;margin:0 auto 16px"><span class="eyebrow">A glimpse of the portfolio</span>
          <h2 style="margin:4px 0 4px;font-size:26px">Inside the developments</h2>
          <p class="muted" style="margin:0">Interiors and exteriors from verified developments across Nigeria — tap any to explore.</p></div></div>
        <div class="codev-reel"><div class="edge l"></div><div class="edge r"></div><div class="reel-track" id="codevReel"></div></div></section>
      <section class="wrap" style="padding:44px 22px"><div class="center" style="max-width:640px;margin:0 auto 22px">
        <span class="eyebrow">Curated Opportunities</span><h2 style="margin:4px 0 6px;font-size:28px">Featured developments</h2>
        <p class="muted" style="margin:0">Every opportunity is verified and approved before it reaches the marketplace — trust before conversion.</p></div>
        <div class="grid g3" id="homeFeatured">${homeSkeleton()}</div>
        <div class="center" style="margin-top:24px"><a class="btn" href="#/opportunities">View all opportunities →</a></div></section>
      <div id="ccHomeStrip"></div>
      ${modelSection()}${trustSection()}${partnersSection()}${ctaSection()}<div id="ccNewsBottom"></div>`; },
    opportunities(opps) { _opps = opps; return sec('All opportunities', 'Every listing here has been verified by our admin team. Filter by location or search as new developments are listed.', `${oppFilterBar(opps)}<div id="oppGrid">${oppGridHtml(opps)}</div>`); },
    opp(p, dstat) { if (!p) return sec('Not available', '', empty('This development is not available.'));
      const ms = p.milestones || []; _lb = p.images || [];
      return `<section class="wrap" style="padding:36px 22px"><a class="small muted" href="#/opportunities">← All opportunities</a>
        <div class="grid g2" style="margin-top:14px;align-items:start">
          <div class="card" style="overflow:hidden"><div class="ph${p.images && p.images.length ? ' clickable' : ''}" style="height:240px;${coverBg(p)}position:relative"${p.images && p.images.length ? ` onclick="CODEVAPP.openLightbox(0)" title="Click to enlarge"` : ''}>${p.images && p.images.length ? '<span class="lb-hint">🔍 Click to enlarge</span>' : ''}</div>
            ${p.images && p.images.length > 1 ? `<div class="photo-grid" style="padding:10px 10px 0">${p.images.map((d, i) => `<div class="ph-thumb clickable" onclick="CODEVAPP.openLightbox(${i})" title="Click to enlarge"><img src="${d}" alt="Development photo ${i + 1}"></div>`).join('')}</div>` : ''}
            ${p.video ? `<div style="padding:12px 12px 0"><div class="tiny muted" style="margin:0 0 7px;font-weight:600">🎥 Video walkthrough</div>${videoEmbed(p.video)}</div>` : ''}
            <div style="padding:18px"><h3 style="margin:0 0 10px;font-size:17px">Construction schedule &amp; timeline</h3>
              <table style="margin-top:4px;font-size:13px"><thead><tr><th>Phase</th><th>%</th><th>Target</th></tr></thead><tbody>
              ${ms.map(m => `<tr><td>${esc(m.name)}</td><td>${m.pct}%</td><td class="tiny muted">${esc(m.targetDate || '—')}</td></tr>`).join('') || `<tr><td colspan="3" class="muted tiny">No schedule set.</td></tr>`}
              </tbody></table>
              <p class="tiny muted" style="margin-top:8px">Planned construction phasing. Payment schedules are agreed per buyer when a reservation or sale is created.</p></div></div>
          <div>${p.sold ? '<span class="badge sold">SOLD</span> ' : ''}<span class="badge verified">✓ Verified</span> ${legalBadgeHtml(p)}<h1 style="font-size:30px;margin:10px 0 4px">${esc(p.title)}</h1>
            ${p.ref ? `<div class="tiny" style="font-family:monospace;color:var(--ink2);margin:0 0 4px">Ref: <b style="color:var(--navy)">${esc(p.ref)}</b></div>` : ''}
            <div class="muted">${esc(p.developer)} · 📍 ${esc(p.location)}</div>
            ${p.address ? `<div class="tiny muted" style="margin-top:3px">🏠 ${esc(p.address)}</div>` : ''}
            <div style="margin-top:10px"><button class="btn sm" title="Copy a shareable link to this listing" onclick="CODEVAPP.copyListingLink(event,'${p.id}')">🔗 Copy listing link</button></div>
            <p style="margin:16px 0">${esc(p.summary)}</p>
            ${p.description ? `<div style="margin:0 0 16px;white-space:pre-wrap;color:var(--ink2);line-height:1.65">${esc(p.description)}</div>` : ''}
            <div class="card pad grid g2" style="gap:12px">
              ${(!(p.items && p.items.length) && (p.price === 0 || p.price)) ? `<div><div class="tiny muted">Price</div><div class="serif" style="font-size:22px;color:var(--bronze)">${fmtN(p.price)}</div></div>` : ''}
              <div><div class="tiny muted">Participation from</div><div class="serif" style="font-size:22px;color:var(--bronze)">${fmtN(p.priceFrom)}</div></div>
              <div><div class="tiny muted">Construction stage</div><div style="font-weight:700;color:var(--navy)">${esc(p.stage)}</div></div>
              ${(!(p.items && p.items.length) && window.CODEV.propTypeLabel(p)) ? `<div><div class="tiny muted">Property type</div><div style="font-weight:700;color:var(--navy)">${esc(window.CODEV.propTypeLabel(p))}</div></div>` : ''}
              ${(p.units === 0 || p.units) ? `<div><div class="tiny muted">Number of units</div><div style="font-weight:700;color:var(--navy)">${esc(String(p.units))}</div></div>` : ''}
              ${p.deliveryDate ? `<div><div class="tiny muted">Proposed delivery</div><div style="font-weight:700;color:var(--navy)">${esc(fmtDate(p.deliveryDate))}</div></div>` : ''}
            </div>
            ${listingItemsHtml(p)}
            <div class="card pad" style="margin-top:14px"><div class="spread" style="margin-bottom:8px"><h3 style="margin:0;font-size:15px">Verification &amp; assurance</h3>${legalBadgeHtml(p) || '<span class="tiny muted">CoDev legal due diligence</span>'}</div>
              <table style="font-size:13px;width:100%"><tbody>${mergeReqDocs(dstat || [], 'doc_key').map(r => { const st = (r.doc && r.doc.status) || 'awaiting'; return `<tr><td>${esc(r.label)}</td><td style="text-align:right;white-space:nowrap">${docStatusBadge(st)}</td></tr>`; }).join('')}</tbody></table>
              <div class="tiny muted" style="margin-top:8px">Key project documents are reviewed by CoDev's legal partner. Underlying documents can be requested during investor qualification.</div>
              ${(function(){ const u = me(); return (u && p.submittedBy && u.email && String(p.submittedBy).toLowerCase() === String(u.email).toLowerCase()) ? `<a class="btn primary sm" style="margin-top:10px" href="#/docs/${p.id}">📤 Upload / manage assurance documents</a>` : ''; })()}</div>
            ${p.sold
              ? `<div class="card pad" style="margin-top:16px;border:1px solid #e7c9c3;background:#fbf0ee"><b style="color:#b3402f">SOLD</b> — this development has been sold and is no longer accepting new interest.</div>`
              : `<div class="row" style="gap:8px;margin-top:16px;flex-wrap:wrap"><button class="btn primary" onclick="CODEVAPP.express('${p.id}')">I'm Interested — start qualification</button><a class="btn" href="#/dealroom/${p.id}">🔐 Deal Room</a></div>
            <p class="tiny muted" style="margin-top:8px">Complete a short investor qualification. CoDev verifies applicants before granting Deal Room access to confidential project documents.</p>`}</div></div></section>`; },
    how() { const steps = [['List', 'A developer or property owner submits a development or plot.'], ['Verify', 'Admin reviews and verifies the listing before it goes public.'], ['Co-develop', 'Investors browse verified opportunities and express interest.'], ['Govern', 'Milestone-based structure with timelines & payments; funds are released through licensed escrow partners against verified construction milestones.']];
      return sec('How it works', 'From listing to verification to co-development.', `<div class="grid g2">${steps.map((s, i) => `<div class="card pad row" style="gap:14px;align-items:flex-start"><span class="step-n">${i + 1}</span><div><h3 style="margin:0 0 4px;font-size:18px">${s[0]}</h3><p class="small muted" style="margin:0">${s[1]}</p></div></div>`).join('')}</div>`); },
    list(u, mine) { listingPhotos = []; listingVideo = ''; listingItems = [{ type: '', bedrooms: '', landSqm: '', landSqft: '', coords: '', units: '', price: '' }]; listingDocs = {};
      return sec('List a property', 'Developers and property owners can list here. Submissions are verified by admin before they go public.',
      `<div class="grid g2" style="align-items:start">
        <form class="card pad" onsubmit="return CODEVAPP.submitProperty(event)">
          <div class="field"><label>Property / development title <span class="tiny muted">(max ${CFG.LIMITS.TITLE} characters)</span></label><input name="title" maxlength="${CFG.LIMITS.TITLE}" required oninput="CODEVAPP.cc(this,${CFG.LIMITS.TITLE},'ccTitle')"><div class="cc" id="ccTitle">0/${CFG.LIMITS.TITLE}</div></div>
          <div class="field"><label>Developer / owner name</label><input name="developer" value="${esc(u.name)}" required></div>
          <div class="field"><label>Location <span class="tiny muted">(area — used for buyer filters)</span></label><input name="location" list="locOptions" placeholder="e.g. Abuja - Maitama" required autocomplete="off">
            <datalist id="locOptions">${(CFG.LOCATIONS || []).map(l => `<option value="${esc(l)}"></option>`).join('')}</datalist>
            <span class="tiny muted">Pick a suggestion or type a new area — it becomes filterable for buyers.</span></div>
          <div class="field"><label>Address <span class="tiny muted">(full project address)</span></label><input name="address" placeholder="Street, area, city, state"></div>
          <div class="field"><label>Properties in this development <span class="tiny muted">— add each property / unit type with its own price; residential shows bedrooms, land shows size</span></label>
            <div id="itemRowsDev" class="grid" style="gap:8px">${itemsDevHtml()}</div>
            <button type="button" class="btn sm" style="margin-top:8px" onclick="CODEVAPP.addItemDev()">+ Add property</button></div>
          <div class="row" style="gap:12px">
            <div class="field" style="flex:1"><label>Total number of units</label><input name="units" type="number" min="0" step="1"></div>
            <div class="field" style="flex:1"><label>Proposed delivery date</label><input name="deliveryDate" type="date"></div></div>
          <div class="field"><label>Summary <span class="tiny muted">(max ${CFG.LIMITS.SUMMARY} characters — shown on the listing card)</span></label><textarea name="summary" rows="3" maxlength="${CFG.LIMITS.SUMMARY}" required oninput="CODEVAPP.ccPlain(this,${CFG.LIMITS.SUMMARY},'ccSummary')"></textarea><div class="cc" id="ccSummary">0/${CFG.LIMITS.SUMMARY}</div></div>
          <div class="field"><label>Full property description <span class="tiny muted">(optional — up to ${CFG.LIMITS.DESCRIPTION.toLocaleString()} characters, shown on the property page)</span></label><textarea name="description" rows="6" maxlength="${CFG.LIMITS.DESCRIPTION}" oninput="CODEVAPP.cc(this,${CFG.LIMITS.DESCRIPTION},'ccDesc')"></textarea><div class="cc" id="ccDesc">0/${CFG.LIMITS.DESCRIPTION.toLocaleString()}</div></div>
          <div class="field"><label>Photos <span class="tiny muted">— up to ${MAX_PHOTOS}, from your phone or computer</span></label>
            <label class="photo-drop"><input type="file" accept="image/*,.heic,.heif" multiple onchange="CODEVAPP.addPhotos(this)"><span class="pd-inner">📷 Tap to add photos or take a picture</span></label>
            <div id="photoPreviews" class="photo-grid"></div></div>
          <div class="field"><label>Video walkthrough <span class="tiny muted">— optional: paste a YouTube / Vimeo link, or upload a short clip</span></label>
            <input type="url" id="videoUrl" placeholder="https://youtube.com/watch?v=…   or   https://vimeo.com/…" oninput="CODEVAPP.setVideoUrl(this.value)">
            <label class="photo-drop" style="margin-top:8px"><input type="file" accept="video/*" onchange="CODEVAPP.addVideo(this)"><span class="pd-inner">🎥 Or upload a video clip (max 20MB)</span></label>
            <div id="videoPreview"></div></div>
          <div class="field"><label>Assurance documents <span class="tiny muted">— attach the key documents for CoDev legal review (you can also add or replace them later)</span></label>
            <div id="listingDocsBox" class="grid" style="gap:8px">${listingDocsHtml()}</div></div>
          <div class="row" style="gap:12px"><div class="field" style="flex:1"><label>Participation from (₦)</label><input name="priceFrom" type="text" inputmode="numeric" data-money placeholder="e.g. 25,000,000" required></div>
            <div class="field" style="flex:1"><label>Construction stage</label><select name="stage">${CFG.STAGES.map(x => `<option>${x}</option>`).join('')}</select></div></div>
          <button class="btn primary" style="width:100%">Submit for verification</button>
          <p class="tiny muted center" style="margin-top:8px">A default milestone schedule is attached — admin can refine timelines &amp; payments.</p>
        </form>
        <div><h3 style="font-size:18px">Your submissions</h3><div id="mySubs">${listCards(mine)}</div></div></div>`); },
    investor(u, opps) { _opps = opps; return portalHead('Investor portal', u) + sec('', '', `<div class="spread" style="margin-bottom:14px"><h3 style="margin:0;font-size:19px">Verified opportunities</h3><span class="small muted">${opps.length} available</span></div>${oppFilterBar(opps)}<div id="oppGrid">${oppGridHtml(opps)}</div>`); },
    developer(u, mine) { pendingBrochure = null; return portalHead('Developer portal', u) + sec('', '', devProfileCard(u) + `<div class="spread" style="margin-bottom:14px"><h3 style="margin:0;font-size:19px">Your listings</h3><a class="btn primary sm" href="#/list">+ List a property</a></div><div id="mySubs">${listCards(mine)}</div>`); },
    account(u, mine) { return portalHead('Your account', u) + sec('', '', `<div class="grid g2" style="align-items:start">
      <div class="card pad"><h3 style="margin:0 0 10px;font-size:17px">Profile</h3><p class="small"><b>${esc(u.name)}</b><br><span class="muted">${esc(u.email)}</span><br><span class="badge role" style="margin-top:6px">${u.role}</span></p><button class="btn danger sm" style="margin-top:10px" onclick="CODEVAPP.logout()">Log out</button></div>
      <div><div class="spread"><h3 style="font-size:17px">Your listings</h3><a class="btn sm" href="#/list">+ List</a></div><div id="mySubs">${listCards(mine)}</div></div></div>`); },
    docs(u, p, st) {
      if (!p) return sec('Not found', '', empty('Listing not found.'));
      const docs = (st && st.docs) || [], queries = (st && st.queries) || [], report = (st && st.report) || null;
      const isOwner = u && p.submittedBy && u.email && String(p.submittedBy).toLowerCase() === String(u.email).toLowerCase();
      const back = u && u.role === 'developer' ? '#/developer' : '#/account';
      if (!isOwner) return sec('', '', `<a class="small muted" href="${back}">← Back</a>${empty('You can only manage documents for your own listings.')}`);
      const rows = mergeReqDocs(docs, 'key');
      return sec('', '', `<a class="small muted" href="${back}">← Back to my listings</a>
        <h1 style="font-size:26px;margin:8px 0 2px">${esc(p.title)} — assurance documents</h1>
        <div class="muted" style="margin-bottom:2px">${p.ref ? 'Ref ' + esc(p.ref) + ' · ' : ''}Submit each required document for CoDev legal review &amp; due diligence.</div>
        <div class="tiny muted" style="margin-bottom:14px">Buyers see only the verification <b>status</b> of each document — never your files. Files are visible only to you and CoDev's legal/verification team.</div>
        <div id="docList" class="grid" style="gap:10px">${rows.map(r => docRowDev(p.id, r)).join('')}</div>
        ${reportCardHtml(report)}
        <h3 style="font-size:17px;margin:22px 0 8px">Legal review — queries</h3>
        <div class="card pad">${queryThreadHtml(queries)}
          <div class="row" style="gap:8px;margin-top:10px;align-items:flex-start"><textarea id="devQuery" rows="2" placeholder="Reply to CoDev's counsel…" style="flex:1"></textarea><button class="btn primary sm" onclick="CODEVAPP.postQuery('${p.id}','developer')">Send</button></div></div>`);
    },
    deals(u, p, txs) {
      if (!p) return sec('Not found', '', empty('Listing not found.'));
      const isOwner = u && p.submittedBy && u.email && String(p.submittedBy).toLowerCase() === String(u.email).toLowerCase();
      const back = u && u.role === 'developer' ? '#/developer' : '#/account';
      if (!isOwner) return sec('', '', `<a class="small muted" href="${back}">← Back</a>${empty('You can only manage deals for your own listings.')}`);
      return sec('', '', `<a class="small muted" href="${back}">← Back to my listings</a>
        <h1 style="font-size:26px;margin:8px 0 2px">${esc(p.title)} — deals &amp; payment calls</h1>
        <div class="muted" style="margin-bottom:2px">${p.ref ? 'Ref ' + esc(p.ref) + ' · ' : ''}Track payment calls for each engaged buyer and the specific unit they are taking.</div>
        <div class="tiny muted" style="margin-bottom:14px">Deals are created by CoDev once a buyer is verified for this listing. Record and update payment calls (label, amount, due date, status) per buyer + unit here — this never appears on the public listing.</div>
        <div class="grid" style="gap:10px">${txs.length ? txs.map(t => devTxCard(t, p)).join('') : '<div class="card pad small muted">No deals yet. When CoDev verifies a buyer for this listing and creates a deal, it will appear here.</div>'}</div>`);
    },
    pricing(u, p) {
      if (!p) return sec('Not found', '', empty('Listing not found.'));
      const isOwner = u && p.submittedBy && u.email && String(p.submittedBy).toLowerCase() === String(u.email).toLowerCase();
      const back = u && u.role === 'developer' ? '#/developer' : '#/account';
      if (!isOwner) return sec('', '', `<a class="small muted" href="${back}">← Back</a>${empty('You can only update pricing on your own listings.')}`);
      pricingPid = p.id; pricingBase = JSON.parse(JSON.stringify(p.items || []));
      const rows = pricingBase.length ? pricingBase.map((it, i) => `<tr>
          <td>${esc(window.CODEV.itemLabel(it))}</td>
          <td style="width:200px"><div class="row" style="gap:6px;align-items:center;margin:0"><span class="tiny muted">₦</span><input id="pprice_${i}" type="text" inputmode="numeric" data-money value="${(it.price === 0 || it.price) ? grp(it.price) : ''}" placeholder="Price" style="margin:0"></div></td>
        </tr>`).join('') : `<tr><td colspan="2" class="tiny muted">This listing has no property items yet — add them from the admin editor or re-list.</td></tr>`;
      return sec('', '', `<a class="small muted" href="${back}">← Back to my listings</a>
        <h1 style="font-size:26px;margin:8px 0 2px">${esc(p.title)} — update pricing</h1>
        <div class="muted" style="margin-bottom:2px">${p.ref ? 'Ref ' + esc(p.ref) + ' · ' : ''}Update the price of each property / unit type and the headline &ldquo;from&rdquo; price buyers see.</div>
        <div class="tiny muted" style="margin-bottom:14px">You can edit pricing on your own listing at any time; other details (type, size, documents) are managed with CoDev. Changes appear on the public listing immediately.</div>
        <div class="card pad">
          <div style="overflow-x:auto"><table style="font-size:14px;width:100%"><thead><tr><th style="text-align:left">Property / unit type</th><th style="text-align:left">Price (₦)</th></tr></thead><tbody>${rows}</tbody></table></div>
          <div class="field" style="max-width:280px;margin:16px 0 0"><label class="tiny muted">Headline &ldquo;from&rdquo; price shown on the listing (₦)</label><input id="ppricefrom" type="text" inputmode="numeric" data-money value="${(p.priceFrom === 0 || p.priceFrom) ? grp(p.priceFrom) : ''}" placeholder="e.g. 25,000,000"></div>
          <div class="row" style="gap:10px;margin-top:16px"><button class="btn primary" onclick="CODEVAPP.savePricing()">Save pricing</button><a class="btn" href="${back}">Cancel</a></div>
        </div>`);
    },
    editListing(u, p) {
      if (!p) return sec('Not found', '', empty('Listing not found.'));
      const isOwner = u && p.submittedBy && u.email && String(p.submittedBy).toLowerCase() === String(u.email).toLowerCase();
      const back = u && u.role === 'developer' ? '#/developer' : '#/account';
      if (!isOwner) return sec('', '', `<a class="small muted" href="${back}">← Back</a>${empty('You can only edit your own listings.')}`);
      editListingPid = p.id; editMsDirty = false;
      listingPhotos = JSON.parse(JSON.stringify(p.images || []));
      listingVideo = p.video || '';
      listingItems = (p.items && p.items.length) ? JSON.parse(JSON.stringify(p.items)) : [{ type: '', bedrooms: '', landSqm: '', landSqft: '', coords: '', units: '', price: '' }];
      editMs = JSON.parse(JSON.stringify(p.milestones || []));
      return sec('', '', `<a class="small muted" href="${back}">← Back to my listings</a>
        <h1 style="font-size:26px;margin:8px 0 2px">Edit: ${esc(p.title)}</h1>
        <div class="muted" style="margin-bottom:2px">${p.ref ? 'Ref ' + esc(p.ref) + ' · ' : ''}Update your listing — details, properties &amp; prices, photos and the construction schedule. Changes appear on the public listing immediately.</div>
        <div class="tiny muted" style="margin-bottom:14px">Status, legal review and verification stay with CoDev. <a href="#/docs/${p.id}">Manage documents →</a> &nbsp;·&nbsp; <a href="#/deals/${p.id}">Deals &amp; payment calls →</a></div>
        <form class="card pad" onsubmit="return CODEVAPP.saveEditListing(event)">
          <div class="field"><label>Property / development title <span class="tiny muted">(max ${CFG.LIMITS.TITLE} characters)</span></label><input name="title" value="${esc(p.title || '')}" maxlength="${CFG.LIMITS.TITLE}" required oninput="CODEVAPP.cc(this,${CFG.LIMITS.TITLE},'ccTitleE')"><div class="cc${(p.title || '').length > CFG.LIMITS.TITLE ? ' over' : ''}" id="ccTitleE">${(p.title || '').length}/${CFG.LIMITS.TITLE}</div></div>
          <div class="field"><label>Location <span class="tiny muted">(area — used for buyer filters)</span></label><input name="location" list="locOptionsEdit" value="${esc(p.location || '')}" autocomplete="off">
            <datalist id="locOptionsEdit">${(CFG.LOCATIONS || []).map(l => `<option value="${esc(l)}"></option>`).join('')}</datalist></div>
          <div class="field"><label>Address <span class="tiny muted">(full project address)</span></label><input name="address" value="${esc(p.address || '')}" placeholder="Street, area, city, state"></div>
          <div class="field"><label>Properties in this development <span class="tiny muted">— add each property / unit type with its own price; residential shows bedrooms, land shows size</span></label>
            <div id="itemRowsDev" class="grid" style="gap:8px">${itemsDevHtml()}</div>
            <button type="button" class="btn sm" style="margin-top:8px" onclick="CODEVAPP.addItemDev()">+ Add property</button></div>
          <div class="row" style="gap:12px">
            <div class="field" style="flex:1"><label>Total number of units</label><input name="units" type="number" min="0" step="1" value="${(p.units === 0 || p.units) ? p.units : ''}"></div>
            <div class="field" style="flex:1"><label>Proposed delivery date</label><input name="deliveryDate" type="date" value="${esc(p.deliveryDate || '')}"></div></div>
          <div class="field"><label>Summary <span class="tiny muted">(max ${CFG.LIMITS.SUMMARY} characters — shown on the listing card)</span></label><textarea name="summary" rows="3" maxlength="${CFG.LIMITS.SUMMARY}" oninput="CODEVAPP.ccPlain(this,${CFG.LIMITS.SUMMARY},'ccSummaryE')">${esc(p.summary || '')}</textarea><div class="cc${(p.summary || '').length > CFG.LIMITS.SUMMARY ? ' over' : ''}" id="ccSummaryE">${(p.summary || '').length}/${CFG.LIMITS.SUMMARY}</div></div>
          <div class="field"><label>Full property description <span class="tiny muted">(optional — up to ${CFG.LIMITS.DESCRIPTION.toLocaleString()} characters, shown on the property page)</span></label><textarea name="description" rows="6" maxlength="${CFG.LIMITS.DESCRIPTION}" oninput="CODEVAPP.cc(this,${CFG.LIMITS.DESCRIPTION},'ccDescE')">${esc(p.description || '')}</textarea><div class="cc${(p.description || '').length > CFG.LIMITS.DESCRIPTION ? ' over' : ''}" id="ccDescE">${(p.description || '').length}/${CFG.LIMITS.DESCRIPTION.toLocaleString()}</div></div>
          <div class="field"><label>Photos <span class="tiny muted">— up to ${MAX_PHOTOS}</span></label>
            <label class="photo-drop"><input type="file" accept="image/*,.heic,.heif" multiple onchange="CODEVAPP.addPhotos(this)"><span class="pd-inner">📷 Add photos or take a picture</span></label>
            <div id="photoPreviews" class="photo-grid">${listingPhotos.map((d, i) => `<div class="ph-thumb"><img src="${d}" alt="photo ${i + 1}"><button type="button" aria-label="Remove photo" onclick="CODEVAPP.removePhoto(${i})">✕</button></div>`).join('')}</div></div>
          <div class="field"><label>Video walkthrough <span class="tiny muted">— optional: paste a YouTube / Vimeo link, or upload a short clip</span></label>
            <input type="url" id="videoUrl" placeholder="https://youtube.com/…   or   https://vimeo.com/…" value="${listingVideo && !isDataUrl(listingVideo) ? esc(listingVideo) : ''}" oninput="CODEVAPP.setVideoUrl(this.value)">
            <label class="photo-drop" style="margin-top:8px"><input type="file" accept="video/*" onchange="CODEVAPP.addVideo(this)"><span class="pd-inner">🎥 ${listingVideo ? 'Replace video' : 'Upload a video clip (max 20MB)'}</span></label>
            <div id="videoPreview">${videoPreviewHtml()}</div></div>
          <div class="row" style="gap:12px"><div class="field" style="flex:1"><label>Participation from (₦)</label><input name="priceFrom" type="text" inputmode="numeric" data-money value="${(p.priceFrom === 0 || p.priceFrom) ? grp(p.priceFrom) : ''}"></div>
            <div class="field" style="flex:1"><label>Construction stage</label><select name="stage">${CFG.STAGES.map(x => `<option ${x === p.stage ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
          <div class="spread" style="margin:6px 0 4px"><label style="margin:0">Construction schedule &amp; milestones</label><button type="button" class="btn sm" onclick="CODEVAPP.addEditMs()">+ Phase</button></div>
          <div id="editMsRows" class="ms-list">${editMsHtml()}</div>
          <p class="tiny muted" style="margin:6px 0 0">You set the schedule (name, % of funds released at each phase, target date). <b>Certification is done by CoDev</b> — editing the schedule marks it for re-certification. Buyer payment calls are managed under <a href="#/deals/${p.id}">Deals</a>.</p>
          <div class="row" style="gap:10px;margin-top:14px"><button class="btn primary">Save changes</button><a class="btn" href="${back}">Cancel</a></div>
        </form>`);
    },
    dealRoom(u, p, st) {
      if (!p) return sec('Not found', '', empty('Development not found.'));
      const head = `<a class="small muted" href="#/opp/${p.id}">← Back to ${esc(p.title)}</a>
        <h1 style="font-size:26px;margin:8px 0 2px">🔐 Deal Room — ${esc(p.title)}</h1>
        <div class="muted" style="margin-bottom:14px">${p.ref ? 'Ref ' + esc(p.ref) + ' · ' : ''}Confidential due-diligence documents for CoDev-verified investors.</div>`;
      if (!st.verified) return sec('', '', head + `<div class="card pad"><h3 style="margin:0 0 6px;font-size:17px">CoDev verification required</h3><p class="small muted">The Deal Room opens to investors CoDev has verified for this development. Complete the short qualification and we'll review and verify you.</p><a class="btn primary" style="margin-top:6px" href="#/opp/${p.id}">Start / check qualification →</a></div>`);
      const acc = st.access;
      if (acc && acc.status === 'revoked') return sec('', '', head + `<div class="card pad"><h3 style="margin:0 0 6px;font-size:17px">Access revoked</h3><p class="small muted">Your Deal Room access for this development has been revoked. Please contact CoDev at info@codevproperty.com.</p></div>`);
      if (acc && acc.status === 'expired') return sec('', '', head + `<div class="card pad"><h3 style="margin:0 0 6px;font-size:17px">Access expired</h3><p class="small muted">Your Deal Room access has expired. Please contact CoDev to renew it.</p></div>`);
      if (!acc || !acc.acknowledgedAt) {
        return sec('', '', head + `<div class="card pad">
          <h3 style="margin:0 0 8px;font-size:17px">Confidentiality acknowledgement</h3>
          <p class="small muted">The documents in this Deal Room (title, legal, survey, approvals, SPV/JV and related due-diligence) are confidential and shared solely to evaluate this opportunity. By entering you agree to keep them confidential, use them only for your own investment evaluation, not copy, share or distribute them, and that your access is logged and may be revoked at any time.</p>
          <label class="row" style="gap:9px;align-items:flex-start;margin:12px 0;cursor:pointer"><input type="checkbox" id="ndaAck" style="margin-top:3px"><span class="small">I have read and agree to the confidentiality terms above.</span></label>
          <button class="btn primary" onclick="CODEVAPP.enterDealRoom('${p.id}')">Acknowledge &amp; enter Deal Room</button>
        </div>`);
      }
      const docs = st.docs || [];
      const rows = docs.length ? docs.map(d => `<div class="card pad spread"><div><b>${esc(d.label)}</b><div class="tiny muted">${d.fileName ? esc(d.fileName) : ''}${d.reviewedAt ? ' · verified ' + esc(fmtDate(d.reviewedAt)) : ''}</div></div><div class="row" style="gap:8px">${d.fileData ? `<a class="btn ghost sm" href="${d.fileData}" target="_blank" rel="noopener" onclick="CODEVAPP.logDeal('${p.id}','${esc(d.key)}','viewed')">View</a><a class="btn ghost sm" href="${d.fileData}" download="${esc(d.fileName || d.key)}" onclick="CODEVAPP.logDeal('${p.id}','${esc(d.key)}','downloaded')">Download</a>` : '<span class="tiny muted">No file</span>'}</div></div>`).join('') : empty('No cleared documents are available yet. Documents appear here as CoDev legal review clears them.');
      const txs = st.txs || [];
      const txHtml = txs.length ? txs.map(t => buyerTxCard(p.id, t)).join('') : '';
      return sec('', '', head + `<div class="card pad" style="background:#fff8e6;border-color:#f0e2b8;margin-bottom:12px"><b>🔒 Confidential.</b> <span class="small muted">Access granted ${acc.acknowledgedAt ? esc(fmtDate(acc.acknowledgedAt)) : ''}. Your views and downloads are logged. Please do not share these documents.</span></div>
        ${reportCardHtml(st.report)}
        <h3 style="font-size:17px;margin:18px 0 8px">Due-diligence documents</h3>
        <div class="grid" style="gap:10px">${rows}</div>
        ${txHtml ? `<h3 style="font-size:17px;margin:22px 0 8px">Your transaction</h3><div class="grid" style="gap:10px">${txHtml}</div>` : ''}`);
    },
  };
  function listCards(mine) { if (!mine || !mine.length) return `<div class="card pad small muted">No submissions yet. <a href="#/list">List a property →</a></div>`;
    return `<div class="grid" style="gap:10px">${mine.map(p => `<div class="card pad"><div class="spread"><div class="row" style="gap:11px;align-items:center">${p.images && p.images[0] ? `<img src="${p.images[0]}" alt="" style="width:48px;height:48px;border-radius:9px;object-fit:cover;flex:none">` : ''}<div><b>${esc(p.title)}</b>${p.ref ? ` <span class="tiny" style="font-family:monospace;color:var(--ink2)">${esc(p.ref)}</span>` : ''}<div class="tiny muted">${esc(p.location)} · ${fmtN(p.priceFrom)} · funded ${funded(p)}%</div>${(function(){ const mc=(p.items||[]).map(it=>it&&it.coords).find(c=>window.CODEV.mapUrl(c)); const mu=mc?window.CODEV.mapUrl(mc):''; return mu?`<a class="tiny" href="${mu}" target="_blank" rel="noopener" style="color:var(--bronze);font-weight:600">📍 ${esc(window.CODEV.coordsLabel(mc))} — map</a>`:''; })()}</div></div><div style="text-align:right"><span class="badge ${p.status}">${p.status}</span>${p.sold ? ' <span class="badge sold">SOLD</span>' : ''}</div></div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><a class="btn primary sm" href="#/edit/${p.id}">✏️ Edit listing</a><a class="btn sm" href="#/docs/${p.id}">📤 Documents</a><a class="btn sm" href="#/deals/${p.id}">💳 Deals &amp; payments</a></div></div>`).join('')}</div>`; }
  function docRowDev(pid, r) { const d = r.doc || {}; const st = d.status || 'awaiting';
    return `<div class="card pad">
      <div class="spread"><b>${esc(r.label)}</b>${docStatusBadge(st)}</div>
      ${d.fileName ? `<div class="tiny muted" style="margin-top:5px">📎 ${esc(d.fileName)}${d.fileData ? ` · <a href="${d.fileData}" download="${esc(d.fileName)}">download</a>` : ''}${d.submittedAt ? ' · submitted ' + esc(fmtDate(d.submittedAt)) : ''}</div>` : ''}
      ${d.note ? `<div class="tiny" style="color:#b4232a;margin-top:5px">Reviewer note: ${esc(d.note)}</div>` : ''}
      <label class="photo-drop" style="margin-top:9px"><input type="file" accept="application/pdf,image/*,.pdf,.png,.jpg,.jpeg,.heic,.heif" onchange="CODEVAPP.submitDoc('${pid}','${esc(r.key)}',this)"><span class="pd-inner">📤 ${d.fileName ? 'Replace document' : 'Upload document'} — PDF or image, max 6MB</span></label>
    </div>`; }
  // ---- Developer: deals + payment calls (own listings only) ----
  function devTxCard(t, p) { const unitOpts = (p && p.ref) ? unitIds(p.ref, p.units) : [];
    const pays = t.payments || []; const tot = pays.reduce((n, x) => n + (Number(x.amount) || 0), 0); const paid = pays.filter(x => x.status === 'paid').reduce((n, x) => n + (Number(x.amount) || 0), 0);
    return `<div class="card pad">
      <div class="spread"><div><b>${esc(t.userName || t.userEmail || 'Buyer')}</b> · ${esc(t.txType)}${t.amount ? ' · ' + fmtN(t.amount) : ''}${t.unitRef ? ` · <span class="badge role" style="font-family:monospace">${esc(t.unitRef)}</span>` : ''}</div><span class="badge ${t.status === 'completed' ? 'verified' : 'pending'}">${esc(t.status)}</span></div>
      ${(p && p.ref) ? `<div class="row" style="gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap"><span class="tiny muted">Unit / asset:</span><select id="dvunit_${t.id}" onchange="CODEVAPP.devTxUnit('${p.id}','${t.id}')" style="min-width:170px"><option value="">— Whole development —</option>${unitOpts.map(u => `<option value="${esc(u)}" ${u === t.unitRef ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></div>` : ''}
      <div class="card pad" style="background:var(--soft);margin-top:10px">
        <div class="tiny muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px">Payment calls</div>
        ${pays.length ? `<div style="overflow-x:auto"><table style="font-size:13px;width:100%"><tbody>${pays.map((pay, idx) => `<tr><td>${esc(pay.label || '')}</td><td class="tiny muted" style="white-space:nowrap">${esc(pay.dueDate || '')}</td><td style="text-align:right;white-space:nowrap">${(pay.amount != null && pay.amount !== '') ? fmtN(pay.amount) : '—'}</td><td style="width:110px"><select onchange="CODEVAPP.devTxPaySet('${p.id}','${t.id}',${idx},'status',this.value)">${['due', 'paid', 'overdue', 'waived'].map(s => `<option ${s === (pay.status || 'due') ? 'selected' : ''}>${s}</option>`).join('')}</select></td><td><button class="btn ghost sm" onclick="CODEVAPP.devTxDelPay('${p.id}','${t.id}',${idx})">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="tiny muted">No payment calls yet.</div>'}
        <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><input id="dvpl_${t.id}" placeholder="Label (e.g. Deposit, Milestone 1)" style="flex:2;min-width:150px"><input id="dvpa_${t.id}" type="text" inputmode="numeric" data-money placeholder="Amount (₦)" style="flex:1;min-width:110px"><input id="dvpd_${t.id}" type="date" style="flex:1;min-width:130px"><button class="btn primary sm" onclick="CODEVAPP.devTxAddPay('${p.id}','${t.id}')">+ Add call</button></div>
        ${tot > 0 ? `<div class="tiny muted" style="margin-top:6px;text-align:right">Paid ${fmtN(paid)} of ${fmtN(tot)}</div>` : ''}
      </div></div>`; }
  async function devTxUnit(pid, id) { const ref = (document.getElementById('dvunit_' + id) || {}).value || ''; try { await db.transactions.update(id, { unitRef: ref }); toast(ref ? ('Linked to ' + ref) : 'Set to whole development'); route(); } catch (e) { toast((e && e.message) || 'Failed'); } }
  async function devTxAddPay(pid, id) { const label = (document.getElementById('dvpl_' + id).value || '').trim(); const amount = document.getElementById('dvpa_' + id).value; const due = document.getElementById('dvpd_' + id).value; if (!label) { toast('Enter a label'); return; }
    const t = (await db.transactions.listForProperty(pid)).find(x => x.id === id) || { payments: [] };
    const payments = (t.payments || []).concat([{ label, amount: (parseN(amount) === '' ? null : parseN(amount)), dueDate: due || '', status: 'due' }]);
    try { await db.transactions.update(id, { payments }); toast('Payment call added'); route(); } catch (e) { toast((e && e.message) || 'Failed'); } }
  async function devTxPaySet(pid, id, idx, k, v) { const t = (await db.transactions.listForProperty(pid)).find(x => x.id === id); if (!t) return; const payments = (t.payments || []).slice(); if (!payments[idx]) return;
    payments[idx] = Object.assign({}, payments[idx], { [k]: (k === 'amount' ? ((v === '' || v == null) ? null : Number(v)) : v) });
    try { await db.transactions.update(id, { payments }); route(); } catch (e) { toast((e && e.message) || 'Failed'); } }
  async function devTxDelPay(pid, id, idx) { const t = (await db.transactions.listForProperty(pid)).find(x => x.id === id); if (!t) return; const payments = (t.payments || []).slice(); payments.splice(idx, 1);
    try { await db.transactions.update(id, { payments }); toast('Payment call removed'); route(); } catch (e) { toast((e && e.message) || 'Failed'); } }
  let pricingBase = [], pricingPid = null;
  async function savePricing() {
    if (!pricingPid) return;
    const items = (pricingBase || []).map((it, i) => { const el = document.getElementById('pprice_' + i); const v = el ? el.value : ''; return Object.assign({}, it, { price: parseN(v) }); });
    const pfEl = document.getElementById('ppricefrom'); const priceFrom = pfEl ? parseN(pfEl.value) : '';
    try { await db.properties.updatePricing(pricingPid, { items, priceFrom }); toast('Pricing updated'); location.hash = (me() && me().role === 'developer') ? '#/developer' : '#/account'; route(); }
    catch (e) { toast((e && e.message) || 'Could not update pricing'); }
  }
  // ---- Developer: full "Edit listing" (own listings only) ----
  let editMs = [], editListingPid = null, editMsDirty = false;
  function editMsRowHtml(m, i) { const lbl = (CFG.MILESTONE_STATUS_LABELS && CFG.MILESTONE_STATUS_LABELS[m.status]) || m.status || 'pending';
    return `<div class="ms-item">
      <div class="ms-f ms-name"><label>Phase</label><input value="${esc(m.name || '')}" placeholder="e.g. Foundation" onchange="CODEVAPP.editMsSet(${i},'name',this.value)"></div>
      <div class="ms-f ms-pct"><label>% released</label><input type="number" inputmode="numeric" min="0" max="100" value="${(m.pct === 0 || m.pct) ? m.pct : 0}" onchange="CODEVAPP.editMsSet(${i},'pct',Number(this.value))"></div>
      <div class="ms-f ms-date"><label>Target date</label><input type="date" value="${esc(m.targetDate || '')}" onchange="CODEVAPP.editMsSet(${i},'targetDate',this.value)"></div>
      <div class="ms-f ms-cert"><label>Certification</label><span class="ms-badge">${esc(lbl)}</span></div>
      <button type="button" class="btn ghost sm ms-del" aria-label="Remove phase" onclick="CODEVAPP.delEditMs(${i})">✕ Remove</button>
    </div>`; }
  function editMsHtml() { return (editMs || []).map((m, i) => editMsRowHtml(m, i)).join('') || `<div class="tiny muted" style="padding:6px 2px">No milestones — add a phase.</div>`; }
  function renderEditMs() { const b = document.getElementById('editMsRows'); if (b) b.innerHTML = editMsHtml(); }
  function addEditMs() { editMsDirty = true; editMs.push({ name: '', pct: 0, status: 'pending', targetDate: '', releasedDate: '' }); renderEditMs(); }
  function editMsSet(i, k, v) { editMsDirty = true; if (editMs[i]) editMs[i][k] = v; }
  function delEditMs(i) { editMsDirty = true; editMs.splice(i, 1); renderEditMs(); }
  async function saveEditListing(e) { e.preventDefault(); if (!editListingPid) return false; const f = e.target;
    const btn = f.querySelector('button[type=submit],button:not([type])'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const d = { title: f.title.value.trim(), location: f.location.value.trim(), address: f.address.value.trim(),
      items: (listingItems || []).filter(it => it.type), units: f.units.value, deliveryDate: f.deliveryDate.value,
      summary: f.summary.value.trim(), description: (f.description ? f.description.value.trim() : ''), priceFrom: (parseN(f.priceFrom.value) || 0), stage: f.stage.value, images: listingPhotos.slice(), video: listingVideo || '' };
    if (editMsDirty) d.milestones = (editMs || []).map(m => ({ name: m.name || '', pct: Number(m.pct) || 0, targetDate: m.targetDate || '' }));
    try { await db.properties.updateDetails(editListingPid, d); toast('Listing updated'); location.hash = (me() && me().role === 'developer') ? '#/developer' : '#/account'; route(); }
    catch (err) { toast((err && err.message) || 'Could not update listing'); if (btn) { btn.disabled = false; btn.textContent = 'Save changes'; } }
    return false; }
  async function enterDealRoom(pid) { const ck = document.getElementById('ndaAck'); if (!ck || !ck.checked) { toast('Please acknowledge the confidentiality terms'); return; }
    try { await db.dealroom.acknowledge(pid, 'v1'); toast('Welcome to the Deal Room'); route(); } catch (e) { toast((e && e.message) || 'Could not open the Deal Room'); } }
  function logDeal(pid, key, event) { try { db.dealroom.log(pid, event, key); } catch (e) {} }
  function onTypeChange(sel) { const f = document.getElementById('bedroomsFieldDev'); if (f) f.style.display = window.CODEV.isResidential(sel.value) ? '' : 'none'; }
  // ---- Developer "property items" editor (add multiple properties, each with its own price) ----
  let listingItems = [];
  function itemRowDevHtml(it, i) { const res = CFG.RESIDENTIAL_TYPES.indexOf(it.type) >= 0, land = CFG.LAND_TYPES.indexOf(it.type) >= 0;
    const typeSel = `<div class="field" style="flex:2;min-width:150px;margin:0"><label class="tiny muted">Property type</label><select onchange="CODEVAPP.itemSetDev(${i},'type',this.value)"><option value="">—</option>${CFG.PROPERTY_TYPES.map(x => `<option ${x === it.type ? 'selected' : ''}>${x}</option>`).join('')}</select></div>`;
    const bedSel = res ? `<div class="field" style="flex:1;min-width:120px;margin:0"><label class="tiny muted">Bedrooms</label><select onchange="CODEVAPP.itemSetDev(${i},'bedrooms',this.value)"><option value="">—</option>${CFG.BEDROOMS.map(x => `<option ${x === it.bedrooms ? 'selected' : ''}>${x}</option>`).join('')}</select></div>` : '';
    const landF = land ? `<div class="field" style="flex:1;min-width:100px;margin:0"><label class="tiny muted">Size (sqm)</label><input type="number" min="0" value="${esc(it.landSqm || '')}" oninput="CODEVAPP.itemSizeDev(${i},'landSqm',this.value)"></div><div class="field" style="flex:1;min-width:100px;margin:0"><label class="tiny muted">Size (sqft)</label><input type="number" min="0" value="${esc(it.landSqft || '')}" oninput="CODEVAPP.itemSizeDev(${i},'landSqft',this.value)"></div><div class="field" style="flex:2;min-width:190px;margin:0"><label class="tiny muted">Coordinates (lat, lng)</label><input type="text" inputmode="decimal" placeholder="e.g. 6.4281, 3.4219" value="${esc(it.coords || '')}" onchange="CODEVAPP.itemCoordsDev(${i},this)"><div class="tiny muted" id="coordHintDev_${i}" style="margin-top:3px">Decimal degrees (WGS-84). Google-Maps links accepted.</div></div>` : '';
    const unitsF = `<div class="field" style="flex:1;min-width:90px;margin:0"><label class="tiny muted">Units</label><input type="number" min="0" step="1" value="${(it.units === 0 || it.units) ? it.units : ''}" onchange="CODEVAPP.itemSetDev(${i},'units',this.value)"></div>`;
    const priceF = `<div class="field" style="flex:1;min-width:120px;margin:0"><label class="tiny muted">Price (₦)</label><input type="text" inputmode="numeric" data-money value="${(it.price === 0 || it.price) ? grp(it.price) : ''}" onchange="CODEVAPP.itemSetDev(${i},'price',this.value)"></div>`;
    return `<div class="card pad" style="background:var(--soft)"><div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end">${typeSel}${bedSel}${landF}${unitsF}${priceF}${listingItems.length > 1 ? `<button type="button" class="btn ghost sm" onclick="CODEVAPP.delItemDev(${i})">✕</button>` : ''}</div></div>`; }
  function itemsDevHtml() { return (listingItems || []).map((it, i) => itemRowDevHtml(it, i)).join(''); }
  function renderItemsDev() { const box = document.getElementById('itemRowsDev'); if (box) box.innerHTML = itemsDevHtml(); }
  function addItemDev() { listingItems.push({ type: '', bedrooms: '', landSqm: '', landSqft: '', coords: '', units: '', price: '' }); renderItemsDev(); }
  function delItemDev(i) { listingItems.splice(i, 1); renderItemsDev(); }
  function itemSetDev(i, k, v) { listingItems[i][k] = (k === 'price') ? parseN(v) : v; if (k === 'type') { listingItems[i].bedrooms = ''; listingItems[i].landSqm = ''; listingItems[i].landSqft = ''; listingItems[i].coords = ''; renderItemsDev(); } }
  function itemCoordsDev(i, el) { const raw = el.value.trim(); const hint = document.getElementById('coordHintDev_' + i); const c = window.CODEV.parseCoords(raw); if (!raw) { listingItems[i].coords = ''; el.style.borderColor = ''; if (hint) { hint.textContent = 'Decimal degrees (WGS-84). Google-Maps links accepted.'; hint.style.color = ''; } return; } if (c) { const norm = c.lat + ', ' + c.lng; listingItems[i].coords = norm; el.value = norm; el.style.borderColor = 'var(--green)'; if (hint) { hint.textContent = '✓ ' + norm; hint.style.color = 'var(--green)'; } } else { listingItems[i].coords = raw; el.style.borderColor = 'var(--red)'; if (hint) { hint.textContent = '✗ Not a valid coordinate — use e.g. 6.4281, 3.4219'; hint.style.color = 'var(--red)'; } } }
  function itemSizeDev(i, k, v) { listingItems[i][k] = v; const A = 10.7639; const other = k === 'landSqm' ? 'landSqft' : 'landSqm'; listingItems[i][other] = v ? String(Math.round(k === 'landSqm' ? Number(v) * A : Number(v) / A)) : ''; const el = document.querySelector(`#itemRowsDev .card:nth-child(${i + 1}) input[oninput*="'${other}'"]`); if (el) el.value = listingItems[i][other]; }
  // ---- Assurance documents staged during listing creation (uploaded after the listing is created) ----
  let listingDocs = {};
  function listingDocsHtml() { return (CFG.REQUIRED_DOCS || []).map(t => { const d = listingDocs[t.key];
    return `<div class="card pad" style="background:var(--soft)"><div class="spread"><span class="small">${esc(t.label)}</span>${d ? `<span class="badge pending">Attached</span>` : `<span class="tiny muted">Optional now</span>`}</div>
      ${d ? `<div class="tiny muted" style="margin-top:4px">📎 ${esc(d.fileName)}</div>` : ''}
      <label class="photo-drop" style="margin-top:8px;min-height:56px"><input type="file" accept="application/pdf,image/*,.pdf,.png,.jpg,.jpeg,.heic,.heif" onchange="CODEVAPP.stageDoc('${t.key}',this)"><span class="pd-inner" style="font-size:13px">📤 ${d ? 'Replace' : 'Attach'} document (PDF or image, max 6MB)</span></label></div>`; }).join(''); }
  function renderListingDocs() { const box = document.getElementById('listingDocsBox'); if (box) box.innerHTML = listingDocsHtml(); }
  async function stageDoc(key, input) { const f = input.files && input.files[0]; input.value = ''; if (!f) return; if (f.size > 6 * 1024 * 1024) { toast('File too large — max 6MB'); return; }
    try { const dataUrl = await fileToDataURL(f); listingDocs[key] = { fileData: dataUrl, fileName: f.name, fileType: f.type }; renderListingDocs(); } catch (e) { toast('Could not read file'); } }
  function buyerTxCard(pid, t) { const issued = (t.documents || []).filter(d => d.fileData);
    return `<div class="card pad"><div class="spread"><div><b>${esc(TX_TYPE_LBL[t.txType] || t.txType)}</b>${t.amount ? ` · <span class="serif" style="color:var(--bronze)">${fmtN(t.amount)}</span>` : ''}</div>${txStatusBadge(t.status)}</div>
      ${issued.length ? `<div class="tiny muted" style="margin-top:8px">Documents from CoDev:</div>${issued.map(d => `<div class="spread" style="padding:4px 0"><span class="small">${esc(d.title || d.docType || 'Document')}</span><a class="btn ghost sm" href="${d.fileData}" download="${esc(d.fileName || 'document')}">Download</a></div>`).join('')}` : ''}
      ${t.completedAt ? `<div class="small" style="margin-top:8px;color:var(--green)"><b>Completed</b> ${esc(fmtDate(t.completedAt))}${t.completionRef ? ' · Ref ' + esc(t.completionRef) : ''}</div>` : `
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <label class="btn ghost sm" style="cursor:pointer">📤 Upload signed document<input type="file" accept="application/pdf,image/*" style="display:none" onchange="CODEVAPP.txUpload('${t.id}','${pid}','signed',this)"></label>
        <label class="btn ghost sm" style="cursor:pointer">💳 Upload funding evidence<input type="file" accept="application/pdf,image/*" style="display:none" onchange="CODEVAPP.txUpload('${t.id}','${pid}','funding',this)"></label>
      </div>${t.fundingEvidence ? '<div class="tiny muted" style="margin-top:6px">✓ Funding evidence uploaded</div>' : ''}`}
    </div>`; }
  async function txUpload(txId, pid, kind, input) { const f = input.files && input.files[0]; input.value = ''; if (!f) return; if (f.size > 6 * 1024 * 1024) { toast('File too large — max 6MB'); return; }
    try { const dataUrl = await fileToDataURL(f);
      if (kind === 'signed') { const my = await db.transactions.listMineForProperty(pid); const t = my.find(x => x.id === txId) || { documents: [] };
        const documents = (t.documents || []).concat([{ docType: 'signed', title: 'Signed by buyer', fileData: dataUrl, fileName: f.name, status: 'buyer_signed', issuedAt: new Date().toISOString() }]);
        await db.transactions.update(txId, { documents, status: 'buyer_signed' }); }
      else { await db.transactions.update(txId, { fundingEvidence: dataUrl, fundingNote: 'Uploaded by buyer' }); }
      toast('Uploaded'); route();
    } catch (e) { toast((e && e.message) || 'Upload failed'); } }
  async function submitDoc(pid, key, input) { const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    if (f.size > 6 * 1024 * 1024) { toast('File too large — max 6MB'); return; }
    const label = ((CFG.REQUIRED_DOCS || []).find(t => t.key === key) || {}).label || key;
    toast('Uploading…');
    try { const dataUrl = await fileToDataURL(f);
      await db.documents.submit(pid, { key, label, fileData: dataUrl, fileName: f.name, fileType: f.type });
      toast('Submitted for review');
      const docs = await db.documents.listForProperty(pid); const box = document.getElementById('docList');
      if (box) box.innerHTML = mergeReqDocs(docs, 'key').map(r => docRowDev(pid, r)).join('');
    } catch (e) { toast((e && e.message) || 'Upload failed'); } }
  function portalHead(t, u) { return `<section class="hero"><div class="wrap" style="padding:26px 22px"><span class="eyebrow">${u.role} · ${esc(u.email)}</span><h1 style="font-size:28px;margin:6px 0 0">${t}</h1></div></section>`; }
  function sec(t, sub, body) { return `<section class="wrap" style="padding:${t ? '40' : '24'}px 22px">${t ? `<span class="eyebrow">CoDev</span><h2 style="margin:4px 0 ${sub ? '4' : '18'}px;font-size:27px">${t}</h2>` : ''}${sub ? `<p class="muted" style="margin:0 0 22px;max-width:60ch">${sub}</p>` : ''}${body}</section>`; }
  const empty = (m) => `<div class="card pad center muted" style="grid-column:1/-1">${m}</div>`;
  const loading = () => `<section class="wrap" style="padding:60px 22px"><div class="card pad center muted">Loading…</div></section>`;

  // ---- location filter + search (dropdown grows automatically with the listings) ----
  let _opps = []; let _lb = [], _lbi = 0; let pendingBrochure = null;
  let pendingDocs = {}; let devExtrasWork = [];
  function oppLocations(list) { const s = new Set(); (list || []).forEach(p => { const l = (p.location || '').trim(); if (l) s.add(l); }); return Array.from(s).sort((a, b) => a.localeCompare(b)); }
  function oppGridHtml(list) { return `<div class="grid g3">${(list || []).map(oppCard).join('') || empty('No developments match your filter — try another location or search term.')}</div>`; }
  // Make on-image captions readable on ANY photo: sample the caption area's brightness and
  // pick dark text on a light photo, light text on a dark one (with a matching scrim).
  function setCoverTheme(ph, mode) { ph.classList.toggle('cover-light', mode === 'light'); ph.classList.toggle('cover-dark', mode === 'dark'); }
  function adaptCovers(root) {
    (root || document).querySelectorAll('.opp-card .ph[data-cover]').forEach(function (ph) {
      const m = (ph.style.backgroundImage || '').match(/url\(["']?(.*?)["']?\)/); if (!m) return;
      const img = new Image();
      img.onload = function () {
        try { const c = document.createElement('canvas'); const w = c.width = 24, h = c.height = 24;
          const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
          const d = ctx.getImageData(0, Math.floor(h * 0.6), w, Math.ceil(h * 0.4)).data;
          let sum = 0, n = 0; for (let i = 0; i < d.length; i += 4) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
          setCoverTheme(ph, (sum / n) > 150 ? 'light' : 'dark');
        } catch (e) { setCoverTheme(ph, 'dark'); }   // cross-origin photo can't be sampled → safe dark scrim + white text
      };
      img.onerror = function () { setCoverTheme(ph, 'dark'); };
      img.crossOrigin = 'anonymous'; img.src = m[1];
    });
  }
  // All distinct property types across a listing (items-aware, with legacy single-field fallback).
  function listingTypes(p) { const t = new Set(); (p.items || []).forEach(it => { if (it && it.type) t.add(it.type); }); if (p.propertyType) t.add(p.propertyType); return Array.from(t); }
  function oppTypes(list) { const s = new Set(); (list || []).forEach(p => listingTypes(p).forEach(t => s.add(t))); return Array.from(s).sort(); }
  function oppFilterBar(list) { const locs = oppLocations(list); const types = oppTypes(list); const n = (list || []).length;
    return `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:20px">
      <div class="field" style="margin:0;min-width:200px"><select id="oppLoc" onchange="CODEVAPP.filterOpps()" aria-label="Filter by location"><option value="">📍 All locations</option>${locs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select></div>
      <div class="field" style="margin:0;min-width:200px"><select id="oppType" onchange="CODEVAPP.filterOpps()" aria-label="Filter by property type"><option value="">🏠 All property types</option>${types.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></div>
      <div class="field" style="margin:0;flex:1;min-width:200px"><input id="oppSearch" type="search" placeholder="Search developments, developer, type or location…" oninput="CODEVAPP.filterOpps()" aria-label="Search developments"></div>
      <span id="oppCount" class="small muted">${n} development${n === 1 ? '' : 's'}</span>
    </div>`; }
  function filterOpps() {
    const loc = (document.getElementById('oppLoc') || {}).value || '';
    const type = (document.getElementById('oppType') || {}).value || '';
    const q = ((document.getElementById('oppSearch') || {}).value || '').trim().toLowerCase();
    let list = _opps || [];
    if (loc) list = list.filter(p => (p.location || '').trim() === loc);
    if (type) list = list.filter(p => listingTypes(p).indexOf(type) >= 0);
    if (q) list = list.filter(p => [p.title, p.developer, p.location, p.summary, p.stage].concat(listingTypes(p)).some(x => (x || '').toLowerCase().includes(q)));
    const g = document.getElementById('oppGrid'); if (g) g.innerHTML = oppGridHtml(list);
    const c = document.getElementById('oppCount'); if (c) c.textContent = `${list.length} of ${(_opps || []).length} development${(_opps || []).length === 1 ? '' : 's'}`;
    adaptCovers();
  }

  // ---- actions ----
  // ---- listing photos: mobile-friendly capture, HEIC-safe, compressed to data URLs ----
  const MAX_PHOTOS = 6;
  let listingPhotos = [];
  // Downscale + re-encode to JPEG (handles iPhone HEIC via the browser decoder). Returns a data URL or null.
  function compressImg(file, maxDim, quality) {
    maxDim = maxDim || 1500; quality = quality || 0.72;
    return new Promise((resolve) => {
      const isImg = (file && file.type && file.type.indexOf('image/') === 0) || /\.(jpe?g|png|webp|heic|heif)$/i.test((file && file.name) || '');
      if (!isImg) { resolve(null); return; }
      // Decode via a data: URL (not a blob: URL) so the site's CSP img-src allows it.
      const reader = new FileReader();
      reader.onload = () => { const img = new Image();
        img.onload = () => { try {
            const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
            const scale = Math.min(1, maxDim / Math.max(w0, h0));
            const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
            const c = document.createElement('canvas'); c.width = w; c.height = h;
            const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL('image/jpeg', quality));
          } catch (e) { resolve(null); } };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }
  async function addPhotos(input) {
    const files = Array.from(input.files || []); input.value = '';
    const drop = input.closest('.photo-drop'); const label = drop && drop.querySelector('.pd-inner'); const prev = label && label.textContent;
    if (label) label.textContent = 'Processing…';
    let skipped = 0;
    for (const f of files) {
      if (listingPhotos.length >= MAX_PHOTOS) { toast('Up to ' + MAX_PHOTOS + ' photos'); break; }
      const d = await compressImg(f); if (d) listingPhotos.push(d); else skipped++;
    }
    if (label && prev) label.textContent = prev;
    if (skipped) toast('Skipped ' + skipped + ' file' + (skipped > 1 ? 's' : '') + " that couldn't be read");
    renderPhotoPreviews();
  }
  function removePhoto(i) { listingPhotos.splice(i, 1); renderPhotoPreviews(); }
  function renderPhotoPreviews() { const box = document.getElementById('photoPreviews'); if (!box) return;
    box.innerHTML = listingPhotos.map((d, i) => `<div class="ph-thumb"><img src="${d}" alt="photo ${i + 1}"><button type="button" aria-label="Remove photo" onclick="CODEVAPP.removePhoto(${i})">✕</button></div>`).join(''); }

  // ---- listing video: a pasted YouTube/Vimeo link OR a short uploaded clip (data URL) ----
  let listingVideo = '';
  const MAX_VIDEO_MB = 20;
  function isDataUrl(s) { return typeof s === 'string' && s.indexOf('data:') === 0; }
  // Render a video for the public page / the form preview: embed for YouTube & Vimeo, a <video> player otherwise.
  function videoEmbed(v) {
    if (!v) return '';
    const yt = v.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    const vim = v.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    const src = yt ? 'https://www.youtube.com/embed/' + yt[1] : vim ? 'https://player.vimeo.com/video/' + vim[1] : '';
    if (src) return `<div style="position:relative;width:100%;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#000"><iframe src="${esc(src)}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen title="Development video"></iframe></div>`;
    return `<video controls preload="metadata" playsinline style="width:100%;max-height:420px;border-radius:12px;background:#000" src="${esc(v)}"></video>`;
  }
  function videoPreviewHtml() { return listingVideo ? `<div style="margin-top:10px">${videoEmbed(listingVideo)}<button type="button" class="btn ghost sm" style="margin-top:8px" onclick="CODEVAPP.removeVideo()">✕ Remove video</button></div>` : ''; }
  function renderVideoPreview() { const b = document.getElementById('videoPreview'); if (b) b.innerHTML = videoPreviewHtml(); }
  function setVideoUrl(v) { listingVideo = (v || '').trim(); renderVideoPreview(); }
  function removeVideo() { listingVideo = ''; const uf = document.getElementById('videoUrl'); if (uf) uf.value = ''; const fi = document.querySelector('input[type=file][accept="video/*"]'); if (fi) fi.value = ''; renderVideoPreview(); }
  async function addVideo(input) { const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    if (f.size > MAX_VIDEO_MB * 1024 * 1024) { toast('Video too large — max ' + MAX_VIDEO_MB + 'MB. For a longer walkthrough, paste a YouTube or Vimeo link instead.'); return; }
    const drop = input.closest('.photo-drop'); const label = drop && drop.querySelector('.pd-inner'); const prev = label && label.textContent;
    if (label) label.textContent = 'Processing…';
    try { listingVideo = await fileToDataURL(f); const uf = document.getElementById('videoUrl'); if (uf) uf.value = ''; renderVideoPreview(); }
    catch (e) { toast('Could not read video'); }
    finally { if (label && prev) label.textContent = prev; } }

  async function submitProperty(e) { e.preventDefault(); const f = e.target; const u = me();
    const btn = f.querySelector('button[type=submit],button:not([type])'); if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
    try { const created = await db.properties.add({ title: f.title.value.trim(), developer: f.developer.value.trim(), location: f.location.value.trim(), address: f.address.value.trim(), items: (listingItems || []).filter(it => it.type), units: f.units.value, deliveryDate: f.deliveryDate.value, summary: f.summary.value.trim(), description: (f.description ? f.description.value.trim() : ''), priceFrom: (parseN(f.priceFrom.value) || 0), stage: f.stage.value, images: listingPhotos.slice(), video: listingVideo || '' });
      // Upload any documents attached during creation, now that the listing has an id.
      const newId = Array.isArray(created) ? (created[0] && created[0].id) : (created && created.id);
      const staged = Object.keys(listingDocs || {});
      if (newId && staged.length) { for (const key of staged) { const label = ((CFG.REQUIRED_DOCS || []).find(t => t.key === key) || {}).label || key;
        try { await db.documents.submit(newId, { key, label, fileData: listingDocs[key].fileData, fileName: listingDocs[key].fileName, fileType: listingDocs[key].fileType }); } catch (e) {} } }
      if (CFG.imagesUnavailable) toast('Listing submitted. (Photos need a quick backend setup before they save — see admin.)');
      else toast('Submitted! Admin will verify it before it goes public.' + (staged.length ? ' Documents attached.' : ''));
      listingPhotos = []; listingVideo = ''; renderPhotoPreviews(); renderVideoPreview(); listingDocs = {};
      const mine = await db.properties.listMine(); const box = document.getElementById('mySubs'); if (box) box.innerHTML = listCards(mine);
      f.reset(); f.developer.value = u.name;
    } catch (err) { toast(err.message || 'Could not submit'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Submit for verification'; } } return false; }
  // ---- Investor / buyer qualification (Express Interest → qualification → CoDev verification) ----
  const INVESTOR_TYPES = ['Property Buyer', 'Co-Developer / Investor', 'Corporate Investor', 'Institutional Investor', 'Joint Investor'];
  const CURRENCIES = CFG.CURRENCIES || ['USD', 'NGN', 'GBP'];
  const OBJECTIVES = ['Purchase for personal use', 'Purchase for rental / investment', 'Co-develop for investment return', 'Acquire multiple units', 'Institutional / project investment', 'Other'];
  const READINESS = ['Ready immediately', 'Within 30 days', '1 – 3 months', '3 – 6 months', 'Exploring / 6+ months'];
  const FUNDING_METHODS = ['Cash / Savings', 'Business / Corporate funds', 'Mortgage', 'Investment finance', 'Sale of existing asset', 'Investment portfolio', 'Combination', 'Other'];
  const SOURCE_OF_FUNDS = ['Employment income', 'Business income', 'Savings', 'Investments', 'Property / asset sale', 'Inheritance', 'Corporate funds', 'Loan / mortgage', 'Other'];
  const optionList = (opts) => opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
  // Amount bands anchored in USD, converted to the chosen currency using super-admin-editable FX rates.
  const AMOUNT_USD = [25000, 50000, 100000, 250000, 500000, 1000000];
  let _fx = null;
  function fmtCur(v, sym) { return sym + Math.round(Number(v) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function amountBands(cur, fx) { const r = (fx && fx[cur]) || 1; const sym = (CFG.CURRENCY_SYMBOLS || {})[cur] || (cur + ' ');
    const out = ['Under ' + fmtCur(AMOUNT_USD[0] * r, sym)];
    for (let i = 1; i < AMOUNT_USD.length; i++) out.push(fmtCur(AMOUNT_USD[i - 1] * r, sym) + ' – ' + fmtCur(AMOUNT_USD[i] * r, sym));
    out.push(fmtCur(AMOUNT_USD[AMOUNT_USD.length - 1] * r, sym) + '+'); return out; }
  function qCurrency(cur) { const labels = amountBands(cur, _fx); ['qAmount', 'qCapacity'].forEach(function (id) { const s = document.getElementById(id); if (!s) return; const idx = s.selectedIndex; s.innerHTML = labels.map(function (l) { return '<option value="' + esc(l) + '">' + esc(l) + '</option>'; }).join(''); if (idx >= 0) s.selectedIndex = idx; }); }
  async function express(id) { if (!requireLogin(() => express(id))) return;
    try { _fx = await db.settings.getFx(); } catch (e) { _fx = CFG.FX_DEFAULT; } if (!_fx) _fx = CFG.FX_DEFAULT;
    let p = null; try { p = await db.properties.byId(id); } catch {}
    const title = (p && p.title) || 'this development'; CODEVAPP._q = { id, title, dev: (p && p.developer) || '' };
    const cur0 = CURRENCIES[0]; const amtOpts = optionList(amountBands(cur0, _fx));
    const sel = (name, opts, extra) => `<select name="${name}" ${extra || ''}>${optionList(opts)}</select>`;
    $('#authTitle').textContent = 'Investor qualification';
    $('#authBody').innerHTML = `<p class="small muted" style="margin-top:0">Complete your investor profile for <b>${esc(title)}</b>. CoDev reviews and verifies every applicant before Deal Room access — this is how we match verified capital to the right opportunity.</p>
      <form onsubmit="return CODEVAPP.submitQualify(event)">
        <div class="field"><label>Investor type</label>${sel('investorType', INVESTOR_TYPES, 'required')}</div>
        <div class="field"><label>Interested unit / property type <span class="tiny muted">(optional)</span></label><input name="unitType" placeholder="e.g. 3-bed apartment, whole floor, SPV participation…"></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Phone / WhatsApp</label><input name="phone"></div><div class="field" style="flex:1;min-width:120px"><label>Country of residence</label><input name="country"></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Interest</label>${sel('interest', ['Buy Property', 'Co-Develop', 'Explore Opportunities'])}</div><div class="field" style="flex:1;min-width:120px"><label>Preferred location <span class="tiny muted">(optional)</span></label><input name="preferredLocation" placeholder="e.g. Lagos, Abuja, Port Harcourt…"></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:2;min-width:150px"><label>Investment / purchase amount</label><select name="amountBand" id="qAmount" required>${amtOpts}</select></div><div class="field" style="flex:1;min-width:90px"><label>Currency</label><select name="currency" id="qCurrency" onchange="CODEVAPP.qCurrency(this.value)">${optionList(CURRENCIES)}</select></div></div>
        <div class="field"><label>Investment objective</label>${sel('objective', OBJECTIVES, 'required')}</div>
        <div class="field"><label>Investment readiness</label>${sel('readiness', READINESS, 'required')}</div>
        <div class="field"><label>Funding method</label>${sel('fundingMethod', FUNDING_METHODS, 'required')}</div>
        <div class="row" style="gap:10px"><div class="field" style="flex:2;min-width:150px"><label>Available investment capacity</label><select name="capacityRange" id="qCapacity" required>${amtOpts}</select></div><div class="field" style="flex:1;min-width:90px"><label>Mortgage?</label>${sel('mortgageRequired', ['No', 'Yes'])}</div></div>
        <div class="field"><label>Principal source of funds</label>${sel('sourceOfFunds', SOURCE_OF_FUNDS, 'required')}</div>
        <div class="field"><label>Additional comments <span class="tiny muted">(optional)</span></label><textarea name="comments" rows="2"></textarea></div>
        <div style="display:flex;gap:8px;align-items:flex-start;margin:6px 0 12px;font-size:11.5px;color:var(--ink2)"><input type="checkbox" name="declaration" id="qDecl" required style="margin-top:2px"><label for="qDecl" style="font-weight:normal;text-transform:none;letter-spacing:0;margin:0">I confirm this information is accurate; I understand co-development involves construction and timeline risk and that returns are not guaranteed; I may require independent legal, tax or financial advice; and I consent to CoDev's identity and compliance checks and to relevant information being shared with project parties under applicable confidentiality and data-protection terms.</label></div>
        <button class="btn primary" style="width:100%" id="qBtn">Submit qualification</button>
        <p class="tiny muted center" style="margin-top:8px">CoDev verification is required before Deal Room access. This is not investment, legal or tax advice.</p>
      </form>`;
    $('#authModal').classList.add('show'); }
  async function submitQualify(e) { e.preventDefault(); const f = e.target;
    if (!f.declaration.checked) { toast('Please accept the declaration to continue.'); return false; }
    const btn = $('#qBtn'); btn.disabled = true; btn.textContent = 'Submitting…';
    const q = { propertyId: CODEVAPP._q.id, propertyTitle: CODEVAPP._q.title, developer: CODEVAPP._q.dev,
      investorType: f.investorType.value, unitType: f.unitType.value.trim(), amountBand: f.amountBand.value, currency: f.currency.value,
      objective: f.objective.value, readiness: f.readiness.value, fundingMethod: f.fundingMethod.value, capacityRange: f.capacityRange.value,
      mortgageRequired: f.mortgageRequired.value === 'Yes', sourceOfFunds: f.sourceOfFunds.value, declaration: true,
      phone: (f.phone && f.phone.value.trim()) || '', country: (f.country && f.country.value.trim()) || '',
      interest: (f.interest && f.interest.value) || '', preferredLocation: (f.preferredLocation && f.preferredLocation.value.trim()) || '',
      comments: (f.comments && f.comments.value.trim()) || '' };
    try { await db.qualifications.add(q); closeAuth(); toast('Qualification submitted — CoDev will review and verify, then unlock Deal Room access.'); }
    catch (err) { const m = (err && err.message) || '';
      if (/qualification|relation|does not exist|not found|\(40[34]\)|42P01|schema cache/i.test(m)) { closeAuth(); toast('Qualification received — CoDev will review and verify.'); }
      else { toast(m || 'Could not submit qualification'); btn.disabled = false; btn.textContent = 'Submit qualification'; } }
    return false; }

  // ---- Expression of Interest (controlled onboarding — captured BEFORE any account) ----
  const DEV_CATEGORIES = ['Residential', 'Commercial', 'Mixed-Use', 'Land'];
  const DEV_PROJECT_STATUS = ['Planning', 'Under Construction', 'Completed'];
  const DEV_NATURE = ['List Properties', 'Seek Co-Development', 'Sell Completed Properties'];
  const BUYER_INTEREST = ['Buy Property', 'Co-Develop', 'Explore Opportunities'];
  const BUYER_FUNDING = ['Cash', 'Instalments', 'Financing'];
  const BUYER_TIMELINE = ['Immediately', 'Within 3 months', '3–6 months', '6–12 months', 'Just exploring'];
  function eoiModal(title, html) { $('#authTitle').textContent = title; $('#authBody').innerHTML = html; $('#authModal').classList.add('show'); }
  // Hidden honeypot — bots fill it, humans never see it; a filled value is silently dropped.
  const hp = () => `<input type="text" name="hp_url" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0;height:0">`;
  function eoiChooser(devOnly) {
    const intro = devOnly
      ? "Listing and subscription plans are for property developers. Tell us about your company and our team will review and be in touch — you don't create an account yet; if approved, you'll receive a secure invitation to set one up."
      : "Tell us about yourself and our team will review and be in touch. You don't create an account yet — if approved, you'll receive a secure invitation to set one up.";
    const buttons = devOnly
      ? `<button class="btn primary" style="flex:1;min-width:180px" onclick="CODEVAPP.developerInterest()">🏗 I'm a Property Developer</button>`
      : `<button class="btn primary" style="flex:1;min-width:180px" onclick="CODEVAPP.developerInterest()">🏗 I'm a Property Developer</button>
        <button class="btn" style="flex:1;min-width:180px" onclick="CODEVAPP.buyerInterest()">🏠 I want to Buy / Co-Develop</button>`;
    eoiModal(devOnly ? 'Register as a developer' : 'Register your interest', `
      <p class="small muted" style="margin-top:0">${intro}</p>
      <div class="row" style="gap:10px;flex-wrap:wrap">${buttons}</div>
      <p class="tiny muted center" style="margin-top:12px">Already approved? <a href="#" onclick="CODEVAPP.openAuth('signin');return false">Sign in</a></p>`);
  }
  function developerInterest() {
    eoiModal('Developer — Expression of Interest', `
      <form onsubmit="return CODEVAPP.submitEoi(event,'developer')" style="position:relative">${hp()}
        <p class="tiny muted" style="margin:0 0 8px;font-weight:700;letter-spacing:.04em;text-transform:uppercase">Company</p>
        <div class="field"><label>Registered company name</label><input name="company" required></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Trading name (if different)</label><input name="tradingName"></div><div class="field" style="flex:1;min-width:120px"><label>Company reg. number</label><input name="regNumber"></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Website (optional)</label><input name="website" type="url" placeholder="https://"></div><div class="field" style="flex:1;min-width:110px"><label>Years of operation</label><input name="years" inputmode="numeric"></div></div>
        <div class="field"><label>Completed developments (approx.)</label><input name="completed" inputmode="numeric"></div>
        <p class="tiny muted" style="margin:10px 0 8px;font-weight:700;letter-spacing:.04em;text-transform:uppercase">Contact</p>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Full name</label><input name="fullName" required></div><div class="field" style="flex:1;min-width:120px"><label>Position / designation</label><input name="position"></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:140px"><label>Business email</label><input name="email" type="email" required></div><div class="field" style="flex:1;min-width:130px"><label>Phone / WhatsApp</label><input name="phone" required></div></div>
        <p class="tiny muted" style="margin:10px 0 8px;font-weight:700;letter-spacing:.04em;text-transform:uppercase">Development</p>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Development category</label><select name="category" required>${optionList(DEV_CATEGORIES)}</select></div><div class="field" style="flex:1;min-width:120px"><label>Project status</label><select name="projectStatus" required>${optionList(DEV_PROJECT_STATUS)}</select></div></div>
        <div class="field"><label>Property types</label><input name="propertyTypes" placeholder="e.g. Apartments, Duplexes, Terraces…"></div>
        <div class="field"><label>Development location (state, city, area)</label><input name="location" placeholder="e.g. FCT, Abuja, Maitama"></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:110px"><label>Estimated units</label><input name="units" inputmode="numeric"></div><div class="field" style="flex:1;min-width:150px"><label>Indicative price range</label><input name="priceRange" placeholder="e.g. ₦45m – ₦120m"></div></div>
        <div class="field"><label>Nature of interest</label><select name="nature" required>${optionList(DEV_NATURE)}</select></div>
        <div class="field"><label>Brief project description</label><textarea name="description" rows="3"></textarea></div>
        <div class="field"><label>Company profile / brochure link (optional)</label><input name="brochure" type="url" placeholder="https://"></div>
        <label class="row" style="gap:8px;align-items:flex-start;margin:4px 0 12px;font-size:11.5px;color:var(--ink2)"><input type="checkbox" name="consent" required style="margin-top:2px"><span style="font-weight:normal;text-transform:none;letter-spacing:0">I confirm the information is accurate and consent to CoDev reviewing this expression of interest and contacting me. I understand this does not create an account.</span></label>
        <button class="btn primary" style="width:100%" id="eoiBtn">Submit developer interest</button>
      </form>`);
  }
  function buyerInterest() {
    eoiModal('Buyer / Co-Developer — Expression of Interest', `
      <form onsubmit="return CODEVAPP.submitEoi(event,'buyer')" style="position:relative">${hp()}
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Full name</label><input name="fullName" required></div><div class="field" style="flex:1;min-width:140px"><label>Email</label><input name="email" type="email" required></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Phone / WhatsApp</label><input name="phone" required></div><div class="field" style="flex:1;min-width:120px"><label>Country of residence</label><input name="country" required></div></div>
        <div class="field"><label>I would like to…</label><select name="interest" required>${optionList(BUYER_INTEREST)}</select></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:130px"><label>Preferred property type</label><input name="preferredType" placeholder="e.g. 3-bed apartment, land…"></div><div class="field" style="flex:1;min-width:130px"><label>Preferred location</label><input name="preferredLocation" placeholder="e.g. Lagos, Abuja, Port Harcourt…"></div></div>
        <div class="row" style="gap:10px"><div class="field" style="flex:1;min-width:120px"><label>Indicative budget</label><input name="budget" placeholder="e.g. ₦60m / $120k"></div><div class="field" style="flex:1;min-width:120px"><label>Funding preference</label><select name="funding">${optionList(BUYER_FUNDING)}</select></div></div>
        <div class="field"><label>Expected timeline</label><select name="timeline">${optionList(BUYER_TIMELINE)}</select></div>
        <div class="field"><label>Additional comments</label><textarea name="comments" rows="3"></textarea></div>
        <label class="row" style="gap:8px;align-items:flex-start;margin:4px 0 12px;font-size:11.5px;color:var(--ink2)"><input type="checkbox" name="consent" required style="margin-top:2px"><span style="font-weight:normal;text-transform:none;letter-spacing:0">I confirm the information is accurate and consent to CoDev reviewing this expression of interest and contacting me. I understand this does not create an account.</span></label>
        <button class="btn primary" style="width:100%" id="eoiBtn">Register my interest</button>
      </form>`);
  }
  async function submitEoi(e, kind) {
    e.preventDefault(); const f = e.target;
    if (f.hp_url && f.hp_url.value) { closeAuth(); return false; }      // honeypot: silently drop bots
    if (!f.consent.checked) { toast('Please accept the consent to continue.'); return false; }
    const btn = $('#eoiBtn'); const label = kind === 'developer' ? 'Submit developer interest' : 'Register my interest';
    if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }
    const val = (n) => (f[n] && typeof f[n].value === 'string') ? f[n].value.trim() : '';
    let payload;
    if (kind === 'developer') {
      payload = { kind, fullName: val('fullName'), email: val('email'), phone: val('phone'), company: val('company'), consent: true,
        details: { tradingName: val('tradingName'), regNumber: val('regNumber'), website: val('website'), years: val('years'),
          completedDevelopments: val('completed'), position: val('position'), category: val('category'), propertyTypes: val('propertyTypes'),
          location: val('location'), projectStatus: val('projectStatus'), units: val('units'), priceRange: val('priceRange'),
          nature: val('nature'), description: val('description'), brochure: val('brochure') } };
    } else {
      payload = { kind, fullName: val('fullName'), email: val('email'), phone: val('phone'), country: val('country'), consent: true,
        details: { interest: val('interest'), preferredType: val('preferredType'), preferredLocation: val('preferredLocation'),
          budget: val('budget'), funding: val('funding'), timeline: val('timeline'), comments: val('comments') } };
    }
    try { await db.eoi.add(payload); closeAuth(); toast('Thank you — your expression of interest has been received. Our team will review it and be in touch.'); }
    catch (err) { const m = (err && err.message) || '';
      // Zero-disruption fallback: if the EOI table isn't set up yet, still acknowledge the applicant.
      if (/eoi_applications|relation|does not exist|not found|\(40[134]\)|42P01|schema cache|permission|policy/i.test(m)) { closeAuth(); toast('Thank you — your expression of interest has been received. Our team will be in touch.'); }
      else { toast(m || 'Could not submit — please try again.'); if (btn) { btn.disabled = false; btn.textContent = label; } } }
    return false;
  }

  // ---- CoDev Legal Verified badge (admin-controlled; restrained trust indicator with disclosure) ----
  function legalVerified(p) { return ['cleared', 'conditionally_cleared'].indexOf(String(p && p.legalStatus || '')) >= 0; }
  function legalBadgeHtml(p) { return legalVerified(p) ? `<span class="badge legalv" onclick="event.stopPropagation();event.preventDefault();CODEVAPP.legalInfo()" title="What this means">🛡️ CoDev Legal Verified</span>` : ''; }
  function legalInfo() { $('#authTitle').textContent = 'CoDev Legal Verified';
    $('#authBody').innerHTML = `<p class="small">“CoDev Legal Verified” indicates that specified development documentation has been reviewed under CoDev's legal due-diligence process, within a defined scope, as at the review date.</p>
      <p class="small muted">It is <b>not</b> a guarantee of title, investment performance or transaction outcome, and is <b>not</b> a substitute for independent legal, tax, financial or investment advice. Any disclosed conditions remain the buyer's responsibility to review before commitment.</p>
      <button class="btn primary" style="width:100%" onclick="CODEVAPP.closeAuth()">Understood</button>`;
    $('#authModal').classList.add('show'); }

  // ---- image lightbox (click a photo to enlarge; arrows / swipe / Esc) ----
  function ensureLB() { let bg = document.getElementById('lbBg'); if (bg) return bg;
    bg = document.createElement('div'); bg.id = 'lbBg'; bg.className = 'lb-bg';
    bg.innerHTML = `<button class="lb-close" aria-label="Close" onclick="CODEVAPP.lbClose()">✕</button>
      <button class="lb-nav lb-prev" aria-label="Previous" onclick="event.stopPropagation();CODEVAPP.lbPrev()">‹</button>
      <img class="lb-img" id="lbImg" alt="Development image">
      <button class="lb-nav lb-next" aria-label="Next" onclick="event.stopPropagation();CODEVAPP.lbNext()">›</button>
      <div class="lb-count" id="lbCount"></div>`;
    bg.addEventListener('click', (e) => { if (e.target === bg) lbClose(); });
    document.body.appendChild(bg); return bg; }
  function lbRender() { const img = document.getElementById('lbImg'); if (img) img.src = _lb[_lbi] || ''; const c = document.getElementById('lbCount'); if (c) c.textContent = _lb.length > 1 ? `${_lbi + 1} / ${_lb.length}` : '';
    const bg = document.getElementById('lbBg'); if (bg) { const multi = _lb.length > 1; const pv = bg.querySelector('.lb-prev'), nx = bg.querySelector('.lb-next'); if (pv) pv.style.display = multi ? '' : 'none'; if (nx) nx.style.display = multi ? '' : 'none'; } }
  function openLightbox(i) { if (!_lb || !_lb.length) return; _lbi = ((i | 0) % _lb.length + _lb.length) % _lb.length; ensureLB(); lbRender(); document.getElementById('lbBg').classList.add('show'); document.addEventListener('keydown', lbKey); }
  function lbNext() { if (_lb.length) { _lbi = (_lbi + 1) % _lb.length; lbRender(); } }
  function lbPrev() { if (_lb.length) { _lbi = (_lbi - 1 + _lb.length) % _lb.length; lbRender(); } }
  function lbClose() { const bg = document.getElementById('lbBg'); if (bg) bg.classList.remove('show'); document.removeEventListener('keydown', lbKey); }
  function lbKey(e) { if (e.key === 'Escape') lbClose(); else if (e.key === 'ArrowRight') lbNext(); else if (e.key === 'ArrowLeft') lbPrev(); }

  // ---- "About developer" profile (self-service) ----
  // One document slot (optional). cur = currently-saved data URL (if any).
  function devDocField(label, slot, cur, hint) {
    const has = !!(pendingDocs[slot] || cur);
    return `<div class="field"><label>${label}${hint ? ` <span class="tiny muted">— ${hint}</span>` : ''}</label>
      <label class="photo-drop"><input type="file" accept="application/pdf,image/*" onchange="CODEVAPP.addDevDoc(this,'${slot}')"><span class="pd-inner" id="dd_${slot}">${has ? '📄 File attached — tap to replace' : '📄 Tap to upload (PDF or image)'}</span></label>
      <div id="ds_${slot}" class="tiny muted" style="margin-top:6px">${cur ? `<a href="#" onclick="CODEVAPP.viewDevDoc('${slot}');return false">View current ↗</a>` : ''}</div></div>`;
  }
  // One repeatable optional "additional information" row.
  function extraRowHtml(x, i) {
    return `<div class="card pad" style="background:#fafafa;margin-bottom:10px" id="exrow_${i}">
      <div class="spread" style="margin-bottom:6px"><strong class="tiny muted">Additional item ${i + 1}</strong><button type="button" class="btn ghost sm" onclick="CODEVAPP.delExtra(${i})">Remove</button></div>
      <div class="field"><label>Label</label><input value="${esc(x.label || '')}" oninput="CODEVAPP.extraSet(${i},'label',this.value)" placeholder="e.g. Awards, Past projects, Bank reference"></div>
      <div class="field"><label>Details</label><textarea rows="2" oninput="CODEVAPP.extraSet(${i},'note',this.value)" placeholder="Anything else you'd like us or investors to know…">${esc(x.note || '')}</textarea></div>
      <div class="field" style="margin-bottom:0"><label>Attachment <span class="tiny muted">— optional, PDF or image</span></label>
        <label class="photo-drop"><input type="file" accept="application/pdf,image/*" onchange="CODEVAPP.addExtraFile(this,${i})"><span class="pd-inner" id="exf_${i}">${x.file ? '📄 File attached — tap to replace' : '📄 Tap to attach a file (optional)'}</span></label></div>
    </div>`;
  }
  function devProfileCard(u) { const pr = (auth.profile && auth.profile()) || {};
    pendingDocs = {}; devExtrasWork = Array.isArray(pr.devExtras) ? JSON.parse(JSON.stringify(pr.devExtras)) : [];
    const about = pr.about || '', website = pr.website || '', phone = pr.phone || '', brochure = pr.brochure || '';
    const reg = pr.regNumber || '', yr = pr.yearEstablished || '', hq = pr.hqAddress || '';
    return `<div class="card pad" style="margin-bottom:18px">
      <div class="spread" style="margin-bottom:4px;flex-wrap:wrap;gap:6px"><h3 style="margin:0;font-size:18px">About developer</h3><span class="badge role">${esc(u.role)}</span></div>
      <p class="small muted" style="margin:0 0 14px">Shown to investors and our team. Only your company name is required — everything else is optional; add as much or as little as you like.</p>
      <form onsubmit="return CODEVAPP.saveDevProfile(event)">
        <div class="field"><label>Company / developer name <span style="color:#b91c1c">*</span></label><input name="name" value="${esc(u.name || '')}" required></div>
        <div class="field"><label>About / company profile</label><textarea name="about" rows="4" placeholder="Track record, focus areas, notable developments…">${esc(about)}</textarea></div>
        <div class="row" style="gap:12px;flex-wrap:wrap">
          <div class="field" style="flex:1 1 200px;min-width:0"><label>Website</label><input name="website" value="${esc(website)}" placeholder="https://"></div>
          <div class="field" style="flex:1 1 200px;min-width:0"><label>Phone</label><input name="phone" value="${esc(phone)}" placeholder="+234…"></div></div>
        <div class="row" style="gap:12px;flex-wrap:wrap">
          <div class="field" style="flex:1 1 180px;min-width:0"><label>CAC / RC registration number</label><input name="reg_number" value="${esc(reg)}" placeholder="RC123456"></div>
          <div class="field" style="flex:1 1 120px;min-width:0"><label>Year established</label><input name="year_established" value="${esc(yr)}" placeholder="e.g. 2015"></div></div>
        <div class="field"><label>Head office address</label><input name="hq_address" value="${esc(hq)}" placeholder="Street, city, state"></div>

        <h4 style="margin:18px 0 8px;font-size:15px;color:#0f2233">Credentials &amp; documents <span class="tiny muted">— all optional, PDF or image up to 5MB each</span></h4>
        ${devDocField('Company profile document', 'companyProfileDoc', pr.companyProfileDoc, 'company profile / portfolio')}
        ${devDocField('CAC / incorporation documents', 'cacDoc', pr.cacDoc, 'certificate, status report')}
        ${devDocField('References', 'referencesDoc', pr.referencesDoc, 'references / recommendation letters')}
        <div class="field"><label>Brochure <span class="tiny muted">— PDF or image, up to 5MB</span></label>
          <label class="photo-drop"><input type="file" accept="application/pdf,image/*" onchange="CODEVAPP.addBrochure(this)"><span class="pd-inner" id="brocLabel">${brochure ? '📄 Brochure attached — tap to replace' : '📄 Tap to upload a brochure (PDF or image)'}</span></label>
          <div id="brocState" class="tiny muted" style="margin-top:6px">${brochure ? `<a href="#" onclick="CODEVAPP.viewBrochure();return false">View current brochure ↗</a>` : ''}</div></div>

        <h4 style="margin:18px 0 8px;font-size:15px;color:#0f2233">Additional information <span class="tiny muted">— optional, add anything else about your company</span></h4>
        <div id="exWrap">${devExtrasWork.map((x, i) => extraRowHtml(x, i)).join('')}</div>
        <button type="button" class="btn ghost sm" onclick="CODEVAPP.addExtra()" style="margin-bottom:4px">+ Add more information</button>

        <div style="margin-top:16px"><button class="btn primary" id="dpBtn">Save profile</button></div>
      </form></div>`; }
  function addBrochure(input) { const f = (input.files || [])[0]; input.value = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('Brochure must be under 5MB'); return; }
    const r = new FileReader(); r.onload = () => { pendingBrochure = r.result; const l = document.getElementById('brocLabel'); if (l) l.textContent = '📄 ' + (f.name || 'Brochure') + ' ready — press Save to attach'; const st = document.getElementById('brocState'); if (st) st.textContent = 'New brochure selected: ' + (f.name || 'file'); };
    r.onerror = () => toast('Could not read that file'); r.readAsDataURL(f); }
  // Generic optional-document handlers (company profile / CAC / references).
  function addDevDoc(input, slot) { const f = (input.files || [])[0]; input.value = ''; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('File must be under 5MB'); return; }
    const r = new FileReader(); r.onload = () => { pendingDocs[slot] = r.result; const l = document.getElementById('dd_' + slot); if (l) l.textContent = '📄 ' + (f.name || 'File') + ' ready — press Save to attach'; const st = document.getElementById('ds_' + slot); if (st) st.textContent = 'New file selected: ' + (f.name || 'file'); };
    r.onerror = () => toast('Could not read that file'); r.readAsDataURL(f); }
  function viewDevDoc(slot) { const pr = (auth.profile && auth.profile()) || {}; const b = pendingDocs[slot] || pr[slot]; if (!b) { toast('Nothing uploaded yet'); return; }
    try { const url = URL.createObjectURL(dataURLtoBlob(b)); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch (e) { toast('Could not open the file'); } }
  function addExtra() { devExtrasWork.push({ label: '', note: '', file: '' }); const w = document.getElementById('exWrap'); if (w) w.insertAdjacentHTML('beforeend', extraRowHtml(devExtrasWork[devExtrasWork.length - 1], devExtrasWork.length - 1)); }
  function delExtra(i) { devExtrasWork.splice(i, 1); const w = document.getElementById('exWrap'); if (w) w.innerHTML = devExtrasWork.map((x, ix) => extraRowHtml(x, ix)).join(''); }
  function extraSet(i, field, val) { if (devExtrasWork[i]) devExtrasWork[i][field] = val; }
  function addExtraFile(input, i) { const f = (input.files || [])[0]; input.value = ''; if (!f || !devExtrasWork[i]) return;
    if (f.size > 5 * 1024 * 1024) { toast('File must be under 5MB'); return; }
    const r = new FileReader(); r.onload = () => { devExtrasWork[i].file = r.result; const l = document.getElementById('exf_' + i); if (l) l.textContent = '📄 ' + (f.name || 'File') + ' attached'; };
    r.onerror = () => toast('Could not read that file'); r.readAsDataURL(f); }
  function dataURLtoBlob(d) { const [meta, b64] = String(d).split(','); const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream'; const bin = atob(b64 || ''); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); return new Blob([arr], { type: mime }); }
  function viewBrochure() { const pr = (auth.profile && auth.profile()) || {}; const b = pendingBrochure || pr.brochure; if (!b) { toast('No brochure uploaded yet'); return; }
    try { const url = URL.createObjectURL(dataURLtoBlob(b)); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch (e) { toast('Could not open the brochure'); } }
  async function saveDevProfile(e) { e.preventDefault(); const f = e.target; const btn = $('#dpBtn'); btn.disabled = true; btn.textContent = 'Saving…';
    const patch = { name: f.name.value.trim(), about: f.about.value.trim(), website: f.website.value.trim(), phone: f.phone.value.trim(),
      reg_number: f.reg_number.value.trim(), year_established: f.year_established.value.trim(), hq_address: f.hq_address.value.trim(),
      dev_extras: devExtrasWork.filter(x => (x.label && x.label.trim()) || (x.note && x.note.trim()) || x.file)
        .map(x => ({ label: (x.label || '').trim(), note: (x.note || '').trim(), file: x.file || '' })) };
    if (pendingBrochure) patch.brochure = pendingBrochure;
    if (pendingDocs.companyProfileDoc) patch.company_profile_doc = pendingDocs.companyProfileDoc;
    if (pendingDocs.cacDoc) patch.cac_doc = pendingDocs.cacDoc;
    if (pendingDocs.referencesDoc) patch.references_doc = pendingDocs.referencesDoc;
    try { await db.profiles.updateMine(patch); pendingBrochure = null; pendingDocs = {};
      if (CFG.devAboutUnavailable) toast('Profile saved. (Extra "About developer" fields need a one-time backend setup — run PROFILE-ABOUT.sql — to be stored.)');
      else toast('Profile saved.');
      renderAuthArea(); route(); }
    catch (err) { const m = (err && err.message) || '';
      if (/about|website|phone|brochure|column|schema cache|\(40[0-4]\)/i.test(m)) toast('Developer profile needs a quick backend setup (run PROFILE-ABOUT.sql).');
      else toast(m || 'Could not save profile');
      btn.disabled = false; btn.textContent = 'Save profile'; }
    return false; }

  // ---- router (async) ----
  // ---- Landing page: instant shell + async fill + glossy photo reel ----
  function homeSkeleton() { return Array.from({ length: 3 }).map(() => `<div class="card opp-card"><div class="ph skel"></div><div class="opp-body"><div class="skel sl" style="width:42%"></div><div class="skel sl" style="width:85%;height:15px;margin-top:8px"></div><div class="skel sl" style="width:100%;margin-top:10px"></div><div class="skel sl" style="width:88%"></div></div></div>`).join(''); }
  function reelTile(t) { if (!t.img) return '';
    return `<a class="rtile" href="#/opp/${t.id}">${t.sold ? '<span class="vpill sold">SOLD</span>' : '<span class="vpill">✓ Verified</span>'}<img src="${t.img}" alt="${esc(t.title || 'Development')}" decoding="async"><div class="rcap"><div class="loc">📍 ${esc(t.location || '')}</div><div class="ttl">${esc(t.title || '')}</div></div></a>`; }
  function fillHome(opps, counts) { opps = opps || [];
    const fg = document.getElementById('homeFeatured'); if (fg) fg.innerHTML = opps.slice(0, 3).map(oppCard).join('') || empty('No verified opportunities yet.');
    const so = document.getElementById('stOpps'); if (so) so.textContent = (counts && counts.opps != null) ? counts.opps : opps.length;
    const sd = document.getElementById('stDevs'); if (sd) sd.textContent = (counts && counts.devs) || (new Set(opps.map(o => o.developer).filter(Boolean)).size || '—');
    adaptCovers();
  }
  // Glossy reel from a few photos per listing (cover + interiors). Covers first, then interiors —
  // so adjacent tiles are different developments and the inside shots flow in after.
  function fillReel(rows) {
    const wrap = document.getElementById('codevReelWrap'), track = document.getElementById('codevReel');
    if (!wrap || !track) return;
    rows = rows || [];
    const cols = [[], [], []];
    rows.forEach(r => { const m = { id: r.id, title: r.title, location: r.location, sold: r.sold };
      if (r.img0) cols[0].push(Object.assign({ img: r.img0 }, m));
      if (r.img1) cols[1].push(Object.assign({ img: r.img1 }, m));
      if (r.img2) cols[2].push(Object.assign({ img: r.img2 }, m)); });
    const tiles = cols[1].concat(cols[2], cols[0]).slice(0, 8);   // lead with interior shots, then more, then covers
    if (tiles.length >= 3) {
      const html = tiles.map(reelTile).join(''); track.innerHTML = html + html; wrap.style.display = '';   // duplicate → seamless loop
      const reel = wrap.querySelector('.codev-reel');
      if (reel) { reel.style.setProperty('--reel-dur', (tiles.length * 5.5) + 's');
        reel.addEventListener('touchstart', () => reel.classList.add('paused'), { passive: true });
        reel.addEventListener('touchend', () => { clearTimeout(reel._t); reel._t = setTimeout(() => reel.classList.remove('paused'), 2500); }, { passive: true }); }
    } else { wrap.style.display = 'none'; }
  }
  function reelTileCurated(p) { if (!p.img) return '';
    const href = p.href ? esc(p.href) : '#/opportunities';
    const cap = (p.title || p.location) ? `<div class="rcap">${p.location ? `<div class="loc">📍 ${esc(p.location)}</div>` : ''}${p.title ? `<div class="ttl">${esc(p.title)}</div>` : ''}</div>` : '';
    return `<a class="rtile" href="${href}"><img src="${p.img}" alt="${esc(p.title || 'CoDev development')}" decoding="async">${cap}</a>`; }
  // Admin-curated reel photos (take priority over the automatic listing reel when present).
  function fillReelCurated(photos) {
    const wrap = document.getElementById('codevReelWrap'), track = document.getElementById('codevReel');
    if (!wrap || !track) return;
    const tiles = (photos || []).filter(p => p && p.img).slice(0, 8);
    if (!tiles.length) { wrap.style.display = 'none'; return; }
    let base = tiles.slice(); while (base.length < 6) base = base.concat(tiles);   // keep the strip full even with a few photos
    const html = base.map(reelTileCurated).join(''); track.innerHTML = html + html; wrap.style.display = '';   // duplicate → seamless loop
    const reel = wrap.querySelector('.codev-reel');
    if (reel) { reel.style.setProperty('--reel-dur', (base.length * 5.5) + 's');
      reel.addEventListener('touchstart', () => reel.classList.add('paused'), { passive: true });
      reel.addEventListener('touchend', () => { clearTimeout(reel._t); reel._t = setTimeout(() => reel.classList.remove('paused'), 2500); }, { passive: true }); }
  }
  function renderHome(activate, prefillEmail) {
    app.innerHTML = V.home(); window.scrollTo(0, 0);
    if (window.CODEV_CC) window.CODEV_CC.injectHomeStrip();
    if (activate && !me()) openAuth('signup', null, prefillEmail);
    db.properties.listPublic().then(async (opps) => {
      let devs = '—', inv = '—';
      try { const roles = CFG.configured ? await db.profiles.listRoles() : []; const d = roles.filter(r => r === 'developer').length, i = roles.filter(r => r === 'investor').length; devs = d || '—'; inv = i || '—'; } catch {}
      fillHome(opps, { opps: opps.length, devs, investors: inv });
    }).catch(() => fillHome([], { opps: 0, devs: '—', investors: '—' }));
    // Reel: admin-curated photos (if any) take priority; otherwise use listing photos.
    db.reel.list().then(photos => {
      if (photos && photos.length) fillReelCurated(photos);
      else db.properties.reelImages().then(fillReel).catch(() => {});
    }).catch(() => db.properties.reelImages().then(fillReel).catch(() => {}));
  }

  async function route() {
    const h = (location.hash || '#/').slice(2); const [path, arg] = h.split('/');
    const gated = ['list', 'investor', 'developer', 'account', 'docs', 'dealroom', 'deals'];
    if (gated.includes(path) && !requireLogin(() => route())) { app.innerHTML = sec('Sign in required', 'Please sign in to continue.', ''); return; }
    if (gated.includes(path) && mfaGate()) { app.innerHTML = sec('Two-factor required', 'Complete two-factor authentication to continue.', ''); return; }
    // Admin-verification gate: a signed-in account holder cannot operate, list or view until approved.
    if (needsApproval()) { try { await auth.refreshProfile(); } catch {} if (needsApproval()) { app.innerHTML = pendingScreen(); return; } }
    // Landing page paints instantly (static hero) and fills data async — no full-page "Loading…".
    if (path === '' || path === undefined || path === 'activate') { renderHome(path === 'activate', arg ? decodeURIComponent(arg) : ''); return; }
    app.innerHTML = loading();
    try {
      const u = me();
      if (path === 'opportunities') app.innerHTML = V.opportunities(await db.properties.listPublic());
      else if (path === 'opp') { const p = await db.properties.byId(arg); const dstat = p ? await db.documents.statusForProperty(arg) : []; app.innerHTML = V.opp(p, dstat); }
      else if (path === 'docs') { const p = await db.properties.byId(arg); let docs = [], queries = [], report = null;
        if (p) { docs = await db.documents.listForProperty(arg).catch(() => []); queries = await db.legalQueries.list(arg).catch(() => []); report = await db.legalReports.latest(arg).catch(() => null); }
        app.innerHTML = V.docs(u, p, { docs, queries, report }); }
      else if (path === 'dealroom') { const p = await db.properties.byId(arg); let verified = false, access = null, docs = [], report = null, txs = [];
        if (p) { try { verified = await db.dealroom.isVerifiedBuyer(p.id); } catch {} try { access = await db.dealroom.myAccess(p.id); } catch {}
          if (verified && access && access.status === 'active' && access.acknowledgedAt) {
            try { docs = await db.dealroom.clearedDocs(p.id); } catch {} try { report = await db.legalReports.latest(p.id); } catch {}
            try { txs = await db.transactions.listMineForProperty(p.id); } catch {} try { await db.dealroom.log(p.id, 'opened', null); } catch {} } }
        app.innerHTML = V.dealRoom(u, p, { verified, access, docs, report, txs }); }
      else if (path === 'how') app.innerHTML = V.how();
      else if (path === 'faq') { app.innerHTML = await V.faq(arg); if (arg) { setTimeout(() => { const el = document.getElementById('faqc-' + arg); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); } }
      else if (path === 'developers') app.innerHTML = V.developers(me());
      else if (path === 'pricing') { const p = await db.properties.byId(arg); app.innerHTML = V.pricing(u, p); }
      else if (path === 'edit') { const p = await db.properties.byId(arg); app.innerHTML = V.editListing(u, p); }
      else if (path === 'list') app.innerHTML = V.list(u, await db.properties.listMine());
      else if (path === 'investor') app.innerHTML = V.investor(u, await db.properties.listPublic());
      else if (path === 'developer') { try { await auth.refreshProfile(); } catch {} app.innerHTML = V.developer(u, await db.properties.listMine()); }
      else if (path === 'account') app.innerHTML = V.account(u, await db.properties.listMine());
      else if (path === 'deals') { const p = arg ? await db.properties.byId(arg) : null; let txs = []; if (p) { try { txs = await db.transactions.listForProperty(p.id); } catch {} } app.innerHTML = V.deals(u, p, txs); }
      else if (path === 'estates' && window.CODEV_CC) { app.innerHTML = await window.CODEV_CC.tab(); }
      else if (path === 'estate' && window.CODEV_CC) { app.innerHTML = await window.CODEV_CC.detail(arg ? decodeURIComponent(arg) : ''); }
      else { renderHome(false); return; }
    } catch (err) { app.innerHTML = sec('Something went wrong', err.message || 'Please try again.', ''); }
    adaptCovers();
    window.scrollTo(0, 0);
  }

  // ======================================================================
  // Developer services: subscriptions, advertising & checkout (with vouchers)
  // ======================================================================
  const coState = { billing: 'monthly', kind: null, item: null, voucher: null, custom: null, ref: null };
  const pkgPrice = (pkg, billing) => { if (!pkg || pkg.monthly == null) return null; const b = CFG.BILLING[billing] || CFG.BILLING.monthly; return Math.round(pkg.monthly * b.mult * (1 - b.disc)); };
  const voucherFor = (code) => (CFG.VOUCHERS || []).find(v => v.code.toUpperCase() === String(code || '').trim().toUpperCase());
  function calcVoucher(base, code, kind) {
    const v = voucherFor(code); if (!v) return { ok: false, msg: 'That code isn’t valid or has expired.' };
    if (v.scope && v.scope !== kind) return { ok: false, msg: 'This code doesn’t apply to this purchase.' };
    let d = 0, note = v.label;
    if (v.type === 'percent') d = Math.round(base * v.value / 100);
    else if (v.type === 'fixed') d = Math.min(base, v.value);
    else if (v.type === 'adtrial') d = base;
    else if (v.type === 'freeperiod') { d = base; note = v.label + ' — free now, converts to paid after ' + v.value + ' days'; }
    d = Math.max(0, Math.min(base, d));                       // never negative, never beyond the price
    return { ok: true, discount: d, total: Math.max(0, base - d), note, voucher: v };
  }
  function coTotals() {
    const k = coState.kind, item = coState.item; let base = 0;
    if (k === 'subscription') base = item.free ? 0 : (pkgPrice(item, coState.billing) || 0);
    else if (k === 'advertising') base = item.fee || 0;
    else base = (coState.custom && coState.custom.amount) || 0;
    let discount = 0, total = base, note = '';
    if (coState.voucher) { const c = calcVoucher(base, coState.voucher, k); if (c.ok) { discount = c.discount; total = c.total; note = c.note; } }
    return { base, discount, total, note };
  }
  const coRef = () => 'CDV-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
  const canTransact = () => !!me() && !needsApproval();
  function requireApproved() { if (canTransact()) return true; if (!me()) eoiChooser(true); else toast('Your account is pending approval — we’ll be in touch.'); return false; }

  // ---- Help Center / FAQ (public; content is admin-tunable via platform_settings) ----
  V.faq = async function (arg) {
    let data; try { data = await db.settings.getFaq(); } catch (e) { data = null; }
    if (!data || !data.length) data = CFG.FAQ_DEFAULT;
    const total = data.reduce((n, c) => n + ((c.qa && c.qa.length) || 0), 0);
    const rail = data.map(c => `<a href="#/faq/${esc(c.id)}" class="faq-chip">${esc(c.t)}</a>`).join('');
    const cats = data.map((c, ci) => {
      const items = (c.qa || []).map(qa => {
        const q = (qa && qa[0]) || '', a = (qa && qa[1]) || '';
        const text = (q + ' ' + a).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
        return `<details class="faq-qa" data-text="${esc(text)}"><summary><span class="faq-qm">Q</span><span class="faq-qt">${esc(q)}</span><span class="faq-chev" aria-hidden="true">⌄</span></summary><div class="faq-a">${a}</div></details>`;
      }).join('');
      return `<section class="faq-cat" id="faqc-${esc(c.id)}"><div class="faq-cat-h"><span class="faq-no">${String(ci + 1).padStart(2, '0')}</span><h2>${esc(c.t)}</h2></div>${c.sub ? `<p class="faq-sub">${esc(c.sub)}</p>` : ''}${items}</section>`;
    }).join('');
    return `
    <section class="hero"><div class="wrap" style="padding:52px 22px 30px;text-align:left">
      <span class="eyebrow" style="letter-spacing:.12em">Help Center · FAQ</span>
      <h1 style="font-size:clamp(26px,4vw,42px);line-height:1.08;margin:12px 0 10px">Questions, answered.</h1>
      <p class="muted" style="font-size:16px;max-width:60ch;margin:0 0 18px">Everything you need to know about co-developing, buying and listing property with CoDev — organised by topic. Search, or pick a category.</p>
      <div class="faq-search"><span class="faq-si">🔍</span><input id="faqSearch" type="search" placeholder="Search — e.g. reserve, fees, title, C of O…" oninput="CODEVAPP.faqFilter(this.value)" autocomplete="off" aria-label="Search the FAQ"></div>
    </div></section>
    <div class="faq-railwrap"><div class="wrap faq-rail">${rail}</div></div>
    <section class="wrap" style="padding:14px 22px 40px">
      <div class="faq-count" id="faqCount" data-total="${total}" data-topics="${data.length}"><b>${total}</b> questions across ${data.length} topics</div>
      <div id="faqCats">${cats}</div>
      <p class="faq-none" id="faqNone" style="display:none">No questions match that search. <a href="#" onclick="document.getElementById('faqSearch').value='';CODEVAPP.faqFilter('');return false" style="color:var(--bronze)">Clear the search</a>.</p>
      <div class="faq-note"><b>A note on returns &amp; due diligence.</b> CoDev does not offer or guarantee returns — all property investment carries risk, and this is general information, not financial or legal advice. Always carry out independent checks with a qualified Nigerian property lawyer and a registered surveyor before you commit.</div>
      <div class="center" style="margin:24px 0 4px"><p class="muted" style="margin:0 0 10px">Didn't find your answer?</p><a class="btn" href="mailto:hello@codevproperty.com">Contact support</a> <a class="btn" href="#/opportunities">See live developments →</a></div>
    </section>`;
  };
  function faqFilter(term) {
    term = (term || '').trim().toLowerCase();
    const qs = Array.prototype.slice.call(document.querySelectorAll('.faq-qa'));
    let shown = 0;
    qs.forEach(d => { const hit = !term || (d.getAttribute('data-text') || '').indexOf(term) !== -1; d.style.display = hit ? '' : 'none'; if (hit) shown++; d.open = !!term && hit; });
    document.querySelectorAll('.faq-cat').forEach(s => { const any = Array.prototype.slice.call(s.querySelectorAll('.faq-qa')).some(d => d.style.display !== 'none'); s.style.display = any ? '' : 'none'; });
    const none = document.getElementById('faqNone'); if (none) none.style.display = shown ? 'none' : 'block';
    const cnt = document.getElementById('faqCount');
    if (cnt) cnt.innerHTML = term ? ('<b>' + shown + '</b> result' + (shown === 1 ? '' : 's') + ' for “' + esc(term) + '”') : ('<b>' + cnt.dataset.total + '</b> questions across ' + cnt.dataset.topics + ' topics');
  }

  // Public developer-services page ("List. Promote. Sell.")
  V.developers = function (u) {
    const P = CFG.PACKAGES, A = CFG.ADVERTISING, J = CFG.JOURNEY, BL = CFG.BILLING, b = coState.billing || 'monthly';
    const priceCell = (pkg) => {
      if (pkg.bespoke) return '<div class="serif" style="font-size:25px;color:var(--navy)">Bespoke</div><div class="tiny muted">Let’s talk</div>';
      if (pkg.free) return '<div class="serif" style="font-size:25px;color:var(--navy)">Free</div><div class="tiny muted">Approved partners · 90 days</div>';
      const pr = pkgPrice(pkg, b);
      return `<div class="serif" style="font-size:25px;color:var(--navy)">${fmtN(pr)}<span class="tiny muted" style="font-size:12px"> ${BL[b].suffix}</span></div>${b !== 'monthly' ? `<div class="tiny muted">${fmtN(pkg.monthly)}/mo · save ${Math.round(BL[b].disc * 100)}%</div>` : ''}`;
    };
    return `
    <section class="hero"><div class="wrap" style="padding:56px 22px 46px;text-align:left">
      <span class="eyebrow" style="letter-spacing:.12em">For developers · List. Promote. Sell.</span>
      <h1 style="font-size:clamp(28px,4.6vw,46px);line-height:1.08;margin:12px 0 12px">List. Promote. <em style="color:var(--bronze2);font-style:italic">Sell.</em></h1>
      <p class="muted" style="font-size:17px;max-width:62ch;margin:0 0 20px">Connect your developments with local and diaspora buyers through CoDev — a governed marketplace with verification, escrow-controlled milestones and an audience of qualified capital.</p>
      <div class="row" style="justify-content:flex-start;gap:10px">
        <button class="btn primary" onclick="CODEVAPP.devStart('list')">List Your Properties — from ₦15,000/mo</button>
        <button class="btn" onclick="CODEVAPP.devStart('ads')">Advertise With Us</button></div>
    </div></section>

    <section id="plansSec" class="wrap" style="padding:40px 22px">
      <div class="center" style="max-width:680px;margin:0 auto 10px"><span class="eyebrow">Subscription packages</span>
        <h2 style="margin:4px 0 6px;font-size:28px">Choose a plan that fits your pipeline</h2>
        <p class="muted" style="margin:0">Prices exclude applicable taxes. Quarterly saves 10%, annual saves 20%.</p></div>
      <div class="center" style="margin:0 0 18px">${['monthly', 'quarterly', 'annual'].map(k => `<button class="btn sm ${b === k ? 'primary' : ''}" style="margin:0 3px" onclick="CODEVAPP.devBilling('${k}')">${BL[k].label}</button>`).join('')}</div>
      <div class="grid g3 pkg-grid">
        ${P.map(pkg => `<div class="card pad pkg${pkg.popular ? ' pkg-pop' : ''}">
          ${pkg.popular ? '<span class="badge verified" style="position:absolute;top:12px;right:12px">Most popular</span>' : ''}
          ${pkg.badge ? `<span class="tiny" style="color:var(--bronze);font-weight:700;letter-spacing:.04em;text-transform:uppercase">${esc(pkg.badge)}</span>` : ''}
          <h3 style="margin:2px 0 4px;font-size:20px">${esc(pkg.name)}</h3>
          <div style="margin:2px 0 8px;min-height:50px">${priceCell(pkg)}</div>
          <p class="tiny muted" style="min-height:34px">${esc(pkg.blurb)}</p>
          <ul class="pkg-feats">${pkg.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
          <button class="btn ${pkg.popular ? 'primary' : ''}" style="width:100%;margin-top:12px" onclick="CODEVAPP.choosePlan('${pkg.id}')">${pkg.bespoke ? 'Contact sales' : pkg.free ? 'Apply for pilot' : 'Choose ' + esc(pkg.name)}</button>
        </div>`).join('')}
      </div>
    </section>

    <section id="adsSec" class="wrap" style="padding:8px 22px 40px">
      <div class="center" style="max-width:680px;margin:0 auto 14px"><span class="eyebrow">Advertising &amp; add-ons</span>
        <h2 style="margin:4px 0 6px;font-size:28px">Boost visibility and reach buyers faster</h2></div>
      <div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table style="width:100%;font-size:14px">
        <thead><tr><th style="text-align:left">Service</th><th>Duration</th><th style="text-align:right">Fee</th><th></th></tr></thead>
        <tbody>${A.map(ad => `<tr><td>${esc(ad.name)}</td><td class="tiny muted" style="text-align:center;white-space:nowrap">${ad.days ? ad.days + ' days' : (ad.onrequest ? 'Bespoke' : 'Campaign')}</td><td style="text-align:right;white-space:nowrap">${ad.onrequest ? 'On request' : (ad.from ? 'from ' : '') + fmtN(ad.fee)}</td><td style="text-align:right"><button class="btn sm" onclick="CODEVAPP.buyAd('${ad.id}')">${ad.onrequest ? 'Enquire' : 'Buy'}</button></td></tr>`).join('')}</tbody>
      </table></div></div>
      <p class="tiny muted" style="margin-top:8px">Standalone add-ons can be purchased by approved developers. Future advertising customers may include banks, mortgage providers, insurers and professional services firms.</p>
    </section>

    <section class="wrap" style="padding:8px 22px 40px"><div class="card pad">
      <span class="eyebrow">How it works</span><h2 style="margin:4px 0 14px;font-size:24px">From interest to live listings in 10 steps</h2>
      <div class="grid g2">${J.map((s, i) => `<div class="row" style="gap:12px;align-items:flex-start;margin-bottom:8px"><span class="step-n">${i + 1}</span><div><b style="color:var(--navy)">${esc(s[0])}</b><div class="tiny muted">${esc(s[1])}</div></div></div>`).join('')}</div>
      <p class="tiny muted" style="margin-top:10px">Payment or a free package never bypasses developer qualification, listing approval or due diligence. Existing deal rooms and buyer transactions are preserved.</p>
    </div></section>

    <section class="wrap" style="padding:8px 22px 52px"><div class="card pad center" style="background:var(--soft)">
      <span class="eyebrow">Ready to grow?</span><h2 style="margin:6px 0 8px;font-size:24px">Put your developments in front of qualified buyers</h2>
      <p class="muted" style="max-width:560px;margin:0 auto 14px">Have a voucher or complimentary code? Apply it at checkout to reveal your revised total — including full-waiver pilot access.</p>
      <div class="row" style="justify-content:center;gap:10px"><button class="btn primary" onclick="CODEVAPP.devStart('list')">Choose a plan</button><a class="btn" href="#/opportunities">See live developments →</a></div>
    </div></section>`;
  };

  function devStart(which) { const el = document.getElementById(which === 'ads' ? 'adsSec' : 'plansSec'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }
  function devBilling(k) { if (CFG.BILLING[k]) { coState.billing = k; app.innerHTML = V.developers(me()); const s = document.getElementById('plansSec'); if (s) s.scrollIntoView({ behavior: 'instant' in document.documentElement.style ? 'instant' : 'auto' }); } }
  function choosePlan(id) { const pkg = CFG.PACKAGES.find(p => p.id === id); if (!pkg) return; if (pkg.bespoke) return contactSales('Enterprise package'); if (!requireApproved()) return; openCheckout({ kind: 'subscription', item: pkg, billing: coState.billing }); }
  function buyAd(id) { const ad = CFG.ADVERTISING.find(a => a.id === id); if (!ad) return; if (ad.onrequest) return contactSales(ad.name); if (!requireApproved()) return; openCheckout({ kind: 'advertising', item: ad }); }
  function contactSales(topic) { eoiModal('Talk to us', `<p class="muted" style="margin-top:0">For <b>${esc(topic)}</b>, our team will tailor a package for you.</p><p class="small">Email <a href="mailto:hello@codevproperty.com">hello@codevproperty.com</a> or submit your developer interest and we’ll reach out.</p><button class="btn primary" style="width:100%" onclick="CODEVAPP.developerInterest()">Submit developer interest</button>`); }

  // Reusable checkout — subscription, advertising, or a one-off payment ({custom:{label,amount,id,sub}})
  function openCheckout(spec) {
    coState.kind = spec.kind; coState.item = spec.item || null; coState.custom = spec.custom || null;
    coState.billing = spec.billing || coState.billing; coState.voucher = null; coState.ref = coRef();
    coRender(); $('#authModal').classList.add('show');
  }
  function coRender(msg) {
    const k = coState.kind, item = coState.item; let name = '', sub = '';
    if (k === 'subscription') { name = item.name + ' plan'; sub = item.free ? 'Complimentary — approval required' : CFG.BILLING[coState.billing].label + ' billing'; }
    else if (k === 'advertising') { name = item.name; sub = item.days ? item.days + '-day placement' : 'Campaign'; }
    else { name = (coState.custom && coState.custom.label) || 'Payment'; sub = (coState.custom && coState.custom.sub) || ''; }
    const t = coTotals();
    const billingToggle = (k === 'subscription' && !item.free) ? `<div class="row" style="gap:6px;margin:10px 0 2px">${['monthly', 'quarterly', 'annual'].map(bk => `<button class="btn sm ${coState.billing === bk ? 'primary' : ''}" onclick="CODEVAPP.coBilling('${bk}')">${CFG.BILLING[bk].label}</button>`).join('')}</div>` : '';
    const body = `
      <div class="card pad" style="margin-bottom:10px">
        <div class="spread"><b>${esc(name)}</b><span>${fmtN(t.base)}</span></div>
        <div class="tiny muted">${esc(sub)}</div>${billingToggle}</div>
      <div class="field"><label>Voucher / complimentary code (optional)</label>
        <div class="row" style="gap:6px"><input id="coVoucher" placeholder="Enter code" value="${esc(coState.voucher || '')}" style="flex:1" autocomplete="off"><button class="btn sm" onclick="CODEVAPP.coApplyVoucher()">Apply</button></div>
        ${coState.voucher ? (t.note ? `<div class="tiny" style="color:var(--green);margin-top:5px">✓ ${esc(t.note)} &nbsp;·&nbsp; −${fmtN(t.discount)}</div>` : `<div class="tiny" style="color:#b3402f;margin-top:5px">${esc(msg || 'That code isn’t valid.')}</div>`) : (msg ? `<div class="tiny" style="color:#b3402f;margin-top:5px">${esc(msg)}</div>` : '')}
      </div>
      <div class="spread" style="border-top:1px solid var(--line);padding-top:10px;margin-top:4px"><b>Total payable</b><b class="serif" style="font-size:22px;color:var(--bronze)">${fmtN(t.total)}</b></div>
      <p class="tiny muted" style="margin:4px 0 12px">Excludes applicable taxes.${k === 'subscription' && coState.billing !== 'monthly' ? ' Renews at the standard rate at the end of the term.' : ''}</p>
      ${coPayButtons(t.total)}
      <p class="tiny muted center" style="margin-top:10px">Order ref: <b style="font-family:monospace">${esc(coState.ref)}</b></p>`;
    $('#authTitle').textContent = 'Checkout'; $('#authBody').innerHTML = body; $('#authModal').classList.add('show');
  }
  function coPayButtons(total) {
    if (total <= 0) return `<button class="btn primary" style="width:100%" onclick="CODEVAPP.coActivate()">${coState.kind === 'subscription' && coState.item && coState.item.free ? 'Apply for complimentary access' : 'Activate — no payment needed'}</button>`;
    let btns = '';
    if (CFG.PAYMENTS.paystackPublicKey) btns += `<button class="btn primary" style="width:100%;margin-bottom:8px" onclick="CODEVAPP.coPayCard()">Pay ${fmtN(total)} securely</button>`;
    btns += `<button class="btn ${CFG.PAYMENTS.paystackPublicKey ? '' : 'primary'}" style="width:100%" onclick="CODEVAPP.coBankTransfer()">Pay by bank transfer</button>`;
    return btns;
  }
  function coBilling(k) { if (CFG.BILLING[k]) { coState.billing = k; coRender(); } }
  function coApplyVoucher() {
    const el = document.getElementById('coVoucher'); const code = el ? el.value.trim() : '';
    if (!code) { coState.voucher = null; return coRender(); }
    const base = coState.kind === 'subscription' ? (coState.item.free ? 0 : (pkgPrice(coState.item, coState.billing) || 0)) : coState.kind === 'advertising' ? (coState.item.fee || 0) : ((coState.custom && coState.custom.amount) || 0);
    const c = calcVoucher(base, code, coState.kind); coState.voucher = code; coRender(c.ok ? '' : c.msg);
  }
  async function coRecord(status, method, t) {
    const item = coState.item || {}; const cu = coState.custom || {};
    const o = { ref: coState.ref, kind: coState.kind, itemId: item.id || cu.id || null, itemName: item.name || cu.label || '', billing: coState.kind === 'subscription' ? coState.billing : null, baseAmount: t.base, voucherCode: coState.voucher || null, discount: t.discount, total: t.total, currency: CFG.PAYMENTS.currency, status, method, email: (me() && me().email) || '' };
    try { await db.orders.add(o); }
    catch (e) { try { const l = JSON.parse(localStorage.getItem('codev_orders_local') || '[]'); l.unshift(Object.assign({ created_at: new Date().toISOString() }, o)); localStorage.setItem('codev_orders_local', JSON.stringify(l)); } catch (_) {} }
  }
  async function coActivate() { const t = coTotals(); if (t.total > 0) return toast('A payment is required for this order.'); await coRecord('active', 'complimentary', t); coSuccess((coState.item && coState.item.free) ? 'Request received — your pilot access is pending admin approval. We’ll confirm shortly.' : 'Activated! Your ' + ((coState.item && coState.item.name) || 'order') + ' is confirmed.'); }
  function coBankTransfer() {
    const t = coTotals(), bk = CFG.PAYMENTS.bank;
    $('#authTitle').textContent = 'Bank transfer';
    $('#authBody').innerHTML = `<p class="muted" style="margin-top:0">Transfer <b>${fmtN(t.total)}</b> to the account below and quote your reference. Access is activated once CoDev confirms the transfer.</p>
      <div class="card pad"><div class="spread"><span class="tiny muted">Bank</span><b>${esc(bk.bankName || '— provided on invoice —')}</b></div><div class="spread"><span class="tiny muted">Account name</span><b>${esc(bk.accountName || 'CoDev Property')}</b></div><div class="spread"><span class="tiny muted">Account number</span><b>${esc(bk.accountNumber || '— provided on invoice —')}</b></div><div class="spread"><span class="tiny muted">Amount</span><b>${fmtN(t.total)}</b></div><div class="spread"><span class="tiny muted">Reference</span><b style="font-family:monospace">${esc(coState.ref)}</b></div></div>
      <button class="btn primary" style="width:100%;margin-top:12px" onclick="CODEVAPP.coConfirmTransfer()">I’ve made the transfer</button>
      <button class="btn" style="width:100%;margin-top:8px" onclick="CODEVAPP.coBack()">← Back</button>`;
  }
  async function coConfirmTransfer() { const t = coTotals(); await coRecord('pending', 'bank_transfer', t); coSuccess('Thanks! We’ve recorded your order (ref ' + coState.ref + '). CoDev will confirm your transfer and activate access shortly.'); }
  function coPayCard() {
    const t = coTotals(); if (!CFG.PAYMENTS.paystackPublicKey) return coBankTransfer();
    const email = (me() && me().email) || '';
    loadPaystack(function () {
      try {
        const h = window.PaystackPop.setup({ key: CFG.PAYMENTS.paystackPublicKey, email: email || 'payments@codevproperty.com', amount: Math.round(t.total * 100), currency: CFG.PAYMENTS.currency, ref: coState.ref,
          metadata: { custom_fields: [{ display_name: 'Item', variable_name: 'item', value: (coState.item && coState.item.name) || coState.kind }] },
          callback: function (resp) { coRecord('paid', 'card', t).then(function () { coSuccess('Payment received — thank you! Ref ' + (resp.reference || coState.ref) + '.'); }); },
          onClose: function () {} });
        h.openIframe();
      } catch (e) { toast('Payment couldn’t start — try bank transfer.'); coBankTransfer(); }
    });
  }
  function loadPaystack(cb) { if (window.PaystackPop) return cb(); const s = document.createElement('script'); s.src = 'https://js.paystack.co/v1/inline.js'; s.onload = cb; s.onerror = function () { toast('Couldn’t load the payment library — use bank transfer.'); coBankTransfer(); }; document.head.appendChild(s); }
  function coBack() { coRender(); }
  function coSuccess(msg) { $('#authTitle').textContent = 'Confirmed'; $('#authBody').innerHTML = `<div class="center" style="padding:8px 0"><div style="font-size:42px">✅</div><p style="margin:10px 0 16px">${esc(msg)}</p><button class="btn primary" onclick="CODEVAPP.closeAuth()">Done</button></div>`; }

  window.CODEVAPP = { openAuth, closeAuth, doSignin, doSignup, logout, submitProperty, submitDoc, stageDoc, enterDealRoom, logDeal, onTypeChange, addItemDev, delItemDev, itemSetDev, itemSizeDev, itemCoordsDev, postQuery, txUpload, express, submitQualify, qCurrency, legalInfo, confirmCode, resendCode, togglePass, addPhotos, removePhoto, setVideoUrl, addVideo, removeVideo, forgotFromSignin, forgotStart, doForgot, doReset, resendRecovery, signupContinue, filterOpps, openLightbox, lbNext, lbPrev, lbClose, addBrochure, saveDevProfile, viewBrochure, addDevDoc, viewDevDoc, addExtra, delExtra, extraSet, addExtraFile, devTxUnit, devTxAddPay, devTxPaySet, devTxDelPay, savePricing, saveEditListing, addEditMs, editMsSet, delEditMs, eoiChooser, developerInterest, buyerInterest, submitEoi, cc, ccPlain, copyListingLink, devStart, devBilling, choosePlan, buyAd, openCheckout, coBilling, coApplyVoucher, coActivate, coBankTransfer, coConfirmTransfer, coPayCard, coBack, faqFilter, _afterAuth: null };
  // Session timeout → clean logout + re-login prompt (fired by the data layer on an expired JWT).
  window.addEventListener('codev:session-expired', () => {
    renderAuthArea();
    const p = (location.hash || '#/').slice(2).split('/')[0];
    if (['list', 'investor', 'developer', 'account'].includes(p)) location.hash = '#/';
    openAuth('signin');
    toast('Your session timed out — please sign in again.');
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', () => { renderAuthArea(); route(); });
  renderAuthArea(); route();
})();
