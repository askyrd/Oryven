package fr.evergreen.mods.screen;

import fr.evergreen.mods.compat.DrawContext;

import java.util.HashMap;
import java.util.Map;

/**
 * Les icones des mods : une image de 8 x 8 points par mod, dessinee au
 * rectangle. Aucune texture a charger, donc aucune ressource qui puisse
 * manquer, et le meme style partout (menu Mods, bandeaux, apercus).
 *
 * Chaque point vaut 0 (vide), 1 (teinte attenuee) ou 2 (teinte pleine), a
 * deux bits par point, soixante-quatre points sur deux entiers longs.
 * Les icones sont generees par tools/generer-icones-mods.js a partir de
 * dessins lisibles : ne pas modifier ces nombres a la main.
 */
public final class IconesMods {

    private static final Map<String, long[]> ICONES = new HashMap<String, long[]>();

    static {
        Map<String, long[]> m = ICONES;
        m.put("waypoints", new long[] { 0x2AA8296829680AA0L, 0x0200028002800AA0L });
        m.put("coords", new long[] { 0xA96A028002800280L, 0x028002800280A96AL });
        m.put("coordshud", new long[] { 0x828288228002AAAAL, 0xAAAA800288228282L });
        m.put("directionhud", new long[] { 0x02802AA80AA00280L, 0x0140014001400140L });
        m.put("lightlevel", new long[] { 0x2AA82AA82AA80AA0L, 0x0140055005500AA0L });
        m.put("minimap", new long[] { 0x84A280A28002AAAAL, 0xAAAA800281428402L });
        m.put("combo", new long[] { 0xAAA8A2A020A00080L, 0x02800AA02968A968L });
        m.put("cps", new long[] { 0x2AA82A282A280AA0L, 0x0AA02AA82AA82AA8L });
        m.put("reach", new long[] { 0xAAAAA00A80020000L, 0x000000008002A00AL });
        m.put("keystrokes", new long[] { 0xA14AA14AAAAA2AA8L, 0x00002AA8AAAAAAAAL });
        m.put("crosshair", new long[] { 0xA00A000002800280L, 0x028002800000A00AL });
        m.put("potionfx", new long[] { 0x0AA0028002800AA0L, 0x0AA02AA829682968L });
        m.put("armorstatus", new long[] { 0x2AA8AAAAA82AA00AL, 0x2AA82AA829682968L });
        m.put("itemcounter", new long[] { 0x8142AAAA8AA2AAAAL, 0xAAAA800280028142L });
        m.put("fps", new long[] { 0x8402900220080AA0L, 0xAAAA800282828102L });
        m.put("ping", new long[] { 0xAA00AA00A000A000L, 0xAAAAAAAAAAA0AAA0L });
        m.put("clock", new long[] { 0x8A02820222080AA0L, 0x00000AA020088002L });
        m.put("playtime", new long[] { 0x028009602968AAAAL, 0xAAAA296808200280L });
        m.put("memory", new long[] { 0x2968AAAA2AA80820L, 0x000008202AA8A96AL });
        m.put("scoreboard", new long[] { 0x800285A28002AAAAL, 0xAAAA85A2800285A2L });
        m.put("bossbar", new long[] { 0xA556A556AAAA0000L, 0x00000AA00000AAAAL });
        m.put("tabeditor", new long[] { 0x8412AAAA8002AAAAL, 0x0000AAAA8412AAAAL });
        m.put("itemphysics", new long[] { 0x8AA8296A096802A0L, 0x0000AAAA000022A0L });
        m.put("togglesprint", new long[] { 0x28A00A28028A0082L, 0x0082028A0A2828A0L });
        m.put("togglesneak", new long[] { 0x0AA02828A00A0000L, 0x0000AAAA00000280L });
        m.put("freelook", new long[] { 0xA96A282808200000L, 0x0000000008202828L });
        m.put("zoom", new long[] { 0x08020842080202A8L, 0x8000A000280002A8L });
        m.put("autotext", new long[] { 0x80028AA28002AAAAL, 0x008000A0AAAA81A2L });
        m.put("chat", new long[] { 0x800291128002AAAAL, 0x0000002000A0AAAAL });
        m.put("hitcolor", new long[] { 0xAA6A02A008882082L, 0x00002082088802A0L });
        m.put("hitdelay", new long[] { 0xA5AAA5AA25A80AA0L, 0x0AA025A8A5AAA5AAL });
        m.put("damagetint", new long[] { 0x0AA802A000800080L, 0x02A00AA8296A2AAAL });
        m.put("motionblur", new long[] { 0xAAA8000002AA0000L, 0x000000000AAA0000L });
        m.put("hurtcam", new long[] { 0xA14AA14AAAAA00A0L, 0x00000000AAAAAAAAL });
        m.put("noblind", new long[] { 0x814221480AA00000L, 0x000000000AA02148L });
        m.put("glint", new long[] { 0xA96A0AA002800280L, 0x028002800AA0A96AL });
        m.put("hudfond", new long[] { 0x4444222244442222L, 0x4444222244442222L });
        m.put("playerhealth", new long[] { 0xAAAAAAAAAAAA2828L, 0x000002800AA02AA8L });
        m.put("nickhider", new long[] { 0x228820080AA00000L, 0x00000AA020082288L });
        m.put("mediaplayer", new long[] { 0x228820082AA80000L, 0x0000AAAA2AA82288L });
        m.put("nohitdelay", new long[] { 0x028008202008AAAAL, 0xAAAA228808200280L });
        m.put("removeparticles", new long[] { 0x0808222000800000L, 0x0000202022028220L });
        m.put("hitboxes", new long[] { 0x88028AAA8020AAA0L, 0x0AAA08020802A802L });
        m.put("invhud", new long[] { 0xA28A0000A28AA28AL, 0xA28AA28A0000A28AL });
        m.put("potionhud", new long[] { 0x2AA80AA002800AA0L, 0x00002AA8A55AA55AL });
        m.put("tooltip", new long[] { 0x8AA280028552AAAAL, 0x0000AAAA800282A2L });
        m.put("titlescreen", new long[] { 0xAAAA2AA80AA00280L, 0x2AA8282828282828L });
        m.put("cosmeticcape", new long[] { 0xA55AAAAA2AA80AA0L, 0x20082828AAAAA55AL });
        m.put("cosmeticfx", new long[] { 0x28100822A0A88020L, 0x0A000208102A2208L });
        m.put("cosmeticcrosshair", new long[] { 0xA96A82822AA80280L, 0x02802AA88282A96AL });
        m.put("cosmetickill", new long[] { 0xA28AA28AAAAA2AA8L, 0x000022882AA8AAAAL });
        m.put("cosmeticemote", new long[] { 0x8002841220080AA0L, 0x0AA0200881428412L });
        m.put("nametag", new long[] { 0xA968AAA0AA800000L, 0x00000000AA80AAA0L });
        m.put("selfnametag", new long[] { 0x02800AA00AA00AA0L, 0x0000AAAAAAAA2AA8L });
        m.put("screenshot", new long[] { 0x014000008002A00AL, 0xA00A800200000140L });
        m.put("replay", new long[] { 0x2AAA02AA002A0002L, 0x0002002A02AA2AAAL });
        m.put("animations17", new long[] { 0x0A822A00A800A000L, 0x0206029800A002A8L });
    }

