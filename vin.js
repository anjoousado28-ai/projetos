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

  // Recebe texto do OCR; devolve candidatos ordenados (válidos primeiro).
  function fromOcr(text) {
    var raw = String(text || '').toUpperCase().replace(/[OQ]/g, '0').replace(/I/g, '1');
    var lines = raw.split(/\n+/).map(function (l) { return l.replace(/[^A-Z0-9]/g, ''); });
    lines.push(lines.join(''));
    var seen = {}, valid = [], invalid = [];
    lines.forEach(function (l) {
      for (var i = 0; i + 17 <= l.length; i++) {
        var s = l.substr(i, 17);
        if (seen[s]) continue;
        seen[s] = 1;
        if (!VIN_RE.test(s)) continue;
        (validate(s).ok ? valid : invalid).push(s);
      }
    });
    // Entre os inválidos, primeiro os que são uma "palavra" inteira de 17 e os que têm correção.
    var tokens = raw.split(/[^A-Z0-9]+/);
    var score = function (s) { return (tokens.indexOf(s) >= 0 ? 2 : 0) + (fixOne(s).length ? 1 : 0); };
    invalid = invalid.map(function (s, i) { return { s: s, k: score(s), i: i }; })
      .sort(function (a, b) { return b.k - a.k || a.i - b.i; }).map(function (o) { return o.s; });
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

  var api = { validate: validate, checkDigit: checkDigit, clean: clean, fromBarcode: fromBarcode, fromOcr: fromOcr, fixOne: fixOne };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VIN = api;
})(this);
