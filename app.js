(function () {
  'use strict';

  var KEY = 'vinscanner.list.v1';
  var $ = function (id) { return document.getElementById(id); };
  var video = $('video'), canvas = $('canvas');
  var stream = null, track = null, scanTimer = null, busy = false;
  var reader = null, worker = null, workerLoading = null;
  var lastSeen = {}; // vin -> hora da última leitura (evita repetir aviso)
  var audioCtx = null;

  // ---------- Lista (só no celular) ----------
  function load() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  var items = load();
  function save() { localStorage.setItem(KEY, JSON.stringify(items)); }

  // Modo: 'full' (VIN inteiro) ou 'last6' (só os 6 últimos).
  var MODE_KEY = 'vinscanner.mode';
  var mode = localStorage.getItem(MODE_KEY) === 'last6' ? 'last6' : 'full';
  function isShort() { return mode === 'last6'; }
  function setMode(m) {
    mode = m; localStorage.setItem(MODE_KEY, m);
    $('btnModeFull').classList.toggle('on', m === 'full');
    $('btnMode6').classList.toggle('on', m === 'last6');
    $('manualInput').maxLength = m === 'last6' ? 6 : 17;
    $('manualInput').placeholder = m === 'last6' ? 'Digitar 6 últimos' : 'Digitar VIN';
    $('confirmInput').maxLength = m === 'last6' ? 6 : 17;
    $('manualInput').value = ''; $('manualMsg').textContent = '';
    liveVotes = {}; hideConfirm();
  }

  function render() {
    var ol = $('list');
    ol.innerHTML = '';
    items.forEach(function (it, i) {
      var li = document.createElement('li');
      li.id = 'vin-' + it.vin;
      var num = document.createElement('span');
      num.className = 'num'; num.textContent = (items.length - i) + '.';
      li.appendChild(num);
      var code = document.createElement('code');
      code.textContent = it.vin;
      li.appendChild(code);
      if (!it.checkOk) {
        var w = document.createElement('span');
        w.className = 'warn';
        w.textContent = it.vin.length === 6 ? 'confira' : 'sem dígito ok';
        w.title = it.vin.length === 6 ? 'Formato fora do comum' : 'Adicionado mesmo com dígito verificador errado';
        li.appendChild(w);
      }
      var del = document.createElement('button');
      del.className = 'del'; del.setAttribute('aria-label', 'Apagar ' + it.vin); del.textContent = '×';
      del.onclick = function () { removeAt(i); };
      li.appendChild(del);
      ol.appendChild(li);
    });
    $('count').textContent = items.length + (items.length === 1 ? ' VIN' : ' VINs');
    $('empty').classList.toggle('hidden', items.length > 0);
  }

  function indexOfVin(vin) {
    for (var i = 0; i < items.length; i++) {
      var v = items[i].vin;
      if (v === vin) return i;
      // 6 últimos x VIN inteiro já na lista (ou o contrário) também é repetido.
      if (vin.length === 6 && v.length === 17 && v.slice(11) === vin) return i;
      if (vin.length === 17 && v.length === 6 && vin.slice(11) === v) return i;
    }
    return -1;
  }

  function add(vin, checkOk, src) {
    var idx = indexOfVin(vin);
    if (idx >= 0) {
      toast('Já está na lista (nº ' + (items.length - idx) + '): ' + vin, 'warn');
      flash(vin);
      return false;
    }
    items.unshift({ vin: vin, checkOk: !!checkOk, src: src, t: Date.now() });
    save(); render(); flash(vin); beep();
    toast('Adicionado: ' + vin + ' (' + items.length + ')', 'ok');
    return true;
  }

  var undoItem = null;
  function removeAt(i) {
    undoItem = { item: items[i], i: i };
    items.splice(i, 1); save(); render();
    toast('Apagado ' + undoItem.item.vin + ' · toque aqui para desfazer', 'info', function () {
      if (!undoItem) return;
      if (indexOfVin(undoItem.item.vin) < 0) items.splice(undoItem.i, 0, undoItem.item);
      undoItem = null; save(); render(); toast('Desfeito', 'ok');
    });
  }

  function flash(vin) {
    var el = document.getElementById('vin-' + vin);
    if (!el) return;
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function listText() {
    // Ordem em que foram lidos (o mais antigo primeiro), um VIN por linha.
    return items.slice().reverse().map(function (it) { return it.vin; }).join('\n');
  }

  // ---------- Avisos ----------
  var toastTimer = null, toastAction = null;
  function toast(msg, kind, action) {
    var t = $('toast');
    t.textContent = msg; t.className = 'toast show ' + (kind || '');
    toastAction = action || null;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; toastAction = null; }, action ? 5000 : 2500);
  }
  $('toast').onclick = function () { if (toastAction) { var a = toastAction; toastAction = null; a(); } };

  function beep() {
    try {
      if (navigator.vibrate) navigator.vibrate(80);
      if (!audioCtx) return;
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 1500; g.gain.value = 0.15;
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.12);
    } catch (e) {}
  }

  // ---------- Conferência manual ----------
  function showConfirm(vin, src, alts) {
    $('confirm').classList.remove('hidden');
    $('confirmSrc').textContent = src ? '(' + src + ')' : '';
    $('confirmInput').value = vin;
    $('confirmInput').dataset.src = src || '';
    var box = $('confirmAlt'); box.innerHTML = '';
    (alts || []).forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'alt'; b.textContent = a;
      b.onclick = function () { $('confirmInput').value = a; updateConfirm(); };
      box.appendChild(b);
    });
    if (alts && alts.length) {
      var p = document.createElement('div'); p.className = 'alts-label';
      p.textContent = isShort() ? 'Outras leituras possíveis:' : 'Sugestões que batem o dígito verificador (confira no carro):';
      box.insertBefore(p, box.firstChild);
    }
    updateConfirm();
    $('confirm').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function updateConfirm() {
    var inp = $('confirmInput');
    var pos = inp.selectionStart;
    inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try { inp.setSelectionRange(pos, pos); } catch (e) {}
    if (isShort()) {
      var s = inp.value, m6 = $('confirmMsg'), dup6 = s.length === 6 && indexOfVin(s) >= 0;
      if (dup6) { m6.textContent = 'Já está na lista.'; m6.className = 'msg warn'; }
      else if (s.length !== 6) { m6.textContent = s.length + '/6'; m6.className = 'msg'; }
      else if (/[IOQ]/.test(s)) { m6.textContent = 'VIN não tem I, O ou Q (talvez 1 ou 0).'; m6.className = 'msg err'; }
      else if (VIN.last6Ok(s)) { m6.textContent = 'OK. Confira com o carro.'; m6.className = 'msg ok'; }
      else { m6.textContent = 'Estranho: os 5 últimos do VIN costumam ser números.'; m6.className = 'msg warn'; }
      $('btnConfirmAdd').disabled = s.length !== 6 || /[IOQ]/.test(s) || dup6;
      $('btnConfirmAdd').textContent = 'Adicionar';
      return;
    }
    var r = VIN.validate(inp.value);
    var m = $('confirmMsg');
    var dup = indexOfVin(r.vin) >= 0;
    if (dup) { m.textContent = 'Já está na lista.'; m.className = 'msg warn'; }
    else if (r.ok) { m.textContent = 'VIN válido.'; m.className = 'msg ok'; }
    else { m.textContent = r.error; m.className = 'msg err'; }
    var hardBad = r.vin.length !== 17 || /[IOQ]/.test(r.vin);
    $('btnConfirmAdd').disabled = hardBad || dup;
    $('btnConfirmAdd').textContent = r.ok ? 'Adicionar' : 'Adicionar mesmo assim';
  }
  $('confirmInput').addEventListener('input', updateConfirm);
  $('btnConfirmAdd').onclick = function () {
    if (isShort()) {
      var s = $('confirmInput').value;
      if (s.length !== 6 || /[IOQ]/.test(s)) return;
      if (add(s, VIN.last6Ok(s), $('confirmInput').dataset.src)) hideConfirm();
      return;
    }
    var r = VIN.validate($('confirmInput').value);
    if (r.vin.length !== 17 || /[IOQ]/.test(r.vin)) return;
    if (!r.ok && !confirm('O dígito verificador não bate. Adicionar ' + r.vin + ' mesmo assim?')) return;
    if (add(r.vin, r.ok, $('confirmInput').dataset.src)) hideConfirm();
  };
  $('btnConfirmCancel').onclick = hideConfirm;
  function hideConfirm() { $('confirm').classList.add('hidden'); }
  function confirmOpen() { return !$('confirm').classList.contains('hidden'); }

  // ---------- Digitar ----------
  function manualCheck() {
    var inp = $('manualInput');
    inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    var m = $('manualMsg');
    if (!inp.value) { m.textContent = ''; return; }
    if (isShort()) {
      var s = inp.value;
      if (s.length < 6) { m.textContent = s.length + '/6'; m.className = 'msg'; return; }
      m.textContent = VIN.last6Ok(s) ? 'OK.' : 'Estranho: os 5 últimos do VIN costumam ser números.';
      m.className = 'msg ' + (VIN.last6Ok(s) ? 'ok' : 'warn');
      return;
    }
    var r = VIN.validate(inp.value);
    if (r.vin.length < 17) { m.textContent = r.vin.length + '/17'; m.className = 'msg'; return; }
    m.textContent = r.ok ? 'VIN válido.' : r.error; m.className = 'msg ' + (r.ok ? 'ok' : 'err');
  }
  $('manualInput').addEventListener('input', manualCheck);
  function manualAdd() {
    if (isShort()) {
      var s = $('manualInput').value;
      if (s.length !== 6 || /[IOQ]/.test(s)) { manualCheck(); return; }
      if (add(s, VIN.last6Ok(s), 'digitado')) { $('manualInput').value = ''; manualCheck(); }
      return;
    }
    var r = VIN.validate($('manualInput').value);
    if (r.ok) { if (add(r.vin, true, 'digitado')) { $('manualInput').value = ''; manualCheck(); } return; }
    if (r.vin.length === 17 && !/[IOQ]/.test(r.vin)) { showConfirm(r.vin, 'digitado', VIN.fixOne(r.vin)); return; }
    manualCheck();
  }
  $('btnManual').onclick = manualAdd;
  $('manualInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') manualAdd(); });

  // ---------- Resultado de uma leitura ----------
  function handleBarcode(text, src, live) {
    var v = VIN.fromBarcode(text);
    if (!v) return false;
    var now = Date.now();
    if (live && lastSeen[v] && now - lastSeen[v] < 4000) return true;
    lastSeen[v] = now;
    var r = VIN.validate(v);
    if (isShort()) {
      if (r.ok) { add(r.vin.slice(11), true, src); return true; }
      if (v.length >= 17 && !confirmOpen()) showConfirm(v.slice(-6), src, []);
      return true;
    }
    if (r.ok) { add(r.vin, true, src); return true; }
    if (!confirmOpen()) showConfirm(r.vin, src, r.vin.length === 17 ? VIN.fixOne(r.vin) : []);
    return true;
  }

  // Candidatos de uma leitura de texto, conforme o modo.
  function ocrCands(text) {
    if (isShort()) return VIN.last6FromOcr(text).map(function (c) { return c.s; });
    return VIN.fromOcr(text).valid;
  }

  function handleOcr(text, src) {
    if (isShort()) {
      var c6 = VIN.last6FromOcr(text);
      if (!c6.length) return false;
      // Veio de um VIN inteiro válido: entra direto. Senão, mostra para conferir.
      if (c6[0].strong && indexOfVin(c6[0].s) < 0) { add(c6[0].s, true, src); return true; }
      showConfirm(c6[0].s, src, c6.slice(1, 4).map(function (x) { return x.s; }));
      return true;
    }
    var c = VIN.fromOcr(text);
    if (c.valid.length === 1 && indexOfVin(c.valid[0]) < 0) { showConfirm(c.valid[0], src, []); return true; }
    if (c.valid.length >= 1) { showConfirm(c.valid[0], src, c.valid.slice(1, 4)); return true; }
    if (c.invalid.length) { showConfirm(c.invalid[0], src, c.suggestions); return true; }
    return false;
  }

  // ---------- Câmera e código de barras ----------
  function getReader() {
    if (reader) return reader;
    var Z = window.ZXing, hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.DATA_MATRIX,
      Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.PDF_417
    ]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    reader = new ZXingBrowser.BrowserMultiFormatReader(hints);
    return reader;
  }

  function decodeCanvas(c) {
    try { var res = getReader().decodeFromCanvas(c); return res ? res.getText() : null; }
    catch (e) { return null; }
  }

  function decodeRotations(c) {
    var t = decodeCanvas(c);
    if (t) return t;
    // Etiqueta de pé (código vertical): tenta girado 90°.
    var r = document.createElement('canvas');
    r.width = c.height; r.height = c.width;
    var x = r.getContext('2d');
    x.translate(r.width / 2, r.height / 2); x.rotate(Math.PI / 2);
    x.drawImage(c, -c.width / 2, -c.height / 2);
    return decodeCanvas(r);
  }

  // Retângulo amarelo da tela, em pixels do vídeo (considera o corte do "cover").
  function guideRect() {
    var vw = video.videoWidth, vh = video.videoHeight;
    var box = video.getBoundingClientRect();
    if (!box.width || !box.height) box = { width: vw, height: vh };
    var s = Math.max(box.width / vw, box.height / vh);
    var dispW = box.width / s, dispH = box.height / s;
    var offX = (vw - dispW) / 2, offY = (vh - dispH) / 2;
    var sw = dispW * 0.9, sh = dispH * 0.24;
    return [offX + (dispW - sw) / 2, offY + (dispH - sh) / 2, sw, sh];
  }

  var tick = 0, lastAutoOcr = 0, ocrRunning = false, liveVotes = {};
  function scanFrame() {
    if (!stream || busy || confirmOpen() || video.readyState < 2) return;
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var t = null, mode = tick++ % 4;
    if (mode === 1 || mode === 3) {
      // Retângulo amarelo em resolução cheia (barras finas da etiqueta da porta).
      var g = guideRect();
      canvas.width = Math.round(g[2]); canvas.height = Math.round(g[3]);
      ctx.drawImage(video, g[0], g[1], g[2], g[3], 0, 0, canvas.width, canvas.height);
      t = decodeCanvas(canvas);
    } else {
      var scale = Math.min(1, 1280 / Math.max(vw, vh));
      canvas.width = Math.round(vw * scale); canvas.height = Math.round(vh * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      t = mode === 0 ? decodeCanvas(canvas) : decodeRotations(canvas);
    }
    if (t) { handleBarcode(t, 'código de barras', true); return; }
    autoOcr();
  }

  // Texto (vidro): lê o retângulo sozinho, de tempos em tempos, e só mostra se achar VIN válido.
  function autoOcr() {
    if (ocrRunning || Date.now() - lastAutoOcr < 900) return;
    lastAutoOcr = Date.now();
    var prepared;
    try {
      var g = guideRect();
      var snap = document.createElement('canvas');
      snap.width = Math.max(1, Math.round(g[2])); snap.height = Math.max(1, Math.round(g[3]));
      snap.getContext('2d').drawImage(video, g[0], g[1], g[2], g[3], 0, 0, snap.width, snap.height);
      var flip = (tick >> 2) % 2 === 1;
      prepared = prepCanvas(snap, 0, 0, snap.width, snap.height, flip ? 'bin' : false);
    } catch (e) { return; }
    ocrRunning = true;
    ocrCanvas(prepared, '6').then(function (text) {
      if (!stream || confirmOpen()) return;
      var cands = ocrCands(text), now = Date.now();
      // Só mostra quando a mesma leitura sai igual em 2 vezes seguidas (em até 6 s).
      for (var k in liveVotes) if (now - liveVotes[k].t > 6000) delete liveVotes[k];
      cands.forEach(function (v) {
        var e = liveVotes[v] || (liveVotes[v] = { n: 0, t: now, text: text });
        e.n++; e.t = now;
      });
      var hit = cands.filter(function (v) { return liveVotes[v].n >= 2; })[0];
      if (hit) { liveVotes = {}; handleOcr(isShort() ? text : hit, 'texto · câmera'); }
      else if (cands.length) $('scanState').textContent = 'Achei, conferindo…';
    }).catch(function () {}).then(function () {
      ocrRunning = false; lastAutoOcr = Date.now();
      if (stream && !busy && !Object.keys(liveVotes).length) $('scanState').textContent = 'Procurando código de barras ou VIN no retângulo…';
    });
  }

  function startCamera() {
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Este navegador não dá acesso à câmera. Use "Foto".', 'err'); return;
    }
    // No iPhone o vídeo precisa estar visível antes de tocar; senão a câmera não aparece.
    $('viewport').classList.remove('hidden');
    $('camError').classList.add('hidden');
    $('scanState').textContent = 'Abrindo câmera…';
    $('btnCam').disabled = true;
    video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.muted = true;
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    }).catch(function (e) {
      // Se a câmera não aceitar a resolução pedida, tenta o básico.
      if (e && (e.name === 'OverconstrainedError' || e.name === 'NotReadableError')) {
        return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
      }
      throw e;
    }).then(function (s) {
      stream = s; track = s.getVideoTracks()[0];
      video.srcObject = s;
      var p = video.play();
      // Alguns iPhones não resolvem o play(); segue mesmo assim depois de 2 s.
      return Promise.race([p || Promise.resolve(), new Promise(function (ok) { setTimeout(ok, 2000); })]);
    }).then(function () {
      $('btnCam').disabled = false;
      $('btnCam').classList.add('hidden');
      $('btnOcr').classList.remove('hidden');
      $('btnStop').classList.remove('hidden');
      $('scanState').textContent = 'Procurando código de barras ou VIN no retângulo…';
      setupTrackControls();
      scanTimer = setInterval(scanFrame, 300);
    }).catch(function (e) {
      stopCamera();
      $('btnCam').disabled = false;
      var name = e && e.name || String(e);
      var msg = name === 'NotAllowedError'
        ? 'Câmera bloqueada. No iPhone: Ajustes > Safari > Câmera > Permitir (ou Perguntar), depois feche e abra o app.'
        : 'Não consegui abrir a câmera (' + name + (e && e.message ? ': ' + e.message : '') + '). Use "Foto do VIN".';
      $('camError').textContent = msg; $('camError').classList.remove('hidden');
      toast(msg, 'err');
    });
  }

  function stopCamera() {
    clearInterval(scanTimer); scanTimer = null;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; track = null; video.srcObject = null;
    $('viewport').classList.add('hidden');
    $('btnCam').classList.remove('hidden');
    $('btnOcr').classList.add('hidden');
    $('btnStop').classList.add('hidden');
    $('btnTorch').classList.add('hidden');
    $('zoomRow').classList.add('hidden');
  }

  var torchOn = false;
  function setupTrackControls() {
    var caps = track && track.getCapabilities ? track.getCapabilities() : {};
    if (caps.torch) $('btnTorch').classList.remove('hidden');
    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
      var z = $('zoom');
      z.min = caps.zoom.min; z.max = Math.min(caps.zoom.max, 8); z.step = caps.zoom.step || 0.1;
      var cur = track.getSettings ? track.getSettings().zoom : caps.zoom.min;
      z.value = cur || caps.zoom.min;
      $('zoomRow').classList.remove('hidden');
    }
  }
  $('zoom').addEventListener('input', function () {
    if (track) track.applyConstraints({ advanced: [{ zoom: Number(this.value) }] }).catch(function () {});
  });
  $('btnTorch').onclick = function () {
    if (!track) return;
    torchOn = !torchOn;
    track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(function () { toast('Lanterna não disponível.', 'warn'); });
  };

  $('btnCam').onclick = startCamera;
  $('btnStop').onclick = stopCamera;
  document.addEventListener('visibilitychange', function () { if (document.hidden && stream) stopCamera(); });

  // ---------- OCR (texto do para-brisa) ----------
  function simdSupported() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
  }

  function getWorker() {
    if (worker) return Promise.resolve(worker);
    if (workerLoading) return workerLoading;
    var base = new URL('lib/', location.href).href;
    workerLoading = (window.Tesseract ? Promise.resolve() : loadScript('lib/tesseract.min.js')).then(function () {
      return Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/' + (simdSupported() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: base + 'lang',
        logger: function (m) {
          if (m.status && m.status.indexOf('loading') === 0) $('scanState').textContent = 'Preparando leitor de texto… ' + Math.round((m.progress || 0) * 100) + '%';
        }
      }, {
        // Sem dicionário de inglês: VIN não é palavra, e o dicionário "corrige" letras para formar palavras.
        load_system_dawg: '0', load_freq_dawg: '0', load_unambig_dawg: '0',
        load_punc_dawg: '0', load_number_dawg: '0', load_bigram_dawg: '0'
      });
    }).then(function (w) {
      return w.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789',
        tessedit_pageseg_mode: '6'
      }).then(function () { worker = w; return w; });
    }).catch(function (e) { workerLoading = null; throw e; });
    return workerLoading;
  }

  // Prepara a imagem: cinza, contraste e tamanho bom para o OCR.
  function prepCanvas(src, sx, sy, sw, sh, invert) {
    // Recorte pequeno é ampliado (até 4x); grande é reduzido para no máximo 2400 px.
    var k = Math.max(0.3, Math.min(4, 1600 / sw));
    if (sw * k > 2400) k = 2400 / sw;
    var c = document.createElement('canvas');
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    var x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    var img = x.getImageData(0, 0, c.width, c.height), d = img.data, min = 255, max = 0, i, g;
    for (i = 0; i < d.length; i += 4) {
      g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = g; if (g < min) min = g; if (g > max) max = g;
    }
    var range = Math.max(1, max - min);
    var hist = new Array(256).fill(0), n = d.length / 4;
    for (i = 0; i < d.length; i += 4) {
      g = Math.round((d[i] - min) * 255 / range);
      d[i] = g; hist[g]++;
    }
    var thr = -1;
    if (invert === 'bin') {
      // Preto e branco (Otsu); fundo sempre branco. Ajuda com reflexo e placa metálica.
      var sumAll = 0, sumB = 0, wB = 0, best = 0;
      for (i = 0; i < 256; i++) sumAll += i * hist[i];
      for (i = 0; i < 256; i++) {
        wB += hist[i]; if (!wB) continue;
        var wF = n - wB; if (!wF) break;
        sumB += i * hist[i];
        var mB = sumB / wB, mF = (sumAll - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
        if (v > best) { best = v; thr = i; }
      }
      var dark = 0; for (i = 0; i <= thr; i++) dark += hist[i];
      var darkIsBg = dark > n / 2;
    }
    for (i = 0; i < d.length; i += 4) {
      g = d[i];
      if (thr >= 0) g = (g > thr) !== !!darkIsBg ? 255 : 0;
      else if (invert) g = 255 - g;
      d[i] = d[i + 1] = d[i + 2] = g;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // O OCR às vezes cola palavras ("FORD1FTFW..."). Recoloca os espaços pela distância real
  // entre as letras na imagem, para o VIN sair separado do texto vizinho.
  function spacedText(data) {
    var blocks = data && data.blocks;
    if (!blocks || !blocks.length) return (data && data.text) || '';
    var out = [];
    blocks.forEach(function (b) {
      (b.paragraphs || []).forEach(function (p) {
        (p.lines || []).forEach(function (l) {
          var syms = [];
          (l.words || []).forEach(function (w, wi) {
            (w.symbols || []).forEach(function (s, si) { syms.push({ t: s.text, b: s.bbox, newWord: si === 0 && wi > 0 }); });
          });
          if (!syms.length) { out.push(l.text || ''); return; }
          var widths = syms.map(function (s) { return s.b.x1 - s.b.x0; }).sort(function (a, b) { return a - b; });
          var cw = widths[Math.floor(widths.length / 2)] || 1;
          var str = syms[0].t;
          for (var i = 1; i < syms.length; i++) {
            var gap = syms[i].b.x0 - syms[i - 1].b.x1;
            str += (syms[i].newWord || gap > cw * 0.6 ? ' ' : '') + syms[i].t;
          }
          out.push(str);
        });
      });
    });
    return out.join('\n');
  }

  // Uma leitura por vez (fila), com o modo de página pedido: 6 = bloco, 7 = uma linha, 11 = texto solto.
  var ocrQueue = Promise.resolve(), curPsm = '6';
  function ocrCanvas(c, psm) {
    psm = psm || '6';
    var job = ocrQueue.then(function () { return getWorker(); }).then(function (w) {
      var set = psm === curPsm ? Promise.resolve() : w.setParameters({ tessedit_pageseg_mode: psm }).then(function () { curPsm = psm; });
      return set.then(function () { return w.recognize(c, {}, { text: true, blocks: true }); });
    }).then(function (r) { return spacedText(r.data); });
    ocrQueue = job.catch(function () {});
    return job;
  }

  // Lê texto com vários tratamentos (normal, P&B, invertido) e modos; para no primeiro VIN válido.
  function ocrRegion(src, sx, sy, sw, sh) {
    // Votação: para quando o mesmo VIN sai em 2 tratamentos diferentes. Devolve os VINs
    // mais votados primeiro (um por linha); sem nenhum válido, devolve o melhor texto lido.
    var modes = [[false, '6'], ['bin', '6'], [false, '7'], [true, '6'], ['bin', '11']], fallback = '', votes = {}, textOf = {};
    function result() {
      var keys = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; });
      if (!keys.length) return fallback;
      // Modo 6 últimos: devolve o texto lido que gerou o mais votado. Modo VIN: os VINs, um por linha.
      return isShort() ? textOf[keys[0]] : keys.join('\n');
    }
    function next(i) {
      if (i >= modes.length) return Promise.resolve(result());
      return ocrCanvas(prepCanvas(src, sx, sy, sw, sh, modes[i][0]), modes[i][1]).then(function (t) {
        ocrCands(t).forEach(function (v) { votes[v] = (votes[v] || 0) + 1; if (!textOf[v]) textOf[v] = t; });
        for (var k in votes) if (votes[k] >= 2) return result();
        if (!fallback && VIN.fromOcr(t).invalid.length) fallback = t;
        return next(i + 1);
      });
    }
    return next(0);
  }

  $('btnOcr').onclick = function () {
    if (busy || !stream) return;
    var vw = video.videoWidth, vh = video.videoHeight;
    var g = guideRect(), sx = g[0], sy = g[1], sw = g[2], sh = g[3];
    var snap = document.createElement('canvas');
    snap.width = vw; snap.height = vh;
    snap.getContext('2d').drawImage(video, 0, 0);
    busy = true; $('btnOcr').disabled = true;
    $('scanState').textContent = 'Lendo texto…';
    ocrRegion(snap, sx, sy, sw, sh).then(function (text) {
      if (!handleOcr(text, 'texto')) toast('Não achei um VIN no retângulo. Chegue mais perto ou use Foto.', 'warn');
    }).catch(function (e) {
      toast('Erro no leitor de texto: ' + (e && e.message || e), 'err');
    }).then(function () {
      busy = false; $('btnOcr').disabled = false;
      if (stream) $('scanState').textContent = 'Procurando código de barras ou VIN no retângulo…';
    });
  };

  // ---------- Foto (câmera do próprio iPhone) ----------
  $('photo').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      toast('Lendo foto…', 'info');
      var w = img.naturalWidth, h = img.naturalHeight;
      // 1) código de barras na foto inteira (reduzida) e em faixas
      var scale = Math.min(1, 1600 / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      var t = decodeRotations(c);
      if (!t) {
        var full = document.createElement('canvas'); full.width = w; full.height = h;
        full.getContext('2d').drawImage(img, 0, 0);
        t = decodeRotations(full);
      }
      if (t && handleBarcode(t, 'foto · código de barras')) return;
      // 2) texto (vidro): o usuário toca no VIN e lemos esse pedaço em resolução cheia.
      showPick(img);
    };
    img.onerror = function () { toast('Não consegui abrir a foto.', 'err'); };
    img.src = url;
  });

  var pickSrc = null;
  function showPick(img) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var sc = Math.min(1, 4032 / Math.max(w, h));
    pickSrc = document.createElement('canvas');
    pickSrc.width = Math.round(w * sc); pickSrc.height = Math.round(h * sc);
    pickSrc.getContext('2d').drawImage(img, 0, 0, pickSrc.width, pickSrc.height);
    $('pickImg').src = pickSrc.toDataURL('image/jpeg', 0.85);
    $('pickMark').classList.add('hidden');
    $('pickState').textContent = 'Arraste o dedo em volta do VIN (ou toque em cima dele).';
    $('pickState').className = 'msg';
    $('pick').classList.remove('hidden');
    $('pick').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function hidePick() { $('pick').classList.add('hidden'); $('pickImg').removeAttribute('src'); pickSrc = null; }
  $('btnPickCancel').onclick = hidePick;

  function readPick(regions) {
    if (busy || !pickSrc) return;
    busy = true;
    $('pickState').textContent = 'Lendo texto…'; $('pickState').className = 'msg';
    var src = pickSrc;
    function next(i, firstText) {
      if (i >= regions.length) return Promise.resolve(firstText ? handleOcr(firstText, 'foto · vidro') : false);
      var r = regions[i];
      return ocrRegion(src, r[0], r[1], r[2], r[3]).then(function (t) {
        if (VIN.fromOcr(t).valid.length) return handleOcr(t, 'foto · vidro');
        return next(i + 1, firstText || (VIN.fromOcr(t).invalid.length ? t : ''));
      });
    }
    next(0, '').then(function (found) {
      if (found) { hidePick(); return; }
      $('pickState').textContent = 'Não achei o VIN aí. Arraste o dedo bem justo em volta dos 17 caracteres, ou tire outra foto mais de perto.';
      $('pickState').className = 'msg warn';
    }).catch(function (e) {
      $('pickState').textContent = 'Erro ao ler: ' + (e && e.message || e); $('pickState').className = 'msg err';
    }).then(function () { busy = false; });
  }

  // Arrastar o dedo em volta do VIN marca o recorte; um toque simples tenta faixas em volta do ponto.
  var drag = null;
  function imgPoint(e) {
    var box = $('pickImg').getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)),
      px: e.clientX, py: e.clientY
    };
  }
  function showMark(r, W, H) {
    var m = $('pickMark');
    m.style.left = (r[0] / W * 100) + '%'; m.style.top = (r[1] / H * 100) + '%';
    m.style.width = (r[2] / W * 100) + '%'; m.style.height = (r[3] / H * 100) + '%';
    m.classList.remove('hidden');
  }
  $('pickImg').addEventListener('pointerdown', function (e) {
    if (!pickSrc || busy) return;
    e.preventDefault();
    try { this.setPointerCapture(e.pointerId); } catch (err) {}
    drag = { a: imgPoint(e), b: imgPoint(e) };
  });
  $('pickImg').addEventListener('pointermove', function (e) {
    if (!drag || !pickSrc) return;
    drag.b = imgPoint(e);
    var W = pickSrc.width, H = pickSrc.height;
    var x0 = Math.min(drag.a.x, drag.b.x) * W, y0 = Math.min(drag.a.y, drag.b.y) * H;
    showMark([x0, y0, Math.abs(drag.b.x - drag.a.x) * W, Math.abs(drag.b.y - drag.a.y) * H], W, H);
  });
  $('pickImg').addEventListener('pointerup', function (e) {
    if (!drag || !pickSrc) return;
    drag.b = imgPoint(e);
    var d = drag; drag = null;
    var W = pickSrc.width, H = pickSrc.height;
    var moved = Math.abs(d.b.px - d.a.px) + Math.abs(d.b.py - d.a.py);
    if (moved > 25) {
      var x0 = Math.min(d.a.x, d.b.x) * W, x1 = Math.max(d.a.x, d.b.x) * W;
      var y0 = Math.min(d.a.y, d.b.y) * H, y1 = Math.max(d.a.y, d.b.y) * H;
      var padX = (x1 - x0) * 0.08, padY = (y1 - y0) * 0.25;
      var sel = [Math.max(0, x0 - padX), Math.max(0, y0 - padY), 0, 0];
      sel[2] = Math.min(W, x1 + padX) - sel[0]; sel[3] = Math.min(H, y1 + padY) - sel[1];
      showMark(sel, W, H);
      readPick([sel]);
      return;
    }
    var cx = d.b.x * W, cy = d.b.y * H;
    function band(wFrac, hRatio) {
      var bw = Math.min(W, W * wFrac), bh = Math.min(H, bw * hRatio);
      var x = Math.max(0, Math.min(W - bw, cx - bw / 2)), y = Math.max(0, Math.min(H - bh, cy - bh / 2));
      return [x, y, bw, bh];
    }
    var a = band(0.35, 0.25), b = band(0.6, 0.22), c = band(1, 0.2);
    showMark(b, W, H);
    readPick([a, b, c]);
  });
  $('pickImg').addEventListener('pointercancel', function () { drag = null; });
  $('btnPickAll').onclick = function () {
    if (!pickSrc) return;
    var W = pickSrc.width, H = pickSrc.height;
    $('pickMark').classList.add('hidden');
    readPick([[0, 0, W, H], [0, H * 0.3, W, H * 0.4]]);
  };

  // ---------- Copiar, compartilhar, limpar ----------
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (ok, fail) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      var done = document.execCommand('copy'); document.body.removeChild(ta);
      done ? ok() : fail(new Error('copy'));
    });
  }
  $('btnCopy').onclick = function () {
    if (!items.length) { toast('Lista vazia.', 'warn'); return; }
    copyText(listText()).then(function () { toast('Copiados ' + items.length + ' VINs.', 'ok'); })
      .catch(function () { toast('Não consegui copiar. Use Compartilhar.', 'err'); });
  };
  $('btnShare').onclick = function () {
    if (!items.length) { toast('Lista vazia.', 'warn'); return; }
    var text = listText();
    if (navigator.share) {
      navigator.share({ text: text }).catch(function (e) { if (e && e.name !== 'AbortError') toast('Não deu para compartilhar.', 'err'); });
    } else {
      location.href = 'mailto:?subject=' + encodeURIComponent('VINs') + '&body=' + encodeURIComponent(text);
    }
  };
  $('btnClear').onclick = function () {
    if (!items.length) return;
    if (!confirm('Apagar os ' + items.length + ' VINs da lista?')) return;
    items = []; save(); render(); toast('Lista limpa.', 'ok');
  };

  $('btnModeFull').onclick = function () { setMode('full'); };
  $('btnMode6').onclick = function () { setMode('last6'); };
  setMode(mode);
  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
