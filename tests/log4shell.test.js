"use strict";
/* Log4Shell sur les vieux log4j : voir core/ConfigLog4j.js. */
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const C = require("../core/ConfigLog4j");

let n = 0;
const ok = (nom, f) => { f(); n++; console.log("  ok  " + nom); };
const lib = (v) => [{ name: "com.google.guava:guava:17.0" }, { name: "org.apache.logging.log4j:log4j-core:" + v }];

ok("les versions sourdes a formatMsgNoLookups sont protegees", () => {
  for (const v of ["2.0-beta9", "2.8.1", "2.9.1", "illisible"]) assert.strictEqual(C.necessaire(lib(v)), true, v);
});
ok("les versions recentes gardent la configuration du jeu", () => {
  for (const v of ["2.10.0", "2.14.1", "2.22.1", "2.25.2"]) assert.strictEqual(C.necessaire(lib(v)), false, v);
  assert.strictEqual(C.necessaire([]), false);
  assert.strictEqual(C.necessaire(undefined), false);
});
ok("le filtre jette toute ligne portant une recherche, meme imbriquee", () => {
  const brut = /RegexFilter regex="([^"]+)" onMatch="DENY"/.exec(C.CONFIGURATION)[1];
  assert.strictEqual(brut, "(?s).*\\$\\{.*");
  const r = new RegExp("^" + brut.replace("(?s)", "") + "$", "s");
  assert.ok(r.test("<x> ${jndi:ldap://h/a}"));
  assert.ok(r.test("ligne\n${${lower:j}ndi:ldap://h/a}"));
  assert.ok(!r.test("<x> salut, 5$ {prix}"));
});
ok("le fichier est ecrit et designe par un chemin relatif sans espace", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "oryven log4j "));
  try {
    const args = C.arguments(d, lib("2.0-beta9"));
    assert.deepStrictEqual(args, ["-Dlog4j.configurationFile=evergreen/log4j-sur.xml"]);
    assert.strictEqual(fs.readFileSync(path.join(d, C.CHEMIN_RELATIF), "utf8"), C.CONFIGURATION);
    assert.deepStrictEqual(C.arguments(d, lib("2.25.2")), []);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
ok("le launcher ajoute ces arguments APRES ceux du profil et du joueur", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "launcher.js"), "utf8");
  assert.ok(/ConfigLog4j\.arguments\(gameDir, vj\.libraries\)/.test(src));
  assert.ok(/memArgs\.concat\(perf, screened\.kept, jvm, hardening\)/.test(src));
});
console.log(n + " controles passes.");
