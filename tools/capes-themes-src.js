"use strict";

/**
 * Les capes « themes » : dessins ORIGINAUX, en 10 x 16 (le dos d'une cape).
 *
 * Les themes viennent d'une planche de capes communautaires fournie par le
 * proprietaire (lanterne, bonhomme de neige, couronne...). Les dessins, eux,
 * sont faits ici, pixel par pixel : un theme n'appartient a personne, le
 * dessin d'un autre createur si. Les capes officielles de Mojang de la
 * planche n'ont PAS ete reprises : les vendre laisserait croire qu'on
 * possede la vraie cape. Pas non plus de licences (Pokemon, Dragon Ball,
 * Scooby-Doo, The Owl House).
 *
 * Chaque cape : `art` (16 lignes de 10 caracteres, chaque caractere une cle
 * de `pal`), ou `miroir` (16 lignes de 5, completees par leur reflet), ou
 * `gen(x, y)` qui rend une cle de `pal`.
 *
 * Generateur : node tools/make-capes-themes.js
 */

const k16 = (c) => Array(16).fill(c.repeat(10));

/* Bruit deterministe : meme image a chaque generation. */
function bruit(x, y, graine) {
  let h = (x * 374761393 + y * 668265263 + graine * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* Une couleur unie, avec un filet plus sombre au bord. */
function unie(style, name, couleur, bord, price) {
  return {
    style, name, rarity: "common", price,
    pal: { c: couleur, b: bord },
    gen: (x, y) => (x === 0 || x === 9 || y === 0 || y === 15 ? "b" : "c"),
  };
}

const AILES = [
  "gggggggggg",
  "gwggggggwg",
  "gwwggggwwg",
  "gwwwggwwwg",
  "gwwwwwwwwg",
  "glwwwwwwlg",
  "glwwggwwlg",
  "gllwggwllg",
  "ggllggllgg",
  "ggglgglggg",
  "gggggggggg",
  "gggggggggg",
  "gggggggggg",
  "gggggggggg",
  "gggggggggg",
  "gggggggggg",
];

const COEUR = [
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkrrkkrrkk",
  "krlrrrrrrk",
  "krrrrrrrrk",
  "kkrrrrrrkk",
  "kkdrrrrdkk",
  "kkkdrrdkkk",
  "kkkkddkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
  "kkkkkkkkkk",
];

const THEMES = [
  /* ---- Unies et drapeaux ------------------------------------------- */
  unie("uniorange", "Cape Orange", "#F07A1A", "#C25E0E", 150),
  unie("univiolet", "Cape Violette", "#8A2BE2", "#6A1CB4", 150),
  unie("unibleu", "Cape Bleu roi", "#2D3BE0", "#1F29A8", 150),
  unie("unirouge", "Cape Rouge", "#C8161E", "#960E14", 150),
  unie("uninoir", "Cape Noire", "#141414", "#2A2A2A", 150),
  unie("unicitron", "Cape Citron vert", "#B5EB3E", "#8CBF26", 150),
  unie("unicyan", "Cape Cyan", "#00D8F5", "#00A6BE", 150),
  {
    style: "drapeautrans", name: "Cape Drapeau trans", rarity: "common", price: 180,
    pal: { b: "#5BCEFA", p: "#F5A9B8", w: "#FFFFFF" },
    gen: (x) => "bbppwwppbb"[x],
  },
  {
    style: "drapeaubi", name: "Cape Drapeau bi", rarity: "common", price: 180,
    pal: { m: "#D60270", v: "#9B4F96", b: "#0038A8" },
    gen: (x, y) => (y < 6 ? "m" : y < 10 ? "v" : "b"),
  },

  /* ---- Visages ------------------------------------------------------ */
  {
    style: "sourire", name: "Cape Sourire", rarity: "common", price: 190,
    pal: { k: "#0B0B0B", w: "#F5F5F5" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkwkkkkwkk", "kkwkkkkwkk", "kkkkkkkkkk", "kwkkkkkkwk",
      "kkwwwwwwkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "sourirejaune", name: "Cape Sourire jaune", rarity: "common", price: 190,
    pal: { y: "#F6CC1E", k: "#1A1A1A" },
    art: [
      "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy", "yykkyykkyy",
      "yykkyykkyy", "yyyyyyyyyy", "yyyyyyyyyy", "ykkyyyykky",
      "ykkkyykkky", "yykkkkkkyy", "yyykkkkyyy", "yyyyyyyyyy",
      "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy",
    ],
  },
  {
    style: "sourireviolet", name: "Cape Sourire violet", rarity: "common", price: 190,
    pal: { k: "#0A0A12", p: "#7A1FE0" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kpkkkkkkpk",
      "kpkkkkkkpk", "kkkkkkkkkk", "kkkkkkkkkk", "kkpkkkkpkk",
      "kkpkkkkpkk", "kkppppppkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "smileybleu", name: "Cape Smiley bleu", rarity: "common", price: 200,
    pal: { b: "#6A9BDA", w: "#FFFFFF", l: "#DCE9F8" },
    art: [
      "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb",
      "bbwbbbbwbb", "bbwbbbbwbb", "bbbbbbbbbb", "blbbbbbblb",
      "bbbbbbbbbb", "bbbwwwwbbb", "bbbbbbbbbb", "bbbbbbbbbb",
      "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb",
    ],
  },
  {
    style: "regard", name: "Cape Regard", rarity: "common", price: 200,
    pal: { k: "#141414", w: "#F6F6F6", r: "#D8323C" },
    art: [
      "kkkkkkkkkk", "kwwwwwwwwk", "kwwwwwwwwk", "kwwwwwwwwk",
      "kwwwwwwwwk", "kwwwwwwwwk", "kwkkwwkkwk", "kwwwwwwwwk",
      "kwrwwwwrwk", "kwwwkkwwwk", "kwwwwwwwwk", "kwwwwwwwwk",
      "kwwwwwwwwk", "kwwwwwwwwk", "kwwwwwwwwk", "kkkkkkkkkk",
    ],
  },
  {
    style: "souriresinistre", name: "Cape Sourire sinistre", rarity: "rare", price: 320,
    pal: { k: "#111827", r: "#7A0A0A" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkrkkkkrkk",
      "kkkrkkrkkk", "kkrrkkrrkk", "kkkkkkkkkk", "krkkkkkkrk",
      "kkrkkkkrkk", "kkkrrrrkkk", "kkkkrrkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "yeuxrouges", name: "Cape Yeux rouges", rarity: "rare", price: 300,
    pal: { k: "#050505", w: "#F2F2F2", r: "#E01010" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kwrkkkkwrk", "kwrkkkkwrk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "masque", name: "Cape Masque", rarity: "rare", price: 340,
    pal: { k: "#0C0C0C", m: "#2A2A2A", e: "#E0E0E0" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kmmmmmmmmk", "meemmmmeem", "mmmmmmmmmm",
      "kmmmkkmmmk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "interrogation", name: "Cape Point d'interrogation", rarity: "common", price: 200,
    pal: { w: "#F5F5F5", k: "#151515" },
    art: [
      "wwwwwwwwww", "wwwkkkkwww", "wwkkkkkkww", "wwkkwwkkww",
      "wwwwwwkkww", "wwwwwkkkww", "wwwwkkkwww", "wwwwkkwwww",
      "wwwwkkwwww", "wwwwwwwwww", "wwwwkkwwww", "wwwwkkwwww",
      "wwwwwwwwww", "wwwwwwwwww", "wwwwwwwwww", "wwwwwwwwww",
    ],
  },

  /* ---- Objets et symboles ------------------------------------------- */
  {
    style: "echarpe", name: "Cape Écharpe", rarity: "rare", price: 380,
    pal: { g: "#5A5150", r: "#B02A35", w: "#F2EEEA" },
    art: [
      "rrwwrrwwrr", "rrwwrrwwrr", "grrrgggggg", "gwwwgggggg",
      "grrrgggggg", "gwwwgggggg", "grrrgggggg", "gwwwgggggg",
      "grrrgggggg", "gwwwgggggg", "grrrgggggg", "gwwwgggggg",
      "gwrwgggggg", "gggggggggg", "gggggggggg", "gggggggggg",
    ],
  },
  {
    style: "epee", name: "Cape Épée", rarity: "rare", price: 450,
    pal: { b: "#0B2A33", y: "#F5E98A", l: "#FFFBD0", g: "#3E8E6A", h: "#7A5230", p: "#C9A227" },
    art: [
      "bbbbbbbbbb", "bbbbblbbbb", "bbbbylbbbb", "bbbbylbbbb",
      "bbbbylbbbb", "bbbbylbbbb", "bbbbylbbbb", "bbbbylbbbb",
      "bbbbylbbbb", "bggggggggb", "bbbbhhbbbb", "bbbbhhbbbb",
      "bbbbhhbbbb", "bbbbppbbbb", "bbbbbbbbbb", "bbbbbbbbbb",
    ],
  },
  {
    style: "oeil", name: "Cape Œil", rarity: "rare", price: 420,
    pal: { k: "#0A0A0A", w: "#F2F2F2", i: "#2BA3C9" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkwwwwkkk", "kkwwwwwwkk", "kwwwiiwwwk", "kwwikkiwwk",
      "kwwikkiwwk", "kwwwiiwwwk", "kkwwwwwwkk", "kkkwwwwkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "noeudrouge", name: "Cape Nœud rouge", rarity: "common", price: 220,
    pal: { k: "#0B0B0B", r: "#D63A3A", d: "#9B1F24", w: "#EDEDED" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kwrrkkrrwk", "krrrddrrrk",
      "kkrrddrrkk", "kkkrkkrkkk", "kkkkkkkkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "noeudpapillon", name: "Cape Nœud papillon", rarity: "rare", price: 360,
    pal: { a: "#D8789E", b: "#B8577E", c: "#8A3A5A", p: "#F2A6D8", l: "#FAD0EE" },
    art: [
      "aaaaaaaaaa", "aaaaaaaaaa", "aaaaaaaaaa", "aaaaaaaaaa",
      "apppaapppa", "aplpppplpa", "apppaapppa", "aapaaaapaa",
      "bbpbbbbpbb", "bbbbbbbbbb", "bbbbbbbbbb", "bbbbbbbbbb",
      "cccccccccc", "cccccccccc", "cccccccccc", "cccccccccc",
    ],
  },
  {
    style: "coeur", name: "Cape Cœur", rarity: "rare", price: 400,
    pal: { k: "#140B0B", r: "#D11F2B", l: "#F0505B", d: "#8A1018" },
    art: COEUR,
  },
  {
    style: "coeurglace", name: "Cape Cœur de glace", rarity: "rare", price: 400,
    pal: { k: "#78C2EC", r: "#1F5F9E", l: "#4E8FD0", d: "#123E6B" },
    art: COEUR,
  },
  {
    style: "couronne", name: "Cape Couronne", rarity: "epic", price: 820,
    pal: { f: "#2A1A3C", p: "#3A2550", y: "#F2D21B", d: "#C9A010", r: "#D8304A" },
    art: [
      "ffffffffff", "fppppppppf", "fppppppppf", "fppppppppf",
      "fppppppppf", "fppppppppf", "fyppyyppyf", "fyyyyyyyyf",
      "fyyryyryyf", "fddddddddf", "fppppppppf", "fppppppppf",
      "fppppppppf", "fppppppppf", "fppppppppf", "ffffffffff",
    ],
  },
  {
    style: "lanterne", name: "Cape Lanterne", rarity: "epic", price: 900,
    pal: { k: "#0B0B0B", c: "#4A4A4A", i: "#3B3B3B", w: "#7A4A1A", y: "#FFD36B", o: "#F5A23A", l: "#FFF1B5" },
    art: [
      "kkkkcckkkk", "kkkkcckkkk", "kkkkcckkkk", "kkkiiiikkk",
      "kkwwwwwwkk", "kkioyyoikk", "kkiyllyikk", "kkiyllyikk",
      "kkioyyoikk", "kkiooooikk", "kkwwwwwwkk", "kkkiiiikkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "clochette", name: "Cape Clochette", rarity: "rare", price: 480,
    pal: { g: "#14402A", r: "#C8202E", y: "#E8B83A", d: "#B88A20", w: "#F2F2F2" },
    art: [
      "wgggggggwg", "gggrrrrggg", "ggggyygggg", "gggyyyyggg",
      "gggyyyyggg", "ggyyyyyygg", "ggyyyyyygg", "gyyyyyyyyg",
      "gddddddddg", "ggggddgggg", "gggggggggg", "gwgggggwgg",
      "gggggggggg", "ggggwggggg", "gggggggggw", "gggggggggg",
    ],
  },
  {
    style: "patte", name: "Cape Patte", rarity: "common", price: 230,
    pal: { c: "#D9D3BC", k: "#141414" },
    art: [
      "cccccccccc", "cckkcckkcc", "cckkcckkcc", "kcccccccck",
      "kkcccccckk", "cccckkcccc", "ccckkkkccc", "cckkkkkkcc",
      "cckkkkkkcc", "cckkkkkkcc", "ccckkkkccc", "cccccccccc",
      "cccccccccc", "cccccccccc", "cccccccccc", "cccccccccc",
    ],
  },
  {
    style: "gaufre", name: "Cape Gaufre", rarity: "common", price: 240,
    pal: { d: "#8A5A2B", l: "#E8C77A", m: "#C9963F" },
    gen: (x, y) => (y % 3 === 0 || x % 3 === 0 ? "d" : y % 3 === 1 ? "l" : "m"),
  },
  {
    style: "damierrose", name: "Cape Damier rose", rarity: "common", price: 220,
    pal: { m: "#E040C8", k: "#1A1A1A" },
    gen: (x, y) => ((Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? "k" : "m"),
  },
  {
    style: "bulles", name: "Cape Bulles", rarity: "common", price: 250,
    pal: { b: "#B4D4F2", l: "#7FAEDD", w: "#F2F8FF" },
    art: [
      "bbbbbbbbbb", "bllbbbbbbb", "lwblbbbbbb", "lbblbbbllb",
      "bllbbblwbl", "bbbbbblbbl", "bbbbbbbllb", "bbbbbbbbbb",
      "bbbllbbbbb", "bblwblbbbb", "bblbblbbbb", "bbbllbbbbb",
      "bbbbbbbblb", "bbbbbbblwl", "blbbbbbblb", "bbbbbbbbbb",
    ],
  },
  {
    style: "mandala", name: "Cape Mandala", rarity: "legendary", price: 1350,
    pal: { k: "#000000", c: "#5AD0F0", b: "#1E5AE0", r: "#E02A2A", y: "#F5C21A", o: "#F08A1A", p: "#7A3AD8", g: "#20E040" },
    miroir: [
      "gkkkk", "gkkcc", "kkccc", "kyoob", "kobbp", "kbprr", "kbprr", "kobbp",
      "kyoob", "kkccc", "gkkcc", "gkkkk", "kkkkk", "kkccc", "gkkkk", "ggggg",
    ],
  },
  {
    style: "nacre", name: "Cape Nacre", rarity: "epic", price: 760,
    pal: { a: "#CFE8F7", b: "#E6D6F5", c: "#F7E3F0", d: "#FFF3D6", e: "#D7F2EC", w: "#FFFFFF" },
    gen: (x, y) => (bruit(x, y, 7) > 0.93 ? "w" : "abcde"[Math.floor((x + y * 1.4) / 3) % 5]),
  },

  /* ---- Animaux et creatures ----------------------------------------- */
  {
    style: "grenouille", name: "Cape Grenouille", rarity: "rare", price: 420,
    pal: { g: "#6CC04A", d: "#3E8A2A", w: "#F0F0F0", k: "#1A1A1A", r: "#B8322F", p: "#F08CA8" },
    art: [
      "gggggggggg", "gwwwggwwwg", "gwkwggwkwg", "gwwwggwwwg",
      "gggggggggg", "gggdggdggg", "gggggggggg", "grrrrrrrrg",
      "grrrrppprg", "ggrrrpppgg", "gggggggggg", "gggggggggg",
      "ggdggggdgg", "gggggggggg", "gdggggggdg", "gggggggggg",
    ],
  },
  {
    style: "axolotl", name: "Cape Axolotl", rarity: "epic", price: 780,
    pal: { n: "#14233F", p: "#F3A6C8", q: "#D9739E", o: "#E0507A", k: "#1B1030" },
    art: [
      "nnnnnnnnnn", "onnnnnnnno", "oonppppnoo", "noppppppon",
      "nqpkppkpqn", "oppppppppo", "npppqqpppn", "nnppppppnn",
      "nnnppppnnn", "nnppppppnn", "nnppnnppnn", "nnqqnnqqnn",
      "nnnnnnnnnn", "nnnnnnnnnn", "nnnnnnnnnn", "nnnnnnnnnn",
    ],
  },
  {
    style: "corbeau", name: "Cape Corbeau", rarity: "epic", price: 740,
    pal: { k: "#0D0D10", m: "#ECECEC", b: "#4A4E66", r: "#D23A3A", o: "#8A6A2E" },
    art: [
      "kkkkkkkkkk", "kkkkkkmmmk", "kkkkkkkmmk", "kkkkkkkmmk",
      "kkkkkkmmmk", "kkbbkkkkkk", "obrbbkkkkk", "kbbbbbkkkk",
      "kkbbbbbkkk", "kkkbbbbbkk", "kkkobbbkkk", "oooooooooo",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "oie", name: "Cape Oie", rarity: "rare", price: 440,
    pal: { b: "#7B79E6", w: "#F5F5F5", g: "#BFBFC8", k: "#151515", o: "#F08A2A" },
    art: [
      "bbbbbbbbbb", "bbbbkkkbbb", "bbookwkbbb", "bbbbkkkbbb",
      "bbbbbkkbbb", "bbbbbkkbbb", "bbbbwwwbbb", "bbbwwwwwbb",
      "bbwwwgwwwb", "bbwwggwwwb", "bbwwwwwwbb", "bbbwwwwbbb",
      "bbbbobobbb", "bbbbobobbb", "bbbooboobb", "bbbbbbbbbb",
    ],
  },
  {
    style: "poussin", name: "Cape Poussin", rarity: "common", price: 240,
    pal: { y: "#F7CB1F", k: "#4A3A10", o: "#F0A020", d: "#D88A10" },
    art: [
      "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy",
      "yykyyyykyy", "yyyyyyyyyy", "yyyyooyyyy", "yyyooooyyy",
      "yyyyddyyyy", "yyyyyyyyyy", "yyyyyyyyyy", "ydyyyyyydy",
      "yddyyyyddy", "yyyyyyyyyy", "yyyyyyyyyy", "yyyyyyyyyy",
    ],
  },
  {
    style: "chauvesouris", name: "Cape Chauve-souris", rarity: "rare", price: 460,
    pal: { n: "#1A2650", y: "#F2D04A", k: "#0A0A14", s: "#8090C0" },
    art: [
      "nnnnnnnnnn", "nnyynnnnnn", "nyyyynnnnn", "nyyyynnnnn",
      "nnyynnnnnn", "nnnnnnnnnn", "kknnkknnkk", "kkkkkkkkkk",
      "nkkkkkkkkn", "nnkknnkknn", "nnknnnnknn", "nnnnnnnnnn",
      "nnnnnnsnnn", "nnnnnnnnnn", "nsnnnnnnnn", "nnnnnnnnnn",
    ],
  },
  {
    style: "slime", name: "Cape Slime", rarity: "rare", price: 380,
    pal: { l: "#A6E39A", g: "#7ACC6A", d: "#3E8A3A", m: "#5DB050" },
    art: [
      "llllllllll", "lggggggggl", "lggggggggl", "lgddggddgl",
      "lgddggddgl", "lggggggggl", "lgggddgggl", "lggggggggl",
      "lgmgggggml", "lggggggggl", "lggggggggl", "lgmggmgggl",
      "lggggggggl", "lggggggggl", "lggggggggl", "llllllllll",
    ],
  },
  {
    style: "golemneige", name: "Cape Golem de neige", rarity: "rare", price: 420,
    pal: { s: "#DDF3F0", d: "#3E5A5A", l: "#BEE6E1" },
    art: [
      "ssssssssss", "ssssssssss", "ssddssddss", "ssddssddss",
      "ssssssssss", "ssssddssss", "ssssssssss", "ssdsdsdsss",
      "ssssssssss", "llllllllll", "ssssdsssss", "ssssssssss",
      "ssssdsssss", "ssssssssss", "llllllllll", "ssssssssss",
    ],
  },
  {
    style: "fantome", name: "Cape Fantôme", rarity: "epic", price: 720,
    pal: { n: "#13304A", m: "#2A5A80", w: "#EEF2F5", k: "#1A1A1A", l: "#7FC0E8" },
    art: [
      "nnnnnnnnnn", "nnnnnnnnnn", "nnnwwwwnnn", "nnwwwwwwnn",
      "nnwkwwkwnn", "nnwkwwkwnn", "nnwwwwwwnn", "nnwwkkwwnn",
      "nnwwkkwwnn", "nnwwwwwwnn", "nnlwwwwlnn", "nnllwwllnn",
      "nmllllllmn", "mmmllllmmm", "mmmmllmmmm", "mmmmmmmmmm",
    ],
  },
  {
    style: "crane", name: "Cape Crâne", rarity: "rare", price: 480,
    pal: { k: "#121212", w: "#F2F2F2", c: "#2BD0F0", g: "#9A9A9A" },
    art: [
      "kkkkkkkkkk", "kkkkkkkkkk", "kkwwwwwwkk", "kwwwwwwwwk",
      "kwwwwwwwwk", "kwkkwwkkwk", "kwkcwwkcwk", "kwwwkkwwwk",
      "kkwwwwwwkk", "kkwgwgwgkk", "kkkwwwwkkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "ailesargent", name: "Cape Ailes d'argent", rarity: "epic", price: 860,
    pal: { g: "#5F7487", w: "#E8E8EC", l: "#B9C3CD" },
    art: AILES,
  },
  {
    style: "ailesviolettes", name: "Cape Ailes violettes", rarity: "epic", price: 880,
    pal: { g: "#2A0F45", w: "#9B30E0", l: "#C77DFF", d: "#5E1A99" },
    art: AILES.slice(0, 13).concat(["dgdgdgdgdg", "gdgdgdgdgd", "dddddddddd"]),
  },

  /* ---- Fetes et saisons --------------------------------------------- */
  {
    style: "citrouille", name: "Cape Citrouille", rarity: "rare", price: 460,
    pal: { n: "#0E2350", o: "#F07A1A", d: "#C25510", k: "#1A0E05", s: "#2F7A2F" },
    art: [
      "nnnnnnnnnn", "nnnnssnnnn", "nnnnsnnnnn", "nnoooooonn",
      "noooooooon", "nokkookkon", "noooooooon", "nooookooon",
      "nokokokokn", "nookkkkoon", "noooooooon", "nnddddddnn",
      "nnnnnnnnnn", "nnnnnnnnnn", "nnnnnnnnnn", "nnnnnnnnnn",
    ],
  },
  {
    style: "bonhommeneige", name: "Cape Bonhomme de neige", rarity: "rare", price: 500,
    pal: { g: "#C9C9CC", w: "#F7F7F7", k: "#2B2B2B", o: "#E07A1F", h: "#3A3A3A" },
    art: [
      "ggghhhhggg", "ggghhhhggg", "gghhhhhhgg", "gggwwwwggg",
      "ggwkwwkwgg", "ggwwwoowgg", "gggwwwwggg", "ggwwwwwwgg",
      "gwwwwkwwwg", "gwwwwwwwwg", "gwwwwkwwwg", "ggwwwwwwgg",
      "gwwwwwwwwg", "gwwwwwwwwg", "ggwwwwwwgg", "gggggggggg",
    ],
  },
  {
    style: "flocon", name: "Cape Flocon", rarity: "rare", price: 440,
    pal: { n: "#1C2E66", w: "#F2F6FF", l: "#9FB8E8" },
    art: [
      "nnnnnnnnnn", "nnnnwwnnnn", "nwnnwwnnwn", "nnwnwwnwnn",
      "nnnwwwwnnn", "nlwwwwwwln", "nnnwwwwnnn", "nnwnwwnwnn",
      "nwnnwwnnwn", "nnnnwwnnnn", "nnnnnnnnnn", "nnnlnnnnnn",
      "nnnnnnnnnn", "nnnnnnnlnn", "nlnnnnnnnn", "nnnnnnnnnn",
    ],
  },
  {
    style: "paindepices", name: "Cape Pain d'épices", rarity: "rare", price: 480,
    pal: { b: "#5A3A22", c: "#C97A35", w: "#FFFFFF", r: "#D8304A", g: "#2FA35A" },
    art: [
      "bbbbbbbbbb", "bbbbccbbbb", "bbbccccbbb", "bbbwccwbbb",
      "bbbcwwcbbb", "bbbbccbbbb", "bccccccccb", "bcwcrccwcb",
      "bbbcgccbbb", "bbbcrccbbb", "bbccccccbb", "bbccbbccbb",
      "bbccbbccbb", "bwccbbccwb", "bbbbbbbbbb", "bbbbbbbbbb",
    ],
  },
  {
    style: "sucredorge", name: "Cape Sucre d'orge", rarity: "common", price: 260,
    pal: { g: "#1E4D2B", r: "#D8243A", w: "#F6F6F6" },
    art: [
      "gggggggggg", "gggwrwrggg", "ggrwggwrgg", "ggwrggrwgg",
      "ggrwgggggg", "ggwrgggggg", "ggrwgggggg", "ggwrgggggg",
      "ggrwgggggg", "ggwrgggggg", "ggrwgggggg", "ggwrgggggg",
      "ggrwgggggg", "ggwrgggggg", "ggrwgggggg", "gggggggggg",
    ],
  },
  {
    style: "bonnetnoel", name: "Cape Bonnet de Noël", rarity: "rare", price: 420,
    pal: { k: "#2A0F14", r: "#D83A3A", d: "#A02024", w: "#F4F4F4" },
    art: [
      "kkkkkkkwwk", "kkkkkkrwwk", "kkkkrrrkkk", "kkkrrrrkkk",
      "kkrrrrrrkk", "kkrrdrrrkk", "krrrrrdrrk", "krrrrrrrrk",
      "kwwwwwwwwk", "kwwwwwwwwk", "kkkkkkkkkk", "kkwkkkkkwk",
      "kkkkkkkkkk", "kkkkwkkkkk", "kkkkkkkkkk", "kwkkkkkwkk",
    ],
  },
  {
    style: "sapinnoel", name: "Cape Sapin de Noël", rarity: "epic", price: 760,
    pal: { r: "#B3121E", g: "#1F9A3A", y: "#F5D020", b: "#2E6FE0", o: "#F5A020", t: "#5A2E10", w: "#F2F2F2" },
    art: [
      "rrrryyrrrr", "rrrrggrrrr", "rrrggggrrr", "rrrgbggrrr",
      "rrggggggrr", "rrggogggrr", "rggggggggr", "rggbgggogr",
      "rggggggggr", "rrrrttrrrr", "rrrrttrrrr", "rrrrrrrrrr",
      "rrrrrrrrrr", "wrwrwrwrwr", "wwwwwwwwww", "wwwwwwwwww",
    ],
  },
  {
    style: "sapinneige", name: "Cape Sapin enneigé", rarity: "rare", price: 460,
    pal: { w: "#F0F0F0", l: "#D6D6D6", t: "#9AA3A0", d: "#6F7875", b: "#4E2A12", g: "#BDBDBD" },
    art: [
      "llllllllll", "wwwwttwwww", "wwwttttwww", "wwwwttwwww",
      "wwwttttwww", "wwtttdttww", "wwwttttwww", "wwttttttww",
      "wtttdtdttw", "wwwwbbwwww", "wwwwbbwwww", "gggggggggg",
      "llllllllll", "wwwwwwwwww", "llllllllll", "gggggggggg",
    ],
  },

  /* ---- Nature, ciel, decors ----------------------------------------- */
  {
    style: "roseblanche", name: "Cape Rose blanche", rarity: "epic", price: 740,
    pal: { k: "#111111", w: "#F4F4F4", l: "#C9C9C9", d: "#8A8A8A", s: "#1E4A1E", t: "#2E6B2E" },
    art: [
      "kkkkkkkkkk", "kkkkwwkkkk", "kkkwwwlkkk", "kklwwlwlkk",
      "kkdlwwldkk", "kkkdlldkkk", "kkkkskkkkk", "kkkkskkkkk",
      "kktksskkkk", "kkttskkkkk", "kkkkskttkk", "kkkksttkkk",
      "kkkkskkkkk", "kkkkskkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "citron", name: "Cape Citron", rarity: "common", price: 240,
    pal: { k: "#1C1A08", y: "#F6D728", d: "#C7A51A", g: "#6DBE3A", w: "#FFF6A8" },
    art: [
      "kkkkkkkkkk", "kkkkkkggkk", "kkkkkggkkk", "kkkyyyykkk",
      "kkyywyyykk", "kyywyyyyyk", "kyyyyyyyyk", "kyyyyyyydk",
      "kyyyyyyydk", "kkyyyyyddk", "kkkyydddkk", "kkkkkkkkkk",
      "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk", "kkkkkkkkkk",
    ],
  },
  {
    style: "pins", name: "Cape Pins", rarity: "rare", price: 420,
    pal: { k: "#121417", m: "#E8E4D0", s: "#7A7A7A", d: "#1F4A2C", g: "#2E6B3E" },
    art: [
      "kkkkkkkkkk", "kskkkkkmmk", "kkkkkskmmk", "kkskkkkkkk",
      "kgkkkkkkkk", "kgkkkdkkkk", "ggkkkdkkgk", "gggkdddkgk",
      "gggkdddggg", "ggggddddgg", "gggdddddgg", "ggddddddgg",
      "gdddgdddgg", "dddggdddgd", "ddgggddddd", "dddddddddd",
    ],
  },
  {
    style: "etoilepolaire", name: "Cape Étoile polaire", rarity: "epic", price: 720,
    pal: { n: "#151B3A", w: "#E6E6FF", l: "#9C9CE0", p: "#5A4FA8" },
    art: [
      "nnnnnnnnnn", "nnnnnnnnnn", "nnnnwwnnnn", "nnnnwwnnnn",
      "nnnlwwlnnn", "nlwwwwwwln", "nnnlwwlnnn", "nnnnwwnnnn",
      "nnnnwwnnnn", "nnnnllnnnn", "nnnnnnnnnn", "nnlnnnnnnn",
      "nnnnnnnlnn", "pnnnnnnnnp", "ppnnnnnnpp", "pppppppppp",
    ],
  },
  {
    style: "planete", name: "Cape Planète bleue", rarity: "epic", price: 780,
    pal: { k: "#0B0726", b: "#1F5FD0", g: "#5CB84A", w: "#E8E8F0", s: "#C8C8E8", m: "#8C8C9A" },
    art: [
      "kskkkkkksk", "kkkkkkkkkk", "kkkbbbbkkk", "kkbggbbbkk",
      "kbbggbbgbk", "kbbbbbggbk", "kbgbbbbbbk", "kbggbbwbbk",
      "kkbbbbbbkk", "kkkbbbbkkk", "kkkkkkkkkk", "kkkkkkskkk",
      "kskkkkkkkk", "kkkkkkkkkk", "mmmmmmmmmm", "mmmmmmmmmm",
    ],
  },
  {
    style: "nuitetoilee", name: "Cape Nuit étoilée", rarity: "legendary", price: 1300,
    pal: { n: "#1E2A6A", b: "#3550A0", l: "#6A88D0", y: "#F2C230", o: "#E09A20", k: "#141414", d: "#2A2A3A" },
    art: [
      "nbbnnnnyyn", "bllbnnyoyn", "nbbllnnyyn", "nnbbllbnnn",
      "knnnbllbbn", "kknnnbblln", "kknynnnbbn", "kknnnlbbnn",
      "kkkbllbnnn", "kkkbbnnnyn", "kkknnnnnnn", "kkkbbnnbbn",
      "kkkkbbbbbb", "kkkkddyddd", "kkkdddyddd", "kkdddddddd",
    ],
  },
  {
    style: "cheminee", name: "Cape Cheminée", rarity: "rare", price: 480,
    pal: { o: "#E07A1A", y: "#F5B23A", b: "#5A3A20", f: "#FF9A3A", r: "#8A2A08" },
    art: [
      "oyooyooyoo", "oooooooooo", "ooyooyooyo", "oooooooooo",
      "obbbbbbbbo", "obrrrrrrbo", "obrrffrrbo", "obrfyyfrbo",
      "obfyyyyfbo", "obbbbbbbbo", "oooooooooo", "ooyooyooyo",
      "oooooooooo", "oyooyooyoo", "rrrrrrrrrr", "rrrrrrrrrr",
    ],
  },
  {
    style: "blocherbe", name: "Cape Bloc d'herbe", rarity: "rare", price: 400,
    pal: { a: "#5DBE2A", b: "#4CA020", c: "#7A5230", d: "#5E3E22", e: "#8A6A40", f: "#4A4A4A", g: "#666666" },
    gen: (x, y) => {
      const r = bruit(x, y, 3);
      if (y < 3 || (y === 3 && r > 0.5)) return r > 0.6 ? "b" : "a";
      if (y < 11) return r > 0.75 ? "e" : r > 0.45 ? "d" : "c";
      return r > 0.5 ? "g" : "f";
    },
  },
];

/* Mise a plat : 16 chaines de 10 cles, quelle que soit la forme d'origine. */
function dessin(t) {
  if (t.art) return t.art;
  if (t.miroir) return t.miroir.map((h) => h + h.split("").reverse().join(""));
  const lignes = [];
  for (let y = 0; y < 16; y++) {
    let l = "";
    for (let x = 0; x < 10; x++) l += t.gen(x, y);
    lignes.push(l);
  }
  return lignes;
}

module.exports = { THEMES, dessin, k16 };