    private IconesMods() {
    }

    /**
     * Dessine l'icone de `id` dans un carre de 8 x `pas` pixels dont le coin
     * haut-gauche est (x, y).
     *
     * @return faux si ce mod n'a pas d'icone (rien n'est dessine)
     */
    public static boolean dessiner(DrawContext ctx, String id, int x, int y, int pas, int couleur) {
        final long[] bits = id == null ? null : ICONES.get(id);
        if (bits == null || pas <= 0) return false;
        /* Icone lisse (traits arrondis) : 24 unites sur les 32 de la case, centree. */
        if (IconesVives.dessiner(ctx, id, x + pas, y + pas, pas * 6, couleur)) return true;
        final int attenue = Draw.alpha(couleur, 110);
        final int ombre = Draw.alpha(0xFF000000, 110);
        final int reflet = Draw.alpha(0xFFFFFFFF, 70);
        final int creux = Draw.alpha(0xFF000000, 55);
        final int jeu = pas >= 3 ? 1 : 0;       // un filet entre les points : lecture nette
        final int cote = pas - jeu;
        /* Passe 1 : une ombre portee, pour detacher l'icone de la carte. */
        for (int n = 0; n < 64; n++) {
            final long mot = n < 32 ? bits[0] : bits[1];
            if (((mot >>> (2 * (n & 31))) & 3L) == 0) continue;
            Draw.rect(ctx, x + (n & 7) * pas + 1, y + (n >> 3) * pas + 1, cote, cote, ombre);
        }
        /* Passe 2 : les points, avec un reflet en haut et un creux en bas. */
        for (int n = 0; n < 64; n++) {
            final long mot = n < 32 ? bits[0] : bits[1];
            final int v = (int) ((mot >>> (2 * (n & 31))) & 3L);
            if (v == 0) continue;
            final int px = x + (n & 7) * pas;
            final int py = y + (n >> 3) * pas;
            Draw.rect(ctx, px, py, cote, cote, v == 2 ? couleur : attenue);
            if (pas >= 3) {
                Draw.rect(ctx, px, py, cote, 1, reflet);
                Draw.rect(ctx, px, py + cote - 1, cote, 1, creux);
            }
        }
        return true;
    }
}
