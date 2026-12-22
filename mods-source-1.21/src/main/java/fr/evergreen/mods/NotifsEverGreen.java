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

    private static final int L = 262;      // largeur de la carte, repere du HUD
    private static final int ECART = 8;    // entre deux cartes empilees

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
        float yCible = 10;
        for (Toast t : FILE) {
            if (rang >= VISIBLES) break;
            if (t.debut == 0) {
                t.debut = maintenant;
                t.tenueMs = tenue(t);
                int tw = L - 57;
                /* Un message d'ami se lit en entier (trois lignes) : c'est ce qu'on veut voir. */
                t.lignes = t.note.length() > 0 ? lignes(t.note, tw, "message".equals(t.type) ? 3 : 2) : new java.util.ArrayList<String>();
                t.hauteur = Math.max(48, t.lignes.isEmpty() ? 46 : 38 + 10 * t.lignes.size() + 9);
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

    /** La teinte d'une notification : une couleur par famille, comme les apps d'un telephone. */
    private static int teinte(Toast t) {
        if ("critique".equals(t.niveau)) return 0xFFEF4444;
        if ("coins".equals(t.type)) return "bad".equals(t.ton) ? 0xFFFB7185 : "good".equals(t.ton) ? 0xFF4ADE80 : 0xFFFBBF24;
        if ("achat".equals(t.type)) return 0xFF4ADE80;
        if ("cadeau".equals(t.type)) return 0xFFF472B6;
        if ("message".equals(t.type)) return 0xFF60A5FA;
        if ("ami".equals(t.type)) return 0xFF4ADE80;
        if ("groupe".equals(t.type)) return 0xFFA78BFA;
        if ("licence".equals(t.type)) return "bad".equals(t.ton) ? 0xFFEF4444 : 0xFF38BDF8;
        if ("avertissement".equals(t.niveau)) return 0xFFFBBF24;
        if ("erreur".equals(t.niveau)) return 0xFFFB7185;
        return 0xFFA1A1AA;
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

    private static final float K_TITRE = 1.12f;

    /** Le titre, tronque pour tenir en largeur une fois agrandi. */
    private static String titreFit(String titre, int largeur) {
        if (Draw.largeurGrand(titre, K_TITRE) <= largeur) return titre;
        String s = titre;
        while (s.length() > 1 && Draw.largeurGrand(s + "...", K_TITRE) > largeur) s = s.substring(0, s.length() - 1);
        return s + "...";
    }

    /**
     * Carte facon notification iPhone : verre sombre teinte, coins tres arrondis, pastille d'application,
     * nom + etiquette + heure, titre en gras et texte dessous.
     */
    private static void dessiner(DrawContext ctx, Toast t, int x, int y, float k) {
        final int ton = teinte(t);
        final int h = t.hauteur;
        final int rayon = 12;

        /* Ombre, verre sombre, voile de teinte, lueur du bas, filet teinte et reflet du haut. */
        Draw.roundRect(ctx, x + 1, y + 4, L, h, rayon, Draw.alpha(0xFF000000, Math.round(90 * k)));
        Draw.roundRect(ctx, x, y, L, h, rayon, Draw.alpha(0xFF111116, Math.round(232 * k)));
        Draw.roundRect(ctx, x, y, L, h, rayon, Draw.alpha(ton, Math.round(30 * k)));
        Draw.vGradient(ctx, x + rayon, y + h / 2, L - 2 * rayon, h / 2 - 1,
            Draw.alpha(ton, 0), Draw.alpha(ton, Math.round(36 * k)));
        Draw.roundRing(ctx, x, y, L, h, rayon, Draw.alpha(ton, Math.round(125 * k)));
        Draw.rect(ctx, x + rayon, y + 1, L - 2 * rayon, 1, Draw.alpha(0xFFFFFFFF, Math.round(46 * k)));

        if (k < 0.35f) return;          // le texte n'a pas de fondu : il n'apparait que sur un fond deja visible

        /* Pastille d'application, arrondie et teintee, avec son reflet. */
        final int ix = x + 10, iy = y + 10;
        Draw.roundRect(ctx, ix, iy, 28, 28, 8, Draw.alpha(ton, 175));
        Draw.roundRect(ctx, ix + 1, iy + 1, 26, 13, 7, Draw.alpha(0xFFFFFFFF, 34));
        Draw.roundRing(ctx, ix, iy, 28, 28, 8, Draw.alpha(0xFFFFFFFF, 70));
        IconeNotif.dessiner(ctx, t.type, 0xFFFFFFFF, ix + 2, iy + 2);

        final int tx = x + 47;
        final int tw = L - 57;
        final int ly = y + 9;

        /* Ligne du haut : application, etiquette de categorie, heure a droite. */
        final String app = appDe(t.type).toUpperCase();
        Draw.text(ctx, Draw.truncate(app, tw - 60), tx, ly, Draw.TEXT);
        final int hw = Draw.width(t.heure);
        Draw.textNoShadow(ctx, t.heure, x + L - 10 - hw, ly, Draw.MUTED);
        final String tag = etiquette(t.type);
        final int ax = tx + Draw.width(Draw.truncate(app, tw - 60)) + 6;
        final int tgw = Draw.width(tag) + 9;
        if (ax + tgw < x + L - 10 - hw - 6) {
            Draw.roundRect(ctx, ax, ly - 2, tgw, 12, 6, Draw.alpha(ton, 75));
            Draw.textNoShadow(ctx, tag, ax + 4, ly, Draw.opaque(ton));
        }

        /* Titre en gras (agrandi), puis le texte. */
        Draw.grand(ctx, titreFit(t.titre, tw), tx, y + 23, K_TITRE, Draw.TEXT);
        for (int i = 0; i < t.lignes.size(); i++) {
            Draw.text(ctx, t.lignes.get(i), tx, y + 38 + i * 10, 0xFFB9B9C3);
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
