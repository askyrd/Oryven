"use strict";

/*
 * Traduction de l'interface : francais (langue d'origine) -> anglais.
 *
 * ------------------------------------------------------------------------
 * Le principe
 * ------------------------------------------------------------------------
 *
 * Le code du launcher est ecrit en francais. Plutot que de le reecrire autour
 * de cles de traduction (neuf mille lignes de renderer/app.js a transformer,
 * sans pouvoir tout verifier a l'oeil), le moteur TRADUIT CE QUI EST AFFICHE :
 * il parcourt le texte et les attributs visibles, cherche la phrase francaise
 * dans le dictionnaire (renderer/i18n-en.js) et la remplace.
 *
 *   - phrase exacte : « Jouer » -> « Play » ;
 *   - modele a variables : « Tu joueras sous le pseudo {name} » reconnait
 *     n'importe quel pseudo et le recopie dans la phrase anglaise ;
 *   - un observateur traduit aussi ce que le code ajoute apres coup (journal,
 *     notifications, ecrans construits a l'ouverture).
 *
 * Changer de langue ne recharge PAS la fenetre (demande du 19/12/2026) : le
 * moteur retient le francais de chaque texte qu'il traduit (origines) et le
 * remet en place en revenant au francais ; ce que le code construit ensuite
 * est en francais, donc retraduit par l'observateur si l'anglais est actif.
 *
 * ------------------------------------------------------------------------
 * Ce qui n'est PAS traduit, volontairement
 * ------------------------------------------------------------------------
 *
 * Le contenu des joueurs (messages de chat, pseudos, noms de groupe...) :
 * un ami qui ecrit « Fermer » ne doit pas lire « Close ». Les elements
 * concernes portent l'attribut data-no-i18n, ainsi que script, style et les
 * champs de saisie.
 *
 * ------------------------------------------------------------------------
 * Limite connue
 * ------------------------------------------------------------------------
 *
 * Une phrase assemblee de plusieurs morceaux dans des elements differents
 * (« Tu es en <b>v1.2</b> ») n'est reconnue que par morceaux. Ce qui n'a pas
 * de traduction reste en francais : un texte non traduit vaut mieux qu'un
 * texte faux.
 */
