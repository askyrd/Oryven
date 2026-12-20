package fr.evergreen.mods.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.HudMod;
import fr.evergreen.mods.ModManager;
import fr.evergreen.mods.Reglage;
import fr.evergreen.mods.Touches;
import fr.evergreen.mods.screen.Draw;
import com.mojang.blaze3d.platform.GlStateManager;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.compat.RenderTickCounter;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.render.BufferBuilder;
import net.minecraft.client.render.Tessellator;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.util.Identifier;
import org.lwjgl.input.Keyboard;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * Media Player : le morceau en cours (Spotify de bureau, ou tout lecteur qui
 * se declare a Windows), avec pochette, barre de progression et touches
 * pause / suivant / precedent.
 *
 * Le jeu ne parle pas a Windows : c'est le LAUNCHER qui lit le lecteur
 * multimedia (core/Media.js) et le sert sur son API locale, la meme que
 * celle des notifications (jeton local). Ce mod interroge cette API une fois
 * par seconde, sur un fil a part — jamais sur le fil du jeu — et seulement
 * tant qu'il est allume. Rien ne part sur Internet.
 *
 * La position est extrapolee entre deux reponses : la barre avance sans
 * saccade sans multiplier les requetes.
 */
public class MediaPlayerMod extends HudMod {

    private static final int LARGEUR = 206;
    private static final int HAUTEUR = 76;
    private static final int PAUSE_MS = 1000;
    private static final int TIMEOUT_MS = 2000;

    /* Etat partage entre le fil d'interrogation et le rendu. */
    private static volatile boolean actif = false;
    private static volatile String titre = "";
    private static volatile String artiste = "";
    private static volatile boolean lecture = false;
    private static volatile double pos = 0, duree = 0;
    private static volatile long recu = 0;
    private static volatile String coverId = "";
    private static volatile byte[] coverEnAttente = null;
    private static String coverChargee = "";
    private static Thread fil;

    private static final Identifier ID = new Identifier("evergreen", "media/cover");
    private static NativeImageBackedTexture texture;

    private final boolean[] enfoncee = new boolean[3];

    public MediaPlayerMod() {
        this.x = 10;
        this.y = 120;
        this.color = 0xE9F0EB;
    }

    /* ------------------------------------------------------------------ */
    /* Interrogation du launcher                                            */
    /* ------------------------------------------------------------------ */

    private static synchronized void demarrerFil() {
        if (fil != null && fil.isAlive()) return;
        fil = new Thread(new Runnable() {
            public void run() {
                while (true) {
                    try {
                        Thread.sleep(PAUSE_MS);
                        if (!ModManager.isModEnabled("mediaplayer")) { actif = false; continue; }
                        releverUneFois();
                    } catch (InterruptedException e) {
                        return;
                    } catch (Throwable e) {
                        /* Le launcher peut redemarrer : on reessaie. */
                        actif = false;
                    }
                }
            }
        }, "evergreen-media");
        fil.setDaemon(true);
        fil.start();
    }

