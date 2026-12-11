"use strict";

/* Le telechargement du launcher : publication et invitations.
 *
 * PHP n'est pas installe sur la machine de developpement : ce test lit les
 * sources et verifie les garde-fous qui comptent.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const P = "site/plugins/oryven/";
const lire = (p) => fs.readFileSync(path.join(ROOT, P + p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const dist = lire("src/Noyau/Distribution.php");
const ctrl = lire("src/Controllers/TelechargementController.php");
const web = lire("routes/web.php");
const routes = lire("src/Providers/RouteServiceProvider.php");
const provider = lire("src/Providers/OryvenServiceProvider.php");
const relais = lire("src/Noyau/Relais.php");
const depot = lire("src/Noyau/Depot.php");
const vue = lire("resources/views/telecharger.blade.php");
const admin = lire("resources/views/admin/versions.blade.php");
const panneau = lire("src/Controllers/Admin/PanneauController.php");

console.log("\n=== 1. Les invitations ===");
ok(/'empreinte CHAR\(64\) NOT NULL UNIQUE'/.test(dist) && !/'jeton /.test(dist),
   "seule l'empreinte du jeton est stockee, jamais le jeton");
ok(/random_bytes\(24\)/.test(dist), "jeton de 192 bits, impossible a deviner");
ok(/UPDATE invitations SET utilisations = utilisations \+ 1 WHERE empreinte = \?\s*'\s*\.' AND revoque = 0 AND expire_ms > \? AND utilisations < max_utilisations'/.test(dist),
   "consommer = un seul UPDATE conditionnel : deux clics simultanes ne depassent pas le maximum");
ok(/function consommer[\s\S]{0,400}=== 1;/.test(dist), "consommer ne reussit que si une ligne a change");
ok(/MAX_UTILISATIONS = 20/.test(dist) && /MAX_HEURES = 720/.test(dist), "nombre et duree bornes");

console.log("\n=== 2. Les pages publiques ===");
ok(/Route::get\('\/', 'public'\)/.test(web) && /Route::get\('\/\{jeton\}', 'invitation'\)/.test(web)
   && /Route::post\('\/\{jeton\}', 'invitationTelecharger'\)/.test(web), "GET montre, POST telecharge");
const getInvit = ctrl.slice(ctrl.indexOf("public function invitation("), ctrl.indexOf("public function invitationTelecharger("));
ok(!getInvit.includes("consommer") && !getInvit.includes("lienTemporaire"),
   "ouvrir le lien (GET, ou un robot qui le deplie) ne consomme rien");
const post = ctrl.slice(ctrl.indexOf("public function invitationTelecharger("));
ok(post.indexOf("lienTemporaire") < post.indexOf("consommer"), "le lien signe est obtenu AVANT de consommer : un echec GitHub ne brule pas l'invitation");
ok(/if \(! \$d->estPublie\(\) \|\| \$v === null\)/.test(ctrl.slice(ctrl.indexOf("public function publicTelecharger"))),
   "la porte publique est fermee quand le launcher n'est pas publie");
ok(!/estPublie/.test(post), "une invitation marche meme sans publication");
ok(/middleware\(\['web', 'throttle:30,1'\]\)/.test(routes), "pages publiques avec session, CSRF et limite de debit");
ok(/@csrf/.test(vue) && /method="POST"/.test(vue), "le bouton est un formulaire POST protege");
ok(/X-Robots-Tag', 'noindex, nofollow'/.test(ctrl) && /Referrer-Policy', 'no-referrer'/.test(ctrl),
   "pages non indexees, le jeton ne fuit pas par le Referer");

ok(!/redirect\(\)->away/.test(ctrl) && /header\('Refresh', '1; url='\.\$lien\)/.test(ctrl),
   "pas de redirection apres le formulaire : la CSP form-action 'self' la bloquerait dans le navigateur");
ok(/@elseif\(\$etat === 'lancement'\)/.test(vue) && /href="\{\{ \$lien \}\}"/.test(vue), "page de lancement avec lien de secours");

console.log("\n=== 3. GitHub ===");
ok(/CURLOPT_FOLLOWLOCATION => false/.test(dist) && /CURLOPT_PROTOCOLS => CURLPROTO_HTTPS/.test(dist),
   "le site lit la redirection signee sans telecharger le fichier");
ok(/'chiffrer' => fn \(string \$s\) => encrypt\(\$s\)/.test(provider), "le jeton GitHub est chiffre au repos");
ok(/type="password" name="jeton"/.test(admin) && !/\{\{\s*\$jeton/.test(admin), "le jeton n'est jamais reaffiche dans le panneau");
ok(/'telechargement' => url\('\/telecharger'\)/.test(provider) && /\$this->pageTelechargement : mb_substr/.test(relais),
   "le launcher (mise a jour) est envoye sur la page du site, plus sur le lien GitHub direct");

console.log("\n=== 4. Panneau et schema ===");
ok(/Enlever la publication/.test(admin) && /Publier le launcher/.test(admin), "bouton Publier / Enlever la publication");
ok(/Creer un lien d'invitation/.test(admin) && /value="\{\{ old\('max', 1\) \}\}"/.test(admin), "lien d'invitation, 1 telechargement par defaut");
ok(/Distribution::tables\(\$this->mysql\(\)\)/.test(depot), "les tables sont creees par la mise a niveau");
ok((panneau.match(/\$this->tracer\(/g) || []).length >= 5, "chaque action est tracee dans le journal");

console.log(fails === 0 ? "\ndistribution : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
