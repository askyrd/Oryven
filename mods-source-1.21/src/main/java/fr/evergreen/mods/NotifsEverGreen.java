package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.gui.DrawContext;
import fr.evergreen.mods.screen.Draw;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Notifications du launcher, affichees en jeu comme des bandeaux de telephone.
 *
 * ------------------------------------------------------------------------
 * D'ou elles viennent
 * ------------------------------------------------------------------------
 *
 * Du launcher, qui est le seul a savoir (core/Notifications.js) : message
 * d'ami, demande d'ami, invitation de groupe, Coins recus, achat, licence.
 * Un fil dedie les releve (GET /v1/notifs) toutes les quelques secondes ; le
 * rendu ne fait que lire une file.
 *
 * Le jeu donne un REPERE (l'identifiant de la derniere notification qu'il
 * connait) et recoit ce qui est arrive depuis. A la premiere demande il n'a
 * pas de repere : il n'obtient rien d'ancien, seulement le repere courant. Une
 * annonce vieille de trois jours ne doit pas surgir a l'ouverture de la partie.
 *
 * ------------------------------------------------------------------------
 * Ce qui se voit
 * ------------------------------------------------------------------------
 *
 * Une carte sombre et discrete en haut de l'ecran (a droite par defaut), qui
 * glisse et s'efface. Trois au plus, les suivantes attendent leur tour.
 *
 * Le temps d'affichage ne commence qu'au PREMIER DESSIN : une notification
 * arrivee pendant que le joueur est dans un menu (ou le HUD n'est pas dessine)
 * ne doit pas expirer sans avoir ete vue.
 */
public final class NotifsEverGreen {

    private static final int TIMEOUT_MS = 3000;
    private static final long PAUSE_MS = 3000;
    private static final int FILE_MAX = 8;
    private static final int VISIBLES = 3;

    private static final long ENTREE_MS = 320;
    private static final long SORTIE_MS = 300;

    private static final int L = 224;      // largeur : environ 390 px a l'ecran en 1080p
    private static final int ECART = 6;    // entre deux cartes empilees

    /** « droite » (defaut), « centre » ou « gauche » : reglage du launcher. */
    private static volatile String position = "droite";

    /** Duree de base, en secondes : reglage du launcher (Options > Duree des notifications). */
    private static volatile int dureeS = 5;

    private static final class Toast {
        final String type;
        final String titre;
        final String note;
        final String ton;
        final String niveau;      // info, succes, avertissement, erreur, critique
        final String heure;
        java.util.List<String> lignes;
        int hauteur;
        volatile long debut = 0;
        volatile long tenueMs = 0;
        float yAff = Float.NaN;   // position affichee, rattrapee en douceur

        Toast(String type, String titre, String note, String ton) {
            this.type = type;
            this.titre = titre;
            this.note = note;
            this.ton = ton;
            this.niveau = niveauDe(type, ton);
            this.heure = new java.text.SimpleDateFormat("HH:mm").format(new java.util.Date());
        }
    }

    private static final ConcurrentLinkedQueue<Toast> FILE = new ConcurrentLinkedQueue<Toast>();
    private static volatile boolean demarre = false;
    private static volatile String repere = "";

    private NotifsEverGreen() {
    }

    /** Un seul endroit decide de l'importance d'une notification. */
    private static String niveauDe(String type, String ton) {
        if ("crit".equals(ton) || "bannissement".equals(type)) return "critique";
        if ("licence".equals(type) && "bad".equals(ton)) return "critique";
        if ("bad".equals(ton)) return "erreur";
        if ("warn".equals(ton)) return "avertissement";
        if ("good".equals(ton)) return "succes";
        return "info";
    }

    /** Combien de temps la carte reste : la duree choisie, plus longue quand c'est grave. */
    private static long tenue(Toast t) {
        long base = dureeS * 1000L;
        if ("critique".equals(t.niveau)) return Math.max(9000L, base * 2);
        if ("erreur".equals(t.niveau)) return Math.round(base * 1.4);
        if ("avertissement".equals(t.niveau)) return Math.round(base * 1.3);
        if ("succes".equals(t.niveau)) return Math.round(base * 0.9);
        return base;
    }

    private static String appDe(String type) {
        if ("message".equals(type)) return "Messages";
        if ("ami".equals(type) || "groupe".equals(type)) return "Oryven Amis";
        if ("coins".equals(type)) return "Oryven Banque";
        if ("achat".equals(type) || "cadeau".equals(type)) return "Oryven Boutique";
        if ("bannissement".equals(type)) return "Moderation";
        if ("licence".equals(type)) return "Licence";
        return "Oryven Client";
    }

    /** Coupe `s` en au plus `max` lignes de `largeur` pixels ; la derniere finit par « ... » si ca depasse. */
    private static java.util.List<String> lignes(String s, int largeur, int max) {
        java.util.List<String> out = new java.util.ArrayList<String>();
        String[] mots = s.split(" ");
        StringBuilder cur = new StringBuilder();
        for (int i = 0; i < mots.length; i++) {
            String essai = cur.length() == 0 ? mots[i] : cur + " " + mots[i];
            if (Draw.width(essai) <= largeur || cur.length() == 0) { cur = new StringBuilder(essai); continue; }
            out.add(cur.toString());
            cur = new StringBuilder(mots[i]);
            if (out.size() == max - 1) {
                StringBuilder reste = new StringBuilder(cur);
                for (int j = i + 1; j < mots.length; j++) reste.append(" ").append(mots[j]);
                cur = reste;
                break;
            }
        }
        if (cur.length() > 0) out.add(Draw.truncate(cur.toString(), largeur));
        return out;
    }

    /** Appele a chaque image : lance le releve la premiere fois, puis dessine. */
    public static void rendre(DrawContext ctx, int largeurVue) {
        if (!demarre) demarrer();
        long maintenant = System.currentTimeMillis();
        int rang = 0;
        float yCible = 8;
        final int l = Math.min(L, largeurVue - 16);
        for (Toast t : FILE) {
            if (rang >= VISIBLES) break;
            if (t.debut == 0) {
                t.debut = maintenant;
                t.tenueMs = tenue(t);
                int tw = l - 47;
                /* Un message d'ami se lit en entier (trois lignes) : c'est ce qu'on veut voir. */
                t.lignes = t.note.length() > 0 ? lignes(t.note, tw, "message".equals(t.type) ? 3 : 2) : new java.util.ArrayList<String>();
                t.hauteur = t.lignes.isEmpty() ? 42 : Math.max(42, 33 + 10 * t.lignes.size() + 5);
            }
            long ecoule = maintenant - t.debut;
            if (ecoule >= ENTREE_MS + t.tenueMs + SORTIE_MS) { FILE.remove(t); continue; }

            /* Entree : glisse depuis le haut en fondu ; sortie : fondu en remontant. */
            float k;
            if (ecoule < ENTREE_MS) k = ecoule / (float) ENTREE_MS;
            else if (ecoule > ENTREE_MS + t.tenueMs) k = 1f - (ecoule - ENTREE_MS - t.tenueMs) / (float) SORTIE_MS;
            else k = 1f;
            k = k * k * (3f - 2f * k);

            /* La position suit la cible en douceur : quand une carte part, les autres remontent sans saut. */
            if (Float.isNaN(t.yAff)) t.yAff = -t.hauteur - 4;
            t.yAff += (yCible - t.yAff) * 0.22f;
            float decalage = (1f - k) * -9f;           // la glissade propre a l'entree et a la sortie
            int x = "gauche".equals(position) ? 8 : "centre".equals(position) ? (largeurVue - l) / 2 : largeurVue - l - 8;
            int y = Math.round(t.yAff + decalage);
            dessiner(ctx, t, x, y, l, k);

            yCible += t.hauteur + ECART;
            rang++;
        }
    }

    /** La pastille de categorie, a cote du nom de l'application. */
    private static String etiquette(String type) {
        if ("message".equals(type)) return "Message";
        if ("ami".equals(type)) return "Ami";
        if ("groupe".equals(type)) return "Groupe";
        if ("coins".equals(type)) return "Banque";
        if ("achat".equals(type)) return "Boutique";
        if ("cadeau".equals(type)) return "Cadeau";
        if ("bannissement".equals(type)) return "Moderation";
        if ("licence".equals(type)) return "Licence";
        return "Info";
    }

    /* Une seule palette, neutre, quelle que soit la nature de l'evenement :
       ni vert pour un gain, ni rouge pour une depense. */
    private static final int FOND = 0xFF141417;
    private static final int BORD = 0xFFFFFFFF;
    private static final int TEXTE = 0xFFF2F2F0;
    private static final int SECONDAIRE = 0xFFB4B4BA;
    private static final int DISCRET = 0xFF85858D;

    private static int fondu(int couleur, float k) {
        /* Sous 8, la police 1.8.9 dessine opaque : on ne descend jamais plus bas. */
        return Draw.alpha(couleur, Math.max(8, Math.round((couleur >>> 24) * k)));
    }

    /** Carte sombre et translucide : icone, application, categorie, heure, titre, texte. */
    private static void dessiner(DrawContext ctx, Toast t, int x, int y, int l, float k) {
        final int h = t.hauteur;
        final int rayon = 10;

        /* Deux ombres decalees : plus douce qu'un seul bord franc. */
        Draw.roundRect(ctx, x - 1, y + 1, l + 2, h + 2, rayon + 1, Draw.alpha(0xFF000000, Math.round(30 * k)));
        Draw.roundRect(ctx, x, y + 3, l, h, rayon, Draw.alpha(0xFF000000, Math.round(45 * k)));
        Draw.roundRect(ctx, x, y, l, h, rayon, Draw.alpha(FOND, Math.round(218 * k)));
        Draw.roundRing(ctx, x, y, l, h, rayon, Draw.alpha(BORD, Math.round(30 * k)));
        Draw.rect(ctx, x + rayon, y + 1, l - 2 * rayon, 1, Draw.alpha(BORD, Math.round(18 * k)));

        if (k < 0.2f) return;

        final int ix = x + 8, iy = y + 9;
        Draw.roundRect(ctx, ix, iy, 24, 24, 7, Draw.alpha(BORD, Math.round(22 * k)));
        IconeNotif.dessiner(ctx, t.type, fondu(TEXTE, k), ix, iy);

        final int tx = x + 39;
        final int tw = l - 47;
        final int ly = y + 8;

        final int hw = Draw.width(t.heure);
        Draw.textNoShadow(ctx, t.heure, x + l - 8 - hw, ly, fondu(DISCRET, k));
        final String app = Draw.truncate(appDe(t.type).toUpperCase(), tw - hw - 6);
        Draw.textNoShadow(ctx, app, tx, ly, fondu(SECONDAIRE, k));
        final String tag = etiquette(t.type);
        final int ax = tx + Draw.width(app) + 5;
        final int tgw = Draw.width(tag) + 8;
        if (ax + tgw < x + l - 8 - hw - 4) {
            Draw.roundRect(ctx, ax, ly - 2, tgw, 12, 4, Draw.alpha(BORD, Math.round(18 * k)));
            Draw.textNoShadow(ctx, tag, ax + 4, ly, fondu(DISCRET, k));
        }

        Draw.textNoShadow(ctx, Draw.truncate(t.titre, tw), tx, y + 21, fondu(TEXTE, k));
        for (int i = 0; i < t.lignes.size(); i++) {
            Draw.textNoShadow(ctx, t.lignes.get(i), tx, y + 33 + i * 10, fondu(SECONDAIRE, k));
        }
    }

    /* ------------------------------------------------------------------ */
    /* Releve                                                              */
    /* ------------------------------------------------------------------ */

    private static synchronized void demarrer() {
        if (demarre) return;
        demarre = true;
        Thread t = new Thread(new Runnable() {
            public void run() {
                while (true) {
                    try {
                        Thread.sleep(PAUSE_MS);
                        releverUneFois();
                    } catch (InterruptedException e) {
                        return;
                    } catch (Throwable e) {
                        /* Un releve rate n'est pas une raison de s'arreter :
                           le launcher peut redemarrer, le reseau local revenir. */
                    }
                }
            }
        }, "evergreen-notifs");
        t.setDaemon(true);
        t.start();
    }

    private static void releverUneFois() throws Exception {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) return;

        HttpURLConnection conn = (HttpURLConnection) new URL(
            api + "/v1/notifs?apres=" + (repere.matches("[0-9a-z]{1,40}") ? repere : "")).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("X-EverGreen-Local", jeton);
            if (conn.getResponseCode() != 200) return;

            JsonObject o = new JsonParser().parse(ChatEverGreen.lireBorne(conn.getInputStream())).getAsJsonObject();
            JsonArray liste = o.has("notifs") && o.get("notifs").isJsonArray() ? o.getAsJsonArray("notifs") : null;
            if (liste != null) {
                for (int i = 0; i < liste.size(); i++) {
                    try {
                        JsonObject n = liste.get(i).getAsJsonObject();
                        ajouter(texte(n, "type", 24), texte(n, "titre", 80), texte(n, "note", 140), texte(n, "ton", 8));
                    } catch (RuntimeException ignoree) {
                        /* Une entree illisible ne doit pas cacher les suivantes. */
                    }
                }
            }
            if (o.has("duree_s") && o.get("duree_s").isJsonPrimitive()) {
                try {
                    int d = o.get("duree_s").getAsInt();
                    if (d >= 3 && d <= 15) dureeS = d;
                } catch (RuntimeException ignoree) {
                    /* Une duree illisible ne doit pas empecher de mettre le repere a jour : sinon la meme
                       liste serait relue, et reaffichee, a chaque releve. */
                }
            }
            if (o.has("position") && o.get("position").isJsonPrimitive()) {
                final String p = o.get("position").getAsString();
                if ("gauche".equals(p) || "centre".equals(p) || "droite".equals(p)) position = p;
            }
            if (o.has("dernier") && o.get("dernier").isJsonPrimitive()) {
                String d = o.get("dernier").getAsString();
                if (d.matches("[0-9a-z]{1,40}")) repere = d;
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String texte(JsonObject o, String cle, int max) {
        if (!o.has(cle) || !o.get(cle).isJsonPrimitive()) return "";
        String s = o.get(cle).getAsString().replaceAll("[\\p{Cntrl}\u00a7]", " ").trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static void ajouter(String type, String titre, String note, String ton) {
        if (titre.length() == 0) return;
        FILE.add(new Toast(type, titre, note, ton));
        while (FILE.size() > FILE_MAX) FILE.poll();   // les plus anciennes d'abord : mieux vaut en perdre qu'accumuler
    }
}
