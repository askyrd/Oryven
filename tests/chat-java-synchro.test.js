"use strict";

/* Les sources Java du chat en jeu sont GENEREES (tools/gen-chat-java.js) pour deux arbres :
   a la main, les deux divergeraient sans que rien ne le dise. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const A = "mods-source/src/main/java/fr/evergreen/mods/", B = "mods-source-1.21/src/main/java/fr/evergreen/mods/";
const src = (n) => lire("tools/chat-java/" + n);

ok(lire(A + "ChatEverGreen.java") === src("ChatEverGreen.java"), "ChatEverGreen.java (1.8.9) = source commune");
ok(lire(B + "ChatEverGreen.java") === src("ChatEverGreen.java"), "ChatEverGreen.java (1.21) = source commune");
const notifs = (imp) => src("NotifsEverGreen.java").replace("import @@DRAWCONTEXT@@;", imp).replace("@@DRAWCONTEXTCLASS@@", "DrawContext");
ok(lire(A + "NotifsEverGreen.java") === notifs("import fr.evergreen.mods.compat.DrawContext;"), "NotifsEverGreen.java (1.8.9) = source commune");
ok(lire(B + "NotifsEverGreen.java") === notifs("import net.minecraft.client.gui.DrawContext;"), "NotifsEverGreen.java (1.21) = source commune");

/* Le corps de l'ecran est le meme des deux cotes. */
const corps = (t) => t.slice(t.indexOf("private static final int PAD"), t.indexOf("public EverGreenChatScreen("));
ok(corps(lire(A + "screen/EverGreenChatScreen.java")) === corps(lire(B + "screen/EverGreenChatScreen.java")), "le corps de l'ecran de chat est identique dans les deux arbres");

/* Les branchements : un ecran ecrit et jamais ouvert, un bandeau jamais dessine. */
for (const [arbre, p] of [["1.8.9", A], ["1.21", B]]) {
  ok(/new EverGreenChatScreen\(/.test(lire(p + "screen/EverGreenAmisScreen.java")), arbre + " : l'ecran Amis ouvre le chat");
  ok(/NotifsEverGreen\.rendre\(/.test(lire(p + "HudRenderer.java")), arbre + " : le HUD dessine les bandeaux");
}

/* Le jeu n'appelle que les routes que l'API locale sert. */
const api = lire("api/server.js");
ok(/"\/v1\/social"/.test(api) && /"\/v1\/notifs"/.test(api), "l'API locale sert /v1/social et /v1/notifs");
ok(/\/v1\/social/.test(src("ChatEverGreen.java")) && /\/v1\/notifs/.test(src("NotifsEverGreen.java")), "le jeu les appelle");
ok(!/Authorization|accessToken|Bearer/i.test(src("ChatEverGreen.java") + src("NotifsEverGreen.java")), "aucun jeton Minecraft dans le code du jeu");

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
