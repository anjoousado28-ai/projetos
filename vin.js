// Validação de VIN (17 caracteres, sem I/O/Q, dígito verificador na 9ª posição).
(function (root) {
  'use strict';

  var VALUES = {
    A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
    J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
    S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9
  };
  var WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  var VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

  function charValue(c) {
    if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
    return VALUES[c];
  }

  function checkDigit(vin) {
    var sum = 0;
    for (var i = 0; i < 17; i++) sum += charValue(vin[i]) * WEIGHTS[i];
    var r = sum % 11;
    return r === 10 ? 'X' : String(r);
  }

  function clean(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  // Resultado: { vin, ok, checkOk, error }
  function validate(input) {
    var v = clean(input);
    if (v.length !== 17) {
      return { vin: v, ok: false, checkOk: false, error: 'Tem ' + v.length + ' caracteres; o VIN tem 17.' };
    }
    var bad = v.match(/[IOQ]/g);
    if (bad) {
      return { vin: v, ok: false, checkOk: false, error: 'VIN não tem as letras I, O ou Q (achei ' + bad.join(', ') + '). Talvez seja 1 ou 0.' };
    }
    if (!VIN_RE.test(v)) return { vin: v, ok: false, checkOk: false, error: 'Caractere inválido.' };
    var cd = checkDigit(v);
    if (v[8] !== cd) {
      return { vin: v, ok: false, checkOk: false, error: 'Dígito verificador não bate (9ª posição é ' + v[8] + ', deveria ser ' + cd + '). Provável erro de leitura.' };
    }
    return { vin: v, ok: true, checkOk: true, error: '' };
  }

  // Leitura de código de barras: remove prefixo (ex.: "I" de importado) e acha 17 caracteres válidos.
  function fromBarcode(text) {
    var v = clean(text);
    if (v.length === 17) return v;
    if (v.length > 17) {
      for (var i = 0; i + 17 <= v.length; i++) {
        var sub = v.substr(i, 17);
        if (validate(sub).ok) return sub;
      }
      if (v.length === 18 && v[0] === 'I') return v.slice(1);
    }
    return v.length >= 15 && v.length <= 19 ? v : null;
  }

  // Trocas comuns de OCR, usadas só para sugerir (o usuário confirma).
  var CONFUSE = {
    '0': ['D', '8'], '1': ['7', 'L', 'J', 'T'], '2': ['Z'], '3': ['8'], '4': ['A'], '5': ['S', '6'],
    '6': ['G', '5', '8'], '7': ['1', 'T'], '8': ['B', '3', '6', '0'], '9': ['G'],
    A: ['4'], B: ['8', 'R'], C: ['G'], D: ['0'], E: ['F'], F: ['E', 'P'], G: ['6', 'C'], H: ['N', 'M'],
    J: ['1'], K: ['X'], L: ['1'], M: ['N', 'H'], N: ['M', 'H'], P: ['R', 'F'], R: ['B', 'P'],
    S: ['5'], T: ['7', '1'], U: ['V'], V: ['U', 'Y'], W: ['V'], X: ['K', 'Y'], Y: ['V', 'X'], Z: ['2']
  };

  // Regras de formato dos VINs (1981+): 10ª posição é o ano (nunca 0, U, Z); 15ª a 17ª são números.
  function plausible(v) {
    return VIN_RE.test(v) && !/[0UZ]/.test(v[9]) && /^[0-9]{3}$/.test(v.slice(14));
  }

  // Recebe texto do OCR; devolve candidatos ordenados (válidos primeiro).
  // Só considera blocos separados (ou 2-3 blocos vizinhos que juntos dão 17), nunca pedaços do meio
  // de um texto comprido: é daí que saíam VINs "válidos" por acaso.
  function fromOcr(text) {
    var raw = String(text || '').toUpperCase().replace(/[OQ]/g, '0').replace(/I/g, '1');
    var lines = raw.split(/\n+/).map(function (l) { return l.split(/[^A-Z0-9]+/).filter(Boolean); });
    var cands = []; // { s, exact }
    function addFrom(str) {
      var L = str.length;
      if (L === 17) { cands.push({ s: str, exact: true }); return; }
      if (L < 17 || L > 20) return;
      // Bloco um pouco maior (1 a 3 caracteres de lixo grudados): só as pontas.
      cands.push({ s: str.slice(0, 17), exact: false });
      cands.push({ s: str.slice(L - 17), exact: false });
    }
    lines.forEach(function (toks, li) {
      for (var i = 0; i < toks.length; i++) {
        var acc = '';
        for (var j = i; j < Math.min(toks.length, i + 3); j++) {
          acc += toks[j];
          if (j === i || acc.length <= 24) addFrom(acc);
          if (acc.length > 24) break;
        }
      }
      // VIN quebrado em duas linhas.
      if (li + 1 < lines.length) {
        var a = toks.join(''), b = lines[li + 1].join('');
        if ((a + b).length >= 17 && (a + b).length <= 19 && a.length >= 4 && b.length >= 4) addFrom(a + b);
      }
    });
    var seen = {}, valid = [], invalid = [], rank = {};
    cands.forEach(function (c, i) {
      if (seen[c.s] || !VIN_RE.test(c.s)) return;
      seen[c.s] = 1;
      rank[c.s] = (c.exact ? 4 : 0) + (plausible(c.s) ? 2 : 0) + (fixOne(c.s).length ? 1 : 0);
      (validate(c.s).ok && plausible(c.s) ? valid : invalid).push(c.s);
    });
    var byRank = function (a, b) { return rank[b] - rank[a]; };
    valid.sort(byRank);
    invalid.sort(byRank);
    var suggestions = [];
    if (!valid.length) {
      invalid.slice(0, 1).forEach(function (s) {
        fixOne(s).forEach(function (f) { if (suggestions.indexOf(f) < 0) suggestions.push(f); });
      });
    }
    return { valid: valid, invalid: invalid, suggestions: suggestions.slice(0, 4) };
  }

  // Tenta corrigir 1 caractere confundido para o dígito verificador bater.
  function fixOne(s) {
    var out = [];
    for (var i = 0; i < 17; i++) {
      var alts = (CONFUSE[s[i]] || []).slice();
      if (i === 8) alts = alts.concat(['X']);
      alts.forEach(function (a) {
        var t = s.slice(0, i) + a + s.slice(i + 1);
        if (validate(t).ok && out.indexOf(t) < 0) out.push(t);
      });
    }
    return out;
  }

  // Modo "últimos 6": o fim do VIN (posições 12–17) é 1 caractere + 5 números.
  var LAST6_RE = /^[A-HJ-NPR-Z0-9][0-9]{5}$/;
  function last6Ok(s) { return LAST6_RE.test(s); }

  // Candidatos aos 6 últimos a partir do texto do OCR. Um erro no começo do VIN não atrapalha.
  // Devolve [{ s, strong }] (strong = veio de um VIN inteiro válido).
  function last6FromOcr(text) {
    var out = [], seen = {};
    function push(s, strong) {
      if (!last6Ok(s)) return;
      if (seen[s]) { if (strong) seen[s].strong = true; return; }
      seen[s] = { s: s, strong: strong }; out.push(seen[s]);
    }
    fromOcr(text).valid.forEach(function (v) { push(v.slice(11), true); });
    var raw = String(text || '').toUpperCase().replace(/[OQ]/g, '0').replace(/I/g, '1');
    raw.split(/\n+/).forEach(function (line) {
      var toks = line.split(/[^A-Z0-9]+/).filter(Boolean);
      for (var i = 0; i < toks.length; i++) {
        var acc = '';
        for (var j = i; j < Math.min(toks.length, i + 3); j++) {
          acc += toks[j];
          // Pedaço com cara de VIN (10 a 20 caracteres, mesmo com erro no meio): pega o fim.
          if (acc.length >= 10 && acc.length <= 20) push(acc.slice(-6), false);
        }
      }
    });
    out.sort(function (a, b) { return (b.strong ? 1 : 0) - (a.strong ? 1 : 0); });
    return out;
  }

  var api = { validate: validate, plausible: plausible, last6Ok: last6Ok, last6FromOcr: last6FromOcr, checkDigit: checkDigit, clean: clean, fromBarcode: fromBarcode, fromOcr: fromOcr, fixOne: fixOne };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VIN = api;
})(this);
