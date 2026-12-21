/* Light Christmas decorations — gentle snow + a subtle string of twinkling lights
   + a small bow (left) and jingle bells (right) hanging from the top corners.
   Self-contained, framework-agnostic, pointer-events:none (never blocks the UI),
   respects prefers-reduced-motion. Safe to drop into any site; remove to revert. */
(function () {
  if (window.__xmasDecor) return; window.__xmasDecor = 1;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var BOW = '<svg viewBox="0 0 72 88" aria-hidden="true">'
    + '<line x1="36" y1="0" x2="36" y2="26" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>'
    + '<path d="M36 30 L28 84 L36 73 L44 84 Z" fill="#c79a4f"/>'
    + '<path d="M36 30 C16 13 5 36 20 41 C30 44 36 37 36 30 Z" fill="#d94b3a"/>'
    + '<path d="M36 30 C56 13 67 36 52 41 C42 44 36 37 36 30 Z" fill="#d94b3a"/>'
    + '<path d="M36 30 C24 24 16 30 20 41 Z" fill="#b5301f" opacity=".45"/>'
    + '<path d="M36 30 C48 24 56 30 52 41 Z" fill="#b5301f" opacity=".45"/>'
    + '<rect x="29" y="24" width="14" height="14" rx="5" fill="#b5892f"/>'
    + '<rect x="31" y="26" width="10" height="5" rx="2.5" fill="#d2a556"/></svg>';

  var bell = function (tx, ty) {
    return '<g transform="translate(' + tx + ',' + ty + ')">'
      + '<path d="M16 4 C9 4 5 11 5 21 C5 29 3 33 1 37 L31 37 C29 33 27 29 27 21 C27 11 23 4 16 4 Z" fill="#d2a556" stroke="#b5892f" stroke-width="1"/>'
      + '<path d="M16 4 C11 4 8 10 7.5 21 C7.5 28 6 32 4.5 36 L10 36 C9 31 9 25 9.5 20 C10 12 12.5 6 16 4 Z" fill="#e7c87b" opacity=".6"/>'
      + '<rect x="1" y="35.5" width="30" height="4.5" rx="2.2" fill="#c79a4f"/>'
      + '<circle cx="16" cy="43.5" r="3.4" fill="#b5892f"/>'
      + '<circle cx="16" cy="3.5" r="2.6" fill="#c79a4f"/></g>';
  };
  var BELLS = '<svg viewBox="0 0 70 90" aria-hidden="true">'
    + '<line x1="35" y1="0" x2="22" y2="18" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>'
    + '<line x1="35" y1="0" x2="48" y2="18" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>'
    + bell(6, 18) + bell(34, 24)
    + '<path d="M35 16 L29 30 L35 25 L41 30 Z" fill="#c0392b"/>'
    + '<path d="M35 16 C27 11 22 18 26 25 C31 27 35 21 35 16 Z" fill="#d94b3a"/>'
    + '<path d="M35 16 C43 11 48 18 44 25 C39 27 35 21 35 16 Z" fill="#d94b3a"/>'
    + '<rect x="31" y="12" width="8" height="8" rx="3" fill="#a5281b"/></svg>';

  var css = ''
    + '#xmasSnow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147482000}'
    + '#xmasLights{position:fixed;top:0;left:0;right:0;height:17px;pointer-events:none;z-index:2147482001;'
      + 'display:flex;justify-content:space-around;align-items:flex-start;padding:0 10px}'
    + '#xmasLights:before{content:"";position:absolute;top:0;left:0;right:0;height:1px;'
      + 'background:linear-gradient(90deg,transparent,rgba(255,255,255,.28) 8%,rgba(255,255,255,.28) 92%,transparent)}'
    + '#xmasLights i{position:relative;width:7px;height:7px;margin-top:9px;border-radius:50%;'
      + 'box-shadow:0 0 7px 1.5px currentColor;animation:xmasTw 2.6s ease-in-out infinite}'
    + '#xmasLights i:before{content:"";position:absolute;left:50%;top:-9px;width:1px;height:9px;'
      + 'transform:translateX(-50%);background:rgba(255,255,255,.3)}'
    + '.xmasOrn{position:fixed;top:4px;width:46px;pointer-events:none;z-index:2147482002;'
      + 'transform-origin:50% 0;animation:xmasSway 4.6s ease-in-out infinite;'
      + 'filter:drop-shadow(0 2px 3px rgba(0,0,0,.28))}'
    + '.xmasOrnL{left:8px} .xmasOrnR{right:8px;animation-delay:-2.3s}'
    + '.xmasOrn svg{width:100%;height:auto;display:block}'
    + '@keyframes xmasTw{0%,100%{opacity:.38}50%{opacity:1}}'
    + '@keyframes xmasSway{0%,100%{transform:rotate(-3.5deg)}50%{transform:rotate(3.5deg)}}'
    + '@media(max-width:560px){.xmasOrn{width:34px}}'
    + '@media(prefers-reduced-motion:reduce){#xmasLights i{animation:none;opacity:.8}.xmasOrn{animation:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function mount() {
    var body = document.body; if (!body) { return setTimeout(mount, 60); }

    /* ---- string of lights along the very top ---- */
    var lights = document.createElement('div'); lights.id = 'xmasLights'; lights.setAttribute('aria-hidden', 'true');
    var colors = ['#e74c3c', '#f1c40f', '#2ecc71', '#ffffff', '#3aa0ff', '#d2a556'];
    function buildLights() {
      var n = Math.max(9, Math.min(40, Math.round(innerWidth / 44))); var h = '';
      for (var i = 0; i < n; i++) {
        var c = colors[i % colors.length];
        h += '<i style="color:' + c + ';background:' + c + ';animation-delay:' + ((i % 6) * 0.42).toFixed(2) + 's"></i>';
      }
      lights.innerHTML = h;
    }
    buildLights(); body.appendChild(lights);

    /* ---- corner ornaments: bow (left) + bells (right) ---- */
    var ol = document.createElement('div'); ol.className = 'xmasOrn xmasOrnL'; ol.setAttribute('aria-hidden', 'true'); ol.innerHTML = BOW;
    var orr = document.createElement('div'); orr.className = 'xmasOrn xmasOrnR'; orr.setAttribute('aria-hidden', 'true'); orr.innerHTML = BELLS;
    body.appendChild(ol); body.appendChild(orr);

    /* ---- gentle snow ---- */
    var cv = document.createElement('canvas'); cv.id = 'xmasSnow'; cv.setAttribute('aria-hidden', 'true');
    body.appendChild(cv);
    var ctx = cv.getContext('2d'), W, H, flakes = [];
    function size() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
    size();
    var N = Math.min(70, Math.round(innerWidth / 17));
    for (var i = 0; i < N; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 2 + 0.7, s: Math.random() * 0.55 + 0.22, d: Math.random() * Math.PI * 2 });
    var rt;
    addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { size(); buildLights(); }, 200); });

    function paint() {
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = (i % 8 === 0) ? '#d2a556' : '#ffffff'; ctx.fill();
        f.y += f.s; f.x += Math.sin(f.d) * 0.3; f.d += 0.01;
        if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
      }
      requestAnimationFrame(paint);
    }
    if (!reduce) { paint(); }
    else { ctx.globalAlpha = 0.5; for (var j = 0; j < flakes.length; j++) { var g = flakes[j]; ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2); ctx.fillStyle = (j % 8 === 0) ? '#d2a556' : '#fff'; ctx.fill(); } }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
