/* Light Christmas decorations — gentle snow + a subtle string of twinkling lights.
   Self-contained, framework-agnostic, pointer-events:none (never blocks the UI),
   respects prefers-reduced-motion. Safe to drop into any site's <head>/<body>. */
(function () {
  if (window.__xmasDecor) return; window.__xmasDecor = 1;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    + '@keyframes xmasTw{0%,100%{opacity:.38}50%{opacity:1}}'
    + '@media(prefers-reduced-motion:reduce){#xmasLights i{animation:none;opacity:.8}}';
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