    private static HttpURLConnection ouvrir(String route, String methode) throws Exception {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) return null;
        HttpURLConnection c = (HttpURLConnection) new URL(api + route).openConnection();
        c.setRequestMethod(methode);
        c.setConnectTimeout(TIMEOUT_MS);
        c.setReadTimeout(TIMEOUT_MS);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("X-EverGreen-Local", jeton);
        return c;
    }

    private static void releverUneFois() throws Exception {
        HttpURLConnection c = ouvrir("/v1/media", "GET");
        if (c == null) { actif = false; return; }
        try {
            if (c.getResponseCode() != 200) { actif = false; return; }
            JsonObject o = new JsonParser().parse(lire(c.getInputStream())).getAsJsonObject();
            if (!o.has("actif") || !o.get("actif").getAsBoolean()) { actif = false; return; }
            titre = texte(o, "titre");
            artiste = texte(o, "artiste");
            lecture = o.has("lecture") && o.get("lecture").getAsBoolean();
            pos = o.has("pos") ? o.get("pos").getAsDouble() : 0;
            duree = o.has("duree") ? o.get("duree").getAsDouble() : 0;
            recu = System.currentTimeMillis();
            String cid = o.has("cover_id") ? o.get("cover_id").getAsString() : "";
            actif = true;
            if (cid.length() > 0 && !cid.equals(coverId)) {
                recupererPochette(cid);
            } else if (cid.length() == 0) {
                coverId = "";
            }
        } finally {
            c.disconnect();
        }
    }

    private static void recupererPochette(String cid) throws Exception {
        HttpURLConnection c = ouvrir("/v1/media/cover", "GET");
        if (c == null) return;
        try {
            if (c.getResponseCode() != 200) return;
            JsonObject o = new JsonParser().parse(lire(c.getInputStream())).getAsJsonObject();
            String image = o.has("image") ? o.get("image").getAsString() : "";
            if (image.length() == 0 || image.length() > 700000) return;
            coverEnAttente = Base64.getDecoder().decode(image);
            coverId = cid;
        } finally {
            c.disconnect();
        }
    }

    /** Corps de reponse, plafonne a 1 Mo : le launcher est local, mais rien ne justifie de tout lire. */
    private static String lire(java.io.InputStream in) throws java.io.IOException {
        try {
            java.io.ByteArrayOutputStream sortie = new java.io.ByteArrayOutputStream();
            byte[] tampon = new byte[8192];
            int n;
            while ((n = in.read(tampon)) > 0) {
                sortie.write(tampon, 0, n);
                if (sortie.size() > 1048576) throw new java.io.IOException("reponse trop grande");
            }
            return new String(sortie.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    private static String texte(JsonObject o, String cle) {
        if (!o.has(cle) || !o.get(cle).isJsonPrimitive()) return "";
        return o.get(cle).getAsString().replaceAll("[\\p{Cntrl}\u00a7]", " ").trim();
    }

    /** Envoie une commande au lecteur (liste fermee cote launcher), sans bloquer le jeu. */
    private static void commande(final String cmd) {
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    HttpURLConnection c = ouvrir("/v1/media/cmd", "POST");
                    if (c == null) return;
                    try {
                        byte[] corps = ("{\"cmd\":\"" + cmd + "\"}").getBytes(StandardCharsets.UTF_8);
                        c.setDoOutput(true);
                        c.setRequestProperty("Content-Type", "application/json");
                        OutputStream out = c.getOutputStream();
                        out.write(corps);
                        out.close();
                        c.getResponseCode();
                    } finally {
                        c.disconnect();
                    }
                } catch (Throwable ignore) {
                    /* Une commande perdue n'est pas une panne du jeu. */
                }
            }
        }, "evergreen-media-cmd");
        t.setDaemon(true);
        t.start();
    }

    /* ------------------------------------------------------------------ */
    /* Touches                                                              */
    /* ------------------------------------------------------------------ */

    /* Litteraux : le test des reglages cherche opt("cle", ...) tel quel. */
    private String toucheDe(int i) {
        return i == 0 ? opt("touche_pause", "KP_5")
             : i == 1 ? opt("touche_suivant", "KP_6")
             : opt("touche_precedent", "KP_4");
    }

    private static final String[] COMMANDES = { "toggle", "next", "prev" };

    @Override
    public void tick() {
        demarrerFil();
        final MinecraftClient client = MinecraftClient.getInstance();
        if (client == null || client.player == null || client.currentScreen != null) {
            java.util.Arrays.fill(enfoncee, false);
            return;
        }
        for (int i = 0; i < COMMANDES.length; i++) {
            final int code = Touches.code(Touches.nomDe(toucheDe(i)));
            final boolean bas = code >= 0 && touche(code);
            if (bas && !enfoncee[i] && actif) commande(COMMANDES[i]);
            enfoncee[i] = bas;
        }
    }

    private static boolean touche(int code) {
        try {
            return Keyboard.isKeyDown(code);
        } catch (Throwable t) {
            return false;
        }
    }

    @Override
    public void tickEteint() {
        actif = false;
    }

    /* ------------------------------------------------------------------ */
    /* Rendu                                                                */
    /* ------------------------------------------------------------------ */

    private void chargerPochette() {
        final byte[] octets = coverEnAttente;
        if (octets == null) return;
        coverEnAttente = null;
        try {
            final MinecraftClient c = MinecraftClient.getInstance();
            java.awt.image.BufferedImage img = javax.imageio.ImageIO.read(new ByteArrayInputStream(octets));
            if (img == null) return;
            try { if (texture != null) texture.clearGlId(); } catch (Throwable ignore) { }
            NativeImageBackedTexture t = new NativeImageBackedTexture(img);
            c.getTextureManager().loadTexture(ID, t);
            texture = t;
            coverChargee = coverId;
        } catch (Throwable e) {
            texture = null;
        }
    }

    private boolean dessinerPochette(int px, int py, int cote) {
        if (texture == null || !coverChargee.equals(coverId)) return false;
        try {
            GlStateManager.enableBlend();
            GlStateManager.blendFuncSeparate(770, 771, 1, 0);
            GlStateManager.enableTexture();
            GlStateManager.color(1f, 1f, 1f, 1f);
            MinecraftClient.getInstance().getTextureManager().bindTexture(ID);
            texture.setFilter(true, false);
            Tessellator t = Tessellator.getInstance();
            BufferBuilder b = t.getBuffer();
            b.begin(7, VertexFormats.POSITION_TEXTURE);
            b.vertex(px, py + cote, 0).texture(0, 1).next();
            b.vertex(px + cote, py + cote, 0).texture(1, 1).next();
            b.vertex(px + cote, py, 0).texture(1, 0).next();
            b.vertex(px, py, 0).texture(0, 0).next();
            t.draw();
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    private static String temps(double s) {
        int t = (int) Math.max(0, s);
        return (t / 60) + ":" + (t % 60 < 10 ? "0" : "") + (t % 60);
    }

    /* ---- Boutons cliquables (quand un ecran est ouvert : chat, pause, HUD) ---- */
    private static boolean sourisAvant = false;

    private static void triangle(DrawContext c, int x, int cy, int largeur, int demi, boolean droite, int couleur) {
        for (int i = 0; i < largeur; i++) {
            final int h = Math.max(1, Math.round(2f * demi * (1f - (float) i / largeur)));
            final int xx = droite ? x + i : x + largeur - 1 - i;
            Draw.rect(c, xx, cy - h / 2, 1, h, couleur);
        }
    }

    private static void icone(DrawContext c, int sorte, int cx, int cy, int couleur) {
        if (sorte == 0) {            // precedent : deux triangles vers la gauche
            triangle(c, cx - 7, cy, 6, 5, false, couleur);
            triangle(c, cx - 1, cy, 6, 5, false, couleur);
        } else if (sorte == 1) {     // lecture : triangle
            triangle(c, cx - 4, cy, 9, 6, true, couleur);
        } else if (sorte == 2) {     // pause : deux barres
            Draw.rect(c, cx - 5, cy - 6, 4, 12, couleur);
            Draw.rect(c, cx + 1, cy - 6, 4, 12, couleur);
        } else {                     // suivant : deux triangles vers la droite
            triangle(c, cx - 5, cy, 6, 5, true, couleur);
            triangle(c, cx + 1, cy, 6, 5, true, couleur);
        }
    }

    @Override
    public void render(DrawContext context, RenderTickCounter tickCounter) {
        if (!actif) return;
        chargerPochette();

        final int px = this.x, py = this.y;
        /* Style iOS : carte sombre translucide aux grands coins, liseré fin, texte blanc. */
        Draw.roundRect(context, px, py, LARGEUR, HAUTEUR, 8, Draw.alpha(0xFF1C1C1E, 225));
        Draw.outline(context, px, py, LARGEUR, HAUTEUR, Draw.alpha(0xFFFFFFFF, 28));

        final int cote = 44;
        if (!dessinerPochette(px + 8, py + 8, cote)) {
            Draw.roundRect(context, px + 8, py + 8, cote, cote, 6, Draw.alpha(0xFFFFFFFF, 24));
            Draw.centered(context, "\u266a", px + 8 + cote / 2, py + 8 + cote / 2 - 4, Draw.alpha(0xFFFFFFFF, 160));
        }

        final int tx = px + 8 + cote + 9;
        final int tl = LARGEUR - (tx - px) - 8;
        Draw.text(context, Draw.truncate(titre, tl), tx, py + 9, 0xFFFFFFFF);
        Draw.textNoShadow(context, Draw.truncate(artiste, tl), tx, py + 20, Draw.alpha(0xFFFFFFFF, 140));

        double p = pos;
        if (lecture) p += (System.currentTimeMillis() - recu) / 1000.0;
        if (duree > 0) p = Math.min(p, duree);
        if (opt("progression", true)) {
            final int by = py + 33;
            Draw.roundRect(context, tx, by, tl, 3, 1, Draw.alpha(0xFFFFFFFF, 55));
            if (duree > 0) {
                final int rempli = (int) Math.round(tl * Math.max(0, Math.min(1, p / duree)));
                if (rempli > 0) Draw.roundRect(context, tx, by, rempli, 3, 1, 0xFFFFFFFF);
            }
            Draw.textNoShadow(context, temps(p), tx, by + 5, Draw.alpha(0xFFFFFFFF, 110));
            final String fin = duree > 0 ? "-" + temps(Math.max(0, duree - p)) : "";
            Draw.textNoShadow(context, fin, tx + tl - Draw.width(fin), by + 5, Draw.alpha(0xFFFFFFFF, 110));
        }

        /* Les trois boutons, sous le titre : precedent, pause / lecture, suivant. */
        final MinecraftClient client = MinecraftClient.getInstance();
        int sx = -1000, sy = -1000;
        boolean bas = false;
        try {
            if (client != null && client.currentScreen != null) {
                sx = (int) (org.lwjgl.input.Mouse.getX() * (double) largeurVue(context) / client.width);
                sy = (int) ((client.height - org.lwjgl.input.Mouse.getY()) * (double) hauteurVue(context) / client.height);
                bas = org.lwjgl.input.Mouse.isButtonDown(0);
            }
        } catch (Throwable ignore) {
            bas = false;
        }
        final boolean clic = bas && !sourisAvant;
        sourisAvant = bas;

        final int cyb = py + HAUTEUR - 14;
        final int centre = tx + tl / 2;
        final int[] cx = { centre - 26, centre, centre + 26 };
        final String[] cmd = { "prev", "toggle", "next" };
        for (int i = 0; i < 3; i++) {
            final boolean survol = sx >= cx[i] - 11 && sx <= cx[i] + 11 && sy >= cyb - 9 && sy <= cyb + 9;
            if (survol) Draw.roundRect(context, cx[i] - 11, cyb - 9, 22, 18, 5, Draw.alpha(0xFFFFFFFF, 38));
            icone(context, i == 1 ? (lecture ? 2 : 1) : (i == 0 ? 0 : 3), cx[i], cyb,
                  survol ? 0xFFFFFFFF : Draw.alpha(0xFFFFFFFF, 215));
            if (survol && clic) commande(cmd[i]);
        }
    }

    @Override
    public int hauteur() {
        return HAUTEUR;
    }

    @Override
    public int largeur() {
        return LARGEUR;
    }

    @Override
    public java.util.List<Reglage> reglages() {
        return Reglage.liste(
            Reglage.bascule("progression", "Barre de progression",
                "Barre et temps sous le titre", true),
            Reglage.touche("touche_pause", "Touche pause / lecture",
                "Le lecteur ouvert sur ce PC (Spotify de bureau...)", "KP_5"),
            Reglage.touche("touche_suivant", "Touche morceau suivant",
                "Passe au morceau suivant", "KP_6"),
            Reglage.touche("touche_precedent", "Touche morceau precedent",
                "Revient au morceau precedent", "KP_4"));
    }

    @Override
    public String getModId() {
        return "mediaplayer";
    }
}
