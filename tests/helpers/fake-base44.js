"use strict";

/**
 * Double du backend REST de Base44, en memoire.
 *
 * Sert a tester le vrai code du relais (tools/license-worker/worker.js,
 * import direct, jamais une copie) sans jamais toucher au vrai Base44.
 * Generique : toute entite suit le meme schema REST que celui que le worker
 * appelle deja — liste/creation sur /entities/{Entity}, lecture/mise a
 * jour/suppression sur /entities/{Entity}/{id}.
 */
function createFakeBase44(options) {
  const entities = {};
  let nextId = 1;

  /* `ignorerFiltre` reproduit un backend qui cesse d'appliquer `q` et renvoie
     la collection entiere : champ renomme, evolution d'API, intermediaire qui
     rogne la requete. Le relais doit refiltrer lui-meme — sans quoi le
     premier enregistrement venu repond a la place du bon, et au barrage de
     licence c'est la licence d'un autre joueur qui fait foi. */
  const ignorerFiltre = !!(options && options.ignorerFiltre);

  function storeFor(name) {
    if (!entities[name]) entities[name] = new Map();
    return entities[name];
  }

  function jsonRes(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }

  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const method = (opts && opts.method) || "GET";
    const m = u.pathname.match(/\/entities\/(\w+)(?:\/([\w-]+))?$/);
    if (!m) return jsonRes(404, { error: "route_inconnue: " + u.pathname });
    const [, entity, id] = m;
    const store = storeFor(entity);

    if (method === "GET" && id) {
      const rec = store.get(id);
      return rec ? jsonRes(200, rec) : jsonRes(404, { error: "introuvable" });
    }
    if (method === "GET") {
      const q = !ignorerFiltre && u.searchParams.get("q")
        ? JSON.parse(u.searchParams.get("q"))
        : {};
      return jsonRes(200, [...store.values()].filter((r) => Object.keys(q).every((k) => r[k] === q[k])));
    }
    if (method === "POST" && !id) {
      const body = JSON.parse(opts.body);
      const rec = Object.assign({ id: String(nextId++) }, body);
      store.set(rec.id, rec);
      return jsonRes(200, rec);
    }
    if (method === "PUT" && id) {
      const rec = store.get(id);
      if (!rec) return jsonRes(404, { error: "introuvable" });
      Object.assign(rec, JSON.parse(opts.body));
      return jsonRes(200, rec);
    }
    if (method === "DELETE" && id) {
      const existed = store.delete(id);
      return existed ? jsonRes(200, {}) : jsonRes(404, { error: "introuvable" });
    }
    return jsonRes(404, { error: "non_gere: " + method + " " + u.pathname });
  }

  function seed(entityName, record) {
    const store = storeFor(entityName);
    const rec = Object.assign({ id: String(nextId++) }, record);
    store.set(rec.id, rec);
    return rec;
  }

  return { fetch, entities, seed };
}

module.exports = { createFakeBase44 };
