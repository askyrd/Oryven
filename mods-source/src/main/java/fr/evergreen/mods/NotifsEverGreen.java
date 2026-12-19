package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.compat.DrawContext;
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
 * Un bandeau arrondi qui descend du haut, reste quatre secondes et demie,
 * remonte. Un seul a la fois, les suivants attendent leur tour.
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

    private static final int L = 240;      // largeur de la carte, repere du HUD
    private static final int ECART = 6;    // entre deux cartes empilees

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

    private static int couleurNiveau(Toast t) {
        if ("critique".equals(t.niveau) || "erreur".equals(t.niveau)) return Draw.ROUGE;
        if ("avertissement".equals(t.niveau)) return Draw.GOLD;
        if ("succes".equals(t.niveau)) return Draw.VERT;
        return couleur(t);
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
        for (Toast t : FILE) {
            if (rang >= VISIBLES) break;
            if (t.debut == 0) {
                t.debut = maintenant;
                t.tenueMs = tenue(t);
                int tw = L - 46;
                t.lignes = t.note.length() > 0 ? lignes(t.note, tw, 2) : new java.util.ArrayList<String>();
                t.hauteur = 6 + 10 + 3 + 11 + (t.lignes.isEmpty() ? 0 : 2 + 10 * t.lignes.size()) + 7;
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
            float decalage = (1f - k) * -14f;           // la glissade propre a l'entree et a la sortie
            int x = (largeurVue - L) / 2;
            int y = Math.round(t.yAff + decalage);
            dessiner(ctx, t, x, y, k);

            yCible += t.hauteur + ECART;
            rang++;
        }
    }

    private static void dessiner(DrawContext ctx, Toast t, int x, int y, float k) {
        int accent = couleurNiveau(t);
        boolean crit = "critique".equals(t.niveau);
        int h = t.hauteur;
        int a = Math.round(255 * k);

        /* Verre : fond sombre translucide, filet clair en haut, ombre douce. */
        Draw.roundRect(ctx, x + 1, y + 3, L, h, 9, Draw.alpha(0xFF000000, Math.round(80 * k)));
        Draw.roundRect(ctx, x, y, L, h, 9, Draw.alpha(0xFF18181C, Math.round((crit ? 232 : 205) * k)));
        Draw.outline(ctx, x, y, L, h, Draw.alpha(crit ? accent : 0xFFFFFFFF, Math.round((crit ? 200 : 40) * k)));
        Draw.rect(ctx, x + 6, y + 1, L - 12, 1, Draw.alpha(0xFFFFFFFF, Math.round(28 * k)));
        if (crit) Draw.rect(ctx, x + 2, y + 6, 2, h - 12, Draw.alpha(accent, a));

        if (k < 0.35f) return;          // le texte n'a pas de fondu : il n'apparait que sur un fond deja visible

        /* Pastille d'application. */
        int tx0 = x + 8, ty0 = y + 7;
        Draw.roundRect(ctx, tx0, ty0, 24, 24, 7, Draw.alpha(accent, 70));
        Draw.outline(ctx, tx0, ty0, 24, 24, Draw.alpha(accent, 130));
        IconeNotif.dessiner(ctx, t.type, accent, tx0, ty0);

        int tx = x + 38;
        int tw = L - 46;
        /* Ligne du haut : l'application a gauche, l'heure a droite. */
        Draw.textNoShadow(ctx, Draw.truncate(appDe(t.type).toUpperCase(), tw - 34), tx, y + 7, Draw.MUTED);
        Draw.textNoShadow(ctx, t.heure, x + L - 8 - Draw.width(t.heure), y + 7, Draw.MUTED);
        Draw.text(ctx, Draw.truncate(t.titre, tw), tx, y + 20, crit ? accent : Draw.TEXT);
        for (int i = 0; i < t.lignes.size(); i++) {
            Draw.text(ctx, t.lignes.get(i), tx, y + 33 + i * 10, Draw.TEXT2);
        }
    }

    private static int couleur(Toast t) {
        if ("message".equals(t.type)) return Draw.ACCENT_T;
        if ("ami".equals(t.type)) return Draw.VERT;
        if ("groupe".equals(t.type)) return Draw.VIOLET;
        if ("coins".equals(t.type) || "achat".equals(t.type) || "cadeau".equals(t.type)) return Draw.GOLD;
        if ("licence".equals(t.type)) return Draw.CIEL;
        return Draw.TEXT2;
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