(function () {
  const CLE_STOCKAGE = "oryven.langue";
  const ATTRIBUTS = ["title", "placeholder", "aria-label", "alt"];
  const SAUTES = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "CODE", "PRE", "NOSCRIPT"]);
  /* Ce que les joueurs ecrivent : pseudos, noms de groupe et de profil, adresses et
     messages des serveurs, messages du chat. Un ami qui s'appelle « Jouer » reste « Jouer ». */
  const CLASSES_JOUEUR = ["fr-name", "fr-head-name", "home-fr-nom", "grp-membre-nom", "profil-nom", "compte-nom", "chat-texte", "srv-addr", "srv-motd"];

  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* ---------------------------------------------------------------------
     Le dictionnaire
     --------------------------------------------------------------------- */

  const exact = new Map();
  const modeles = [];

  function charger(paires) {
    exact.clear();
    modeles.length = 0;
    for (const [fr, en] of paires || []) {
      if (typeof fr !== "string" || typeof en !== "string") continue;
      if (/\{[A-Za-z0-9_]+\}/.test(fr)) {
        const noms = [];
        /* litteral, nom, litteral, nom, ..., litteral */
        const parts = fr.split(/\{([A-Za-z0-9_]+)\}/).map((p, i) => (i % 2 === 0 ? p.replace(/\s+/g, " ") : p));
        parts[0] = parts[0].replace(/^ /, "");
        parts[parts.length - 1] = parts[parts.length - 1].replace(/ $/, "");
        let re = "^";
        for (let i = 0; i < parts.length; i++) {
          if (i % 2 === 0) re += echapper(parts[i]);
          else { noms.push(parts[i]); re += "([\\s\\S]*?)"; }
        }
        re += "$";
        const litteral = parts.filter((_, i) => i % 2 === 0).join("").length;
        modeles.push({ re: new RegExp(re), noms, en, debut: parts[0], fin: parts[parts.length - 1], litteral });
      } else {
        exact.set(norm(fr), en);
      }
    }
    /* Les plus precis d'abord : un modele long ne doit pas etre avale par un court. */
    modeles.sort((a, b) => b.litteral - a.litteral);
    cache.clear();
  }

  const cache = new Map();

  /** La traduction d'un texte (sans espaces de bord), ou null si on n'en a pas. */
  function chercher(texte, profondeur) {
    const k = norm(texte);
    if (!k) return null;
    const direct = exact.get(k);
    if (direct !== undefined) return direct;

    if (cache.has(k)) return cache.get(k);
    let res = null;
    /* Un texte fait de morceaux separes par « · » (« 84 pieces · 1 deja a toi ») :
       on traduit chaque morceau, et le tout vaut quelque chose si l'un d'eux en a. */
    if (!profondeur && k.indexOf(" · ") > 0) {
      const morceaux = k.split(" · ");
      let un = false;
      const sortie = morceaux.map((p) => { const t = chercher(p, 1); if (t !== null) un = true; return t === null ? p : t; });
      if (un) { res = sortie.join(" · "); cache.set(k, res); return res; }
    }
    for (const m of modeles) {
      if (m.debut && !k.startsWith(m.debut)) continue;
      if (m.fin && !k.endsWith(m.fin)) continue;
      const r = m.re.exec(k);
      if (!r) continue;
      /* Une valeur ne contient pas deux phrases : un modele court (« Reserve {v1} »)
         avalait sinon toute une phrase francaise et la rendait a moitie traduite. */
      if (r.slice(1).some((v) => /[.!?] [A-Z\u00C0-\u00DD]/.test(v))) continue;
      const vals = {};
      m.noms.forEach((n, i) => {
        /* Une valeur capturee est recopiee TELLE QUELLE : c'est souvent un pseudo, un nom de
           groupe ou de serveur, et un joueur qui s'appelle « Jouer » ne doit pas devenir « Play ». */
        vals[n] = r[i + 1];
      });
      res = m.en.replace(/\{([A-Za-z0-9_]+)\}/g, (x, n) => (vals[n] !== undefined ? vals[n] : x));
      break;
    }
    if (cache.size > 6000) cache.clear();
    cache.set(k, res);
    return res;
  }

  /** Traduit en gardant les espaces de bord du texte d'origine. */
  function traduire(texte) {
    if (typeof texte !== "string" || !/\S/.test(texte)) return texte;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(texte);
    const t = chercher(m[2], 0);
    return t === null ? texte : m[1] + t + m[3];
  }

  /* ---------------------------------------------------------------------
     Le document
     --------------------------------------------------------------------- */

  let actif = false;
  let observateur = null;
  /* Ce qu'on vient d'ecrire : un texte deja traduit n'est pas retraduit. */
  const ecrits = new WeakMap();
  /* Le francais d'origine de ce qu'on a traduit : revenir au francais SANS recharger. */
  const origines = new WeakMap();      // noeud texte -> texte francais
  const origAttr = new WeakMap();      // element -> Map(attribut -> { fr, en })

  /* Hors de portee : du contenu de joueur, un script, un champ ou ce que le joueur y tape.
     Pour les ATTRIBUTS d'un champ (placeholder, title), seul l'entourage compte : le
     texte d'aide d'un champ est du launcher, ce qu'on y ecrit est au joueur. */
  function exclu(noeud, attribut) {
    const debut = noeud.nodeType === 1 ? noeud : noeud.parentElement;
    for (let e = debut; e; e = e.parentElement) {
      if (e.hasAttribute("data-no-i18n") || CLASSES_JOUEUR.some((c) => e.classList.contains(c))) return true;
      if (attribut && e === debut && (e.tagName === "INPUT" || e.tagName === "TEXTAREA")) continue;
      if (SAUTES.has(e.tagName)) return true;
    }
    return false;
  }

  function texte(noeud) {
    const v = noeud.nodeValue;
    if (!v || !/\S/.test(v) || ecrits.get(noeud) === v) return;
    if (exclu(noeud)) return;
    const t = traduire(v);
    if (t !== v) { ecrits.set(noeud, t); origines.set(noeud, v); noeud.nodeValue = t; }
  }

  function attributs(el) {
    if (!el.getAttribute || exclu(el, true)) return;
    for (const a of ATTRIBUTS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const t = traduire(v);
      if (t !== v) {
        let m = origAttr.get(el);
        if (!m) origAttr.set(el, (m = new Map()));
        m.set(a, { fr: v, en: t });
        el.setAttribute(a, t);
      }
    }
    /* Un bouton dont l'etiquette est dans value. */
    if (el.tagName === "INPUT" && /^(button|submit|reset)$/.test(el.type)) {
      const v = el.value;
      const t = traduire(v);
      if (t !== v) el.value = t;
    }
  }

  function arbre(racine) {
    if (!racine) return;
    if (racine.nodeType === 3) { texte(racine); return; }
    if (racine.nodeType !== 1 && racine.nodeType !== 11) return;
    if (racine.nodeType === 1) {
      if (SAUTES.has(racine.tagName) && racine.tagName !== "INPUT" && racine.tagName !== "TEXTAREA") return;
      if (racine.hasAttribute("data-no-i18n") || CLASSES_JOUEUR.some((c) => racine.classList.contains(c))) return;
      attributs(racine);
    }
    const doc = racine.ownerDocument || racine;
    const marche = doc.createTreeWalker(racine, 1 | 4, {
      acceptNode(n) {
        if (n.nodeType === 1) {
          if (n.hasAttribute("data-no-i18n") || CLASSES_JOUEUR.some((c) => n.classList.contains(c))) return 2;   // rejeter, sous-arbre compris
          if (SAUTES.has(n.tagName) && n.tagName !== "INPUT" && n.tagName !== "TEXTAREA") return 2;
          return 1;
        }
        return 1;
      },
    });
    for (let n = marche.nextNode(); n; n = marche.nextNode()) {
      if (n.nodeType === 3) texte(n);
      else attributs(n);
    }
  }

  /** Remet le francais partout ou on avait traduit, et coupe l'observateur. */
  function arreter(doc) {
    actif = false;
    if (observateur) { observateur.disconnect(); observateur = null; }
    doc.documentElement.lang = "fr";
    if (titreFr !== null) { doc.title = titreFr; titreFr = null; }
    const marche = doc.createTreeWalker(doc.body, 1 | 4);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) {
      if (n.nodeType === 3) {
        if (origines.has(n) && n.nodeValue === ecrits.get(n)) n.nodeValue = origines.get(n);
        origines.delete(n); ecrits.delete(n);
      } else {
        const m = origAttr.get(n);
        if (m) {
          for (const [a, { fr, en }] of m) if (n.getAttribute(a) === en) n.setAttribute(a, fr);
          origAttr.delete(n);
        }
      }
    }
    if (doc.body && origAttr.get(doc.body)) origAttr.delete(doc.body);
  }

  let titreFr = null;   // le titre de la fenetre avant traduction, pour le remettre en revenant au francais
  function demarrer(doc) {
    actif = true;
    titreFr = doc.title || null;
    doc.documentElement.lang = "en";
    arbre(doc.body);
    if (doc.title) {
      const t = traduire(doc.title);
      if (t !== doc.title) doc.title = t;
    }
    const MO = doc.defaultView && doc.defaultView.MutationObserver;
    if (!MO) return;
    observateur = new MO((muts) => {
      for (const m of muts) {
        if (m.type === "childList") m.addedNodes.forEach((n) => arbre(n));
        else if (m.type === "characterData") texte(m.target);
        else if (m.type === "attributes") attributs(m.target);
      }
    });
    observateur.observe(doc.body, {
      childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ATTRIBUTS,
    });
  }

  /* ---------------------------------------------------------------------
     Dates et nombres
     --------------------------------------------------------------------- */

  /* Le code demande « fr-FR » partout : en anglais, on sert les formats anglais
     (1,500 et non « 1 500 », 18/12/2026 en jour d'abord, heure sur 24 h). */
  function formats(fenetre) {
    if (fenetre.__oryvenFormats) return;
    fenetre.__oryvenFormats = true;
    /* Installes une fois pour toutes ; ne jouent que tant que l'anglais est actif. */
    const lieu = (l, de) => (actif && typeof l === "string" && /^fr\b/i.test(l) ? de : l);
    for (const [proto, nom, de] of [
      [fenetre.Date.prototype, "toLocaleString", "en-GB"],
      [fenetre.Date.prototype, "toLocaleDateString", "en-GB"],
      [fenetre.Date.prototype, "toLocaleTimeString", "en-GB"],
      [fenetre.Number.prototype, "toLocaleString", "en-US"],
    ]) {
      const original = proto[nom];
      proto[nom] = function (l, ...reste) { return original.call(this, lieu(l, de), ...reste); };
    }
  }

  /* ---------------------------------------------------------------------
     Choix de la langue
     --------------------------------------------------------------------- */

  function langueStockee(fenetre) {
    try { return fenetre.localStorage.getItem(CLE_STOCKAGE) === "en" ? "en" : "fr"; }
    catch { return "fr"; }
  }

  function memoriser(fenetre, langue) {
    try { fenetre.localStorage.setItem(CLE_STOCKAGE, langue); } catch { /* sans stockage : la config fait foi au prochain demarrage */ }
  }

  /** Change de langue tout de suite, sans recharger la fenetre. */
  function changer(fenetre, langue) {
    const en = langue === "en";
    memoriser(fenetre, en ? "en" : "fr");
    const doc = fenetre.document;
    if (en && !actif) { formats(fenetre); demarrer(doc); }
    else if (!en && actif) arreter(doc);
    return en ? "en" : "fr";
  }

  function init(fenetre, langue) {
    const doc = fenetre.document;
    charger(fenetre.ORYVEN_I18N_EN);
    if (langue !== "en") return;
    formats(fenetre);
    const lancer = () => demarrer(doc);
    if (doc.body) lancer();
    else doc.addEventListener("DOMContentLoaded", lancer, { once: true });
  }

  const api = { charger, traduire, chercher, arbre, init, changer, langueStockee, memoriser, estActif: () => actif };

  if (typeof window !== "undefined") {
    window.OryvenI18n = api;
    init(window, langueStockee(window));
  }
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
