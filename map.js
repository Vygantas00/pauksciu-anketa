'use strict';
// Offline map picker. Generated from the approved test map; data/map.json is made by scripts/make_map.py.
const MapPicker = (() => {
  const VIEW_KEY = 'birds.mapview.v1';   // remembers where the team last saved a spot
  const box = document.createElement('div');
  box.id = 'mapBox'; box.hidden = true;
  box.innerHTML = `<canvas></canvas>
    <div class="map-head"><span id="mapTitle"></span><button type="button" id="mapClose" aria-label="Uždaryti">✕</button></div>
    <div class="map-side"><button type="button" id="mapIn" aria-label="Priartinti">+</button><button type="button" id="mapOut" aria-label="Nutolinti">−</button></div>
    <button type="button" id="mapMe">Rasti mane</button>
    <div class="map-panel"><div id="mapXy"></div><div id="mapWarn"></div>
      <div id="mapRow"><button type="button" id="mapCancel">Atšaukti</button><button type="button" id="mapOk">Naudoti šią vietą</button></div></div>
    <div class="map-credit">© OpenStreetMap bendraautoriai</div>`;
  document.body.append(box);
  const cv = box.querySelector('canvas'), ctx = cv.getContext('2d'), $ = (id) => document.getElementById(id);
  let D, kx, ky = 111320, W, H, cells, view, pin = null, draft = null, me = null, frame = 0, onSave, loading, last = null, closing = false;

  // WGS84 -> LKS-94 (EPSG:3346)
  function lks(lat, lon) {
    const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), ep = e2 / (1 - e2), k0 = .9998, r = Math.PI / 180;
    const p = lat * r, s = Math.sin(p), c = Math.cos(p);
    const N = a / Math.sqrt(1 - e2 * s * s), T = Math.tan(p) ** 2, C = ep * c * c, A = (lon - 24) * r * c;
    const M = a * ((1 - e2/4 - 3*e2*e2/64 - 5*e2**3/256) * p - (3*e2/8 + 3*e2*e2/32 + 45*e2**3/1024) * Math.sin(2*p)
      + (15*e2*e2/256 + 45*e2**3/1024) * Math.sin(4*p) - (35*e2**3/3072) * Math.sin(6*p));
    const east = 500000 + k0 * N * (A + (1-T+C)*A**3/6 + (5-18*T+T*T+72*C-58*ep)*A**5/120);
    const north = k0 * (M + N * Math.tan(p) * (A*A/2 + (5-T+9*C+4*C*C)*A**4/24 + (61-58*T+T*T+600*C-330*ep)*A**6/720));
    return { x: Math.round(north), y: Math.round(east) };
  }

  // world units are metres from the south-west corner, y pointing down
  const wx = u => u * 1e-5 * kx, wy = v => (D.size[1] - v) * 1e-5 * ky;
  const toWorld = (lat, lon) => [(lon - D.origin[0]) * kx, (D.size[1] * 1e-5 - (lat - D.origin[1])) * ky];
  const toGeo = (x, y) => [D.origin[1] + D.size[1] * 1e-5 - y / ky, D.origin[0] + x / kx];
  function decode(a) { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i+1]; o.push([wx(x), wy(y)]); } return o; }
  const area2 = p => p.reduce((s, q, i) => { const n = p[(i+1) % p.length]; return s + q[0]*n[1] - n[0]*q[1]; }, 0);

  const CELL = 4000, AREAS = ['meadow','residential','forest','wetland','water'];
  function build() {
    cells = new Map();
    const cell = (pts) => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of pts) { a = Math.min(a,x); b = Math.min(b,y); c = Math.max(c,x); d = Math.max(d,y); }
      const k = Math.floor((a+c)/2/CELL) + ',' + Math.floor((b+d)/2/CELL);
      let g = cells.get(k); if (!g) cells.set(k, g = { box: [a,b,c,d], paths: {} });
      else g.box = [Math.min(g.box[0],a), Math.min(g.box[1],b), Math.max(g.box[2],c), Math.max(g.box[3],d)];
      return g;
    };
    const add = (path, pts) => pts.forEach(([x,y], i) => i ? path.lineTo(x,y) : path.moveTo(x,y));
    for (const [name, list] of Object.entries(D.layers)) for (const item of list) {
      if (item.r) {                                   // multipolygon with holes
        const rs = item.r.map(decode), g = cell(rs.flat()), p = new Path2D();
        rs.forEach(r => add(p, r)); (g.paths[name + '*'] ||= []).push(p);
      } else {
        let pts = decode(item);
        if (AREAS.includes(name) && area2(pts) < 0) pts.reverse();
        add(cell(pts).paths[name] ||= new Path2D(), pts);
      }
    }
  }

  const FILL = { meadow:'#e6eccd', residential:'#e6dfd2', forest:'#bfd5a6', wetland:'#d0e1d4', water:'#9cc7de' };
  // [layer, colour, width px, show from scale (px per metre), casing colour, dash] - roads kept quiet on purpose
  const LINES = [['ditch','#9dc3d6',.8,.1], ['stream','#8bbbd6',1.2,.03], ['river','#8bbbd6',2.5,0], ['rail','#8c887e',1.3,0,null,[8,5]],
    ['path','#b5a48e',.8,.09,null,[4,3]], ['track','#c0ae91',.8,.05], ['service','#c4bfb2',.9,.15], ['minor','#b7b1a2',1.2,.035],
    ['mid','#aaa393',1.8,0], ['major','#a39a86',2.6,0]];

  function draw() {
    frame = 0;
    const dpr = devicePixelRatio || 1, { s, x, y } = view;
    ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,cv.width,cv.height);
    ctx.setTransform(dpr*s, 0, 0, dpr*s, dpr*(W/2 - x*s), dpr*(H/2 - y*s));
    const vis = [...cells.values()].filter(({box:b}) => b[2] > x - W/2/s && b[0] < x + W/2/s && b[3] > y - H/2/s && b[1] < y + H/2/s);
    for (const n of AREAS) { ctx.fillStyle = FILL[n]; for (const g of vis) {
      if (g.paths[n]) ctx.fill(g.paths[n]);
      for (const p of g.paths[n + '*'] || []) ctx.fill(p, 'evenodd');
    } }
    ctx.lineCap = ctx.lineJoin = 'round';
    const thin = Math.min(1, Math.max(.25, Math.sqrt(s/.08)));   // thinner roads when zoomed out
    const stroke = (n, color, width, dash) => { ctx.strokeStyle = color; ctx.lineWidth = width*thin/s; ctx.setLineDash((dash || []).map(v => v/s));
      for (const g of vis) if (g.paths[n]) ctx.stroke(g.paths[n]); };
    for (const [n, color, w, min, casing, dash] of LINES) if (s >= min) { if (casing) stroke(n, casing, w + 1.6/thin); stroke(n, color, w, dash); }
    ctx.setLineDash([]);
    const border = new Path2D();
    for (const l of D.outline) decode(l).forEach(([px,py], i) => i ? border.lineTo(px,py) : border.moveTo(px,py));
    ctx.strokeStyle = 'rgba(190,30,90,.25)'; ctx.lineWidth = 9/s; ctx.stroke(border);
    ctx.strokeStyle = '#be1e5a'; ctx.lineWidth = 2.5/s; ctx.stroke(border);
    const state = new Path2D();
    for (const l of D.state) decode(l).forEach(([px,py], i) => i ? state.lineTo(px,py) : state.moveTo(px,py));
    ctx.strokeStyle = '#fffdf6'; ctx.lineWidth = 6/s; ctx.stroke(state);
    ctx.strokeStyle = '#33261f'; ctx.lineWidth = 3/s; ctx.setLineDash([12/s,4/s,3/s,4/s]); ctx.stroke(state); ctx.setLineDash([]);

    ctx.setTransform(dpr,0,0,dpr,0,0);
    const scr = (px, py) => [(px - x)*s + W/2, (py - y)*s + H/2];
    ctx.textAlign = 'center'; ctx.lineWidth = 3.5; ctx.strokeStyle = '#fffdf6'; ctx.fillStyle = '#1f261c';
    const used = [];
    for (const [name, u, v, rank] of D.places) {
      if (s < [0, .018, .06][rank]) continue;
      const [px, py] = scr(wx(u), wy(v)); if (px < 0 || px > W || py < 0 || py > H) continue;
      ctx.font = `${rank ? 500 : 700} ${[17,13,12][rank]}px system-ui`;
      const w = ctx.measureText(name).width / 2 + 3, box = [px-w, py-12, px+w, py+4];
      if (used.some(o => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
      used.push(box); ctx.strokeText(name, px, py); ctx.fillText(name, px, py);
    }
    if (me) { const [px,py] = scr(...toWorld(me.lat, me.lon)); ctx.beginPath(); ctx.arc(px,py,8,0,7); ctx.fillStyle = '#1769e0'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.fill(); ctx.stroke(); }
    for (const [spot, colour] of [[offersLast() ? last : null, '#8a8677'], [draft ? null : pin, '#2e7d32'], [draft, '#d3302f']]) if (spot) { const [px,py] = scr(...toWorld(spot.lat, spot.lon)); ctx.beginPath(); ctx.moveTo(px,py);
      ctx.bezierCurveTo(px-6,py-10,px-13,py-17,px-13,py-25); ctx.arc(px,py-25,13,Math.PI,0); ctx.bezierCurveTo(px+13,py-17,px+6,py-10,px,py);
      ctx.fillStyle = colour; ctx.strokeStyle = '#222'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(px,py-25,5,0,7); ctx.fillStyle = '#fff'; ctx.fill(); }
  }
  const redraw = () => { frame ||= requestAnimationFrame(draw); };

  const inRings = (lon, lat, rings) => { let c = false; const x = (lon - D.origin[0])*1e5, y = (lat - D.origin[1])*1e5;
    for (const r of rings) { let px = 0, py = 0, p = []; for (let i = 0; i < r.length; i += 2) p.push([px += r[i], py += r[i+1]]);
      for (let i = 1; i < p.length; i++) { const [x1,y1] = p[i-1], [x2,y2] = p[i]; if ((y1 > y) !== (y2 > y) && x < (x2-x1)*(y-y1)/(y2-y1) + x1) c = !c; } }
    return c; };

  const clampS = s => Math.min(3, Math.max(.006, s));
  function zoom(f, px = W/2, py = H/2) {
    const s = clampS(view.s * f), dx = px - W/2, dy = py - H/2;
    view.x += dx/view.s - dx/s; view.y += dy/view.s - dy/s; view.s = s; redraw(); save();
  }

  const ptr = new Map(); let moved = 0, multi = false;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); if (!ptr.size) { moved = 0; multi = false; } ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size > 1) multi = true; });
  cv.addEventListener('pointermove', e => {
    const old = ptr.get(e.pointerId); if (!old) return;
    const before = [...ptr.values()].map(p => [...p]);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    const after = [...ptr.values()];
    moved += Math.hypot(e.clientX - old[0], e.clientY - old[1]);
    const mid = a => [(a[0][0] + (a[1] || a[0])[0])/2, (a[0][1] + (a[1] || a[0])[1])/2];
    const m0 = mid(before), m1 = mid(after);
    view.x -= (m1[0]-m0[0])/view.s; view.y -= (m1[1]-m0[1])/view.s;
    if (after.length > 1) {
      const d = a => Math.hypot(a[0][0]-a[1][0], a[0][1]-a[1][1]);
      if (d(before) > 0) zoom(d(after)/d(before), ...m1);
    }
    redraw();
  });
  function up(e) {
    if (!ptr.delete(e.pointerId) || ptr.size) return;
    if (e.type === 'pointerup' && !multi && moved < 10) {
      const [lat, lon] = toGeo(view.x + (e.clientX - W/2)/view.s, view.y + (e.clientY - H/2)/view.s);
      draft = { lat, lon }; panel(); redraw();
    }
    save();
  }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); }, { passive: false });

  const save = () => {};   // the view is stored only when a spot is saved

  // With nothing chosen yet, the main button offers the place used for the previous bird.
  const offersLast = () => !draft && !pin && !!last;
  const when = (iso) => {
    const d = new Date(iso), p = (n) => String(n).padStart(2, '0'), today = d.toDateString() === new Date().toDateString();
    return `${today ? '' : `${p(d.getMonth() + 1)}-${p(d.getDate())} `}${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  function panel() {
    const spot = draft || pin;
    $('mapOk').disabled = !draft && !offersLast();
    $('mapOk').textContent = offersLast() ? 'Ta pati vieta' : 'Naudoti šią vietą';
    if (offersLast()) {
      $('mapXy').textContent = `Paskutinė vieta: ${last.title}, ${when(last.at)}. Jei vieta kita, palieskite žemėlapį.`;
      $('mapWarn').textContent = '';
      return;
    }
    if (!spot) { $('mapXy').textContent = 'Palieskite žemėlapį, kad pažymėtumėte vietą.'; $('mapWarn').textContent = ''; return; }
    const k = lks(spot.lat, spot.lon);
    $('mapXy').textContent = `${draft ? '' : '✓ Išsaugota. '}LKS-94: X ${k.x}  Y ${k.y}`;
    $('mapWarn').textContent = D.areas.some(([, r]) => inRings(spot.lon, spot.lat, r)) ? '' : 'Dėmesio: vieta yra už varžybų teritorijos ribų.';
  }
  function resize() { if (box.hidden || !D) return; const dpr = devicePixelRatio || 1; W = cv.clientWidth; H = cv.clientHeight; cv.width = W*dpr; cv.height = H*dpr; if (view) redraw(); }
  addEventListener('resize', resize);

  const data = () => loading ||= fetch('data/map.json').then((r) => r.json()).then((d) => {
    D = d; kx = 111320 * Math.cos((D.origin[1] + D.size[1]*5e-6) * Math.PI/180); build();
  }).catch((e) => { loading = null; throw e; });

  const stored = () => { try { return JSON.parse(localStorage.getItem(VIEW_KEY)); } catch (e) { return null; } };

  function show() {
    W = cv.clientWidth; H = cv.clientHeight;
    const last = stored();
    const whole = Math.min(W / wx(D.size[0]), (H - 200) / (D.size[1]*1e-5*ky)) * .95;
    view = last ? { ...last } : { x: wx(D.size[0])/2, y: D.size[1]*1e-5*ky/2, s: whole };
    if (pin) { [view.x, view.y] = toWorld(pin.lat, pin.lon); view.s = Math.max(view.s, .1); }
    resize(); panel(); redraw();
  }
  function hide() { box.hidden = true; document.body.classList.remove('map-open'); }
  // The phone's Back button closes the map instead of leaving the app.
  const close = () => { if (!closing) { closing = true; history.back(); } };   // a double tap must not leave the app
  addEventListener('popstate', () => { if (!box.hidden) hide(); });

  function open({ title, point, last: previous, save: done }) {
    closing = false; last = previous && previous.x ? previous : null; $('mapOk').disabled = true;
    pin = point || null; draft = null; onSave = done;
    $('mapTitle').textContent = title; $('mapXy').textContent = 'Įkeliamas žemėlapis…'; $('mapWarn').textContent = '';
    box.hidden = false; document.body.classList.add('map-open'); history.pushState({ map: 1 }, '');
    data().then(show).catch(() => { $('mapXy').textContent = 'Nepavyko įkelti žemėlapio. Atidarykite programą su internetu.'; });
  }

  $('mapIn').onclick = () => zoom(1.6); $('mapOut').onclick = () => zoom(1/1.6);
  $('mapClose').onclick = close; $('mapCancel').onclick = close;
  $('mapOk').onclick = () => {
    if (closing) return;
    if (offersLast()) { onSave({ lat: last.lat, lon: last.lon, x: last.x, y: last.y }); close(); return; }
    if (!draft) return;
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (e) { /* storage unavailable */ }
    const k = lks(draft.lat, draft.lon);
    onSave({ lat: +draft.lat.toFixed(6), lon: +draft.lon.toFixed(6), x: k.x, y: k.y });
    close();
  };
  $('mapMe').onclick = () => {
    if (!isSecureContext || !navigator.geolocation) { $('mapWarn').textContent = 'Vietos nustatymas veikia tik saugiu adresu (https).'; return; }
    $('mapWarn').textContent = 'Ieškoma jūsų vietos…';
    navigator.geolocation.getCurrentPosition(g => {
      me = { lat: g.coords.latitude, lon: g.coords.longitude };
      [view.x, view.y] = toWorld(me.lat, me.lon); view.s = Math.max(view.s, .25);
      $('mapWarn').textContent = `Jūsų vieta rasta (tikslumas apie ${Math.round(g.coords.accuracy)} m). Palieskite, kad pažymėtumėte paukštį.`;
      redraw(); save();
    }, () => { $('mapWarn').textContent = 'Nepavyko nustatyti vietos.'; }, { enableHighAccuracy: true, timeout: 20000 });
  };


  return { open, lks };
})();
