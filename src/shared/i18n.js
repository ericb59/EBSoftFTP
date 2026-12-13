/* EBSoftFTP — traduction de l'interface.
   Le code est écrit en français ; T('texte') rend le texte anglais quand la langue est l'anglais.
   Un littéral peut mêler balises et texte : seuls les passages de texte (et les attributs title, placeholder…)
   sont cherchés dans le dictionnaire (en.js). Un passage absent du dictionnaire reste tel quel. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./en.js'), null);
  else root.I18N = factory(root.I18N_EN || {}, root);
})(this, function (EN, win) {
  'use strict';
  const ATTR = /\b(title|placeholder|aria-label|alt)="([^"<>]*)"/g;
  const TEXT = /(^|>)([^<>]*)(?=<|$)/g;
  const state = { lang: 'fr' };
  const cache = new Map();
  const one = (v) => {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(v);
    const hit = m[2] && Object.prototype.hasOwnProperty.call(EN, m[2]) ? EN[m[2]] : null;
    return hit === null ? v : m[1] + hit + m[3];
  };
  // Ponctuation : guillemets anglais, pas d'espace avant : ; ? !
  const punct = (s) => s.replace(/«[ \u00a0]?/g, '“').replace(/[ \u00a0]?»/g, '”').replace(/“[ \u00a0]/g, '“').replace(/[ \u00a0]”/g, '”').replace(/[ \u00a0]([:;?!])(?=\s|$|<|”)/g, '$1');
  function T(s) {
    if (state.lang === 'fr' || typeof s !== 'string' || !s) return s;
    let r = cache.get(s);
    if (r === undefined) {
      r = Object.prototype.hasOwnProperty.call(EN, s) ? EN[s]
        : s.replace(ATTR, (all, a, v) => a + '="' + one(v) + '"').replace(TEXT, (all, a, v) => a + one(v));
      r = punct(r);
      cache.set(s, r);
    }
    return r;
  }
  const api = {
    T,
    get lang() { return state.lang; },
    get fr() { return state.lang === 'fr'; },
    setLang(l) { state.lang = l === 'en' ? 'en' : 'fr'; cache.clear(); },
    // 's' d'accord des adjectifs français (« restants »), vide en anglais
    frs(n) { return state.lang === 'fr' && n > 1 ? 's' : ''; },
    // Choix automatique : français si le système est en français, anglais sinon
    pick(pref, systemLangs) {
      if (pref === 'fr' || pref === 'en') return pref;
      const first = String((systemLangs && systemLangs[0]) || 'fr').toLowerCase();
      return first.startsWith('fr') ? 'fr' : 'en';
    }
  };
  if (win && win.api && win.api.lang) api.setLang(win.api.lang);
  return api;
});
