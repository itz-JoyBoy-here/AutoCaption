// AutoCaption editor: upload -> local Hinglish transcription -> edit words/timing/style -> export.
(function () {
  const $ = id => document.getElementById(id);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') + '.' + Math.floor((s % 1) * 10);
  async function req(path, body, method) {
    const r = await fetch(path, body === undefined && !method ? {} :
      { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Request failed');
    return j;
  }
  const note = t => { $('note').textContent = t || ''; };

  // ---- caption styles: same 13 presets as NeonClipping (captions.py STYLES + clean)
  const STYLES = {
    karaoke: ['Karaoke', 84, 'color:#fff;font-weight:800', 'color:#ffe14a'],
    tiktok: ['TikTok', 70, 'color:#fff;font-weight:900;-webkit-text-stroke:2px #000', 'color:#25f4ee'],
    pill: ['Pill', 74, 'color:#fff;font-weight:700;background:#000a;border-radius:99px;padding:2px 10px', 'background:#ff3d6e;border-radius:99px;padding:2px 8px'],
    oneword: ['One word', 118, 'color:#fff;font-weight:900;font-size:22px', ''],
    cine: ['Cinematic', 54, 'color:#eee;font-weight:300;letter-spacing:.25em;font-size:11px', 'color:#fff;font-weight:700'],
    boxed: ['Boxed', 64, 'color:#fff;font-weight:800', 'background:#ffe14a;color:#000;padding:0 5px'],
    outlined: ['Outlined', 76, 'color:transparent;-webkit-text-stroke:1.5px #fff;font-weight:900', 'color:#ffe14a;-webkit-text-stroke:0'],
    comic: ['Comic', 88, 'color:#ffe14a;font-weight:900;font-style:italic;-webkit-text-stroke:2px #c00', 'color:#fff'],
    gta: ['GTA Neon', 72, 'color:#ff4fa3;font-weight:900;text-shadow:0 0 8px #ff4fa3', 'color:#4ff0ff;text-shadow:0 0 8px #4ff0ff'],
    bold: ['Impact', 72, 'color:#fff;font-weight:900;text-transform:uppercase;font-family:Impact,sans-serif', 'color:#ffe14a'],
    hormozi: ['Hormozi', 84, 'color:#fff;font-weight:900;text-transform:uppercase', 'color:#3ddc84'],
    mrbeast: ['MrBeast', 90, 'color:#fff;font-weight:900;-webkit-text-stroke:3px #000;text-transform:uppercase', 'color:#ff3d3d'],
    clean: ['Clean', 58, 'color:#fff;font-weight:500', 'font-weight:800'],
  };
  const LOOKS = {
    karaoke: { w: 800, fill: '#fff', stroke: '#000', sw: .12, active: { fill: '#FFE14A' } },
    tiktok: { w: 900, fill: '#fff', stroke: '#000', sw: .17, active: { fill: '#25F4EE' }, mixed: 1 },
    pill: { w: 700, fill: '#fff', pill: 'rgba(0,0,0,.68)', activeBg: '#FF3D6E', mixed: 1 },
    oneword: { w: 900, fill: '#FFE14A', stroke: '#000', sw: .16, scale: 1.45, one: 1 },
    cine: { w: 300, fill: '#eee', scale: .66, track: .18, shadow: '#000', active: { fill: '#fff', w: 700 }, lower: 1 },
    boxed: { w: 800, fill: '#fff', stroke: '#000', sw: .1, activeBox: '#FFE14A', active: { fill: '#000', nostroke: 1 }, mixed: 1 },
    outlined: { w: 900, fill: null, stroke: '#fff', sw: .06, active: { fill: '#FFE14A', stroke: '#000' }, mixed: 1 },
    comic: { w: 900, italic: 1, fill: '#FFE14A', stroke: '#C00000', sw: .18, active: { fill: '#fff' } },
    gta: { w: 900, fill: '#FF4FA3', glow: '#FF4FA3', stroke: '#160b22', sw: .08, active: { fill: '#4FF0FF', glow: '#4FF0FF' } },
    bold: { w: 900, family: 'Impact, Arial Black, sans-serif', upper: 1, fill: '#fff', stroke: '#000', sw: .14, active: { fill: '#FFE14A' } },
    hormozi: { w: 900, upper: 1, fill: '#fff', stroke: '#000', sw: .12, active: { fill: '#3DDC84' } },
    mrbeast: { w: 900, upper: 1, fill: '#fff', stroke: '#000', sw: .24, active: { fill: '#FF3D3D' } },
    clean: { w: 500, fill: '#fff', shadow: 'rgba(0,0,0,.7)', active: { w: 800 }, lower: 1 },
  };
  const ANIMS = [['highlight', 'Highlight'], ['pop_in', 'Pop in'], ['pop_in_line', 'Pop line'],
                 ['one_by_one', 'One by one'], ['build_up', 'Build up'], ['full_line', 'Full line']];
  const FONTS = ['Arial', 'Arial Black', 'Impact', 'Verdana', 'Georgia', 'Nirmala UI', 'DejaVu Sans', 'Liberation Sans'];
  const COLORS = ['#FFFFFF', '#FFE14A', '#FF3D6E', '#4FF0FF', '#3DDC84', '#FF8A00', '#A66BFF', '#000000'];
  const SIZES = [['S', 44], ['M', 58], ['L', 74], ['XL', 92]];
  const ASPECTS = [['original', 'Original'], ['vertical', 'Vertical 9:16'], ['horizontal', 'Horizontal 16:9'],
                   ['square', 'Square 1:1'], ['portrait', 'Portrait 4:5'], ['threefour', '3:4']];
  const FITS = [['blur', 'Blur background'], ['fill', 'Fill (crop)'], ['pad', 'Black bars']];
  const BRAND_KEYS = ['caption_font', 'caption_size', 'caption_color', 'caption_active', 'caption_outline', 'caption_max_words'];

  let proj = null, words = [], settings = null, tab = 'captions';
  let undo = [], redo = [], profiles = {}, gloss = [], showAllWords = false, saveTimer = null;
  const video = $('video'), overlay = $('overlay');

  const snap = () => JSON.stringify({ words, settings });
  function commit(change) { undo.push(snap()); if (undo.length > 80) undo.shift(); redo = []; change(); afterChange(); }
  function jump(stack, other) {
    if (!stack.length) return;
    other.push(snap());
    const s = JSON.parse(stack.pop()); words = s.words; settings = s.settings; afterChange();
  }
  function afterChange() {
    $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
    drawPane(); drawWords(); drawTimeline(); layoutStage(); paint();
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200);
  }
  async function save() {
    if (!proj) return;
    try { await req('/api/projects/' + proj.id + '/save', { words, settings }); }
    catch (e) { note(e.message); }
  }

  // ---- grouping mirrors captions.group_words so timeline blocks match the export
  function outSize() {
    const a = settings.aspect, res = settings.resolution;
    if (a === 'original') return [proj.width, proj.height];
    const base = { vertical: [1080, 1920], horizontal: [1920, 1080], square: [1080, 1080], portrait: [1080, 1350], threefour: [1080, 1440] }[a];
    return [Math.round(base[0] * res / 1080), Math.round(base[1] * res / 1080)];
  }
  function groups() {
    const maxWords = settings.caption_style === 'oneword' ? 1 : (Number(settings.caption_max_words) || 4);
    const [w, h] = outSize(), scale = Math.min(w / 1080, h / 1920);
    const fontSize = Number(settings.caption_size) || STYLES[settings.caption_style][1];
    const maxChars = Math.max(6, Math.floor((w - 100 * w / 1080) / (fontSize * scale * 0.62)));
    const out = []; let cur = [];
    words.forEach((word, i) => {
      cur.push(i);
      const nxt = words[i + 1], text = word.text.trim();
      const chars = cur.reduce((n, k) => n + words[k].text.length + 1, 0);
      const stop = !nxt || cur.length >= maxWords ||
        (cur.length >= 2 && ('.?!,;:…'.includes(text.slice(-1)) || nxt.start - word.end > 0.45)) ||
        (cur.length >= 2 && chars + nxt.text.length > maxChars);
      if (stop) { out.push(cur); cur = []; }
    });
    if (cur.length) out.push(cur);
    if (out.length > 1 && out[out.length - 1].length === 1 && out[out.length - 2].length < maxWords &&
        words[out[out.length - 1][0]].start - words[out[out.length - 2].slice(-1)[0]].end < 0.45)
      out[out.length - 2].push(out.pop()[0]);
    if (maxWords > 1 && out.length > 1 && out[out.length - 1].length === 1 && out[out.length - 2].length >= maxWords)
      out[out.length - 1].unshift(out[out.length - 2].pop());
    return out;
  }

  // ---- preview
  function layoutStage() {
    if (!proj) return;
    const stage = $('stage'), [w, h] = outSize();
    const maxW = stage.parentElement.clientWidth - 32, maxH = innerHeight * 0.72;
    const k = Math.min(maxW / w, maxH / h);
    stage.style.width = Math.round(w * k) + 'px';
    stage.style.height = Math.round(h * k) + 'px';
    video.style.objectFit = settings.aspect === 'original' || settings.fit === 'fill' ? 'cover' : 'contain';
    overlay.width = Math.round(w * k); overlay.height = Math.round(h * k);
    paint();
  }
  function paint() {
    const ctx = overlay.getContext('2d'), W = overlay.width, H = overlay.height;
    ctx.clearRect(0, 0, W, H);
    if (!proj || !words.length) return;
    const t = video.currentTime;
    const group = groups().find(g => t >= words[g[0]].start - 0.05 && t <= words[g[g.length - 1]].end + 0.35);
    $('clock').textContent = fmt(t) + ' / ' + fmt(proj.duration);
    markPlayhead(); markWords(t);
    if (!group) return;
    const L = LOOKS[settings.caption_style] || LOOKS.karaoke;
    let active = group.findIndex(i => t >= words[i].start && t < words[i].end);
    if (active < 0) active = group.reduce((best, i, n) => words[i].start <= t ? n : best, 0);
    let visible = group.map((_, n) => n);
    if (L.one || settings.anim === 'one_by_one') visible = [active];
    else if (settings.anim === 'build_up' || settings.anim === 'pop_in') visible = visible.slice(0, active + 1);
    const [ow, oh] = outSize(), scale = Math.min(ow / 1080, oh / 1920);
    let fs = (Number(settings.caption_size) || STYLES[settings.caption_style][1]) * scale * (W / ow) * (L.scale || 1);
    const family = settings.caption_font ? '"' + settings.caption_font + '",sans-serif' : (L.family || 'Arial, sans-serif');
    const text = n => { const s = words[group[n]].text; return L.upper ? s.toUpperCase() : L.lower ? s.toLowerCase() : s; };
    const fontFor = (n, size) => ((L.italic ? 'italic ' : '') + ((n === active && L.active && L.active.w) || L.w) + ' ' + size + 'px ' + family);
    const measure = size => visible.reduce((sum, n) => { ctx.font = fontFor(n, size); return sum + ctx.measureText(text(n)).width + size * 0.3; }, -size * 0.3);
    const total0 = measure(fs);
    if (total0 > W * 0.92) fs *= W * 0.92 / total0;
    const total = measure(fs), cy = settings.caption_y * H;
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
    if (L.pill) {
      ctx.fillStyle = L.pill;
      const x = W / 2 - total / 2 - fs * .35, y = cy - fs * .62, w = total + fs * .7, h = fs * 1.24, r = fs * .62;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    }
    let x = W / 2 - total / 2;
    visible.forEach(n => {
      ctx.font = fontFor(n, fs);
      const w = ctx.measureText(text(n)).width, on = n === active, st = on && L.active ? L.active : {};
      if (on && L.activeBg) { ctx.fillStyle = L.activeBg; ctx.beginPath(); ctx.roundRect(x - fs * .18, cy - fs * .55, w + fs * .36, fs * 1.1, fs * .5); ctx.fill(); }
      if (on && L.activeBox) { ctx.fillStyle = L.activeBox; ctx.fillRect(x - fs * .16, cy - fs * .55, w + fs * .32, fs * 1.1); }
      let fill = st.fill !== undefined ? st.fill : L.fill;
      if (settings.caption_color && !on) fill = settings.caption_color;
      if (settings.caption_active && on) fill = settings.caption_active;
      const stroke = settings.caption_outline || (st.nostroke ? null : (st.stroke || L.stroke));
      const glow = st.glow || L.glow;
      ctx.shadowColor = glow || L.shadow || 'transparent';
      ctx.shadowBlur = glow ? fs * .35 : L.shadow ? fs * .18 : 0;
      if (stroke) { ctx.lineWidth = fs * (L.sw || .1); ctx.strokeStyle = stroke; ctx.strokeText(text(n), x, cy); }
      if (fill) { ctx.fillStyle = fill; ctx.fillText(text(n), x, cy); }
      ctx.shadowBlur = 0;
      x += w + fs * 0.3;
    });
    ctx.restore();
  }
  let raf = null;
  function loop() { paint(); if (!video.paused) raf = requestAnimationFrame(loop); }
  video.addEventListener('play', () => { $('play').textContent = '❚❚'; loop(); });
  video.addEventListener('pause', () => { $('play').textContent = '▶'; paint(); });
  video.addEventListener('timeupdate', paint);
  video.addEventListener('seeked', paint);
  $('play').onclick = () => video.paused ? video.play() : video.pause();
  $('undo').onclick = () => jump(undo, redo);
  $('redo').onclick = () => jump(redo, undo);
  $('safe').onchange = e => $('stage').classList.toggle('safe', e.target.checked);
  addEventListener('resize', layoutStage);
  document.addEventListener('keydown', e => {
    if (!proj || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? jump(redo, undo) : jump(undo, redo); }
    else if (e.key === ' ') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
    else if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - (e.shiftKey ? 1 : 0.1));
    else if (e.key === 'ArrowRight') video.currentTime = Math.min(proj.duration, video.currentTime + (e.shiftKey ? 1 : 0.1));
  });
  // drag caption vertically on the preview; a plain click toggles play
  let dragY = null;
  overlay.addEventListener('pointerdown', e => { dragY = { y: e.clientY, moved: false, snap: snap() }; overlay.setPointerCapture(e.pointerId); });
  overlay.addEventListener('pointermove', e => {
    if (!dragY) return;
    const rect = overlay.getBoundingClientRect();
    if (Math.abs(e.clientY - dragY.y) > 4) dragY.moved = true;
    if (dragY.moved) { settings.caption_y = clamp((e.clientY - rect.top) / rect.height, 0.05, 0.97); paint(); }
  });
  overlay.addEventListener('pointerup', () => {
    if (!dragY) return;
    if (!dragY.moved) video.paused ? video.play() : video.pause();
    else { undo.push(dragY.snap); redo = []; afterChange(); }
    dragY = null;
  });

  // ---- side pane
  const chip = (attrs, label, on) => '<button type="button" class="chip' + (on ? ' on' : '') + '" ' + attrs + '>' + label + '</button>';
  function swatches(key) {
    return '<div class="swatches">' + COLORS.map(c =>
      '<button type="button" class="swatch' + ((settings[key] || '').toUpperCase() === c ? ' on' : '') +
      '" data-color="' + key + ':' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>').join('') +
      '<input type="color" data-key="' + key + '" value="' + (settings[key] || '#FFFFFF') + '" title="Any colour"></div>';
  }
  function drawPane() {
    document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    const pane = $('pane');
    if (!settings) { pane.innerHTML = ''; return; }
    if (tab === 'captions') {
      pane.innerHTML =
        '<h4>Style</h4><div class="styles">' + Object.entries(STYLES).map(([k, [n, , base, hi]]) =>
          '<button type="button" class="style' + (settings.caption_style === k ? ' on' : '') + '" data-style="' + k +
          '"><span class="demo"><span style="' + base + '">YOUR </span><span style="' + base + ';' + hi + '">STORY</span></span><small>' + n + '</small></button>').join('') + '</div>' +
        '<h4>Animation</h4><div class="chips">' + ANIMS.map(([k, n]) => chip('data-anim="' + k + '"', n, settings.anim === k)).join('') + '</div>' +
        '<h4>Size</h4><div class="chips">' + SIZES.map(([n, v]) => chip('data-size="' + v + '"', n, Number(settings.caption_size) === v)).join('') +
          chip('data-size=""', 'Auto', !settings.caption_size) + '</div>' +
        '<div class="slider-row"><input type="range" id="size-range" min="24" max="140" value="' +
          (Number(settings.caption_size) || STYLES[settings.caption_style][1]) + '"><span class="muted" id="size-val">' +
          (Number(settings.caption_size) || STYLES[settings.caption_style][1]) + '</span></div>' +
        '<h4>Words per caption</h4><div class="chips">' + [1, 2, 3, 4, 5, 6, 8, 10, 12].map(n =>
          chip('data-words="' + n + '"', n, Number(settings.caption_max_words) === n)).join('') + '</div>' +
        '<h4>Font</h4><div class="chips">' + chip('data-font=""', 'Auto', !settings.caption_font) + FONTS.map(f =>
          '<button type="button" class="chip' + (settings.caption_font === f ? ' on' : '') + '" data-font="' + f +
          '" style="font-family:\'' + f + '\'">' + f + '</button>').join('') + '</div>' +
        '<h4>Text colour</h4>' + swatches('caption_color') +
        '<h4>Active word colour</h4>' + swatches('caption_active') +
        '<h4>Outline colour</h4>' + swatches('caption_outline') +
        '<h4>Caption position</h4><div class="slider-row"><input type="range" id="y-range" min="5" max="97" value="' +
          Math.round(settings.caption_y * 100) + '"><span class="muted">' + Math.round(settings.caption_y * 100) + '%</span></div>' +
        '<h4>Caption profiles</h4><div class="row"><select id="profile"><option value="">Choose saved profile</option>' +
          Object.keys(profiles).map(n => '<option>' + esc(n) + '</option>').join('') + '</select></div>' +
        '<div class="row" style="margin-top:8px"><input id="profile-name" maxlength="60" placeholder="Profile name">' +
          '<button class="btn" id="profile-save">Save current look</button></div>';
      $('size-range').oninput = e => { settings.caption_size = Number(e.target.value); $('size-val').textContent = e.target.value; paint(); };
      $('size-range').onchange = () => afterChange();
      $('y-range').oninput = e => { settings.caption_y = Number(e.target.value) / 100; paint(); };
      $('y-range').onchange = () => afterChange();
      $('profile').onchange = e => {
        const p = profiles[e.target.value];
        if (p) commit(() => BRAND_KEYS.forEach(k => settings[k] = p[k] || (k === 'caption_max_words' ? 4 : '')));
      };
      $('profile-save').onclick = async () => {
        const name = $('profile-name').value.trim();
        if (!name) { note('Enter a profile name first.'); return; }
        const look = Object.fromEntries(BRAND_KEYS.filter(k => settings[k]).map(k => [k, settings[k]]));
        try { await req('/brands', { name, settings: look }); profiles = (await req('/brands')).profiles || {}; drawPane(); note('Caption profile saved.'); }
        catch (err) { note(err.message); }
      };
    } else {
      const [w, h] = outSize();
      pane.innerHTML =
        '<h4>Shape</h4><div class="chips">' + ASPECTS.map(([k, n]) => chip('data-aspect="' + k + '"', n, settings.aspect === k)).join('') + '</div>' +
        (settings.aspect === 'original' ? '' :
          '<h4>Fit the video</h4><div class="chips">' + FITS.map(([k, n]) => chip('data-fit="' + k + '"', n, settings.fit === k)).join('') + '</div>') +
        '<h4>Resolution</h4><div class="chips">' + [720, 1080, 1440, 2160].map(r =>
          chip('data-res="' + r + '"', r + 'p', settings.resolution === r)).join('') + '</div>' +
        '<p class="muted">Export size: ' + w + ' × ' + h + ' · MP4 (H.264) with captions burned in.</p>' +
        '<button class="btn primary" id="export" style="width:100%">Export captioned video</button>' +
        '<div class="downloads" id="export-download"></div>' +
        '<div class="downloads">' +
        '<a href="/api/projects/' + proj.id + '/download/captions.srt">Download SRT subtitles</a>' +
        '<a href="/api/projects/' + proj.id + '/download/captions.ass">Download ASS (styled)</a>' +
        '<a href="/api/projects/' + proj.id + '/download/captions.vtt">Download VTT subtitles</a>' +
        '<a href="/api/projects/' + proj.id + '/download/transcript.txt">Download transcript (.txt)</a>' +
        '<a href="/api/projects/' + proj.id + '/download/words.json">Download word timings (.json)</a></div>';
      $('export').onclick = exportNow;
    }
  }
  $('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; drawPane(); } };
  $('pane').addEventListener('click', e => {
    const q = s => e.target.closest(s); let b;
    if ((b = q('[data-style]'))) commit(() => settings.caption_style = b.dataset.style);
    else if ((b = q('[data-anim]'))) commit(() => settings.anim = b.dataset.anim);
    else if ((b = q('[data-size]'))) commit(() => settings.caption_size = b.dataset.size ? Number(b.dataset.size) : '');
    else if ((b = q('[data-words]'))) commit(() => settings.caption_max_words = Number(b.dataset.words));
    else if ((b = q('[data-font]'))) commit(() => settings.caption_font = b.dataset.font);
    else if ((b = q('[data-color]'))) { const [k, c] = b.dataset.color.split(':'); commit(() => settings[k] = (settings[k] || '').toUpperCase() === c ? '' : c); }
    else if ((b = q('[data-aspect]'))) commit(() => settings.aspect = b.dataset.aspect);
    else if ((b = q('[data-fit]'))) commit(() => settings.fit = b.dataset.fit);
    else if ((b = q('[data-res]'))) commit(() => settings.resolution = Number(b.dataset.res));
  });
  $('pane').addEventListener('change', e => {
    const key = e.target.dataset && e.target.dataset.key;
    if (key && e.target.type === 'color') commit(() => settings[key] = e.target.value.toUpperCase());
  });

  // ---- timeline: caption blocks you drag / stretch
  function pxPerSec() {
    const scroll = $('timeline-scroll');
    return Math.max(2, (scroll.clientWidth - 4) / Math.max(proj.duration, 1) * Number($('zoom').value));
  }
  function drawTimeline() {
    if (!proj) return;
    const pps = pxPerSec(), width = Math.ceil(proj.duration * pps);
    $('timeline').style.width = width + 'px';
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const step = steps.find(s => s * pps >= 70) || 600;
    let ruler = '';
    for (let t = 0; t <= proj.duration; t += step)
      ruler += '<i style="left:' + t * pps + 'px"></i><span style="left:' + t * pps + 'px">' + fmt(t) + '</span>';
    $('ruler').innerHTML = ruler;
    $('lane').innerHTML = groups().map((g, gi) => {
      const start = words[g[0]].start, end = words[g[g.length - 1]].end;
      return '<div class="block" data-group="' + gi + '" style="left:' + start * pps + 'px;width:' +
        Math.max(14, (end - start) * pps) + 'px" title="' + esc(g.map(i => words[i].text).join(' ')) + '">' +
        '<span class="edge l"></span>' + esc(g.map(i => words[i].text).join(' ')) + '<span class="edge r"></span></div>';
    }).join('');
    markPlayhead();
  }
  function markPlayhead() {
    if (!proj) return;
    $('playhead').style.left = video.currentTime * pxPerSec() + 'px';
    const t = video.currentTime;
    document.querySelectorAll('.block').forEach((el, gi) => {
      const g = groupsCache[gi];
      if (g) el.classList.toggle('on', t >= words[g[0]].start && t <= words[g[g.length - 1]].end);
    });
  }
  let groupsCache = [];
  const _drawTimeline = drawTimeline;
  drawTimeline = function () { groupsCache = groups(); _drawTimeline(); };
  $('zoom').oninput = drawTimeline;
  $('ruler').addEventListener('pointerdown', e => {
    const rect = $('timeline').getBoundingClientRect();
    video.currentTime = clamp((e.clientX - rect.left) / pxPerSec(), 0, proj.duration);
  });
  let blockDrag = null;
  $('lane').addEventListener('pointerdown', e => {
    const el = e.target.closest('.block');
    if (!el) return;
    const g = groupsCache[Number(el.dataset.group)];
    const edge = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move';
    blockDrag = { el, g, edge, x: e.clientX, orig: g.map(i => ({ ...words[i] })), snap: snap(), moved: false };
    el.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  $('lane').addEventListener('pointermove', e => {
    if (!blockDrag) return;
    const dt = (e.clientX - blockDrag.x) / pxPerSec();
    if (Math.abs(dt) > 0.01) blockDrag.moved = true;
    const { g, orig, edge } = blockDrag;
    const start0 = orig[0].start, end0 = orig[orig.length - 1].end;
    if (edge === 'move') {
      const shift = clamp(dt, -start0, proj.duration - end0);
      g.forEach((wi, n) => { words[wi].start = +(orig[n].start + shift).toFixed(3); words[wi].end = +(orig[n].end + shift).toFixed(3); });
    } else {
      const newStart = edge === 'l' ? clamp(start0 + dt, 0, end0 - 0.2) : start0;
      const newEnd = edge === 'r' ? clamp(end0 + dt, start0 + 0.2, proj.duration) : end0;
      const k = (newEnd - newStart) / Math.max(end0 - start0, 0.01);
      g.forEach((wi, n) => {
        words[wi].start = +(newStart + (orig[n].start - start0) * k).toFixed(3);
        words[wi].end = +(newStart + (orig[n].end - start0) * k).toFixed(3);
      });
    }
    const start = words[g[0]].start, end = words[g[g.length - 1]].end, pps = pxPerSec();
    blockDrag.el.style.left = start * pps + 'px';
    blockDrag.el.style.width = Math.max(14, (end - start) * pps) + 'px';
    paint();
  });
  $('lane').addEventListener('pointerup', () => {
    if (!blockDrag) return;
    if (blockDrag.moved) { undo.push(blockDrag.snap); redo = []; words.sort((a, b) => a.start - b.start); afterChange(); }
    else video.currentTime = words[blockDrag.g[0]].start;
    blockDrag = null;
  });

  // ---- transcript words
  function drawWords() {
    const box = $('words');
    if (!words.length) { box.innerHTML = '<p class="muted">No captions yet. Press Generate captions.</p>'; return; }
    const limit = showAllWords ? words.length : Math.min(words.length, 1500);
    let html = '';
    for (let i = 0; i < limit; i++) {
      const w = words[i];
      html += '<span class="w" data-w="' + i + '"><button type="button" data-seek="' + i + '" title="Jump here">▸</button>' +
        '<input value="' + esc(w.text) + '" data-word="' + i + '" size="' + Math.max(2, w.text.length) + '" aria-label="Word">' +
        '<button type="button" data-add="' + i + '" title="Add a word after this">+</button>' +
        '<button type="button" data-del="' + i + '" title="Remove word">✕</button></span>';
    }
    if (limit < words.length)
      html += '<button class="btn" id="show-all">Show all ' + words.length + ' words</button>';
    box.innerHTML = html;
    const all = $('show-all');
    if (all) all.onclick = () => { showAllWords = true; drawWords(); };
    markWords(video.currentTime);
  }
  function markWords(t) {
    document.querySelectorAll('#words .w').forEach(el => {
      const w = words[Number(el.dataset.w)];
      if (w) el.classList.toggle('on', t >= w.start && t <= w.end);
    });
  }
  $('words').addEventListener('click', e => {
    const seek = e.target.closest('[data-seek]'), del = e.target.closest('[data-del]'), add = e.target.closest('[data-add]');
    if (seek) video.currentTime = words[Number(seek.dataset.seek)].start;
    else if (del) commit(() => words.splice(Number(del.dataset.del), 1));
    else if (add) {
      const i = Number(add.dataset.add), w = words[i], nxt = words[i + 1];
      const start = w.end, end = nxt ? Math.max(start + 0.05, (start + nxt.start) / 2) : start + 0.4;
      commit(() => words.splice(i + 1, 0, { start: +start.toFixed(3), end: +Math.min(end, proj.duration).toFixed(3), text: 'word' }));
    }
  });
  $('words').addEventListener('change', e => {
    if (!e.target.matches('[data-word]')) return;
    const i = Number(e.target.dataset.word), text = e.target.value.trim();
    if (!text) { commit(() => words.splice(i, 1)); return; }
    if (text === words[i].text) return;
    const old = words[i].text;
    commit(() => words[i].text = text);
    askAlways(old, text);
  });

  // ---- glossary (your words)
  const strip = t => String(t).replace(/^[^\wऀ-ॿ]+|[^\wऀ-ॿ]+$/g, '');
  function drawGloss() {
    $('gloss-list').innerHTML = gloss.length ? gloss.map(g =>
      '<span class="gl"><s>' + esc(g.from) + '</s><i>→</i><b>' + esc(g.to) + '</b>' +
      '<button type="button" data-glrm="' + esc(g.from) + '" title="Stop fixing this word">✕</button></span>').join('')
      : '<p class="muted">No words yet. Change a word in the transcript and press Always fix, or add one here.</p>';
  }
  async function loadGloss() { try { gloss = (await req('/glossary')).words || []; } catch (e) { gloss = []; } drawGloss(); }
  async function saveGloss(from, to) {
    try { gloss = (await req('/glossary', { from, to })).words; drawGloss(); return true; }
    catch (e) { note(e.message); return false; }
  }
  function askAlways(oldText, newText) {
    const from = strip(oldText), to = strip(newText), a = $('fixask');
    if (!from || !to || from === to) return;
    const same = words.filter(w => strip(w.text).toLowerCase() === from.toLowerCase()).length;
    a.hidden = false; a.dataset.from = from; a.dataset.to = to;
    a.innerHTML = '<span>Always write <s>' + esc(from) + '</s> as <b>' + esc(to) + '</b>?' +
      (same ? ' <small>(' + same + ' more in this video)</small>' : '') + '</span>' +
      '<button class="btn" data-fix="always">Always fix</button><button class="btn" data-fix="once">Only here</button>';
  }
  document.addEventListener('click', async e => {
    const f = e.target.closest('#fixask [data-fix]');
    if (f) {
      const a = $('fixask'), from = a.dataset.from, to = a.dataset.to;
      a.hidden = true;
      if (f.dataset.fix === 'always' && await saveGloss(from, to) &&
          words.some(w => strip(w.text).toLowerCase() === from.toLowerCase()))
        commit(() => words.forEach(w => {
          if (strip(w.text).toLowerCase() === from.toLowerCase()) w.text = w.text.replace(strip(w.text), to);
        }));
      return;
    }
    const rm = e.target.closest('[data-glrm]');
    if (rm) { try { gloss = (await req('/glossary/remove', { from: rm.dataset.glrm })).words; drawGloss(); } catch (x) { /* ignore */ } }
  });
  $('gl-add').onclick = async () => {
    const fr = $('gl-from'), to = $('gl-to');
    if (fr.value.trim() && to.value.trim() && await saveGloss(fr.value.trim(), to.value.trim())) { fr.value = ''; to.value = ''; }
  };

  // ---- jobs
  async function poll(jobId, done) {
    $('progress').hidden = false;
    for (;;) {
      const job = await req('/api/jobs/' + jobId);
      $('progress-bar').style.width = job.progress + '%';
      $('progress-text').textContent = job.message + (job.status === 'running' ? ' · ' + job.progress + '%' : '');
      if (job.status === 'done') { $('progress').hidden = true; done(job); return; }
      if (job.status === 'error') { $('progress').hidden = true; note(job.error || job.message); return; }
      await new Promise(r => setTimeout(r, 900));
    }
  }
  let generating = false;
  async function generate() {
    if (!proj || generating) return;
    generating = true;
    $('generate').disabled = true;
    $('generate').textContent = 'Generating…';
    note('');
    try {
      const { job } = await req('/api/projects/' + proj.id + '/transcribe', { language: $('language').value, speed: $('speed').value });
      await poll(job, async result => {
        const fresh = await req('/api/projects/' + proj.id);
        words = fresh.words || []; undo = []; redo = []; showAllWords = false;
        note(words.length + ' words captioned' + (result && result.result && result.result.ai_fixed ? ' · AI fixed ' + result.result.ai_fixed + ' words' : '') + '. Edit any word below, drag blocks on the timeline, then export.');
        afterChange();
        loadProjects();
      });
    } catch (e) { note(e.message); }
    generating = false;
    $('generate').disabled = false;
    $('generate').textContent = 'Generate captions';
  }
  $('generate').onclick = generate;
  $('save').onclick = async () => { await save(); note('Saved.'); };
  async function exportNow() {
    note('');
    try {
      const { job } = await req('/api/projects/' + proj.id + '/export', { words, settings });
      await poll(job, result => {
        note('Export ready: ' + result.result.width + ' × ' + result.result.height);
        const box = $('export-download');
        if (box) box.innerHTML = '<a href="' + result.result.download + '">Download captioned video (MP4)</a>';
        const a = document.createElement('a');
        a.href = result.result.download; a.download = ''; a.click();
      });
    } catch (e) { note(e.message); }
  }

  // ---- projects / upload
  async function loadProjects() {
    try {
      const { projects } = await req('/api/projects');
      $('projects-wrap').hidden = !projects.length;
      $('projects').innerHTML = projects.map(p =>
        '<button type="button" class="proj" data-open="' + p.id + '"><span class="grow">' + esc(p.name) + '</span>' +
        '<span class="muted">' + fmt(p.duration || 0) + ' · ' + p.width + '×' + p.height + ' · ' + esc(p.status || '') + '</span>' +
        '<span data-del-proj="' + p.id + '" title="Delete project">🗑</span></button>').join('');
    } catch (e) { /* list is optional */ }
  }
  $('projects').addEventListener('click', async e => {
    const del = e.target.closest('[data-del-proj]');
    if (del) {
      e.stopPropagation();
      if (confirm('Delete this project and its video?')) {
        await req('/api/projects/' + del.dataset.delProj, undefined, 'DELETE').catch(err => note(err.message));
        loadProjects();
      }
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) openProject(open.dataset.open);
  });
  async function openProject(id, autoGenerate) {
    proj = await req('/api/projects/' + id);
    words = proj.words || [];
    settings = Object.assign({}, proj.settings);
    undo = []; redo = []; showAllWords = false;
    $('editor').hidden = false;
    $('proj-name').textContent = proj.name;
    $('proj-meta').textContent = fmt(proj.duration) + ' · ' + proj.width + '×' + proj.height +
      (proj.height > proj.width ? ' · vertical' : proj.width > proj.height ? ' · horizontal' : ' · square');
    $('language').value = proj.language || 'hinglish';
    // long videos: start zoomed in so caption blocks stay readable/draggable;
    // past ~26 min the slider's old max of 40 could not reach that zoom at all
    const needZoom = Math.max(1, Math.ceil(28 * proj.duration / Math.max($('timeline-scroll').clientWidth, 600)));
    $('zoom').max = Math.max(40, needZoom);
    $('zoom').value = needZoom;
    video.src = '/api/projects/' + proj.id + '/media';
    video.onloadedmetadata = () => { layoutStage(); paint(); };
    afterChange();
    $('editor').scrollIntoView({ behavior: 'smooth' });
    if (autoGenerate && !words.length) generate();
  }
  function upload(file) {
    if (!file) return;
    $('progress').hidden = false;
    $('progress-text').textContent = 'Uploading ' + file.name + '…';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/projects');
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) $('progress-bar').style.width = Math.round(e.loaded / e.total * 100) + '%';
    };
    xhr.onload = async () => {
      $('progress').hidden = true;
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
      if (xhr.status >= 400) { note(body.detail || 'Upload failed'); $('editor').hidden = false; return; }
      await loadProjects();
      await openProject(body.id, true);
      if (body.duplicate) note('Yeh video pehle se uploaded thi — wahi project khol diya, duplicate nahi banaya.');
    };
    xhr.onerror = () => { $('progress').hidden = true; note('Upload failed. Is the AutoCaption server still running?'); };
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  }
  $('file').onchange = e => upload(e.target.files[0]);
  const drop = $('drop');
  ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => upload(e.dataTransfer.files[0]));


  // ---- AI provider key card (accuracy): Muse / Gemini / any OpenAI-compatible
  let aiPresets = {}, aiProvider = '';
  function aiStatus(text) { $('ai-status').textContent = text; }
  function aiIndicator(state) {
    const btn = $('ai-key-btn');
    if (!btn || !state) return;
    btn.classList.remove('ok', 'warn', 'off');
    if (state.tested && state.tested_model && state.enabled) {
      btn.classList.add('ok');
      btn.textContent = '✓ AI working · ' + state.tested_model;
      btn.title = 'AI key configured and live-tested (' + state.tested_ms + ' ms) — click to open the AI key card';
    } else if (state.has_key) {
      btn.classList.add('warn');
      btn.textContent = '⚠ AI key saved · not tested';
      btn.title = 'AI key saved but not live-tested yet — click to open the AI key card';
    } else {
      btn.classList.add('off');
      btn.textContent = '🔑 AI key (accuracy)';
      btn.title = 'No AI key yet — click to add one for caption accuracy';
    }
  }
  async function aiRefreshIndicator() {
    try { aiIndicator(await req('/llm/settings')); } catch (e) { /* server old/offline: leave label */ }
  }
  function aiRender(state) {
    aiIndicator(state);
    aiPresets = state.presets || {};
    $('ai-providers').innerHTML = Object.entries(aiPresets).map(([id, p]) =>
      '<button type="button" class="ai-p' + (id === aiProvider ? ' on' : '') + '" data-provider="' + id + '">' +
      esc(p.label) + '</button>').join('');
    document.querySelectorAll('#ai-providers .ai-p').forEach(btn => {
      btn.onclick = () => {
        aiProvider = btn.dataset.provider;
        const p = aiPresets[aiProvider];
        $('ai-base').value = p.base_url;
        if (p.model) $('ai-model').value = p.model;
        $('ai-free').innerHTML = esc(p.free || '') +
          (p.key_url ? ' <a href="' + p.key_url + '" target="_blank" rel="noopener">Get a key</a>' : '');
        document.querySelectorAll('#ai-providers .ai-p').forEach(b =>
          b.classList.toggle('on', b.dataset.provider === aiProvider));
      };
    });
    $('ai-base').value = state.base_url || $('ai-base').value;
    $('ai-model').value = state.model || $('ai-model').value;
    $('ai-enabled').checked = !!state.enabled;
    $('ai-key-state').textContent = state.has_key ? '(a key is saved — leave blank to keep it)' : '(no key saved yet)';
    if (state.tested && state.tested_model)
      aiStatus('✓ Working now: ' + state.tested_model + ' (live test passed, answered in ' + state.tested_ms + ' ms)');
    else if (state.ready) aiStatus('Saved, but not live-tested yet. Press Save & test.');
    else aiStatus(state.has_key ? 'Key saved. Pick a model and press Save & test.' : 'No AI key yet — captions still work locally.');
  }
  async function aiOpen() {
    $('ai-dialog').hidden = false;
    try { aiRender(await req('/llm/settings')); }
    catch (e) { aiStatus(e.message); }
  }
  $('ai-key-btn').onclick = aiOpen;
  $('ai-close').onclick = () => { $('ai-dialog').hidden = true; };
  $('ai-dialog').addEventListener('click', e => { if (e.target === $('ai-dialog')) $('ai-dialog').hidden = true; });
  $('ai-paste').onclick = async () => {
    try { $('ai-key').value = (await navigator.clipboard.readText()).trim(); }
    catch (e) { aiStatus('Paste blocked by the browser — click the key box and press Ctrl+V.'); $('ai-key').focus(); }
  };
  $('ai-find').onclick = async () => {
    aiStatus('Fetching models from the provider…');
    try {
      const { models } = await req('/llm/models', { base_url: $('ai-base').value, api_key: $('ai-key').value });
      $('ai-models').innerHTML = models.map(m =>
        '<button type="button" data-model="' + esc(m) + '">' + esc(m) + '</button>').join('');
      document.querySelectorAll('#ai-models button').forEach(btn => {
        btn.onclick = () => { $('ai-model').value = btn.dataset.model; aiStatus('Model selected: ' + btn.dataset.model); };
      });
      aiStatus(models.length ? models.length + ' models found — click one to select it.' : 'Provider returned no models.');
    } catch (e) { aiStatus(e.message); }
  };
  $('ai-save').onclick = async () => {
    if (!$('ai-model').value.trim()) { aiStatus('Pick a model first — press Find models.'); return; }
    aiStatus('Saving…');
    try {
      const state = await req('/llm/settings', {
        enabled: $('ai-enabled').checked, base_url: $('ai-base').value,
        model: $('ai-model').value, api_key: $('ai-key').value });
      $('ai-key').value = '';
      aiRender(state);
      aiStatus('Saved. Testing with a real request…');
      const result = await req('/llm/test', {});
      if (result.ok) {
        aiStatus('✓ Working now: ' + result.model + ' (live test passed, answered in ' + result.ms + ' ms)');
        if (!$('ai-enabled').checked) aiStatus('✓ Key works: ' + result.model + ' (' + result.ms + ' ms). Tick "Use AI" and Save & test again to switch it on.');
      } else aiStatus('Test failed: ' + (result.error || 'unknown error'));
      aiRender(await req('/llm/settings'));
    } catch (e) { aiStatus(e.message); }
  };
  $('ai-forget').onclick = async () => {
    try { aiRender(await req('/llm/forget-key', {})); aiStatus('Key forgotten.'); }
    catch (e) { aiStatus(e.message); }
  };

  (async function init() {
    try {
      const health = await req('/api/health');
      $('health').textContent = health.ffmpeg ? 'FFmpeg ready · local only' : '⚠ FFmpeg missing — install it and restart';
    } catch (e) { $('health').textContent = ''; }
    try { profiles = (await req('/brands')).profiles || {}; } catch (e) { profiles = {}; }
    loadGloss();
    loadProjects();
    aiRefreshIndicator();
  })();
})();
