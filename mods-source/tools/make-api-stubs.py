#!/usr/bin/env python3
"""
Genere des declarations minimales de l'API Minecraft/Fabric.

------------------------------------------------------------------------
A quoi cela sert, et surtout a quoi cela ne sert pas
------------------------------------------------------------------------

Les depots Fabric et Maven sont inaccessibles depuis cet environnement : les
vraies classes de Minecraft ne peuvent pas etre telechargees. Ce fichier
reconstruit donc leur SURFACE — noms, signatures, types de retour — a partir
de la documentation de l'API, sans aucun corps de methode.

Compiler les mods contre ces declarations attrape :
  - toute erreur de syntaxe ;
  - tout appel a une methode absente de nos propres classes ;
  - tout nombre d'arguments errone ;
  - toute incompatibilite de type, y compris dans les generiques ;
  - toute exception verifiee non traitee ;
  - toute redefinition qui ne correspond a rien.

Cela n'attrape PAS le cas ou une signature ci-dessous differe de la vraie
signature de Minecraft. Si je me trompe ici, le code compilera contre mon
erreur et echouera contre le vrai jeu.

L'interet reste net : chaque hypothese sur l'API devient explicite et
verifiable, au lieu d'etre enfouie dans quarante fichiers. Ce fichier est la
liste exacte de ce qu'il faut confronter au premier vrai build.
"""

import os
import shutil

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "build", "apistubs")

HEADER = ("// Declaration generee — surface d'API seulement, aucun comportement.\n"
          "// Voir tools/make-api-stubs.py. NE PAS empaqueter dans le jar.\n\n")

# ---------------------------------------------------------------------------
# (paquet, nom, corps)
# ---------------------------------------------------------------------------

STUBS = [

("net.minecraft.client", "MouseInput", "public class MouseInput { public int x, y; public void updateMouse() { } public void lockMouse() { } }"),

("net.java.games.input", "Component", "public interface Component { float getPollData(); }"),
("net.java.games.input", "Controller", "public interface Controller { boolean poll(); void setEventQueueSize(int n); EventQueue getEventQueue(); }"),
("net.java.games.input", "Mouse", "public abstract class Mouse implements Controller { public Component getX() { return null; } public Component getY() { return null; } }"),
("net.java.games.input", "Event", "public final class Event { public Component getComponent() { return null; } public long getNanos() { return 0L; } }"),
("net.java.games.input", "EventQueue", "public final class EventQueue { public boolean getNextEvent(Event e) { return false; } }"),
("net.java.games.input", "RawInputEnvironmentPlugin", "public class RawInputEnvironmentPlugin { public Controller[] getControllers() { return null; } }"),

# --- Ce que le portage des captures en 1.8.9 a demande (03/10) -------------
#
# Meme lecon que la fois precedente : ces classes existent dans le vrai jar
# — Gradle compile sans broncher — mais manquaient ici. Le filet de secours
# ne compilait donc plus le code reel, et personne ne le voyait tant que
# Gradle avait tourne recemment.

("net.minecraft.text", "ClickEvent", """
public class ClickEvent {
    public enum Action { OPEN_URL, OPEN_FILE, RUN_COMMAND, TWITCH_USER_INFO,
                         SUGGEST_COMMAND, CHANGE_PAGE }
    public ClickEvent(Action action, String value) { }
    public Action getAction() { return null; }
    public String getValue() { return null; }
}"""),

("net.minecraft.text", "HoverEvent", """
public class HoverEvent {
    public enum Action { SHOW_TEXT, SHOW_ACHIEVEMENT, SHOW_ITEM, SHOW_ENTITY }
    public HoverEvent(Action action, net.minecraft.text.Text value) { }
}"""),

("net.minecraft.text", "Style", """
public class Style {
    public Style setClickEvent(net.minecraft.text.ClickEvent e) { return this; }
    public Style setHoverEvent(net.minecraft.text.HoverEvent e) { return this; }
    public Style setBold(Boolean b) { return this; }
    public Style setUnderline(Boolean b) { return this; }
    public net.minecraft.text.ClickEvent getClickEvent() { return null; }
}"""),

("net.minecraft.text", "LiteralText", """
public class LiteralText implements net.minecraft.text.Text {
    public LiteralText(String s) { }
    public String getRawString() { return ""; }
    public net.minecraft.text.Style getStyle() { return null; }
    public net.minecraft.text.Text append(net.minecraft.text.Text t) { return this; }
    public net.minecraft.text.Text append(String s) { return this; }
    public String getString() { return ""; }
    public String asFormattedString() { return ""; }
}"""),

("net.minecraft.scoreboard", "Team", """
public class Team {
    public String getName() { return ""; }
}"""),

("net.minecraft.client.gl", "Framebuffer", """
public class Framebuffer {
}"""),

("net.minecraft.client.util", "ScreenshotUtils", """
public class ScreenshotUtils {
    public static net.minecraft.text.Text saveScreenshot(
        java.io.File dossier, int largeur, int hauteur,
        net.minecraft.client.gl.Framebuffer tampon) { return null; }
}"""),

("net.minecraft.client.gui.screen", "GameMenuScreen", """
public class GameMenuScreen extends net.minecraft.client.gui.screen.Screen {
    public void init() { }
    protected void buttonClicked(net.minecraft.client.gui.widget.ButtonWidget b) { }
}"""),


# --- Gson (fourni par Minecraft) ---
("com.google.gson", "JsonElement", """
public class JsonElement {
    public JsonObject getAsJsonObject() { return null; }
    public JsonArray getAsJsonArray() { return null; }
    public String getAsString() { return ""; }
    public int getAsInt() { return 0; }
    public double getAsDouble() { return 0; }
    public boolean getAsBoolean() { return false; }
    public boolean isJsonObject() { return false; }
    public boolean isJsonArray() { return false; }
    /* BoutiqueEverGreen et ShadersEverGreen s'en servent avant getAsString() :
       une cle presente mais nulle leverait sinon a l'analyse. */
    public boolean isJsonNull() { return false; }
    /* ProfilsHud et StatutServeurs testent la nature d'une valeur avant de la lire. */
    public boolean isJsonPrimitive() { return false; }
}"""),

("com.google.gson", "JsonArray", """
public class JsonArray extends JsonElement implements Iterable<JsonElement> {
    public void add(JsonElement e) { }
    public java.util.Iterator<JsonElement> iterator() { return null; }
    public int size() { return 0; }
    public JsonElement get(int i) { return null; }
}"""),

("com.google.gson", "JsonObject", """
public class JsonObject extends JsonElement {
    public boolean has(String key) { return false; }
    public JsonElement get(String key) { return null; }
    public JsonObject getAsJsonObject(String key) { return null; }
    public JsonArray getAsJsonArray(String key) { return null; }
    public java.util.Set<String> keySet() { return null; }
    /* Gson 2.2.4 (celui que la 1.8.9 embarque) n'a pas encore keySet() sous
       cette forme generique confortable ; entrySet() est la forme d'origine,
       disponible depuis toujours — voir ModManager.loadConfig(). */
    public java.util.Set<java.util.Map.Entry<String, JsonElement>> entrySet() { return null; }
    /* ProfilsHud compose le corps de ses requetes au relais. */
    public void addProperty(String cle, String valeur) {}
    public void addProperty(String cle, Number valeur) {}
    public void addProperty(String cle, Boolean valeur) {}
    public void add(String cle, JsonElement valeur) {}
}"""),

("com.google.gson", "JsonParser", """
public class JsonParser {
    public static JsonElement parseString(String s) { return null; }
    /* Forme d'instance, seule disponible dans Gson 2.2.4 : parseString est
       statique et n'existe que depuis des versions bien plus tardives. */
    public JsonElement parse(String s) { return null; }
}"""),

# --- SLF4J ---
("org.slf4j", "Logger", """
public interface Logger {
    void info(String msg);
    void info(String fmt, Object a);
    void info(String fmt, Object a, Object b);
    void warn(String msg);
    void warn(String fmt, Object a);
    void warn(String fmt, Object a, Object b);
    void error(String msg);
    void error(String fmt, Object a);
    void error(String fmt, Object a, Object b);
    void error(String fmt, Object a, Object b, Object c);
}"""),

("org.slf4j", "LoggerFactory", """
public class LoggerFactory {
    public static Logger getLogger(String name) { return null; }
}"""),

# --- LWJGL ---
("org.lwjgl.glfw", "GLFW", """
public class GLFW {
    public static final int GLFW_KEY_UNKNOWN = -1;
    public static final int GLFW_KEY_C = 67;
    public static final int GLFW_KEY_LEFT_ALT = 342;
}"""),

# LWJGL 2, pas GLFW : la 1.8.9 est anterieure au passage a GLFW (survenu en
# 1.13). C'est ce qu'interrogent directement ComboCounterMod, CpsCounterMod,
# FreelookMod, KeystrokesMod et ZoomMod — il n'existe pas de
# KeyBindingHelper exploitable pour cette version (voir leurs commentaires
# d'en-tete). Les valeurs des constantes sont les vraies constantes LWJGL 2,
# stables depuis toujours ; sans consequence pour un controle de
# compilation, mais autant les avoir justes.
("org.lwjgl.input", "Mouse", """
public class Mouse {
    public static boolean isButtonDown(int button) { return false; }
    public static int getX() { return 0; }
    public static int getY() { return 0; }
    public static int getDWheel() { return 0; }
    /* getDWheel() CONSOMME l'accumulateur global : appele depuis un ecran,
       il vole la molette au jeu. La file d'evenements, elle, se lit sans
       l'assecher — c'est ce que fait Molette pendant handleMouse(). */
    public static int getEventDWheel() { return 0; }
}"""),

("org.lwjgl.input", "Keyboard", """
public class Keyboard {
    public static boolean isKeyDown(int keyCode) { return false; }
    /* Evenement clavier courant (EverGreenModsScreen.handleKeyboard). */
    public static boolean getEventKeyState() { return false; }
    public static char getEventCharacter() { return 0; }
    public static int getEventKey() { return 0; }
    public static final int KEY_C = 46;
    /* B : declenche l'emote (CosmeticEmoteMod). 0x30 en code d'analyse
       DirectInput, meme table que KEY_C au-dessus. */
    public static final int KEY_B = 48;
    public static final int KEY_LMENU = 56;
    /* MAJ DROITE : ouvre les reglages EverGreen en partie
       (RaccourciReglages). 0x36 en code d'analyse DirectInput, comme
       KEY_LMENU ci-dessus (0x38) et KEY_C (0x2E) — meme table. */
    public static final int KEY_RSHIFT = 54;
    /* Pave numerique : AutoTextMod y assigne ses huit macros par defaut.
       Codes DirectInput/LWJGL2 standards, stables depuis les tout premiers
       Minecraft moddes (Forge 1.6-1.12) — non lus dans un fichier de
       reference ici, mais des constantes de longue date, pas une
       supposition propre a ce projet. */
    public static final int KEY_NUMPAD1 = 79;
    public static final int KEY_NUMPAD2 = 80;
    public static final int KEY_NUMPAD3 = 81;
    public static final int KEY_NUMPAD4 = 75;
    public static final int KEY_NUMPAD5 = 76;
    public static final int KEY_NUMPAD6 = 77;
    public static final int KEY_NUMPAD7 = 71;
    public static final int KEY_NUMPAD8 = 72;
}"""),

# --- Mixin ---
# --- Ajouts du 20/12/2026 : flou de mouvement, Media Player, Nick Hider,
# Block Hit, hitboxes. Memes membres que dans le vrai jar 1.8.9. ---
("org.lwjgl.opengl", "GL11", """
public class GL11 {
    public static final int GL_ALL_ATTRIB_BITS = 0, GL_ENABLE_BIT = 0, GL_COLOR_BUFFER_BIT = 0,
        GL_CURRENT_BIT = 0, GL_TEXTURE_BIT = 0, GL_TRANSFORM_BIT = 0, GL_DEPTH_BUFFER_BIT = 0,
        GL_TEXTURE_2D = 0, GL_TEXTURE_MIN_FILTER = 0, GL_TEXTURE_MAG_FILTER = 0, GL_LINEAR = 0,
        GL_TEXTURE_WRAP_S = 0, GL_TEXTURE_WRAP_T = 0, GL_CLAMP = 0, GL_RGB = 0, GL_UNSIGNED_BYTE = 0,
        GL_PROJECTION = 0, GL_MODELVIEW = 0, GL_DEPTH_TEST = 0, GL_ALPHA_TEST = 0, GL_LIGHTING = 0,
        GL_FOG = 0, GL_CULL_FACE = 0, GL_BLEND = 0, GL_SRC_ALPHA = 0, GL_ONE_MINUS_SRC_ALPHA = 0,
        GL_QUADS = 0;
    public static void glPushAttrib(int mask) {}
    public static void glPopAttrib() {}
    public static int glGenTextures() { return 0; }
    public static void glDeleteTextures(int t) {}
    public static void glBindTexture(int target, int t) {}
    public static void glTexParameteri(int target, int name, int value) {}
    public static void glTexImage2D(int target, int level, int internal, int w, int h, int border,
                                    int format, int type, java.nio.ByteBuffer pixels) {}
    public static void glMatrixMode(int m) {}
    public static void glPushMatrix() {}
    public static void glPopMatrix() {}
    public static void glLoadIdentity() {}
    public static void glOrtho(double l, double r, double b, double t, double n, double f) {}
    public static void glDisable(int cap) {}
    public static void glEnable(int cap) {}
    public static void glBlendFunc(int s, int d) {}
    public static void glColor4f(float r, float g, float b, float a) {}
    public static void glBegin(int mode) {}
    public static void glEnd() {}
    public static void glTexCoord2f(float s, float t) {}
    public static void glVertex2f(float x, float y) {}
    public static void glCopyTexSubImage2D(int target, int level, int xo, int yo, int x, int y, int w, int h) {}
}"""),

("org.lwjgl.opengl", "Display", """
public class Display {
    public static int setIcon(java.nio.ByteBuffer[] icons) { return 0; }
}"""),

("net.minecraft.client.particle", "Particle", """
public class Particle {}"""),

("net.minecraft.client.particle", "ParticleManager", """
public class ParticleManager {
    public void addParticle(Particle p) {}
    public Particle addParticle(int type, double x, double y, double z, double vx, double vy, double vz, int... d) { return null; }
}"""),

("org.spongepowered.asm.mixin", "Unique", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
public @interface Unique {}"""),

("org.spongepowered.asm.mixin.injection", "ModifyArg", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface ModifyArg { String method(); At at(); int index() default -1; int require() default -1; }"""),

("net.minecraft.client.render", "GameRenderer", """
public class GameRenderer {}"""),

("net.minecraft.client.render.item", "HeldItemRenderer", """
public class HeldItemRenderer {}"""),

("net.minecraft.client.gui.screen.ingame", "InventoryScreen", """
public abstract class InventoryScreen extends net.minecraft.client.gui.screen.Screen {
}"""),

("net.minecraft.client.render.item", "ItemRenderer", """
public class ItemRenderer {
    public void renderInGuiWithOverrides(net.minecraft.item.ItemStack stack, int x, int y) {}
}"""),

("net.minecraft.client.render.entity", "PlayerEntityRenderer", """
public class PlayerEntityRenderer {}"""),

("net.minecraft.client.render", "CameraView", """
public interface CameraView {}"""),

("net.minecraft.client.render.entity", "EntityRenderDispatcher", """
public class EntityRenderDispatcher {
    public boolean shouldRender(net.minecraft.entity.Entity e, net.minecraft.client.render.CameraView v, double x, double y, double z) { return true; }
    public void setRenderHitboxes(boolean b) {}
    public boolean getRenderHitboxes() { return false; }
}"""),

("org.spongepowered.asm.mixin", "Mixin", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.TYPE)
public @interface Mixin { Class<?>[] value() default {}; }"""),

("org.spongepowered.asm.mixin.gen", "Accessor", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface Accessor { String value() default ""; }"""),

("org.spongepowered.asm.mixin", "Shadow", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target({java.lang.annotation.ElementType.FIELD, java.lang.annotation.ElementType.METHOD})
public @interface Shadow {}"""),

# `target` designe l'appel precis que @Redirect remplace, sous forme de
# descripteur JVM. Sans lui, @At se reduisait a son seul `value` ("HEAD",
# "RETURN", "INVOKE"...) et tout @Redirect refusait de compiler.
# `ordinal` sert quand le meme appel figure plusieurs fois dans la methode.
("org.spongepowered.asm.mixin.injection", "At", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
public @interface At { String value(); String target() default ""; int ordinal() default -1; int opcode() default -1; Shift shift() default Shift.NONE; public enum Shift { NONE, BEFORE, AFTER, BY } }"""),

("org.spongepowered.asm.mixin.injection", "Inject", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
/* require() : -1 suit le defaultRequire du fichier mixins.json (1, donc
   fatal si la cible est introuvable). Les mixins dont la cible reelle en
   1.8.9 n'a jamais ete confrontee au vrai jeu depuis ce sandbox passent
   require = 0 explicitement : une cible introuvable desactive alors
   silencieusement CE mixin plutot que d'empecher tout le mod de se
   charger — le meme principe que le reste du projet, applique au cas ou
   la signature devinee serait fausse. */
public @interface Inject { String method(); At[] at(); boolean cancellable() default false; int require() default -1; }"""),

# `ordinal` designe LEQUEL des arguments du meme type est vise. Il manquait,
# et EtiquetteMixin (qui remplace le premier String de renderLabelIfPresent)
# ne compilait donc pas : "symbol: method ordinal()". La declaration du stub
# doit couvrir tout ce que les mixins emploient reellement, sinon le controle
# echoue sur du code parfaitement valable.
("org.spongepowered.asm.mixin.injection", "ModifyVariable", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface ModifyVariable { String method(); At at(); boolean argsOnly() default false; int ordinal() default -1; int index() default -1; int require() default -1; }"""),

# @Redirect remplace UN appel a l'interieur d'une methode, la ou @Inject se
# greffe a un point de passage. ClientBrandMixin s'en sert pour changer la
# marque annoncee au serveur sans toucher au reste de onGameJoin.
("org.spongepowered.asm.mixin.injection", "Redirect", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface Redirect { String[] method(); At at(); int require() default -1; }"""),

("org.spongepowered.asm.mixin.injection.callback", "CallbackInfo", """
public class CallbackInfo { public void cancel() {} }"""),

("org.spongepowered.asm.mixin.injection.callback", "CallbackInfoReturnable", """
public class CallbackInfoReturnable<T> extends CallbackInfo {
    public T getReturnValue() { return null; }
    public void setReturnValue(T value) {}
}"""),

# --- Fabric ---
("net.fabricmc.api", "ClientModInitializer", """
public interface ClientModInitializer { void onInitializeClient(); }"""),

("net.fabricmc.fabric.api.client.event.lifecycle.v1", "ClientTickEvents", """
public class ClientTickEvents {
    public interface EndTick { void onEndTick(net.minecraft.client.MinecraftClient client); }
    public static final Event<EndTick> END_CLIENT_TICK = null;
    public static class Event<T> { public void register(T listener) {} }
}"""),

("net.fabricmc.fabric.api.client.item.v1", "ItemTooltipCallback", """
public interface ItemTooltipCallback {
    void getTooltip(net.minecraft.item.ItemStack stack,
                    net.minecraft.item.Item.TooltipContext context,
                    net.minecraft.item.tooltip.TooltipType type,
                    java.util.List<net.minecraft.text.Text> lines);
    Event EVENT = null;
    class Event { public void register(ItemTooltipCallback cb) {} }
}"""),

("net.fabricmc.fabric.api.client.rendering.v1", "HudRenderCallback", """
public interface HudRenderCallback {
    void onHudRender(net.minecraft.client.gui.DrawContext context,
                     net.minecraft.client.render.RenderTickCounter tickCounter);
    Event EVENT = null;
    class Event { public void register(HudRenderCallback cb) {} }
}"""),

("net.fabricmc.fabric.api.client.keybinding.v1", "KeyBindingHelper", """
public class KeyBindingHelper {
    public static net.minecraft.client.option.KeyBinding registerKeyBinding(
        net.minecraft.client.option.KeyBinding b) { return b; }
}"""),

# Text/LiteralText, pas Text.literal()/MutableText : la 1.8.9 precede le
# systeme de composants introduit en 1.13. Text y est l'interface que le
# rendu consomme (asFormattedString(), pas getString() — nomme apres le
# support des codes de formatage a l'ancienne, section-sign compris), et
# LiteralText sa seule implementation concrete utile ici, construite
# directement avec new plutot que via une fabrique statique.
("net.minecraft.text", "Text", """
public interface Text {
    String asFormattedString();
    /* Ajoutes le 03/10 : CaptureEverGreen enchaine ses actions sur le message
       de vanilla, et relit le ClickEvent que le jeu y a pose. */
    net.minecraft.text.Text append(net.minecraft.text.Text t);
    net.minecraft.text.Text append(String s);
    net.minecraft.text.Style getStyle();
    String getString();
    default java.util.List<net.minecraft.text.Text> getSiblings() { return null; }
}"""),

("net.minecraft.text", "TranslatableText", """
public class TranslatableText implements Text {
    public TranslatableText(String key, Object... args) {}
    public Object[] getArgs() { return null; }
    public String asFormattedString() { return null; }
    public net.minecraft.text.Text append(net.minecraft.text.Text t) { return this; }
    public net.minecraft.text.Text append(String s) { return this; }
    public net.minecraft.text.Style getStyle() { return null; }
    public String getString() { return ""; }
}"""),

("net.minecraft.text", "LiteralText", """
public class LiteralText implements Text {
    public LiteralText(String s) {}
    public String asFormattedString() { return null; }
    public String getRawString() { return ""; }
    public net.minecraft.text.Style getStyle() { return null; }
    public net.minecraft.text.Text append(net.minecraft.text.Text t) { return this; }
    public net.minecraft.text.Text append(String s) { return this; }
    public String getString() { return ""; }
}"""),

("net.minecraft.util", "Formatting", """
public enum Formatting {
    GRAY, DARK_GRAY, GREEN, YELLOW, RED, WHITE, BLUE, GOLD;
}"""),

("net.minecraft.util.math", "MathHelper", """
public class MathHelper {
    public static float wrapDegrees(float d) { return d; }
    public static float clamp(float v, float lo, float hi) { return v; }
    public static double clamp(double v, double lo, double hi) { return v; }
    public static int clamp(int v, int lo, int hi) { return v; }
}"""),

("net.minecraft.util.hit", "BlockHitResult", """
public class BlockHitResult {
    public enum Type { MISS, BLOCK, ENTITY }
    public Type type;
    public net.minecraft.util.math.Vec3d pos;
}"""),

("net.minecraft.util.math", "Vec3d", """
public class Vec3d {
    public double x, y, z;
    public double distanceTo(Vec3d o) { return 0; }
    public double horizontalLengthSquared() { return 0; }
}"""),

("net.minecraft.util.math", "Direction", "public enum Direction { NORTH, SOUTH, EAST, WEST, UP, DOWN }"),

("net.minecraft.util.math", "Box", """
public class Box { public Box expand(double d) { return this; } }"""),

("net.minecraft.util.math", "BlockPos", """
public class BlockPos {
    /* CoordinatesMod lit le biome sous les pieds du joueur. */
    public BlockPos(net.minecraft.entity.Entity e) {}
    public BlockPos(int x, int y, int z) {}
    public int getX() { return 0; }
    public int getY() { return 0; }
    public int getZ() { return 0; }
}"""),

# Constructeur classique (String, String), pas de of() statique : la
# fabrique statique est un ajout tardif de commodite, absent en 1.8.9 —
# CapeTexture construit son identifiant avec new Identifier(...).
("net.minecraft.util", "Identifier", """
public class Identifier {
    public Identifier(String namespace, String path) {}
    public String toString() { return ""; }
}"""),

# --- Minecraft : registres ---
("net.minecraft.registry", "Registries", """
public class Registries {
    public static final Registry<net.minecraft.item.Item> ITEM = null;
    public static class Registry<T> { public net.minecraft.util.Identifier getId(T v) { return null; } }
}"""),

("net.minecraft.registry.entry", "RegistryEntry", """
public interface RegistryEntry<T> { T value(); }"""),

# --- Minecraft : objets ---
("net.minecraft.item", "Item", """
public class Item {
    /* ItemTooltipMod affiche l'identifiant (« minecraft:diamond_sword »). */
    public static final Registre REGISTRY = null;
    public static class Registre { public Object getIdentifier(Item i) { return null; } }
    public net.minecraft.text.Text getName() { return null; }
    /* Depuis 1.20.5 le contexte d'infobulle est imbrique dans Item. */
    public interface TooltipContext {}
}"""),

("net.minecraft.item", "ItemStack", """
public class ItemStack {
    public boolean isEmpty() { return true; }
    public int getCount() { return 0; }
    public int getDamage() { return 0; }
    public int getMaxDamage() { return 0; }
    public boolean isDamageable() { return false; }
    public Item getItem() { return null; }
    public net.minecraft.text.Text getName() { return null; }
    /* Champ public en 1.8.9 (avant que getCount()/setCount() ne deviennent
       la seule voie) : ItemCounterMod et ItemPhysicsMod lisent stack.count
       directement. */
    public int count;
    /* Nom d'origine, avant getName()/Text : ItemPhysicsMod l'affiche pour
       regrouper les items au sol par type. */
    public String getTranslationKey() { return ""; }
    /* Forme la plus ancienne de la methode d'infobulle : (joueur, mode
       avance), avant TooltipContext/TooltipType (introduits en 1.20.5, bien
       posterieurs). Signature non confirmee par un vrai build — voir
       ItemStackTooltipMixin, dont l'injecteur passe require = 0 pour cette
       raison. */
    public java.util.List<net.minecraft.text.Text> getTooltip(
        net.minecraft.entity.player.PlayerEntity player, boolean advanced) { return null; }
}"""),

# --- Minecraft : entites ---
("net.minecraft.entity", "Entity", """
public class Entity {
    public float getEyeHeight() { return 0f; }
    /* Ajoutes apres que le filet de secours a cesse de compiler le code
       reel : ces membres existent dans le vrai jar 1.8.9 mais manquaient
       ici. Tant que Gradle avait compile recemment, le controle sur stubs
       etait saute et personne ne le voyait ; sur une machine sans cache
       Loom — un clone neuf, la CI hors reseau — il echouait d entree. Un
       filet qui ne tient que lorsqu on n en a pas besoin ne sert a rien. */
    public net.minecraft.entity.Entity rider;
    public boolean isInvisibleTo(net.minecraft.entity.player.PlayerEntity joueur) { return false; }

    public int getId() { return 0; }
    /* Nom reel en 1.8.9, confirme par le premier vrai build Gradle :
       getEntityId(), pas getId() — CosmeticKillEffectMod l'appelle tel
       quel. Les deux stubs coexistent : rien ne prouve que getId() ne soit
       plus utilise ailleurs, et un stub en trop n'a jamais fait echouer
       une compilation. */
    public int getEntityId() { return 0; }
    public java.util.UUID getUuid() { return null; }
    public boolean isAlive() { return true; }
    public boolean isRemoved() { return false; }
    public double getX() { return 0; }
    public double getY() { return 0; }
    public double getZ() { return 0; }
    /* Champs publics en 1.8.9, avant que getX()/getY()/getZ() ne deviennent
       la seule voie (introduits pour permettre l'interpolation cote rendu
       sans exposer les coordonnees a l'ecriture n'importe ou). CoordinatesMod,
       ItemPhysicsMod, ReachDisplayMod et WaypointsMod les lisent directement,
       et c'est la forme que ce code cible : x/y/z/yaw/pitch, pas des
       accesseurs. */
    public double x, y, z;
    public float yaw, pitch;
    /* Mini Map (1.27) : la dimension est un entier en 1.8.9 (0, -1, 1). */
    public int dimension;
    /* Champs publics, meme raison que x/y/z ci-dessus : CosmeticParticlesMod
       les lit directement sur un ClientPlayerEntity (donc herites d'ici),
       pas via getVelocity()/isOnGround() — introduits plus tard. */
    public double velocityX, velocityY, velocityZ;
    public double prevX, prevY, prevZ;
    /* RegardLibreCameraMixin redirige leurs ecritures (camera libre). */
    public float prevYaw, prevPitch;
    public boolean onGround;
    public int getBlockX() { return 0; }
    public int getBlockY() { return 0; }
    public int getBlockZ() { return 0; }
    public float getYaw() { return 0; }
    public float getPitch() { return 0; }
    public net.minecraft.util.math.Vec3d getPos() { return null; }
    public net.minecraft.util.math.Vec3d getEyePos() { return null; }
    public net.minecraft.util.math.BlockPos getBlockPos() { return null; }
    public net.minecraft.util.math.Box getBoundingBox() { return null; }
    public float distanceTo(Entity e) { return 0; }
    public boolean isSpectator() { return false; }
    public boolean isSprinting() { return false; }
    public boolean isOnGround() { return true; }
    public net.minecraft.util.math.Vec3d getVelocity() { return null; }
    public boolean isSneaking() { return false; }
    public void setSprinting(boolean b) {}
    public void setSneaking(boolean b) {}
}"""),

("net.minecraft.entity", "ItemEntity", """
public class ItemEntity extends Entity {
    public net.minecraft.item.ItemStack getStack() { return null; }
    public int getItemAge() { return 0; }
    /* Noms d'origine en 1.8.9 : ItemPhysicsMod regroupe les items au sol et
       calcule leur delai avant despawn avec ces deux-la, pas getStack()/
       getItemAge() (introduits plus tard, gardes ci-dessus au cas ou). */
    public net.minecraft.item.ItemStack getItemStack() { return null; }
    public int getAge() { return 0; }
}"""),

("net.minecraft.entity", "EquipmentSlot", """
public enum EquipmentSlot { HEAD, CHEST, LEGS, FEET, MAINHAND, OFFHAND }"""),

("net.minecraft.entity", "LivingEntity", """
public class LivingEntity extends Entity {
    public int hurtTime;
    /* ApercuEntiteMixin redirige leurs ecritures (apercu 3D tournant). */
    public float bodyYaw, headYaw;
    public float getHealth() { return 0; }
    public float getMaxHealth() { return 0; }
    public net.minecraft.item.ItemStack getEquippedStack(EquipmentSlot s) { return null; }
    public java.util.Collection<net.minecraft.entity.effect.StatusEffectInstance> getStatusEffects() { return null; }
    /* Appel que NoBlindMixin redirige (1.8.9). */
    public boolean hasStatusEffect(net.minecraft.entity.effect.StatusEffect e) { return false; }
    /* Nom d'origine en 1.8.9, avant getStatusEffects() : PotionHudMod et
       PotionEffectsMod l'appellent tel quel. */
    public java.util.Collection<net.minecraft.entity.effect.StatusEffectInstance> getStatusEffectInstances() { return null; }
    public float getAttackCooldownProgress(float f) { return 0; }
    /* Sans argument en 1.8.9 (l'argument EntityPose n'existe pas encore) :
       ReachDisplayMod l'appelle pour placer l'oeil du joueur. */
    public float getEyeHeight() { return 0; }
}"""),

("net.minecraft.entity.effect", "StatusEffect", """
public class StatusEffect {
    public net.minecraft.text.Text getName() { return null; }
    /* 1.8.9 : constante statique ; NoBlindMixin la compare a l'effet teste. */
    public static final StatusEffect BLINDNESS = null;
}"""),

("net.minecraft.entity.effect", "StatusEffectInstance", """
public class StatusEffectInstance {
    public net.minecraft.registry.entry.RegistryEntry<StatusEffect> getEffectType() { return null; }
    public int getDuration() { return 0; }
    public int getAmplifier() { return 0; }
    public boolean isInfinite() { return false; }
    /* Noms d'origine en 1.8.9 : PotionEffectsMod affiche le nom de l'effet
       et distingue les effets permanents (isInfinite() n'existe pas encore
       sous ce nom). */
    public String getTranslationKey() { return ""; }
    public boolean isPermanent() { return false; }
}"""),

("net.minecraft.entity.player", "PlayerEntity", """
public class PlayerEntity extends net.minecraft.entity.LivingEntity {
    public com.mojang.authlib.GameProfile getGameProfile() { return null; }
    public net.minecraft.item.ItemStack getMainHandStack() { return null; }
    public net.minecraft.entity.player.PlayerInventory getInventory() { return null; }
    /* Champ public en 1.8.9, avant que getInventory() ne devienne la seule
       voie : ArmorStatusMod et InventoryHudMod lisent player.inventory
       directement. */
    public net.minecraft.entity.player.PlayerInventory inventory;
}"""),

("net.minecraft.entity.player", "PlayerInventory", """
public class PlayerInventory {
    public int size() { return 0; }
    /* Forme 1.8.9 : quatre cases d'armure dans l'ordre bottes, jambes,
       torse, casque (ArmorStatusMod), et la liste des emplacements
       normaux (InventoryHudMod). */
    public net.minecraft.item.ItemStack[] armor;
    public java.util.List<net.minecraft.item.ItemStack> main;
    public net.minecraft.item.ItemStack getMainHandStack() { return null; }
}"""),

("com.mojang.authlib", "GameProfile", """
public class GameProfile {
    public String getName() { return ""; }
    public java.util.UUID getId() { return null; }
}"""),

("net.minecraft.entity.boss", "BossBar", """
public class BossBar {
    public enum Color { PINK, BLUE, RED, GREEN, YELLOW, PURPLE, WHITE }
    public float getPercent() { return 0; }
    public Color getColor() { return Color.WHITE; }
    public net.minecraft.text.Text getName() { return null; }
}"""),

# --- Minecraft : monde ---
("net.minecraft.world", "LightType", "public enum LightType { BLOCK, SKY }"),

("net.minecraft.world", "World", """
public class World {
    public int getLightLevel(LightType t, net.minecraft.util.math.BlockPos p) { return 0; }
    /* Forme 1.8.9, un seul argument (le type de lumiere n'existe pas encore
       comme distinction) : LightLevelMod l'appelle ainsi. */
    public int getLightLevel(net.minecraft.util.math.BlockPos p) { return 0; }
    public <T extends net.minecraft.entity.Entity> java.util.List<T> getEntitiesByClass(
        Class<T> cls, net.minecraft.util.math.Box box, java.util.function.Predicate<? super T> f) { return null; }
    public net.minecraft.world.biome.Biome getBiome(net.minecraft.util.math.BlockPos p) { return null; }
    /* Mini Map (1.27). Un chunk non charge est rendu par un EmptyChunk
       (isEmpty() vrai), jamais par null. */
    public net.minecraft.world.chunk.Chunk getChunk(int cx, int cz) { return null; }
    public net.minecraft.block.BlockState getBlockState(net.minecraft.util.math.BlockPos p) { return null; }
}"""),

# --- Mini Map (1.27) : releves au javap sur le jar mappe 1.8.9 (build 604).
("net.minecraft.world.chunk", "Chunk", """
public class Chunk {
    /* Coordonnees LOCALES (0-15) : la premiere case libre au-dessus du
       dernier bloc qui arrete la lumiere. */
    public int getHighestBlockY(int x, int z) { return 0; }
    public boolean isEmpty() { return false; }
}"""),

("net.minecraft.block.material", "MaterialColor", """
public class MaterialColor {
    public final int color = 0;
    /* 0 : aucune couleur (l'air, le verre). */
    public final int id = 0;
}"""),

("net.minecraft.block", "Block", """
public class Block {
    public net.minecraft.block.material.MaterialColor getMaterialColor(net.minecraft.block.BlockState etat) { return null; }
}"""),

("net.minecraft.block", "BlockState", """
public interface BlockState {
    net.minecraft.block.Block getBlock();
}"""),

("net.minecraft.server", "MinecraftServer", """
public class MinecraftServer {
    public String getLevelName() { return ""; }
}"""),

("net.minecraft.server.integrated", "IntegratedServer", """
public class IntegratedServer extends net.minecraft.server.MinecraftServer {
}"""),

# --- Packs de textures serveur (1.27) : class_1657 du crash. ---
("net.minecraft.client.resource", "ResourcePackLoader", """
public class ResourcePackLoader {
    private java.io.File serverResourcePackDir;
    private void deleteOldServerPack() {}
    public Object downloadResourcePack(String url, String hash) { return null; }
}"""),

# --- Mixins de la 1.27 (Hurt Cam, luminosite, garde-fou des packs) ---
("org.spongepowered.asm.mixin", "Final", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target({java.lang.annotation.ElementType.FIELD, java.lang.annotation.ElementType.METHOD})
public @interface Final {}"""),

("org.spongepowered.asm.mixin.injection", "Constant", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
public @interface Constant { float floatValue() default 0; double doubleValue() default 0; int intValue() default 0; int ordinal() default -1; }"""),

("org.spongepowered.asm.mixin.injection", "ModifyConstant", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.CLASS)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface ModifyConstant { String method(); Constant constant(); int require() default -1; }"""),


("net.minecraft.world.biome", "Biome", """
/* Champ public en 1.8.9 : CoordinatesMod en affiche le nom. */
public class Biome { public String name; }"""),

# --- Tableau des scores ---
#
# ScoreboardMod affichait un tableau vide : il ne lisait rien du serveur. Sa
# reparation (10/09) l'a branche sur le vrai tableau, et le VRAI build Gradle
# est passe — ces trois noms et leurs signatures sont donc confirmes par le
# jar 1.8.9 mappe, pas supposes ici. Ils manquaient seulement a ce fichier,
# ce qui faisait echouer le controle par declarations reconstituees alors que
# la compilation reelle, elle, reussissait. Une divergence dans ce sens-la est
# la moins grave des deux, mais elle bloquait la CI — donc la livraison.
("net.minecraft.scoreboard", "ScoreboardPlayerScore", """
public class ScoreboardPlayerScore {
    public int getScore() { return 0; }
    public String getPlayerName() { return ""; }
}"""),

("net.minecraft.scoreboard", "ScoreboardObjective", """
public class ScoreboardObjective {
    /* String et non Text : l'unification par Text est posterieure a la
       1.8.9, ou l'affichage d'un objectif est une chaine nue. */
    public String getDisplayName() { return ""; }
}"""),

("net.minecraft.scoreboard", "Scoreboard", """
public class Scoreboard {
    /* L'emplacement est un entier en 1.8.9 (1 = barre laterale) : le type
       enumere des emplacements d'affichage vient plus tard. */
    public ScoreboardObjective getObjectiveForSlot(int slot) { return null; }
    /* Collection, pas List : ScoreboardMod la recopie dans une ArrayList
       avant de trier, ce qui ne serait pas necessaire si le jeu rendait deja
       une liste ordonnee. */
    public java.util.Collection<ScoreboardPlayerScore> getAllPlayerScores(
            ScoreboardObjective objective) { return null; }
}"""),

("net.minecraft.client.world", "ClientWorld", """
public class ClientWorld extends net.minecraft.world.World {
    /* ScoreboardMod lit le tableau du serveur par le monde, pas par le
       client : c'est le monde qui porte l'etat recu du serveur. */
    public net.minecraft.scoreboard.Scoreboard getScoreboard() { return null; }
    public java.util.List<net.minecraft.client.network.AbstractClientPlayerEntity> getPlayers() { return null; }
    public Iterable<net.minecraft.entity.Entity> getEntities() { return null; }
    /* Nom d'origine en 1.8.9 : ItemPhysicsMod parcourt les items au sol
       ainsi, pas via getEntities() + filtre. */
    public java.util.List<net.minecraft.entity.Entity> getLoadedEntities() { return null; }
    /* Champ public, meme forme : pas de getPlayers() qui renverrait deja le
       type client — NametagMod filtre lui-meme sur AbstractClientPlayerEntity. */
    public java.util.List<net.minecraft.entity.player.PlayerEntity> playerEntities;
    public void addParticle(net.minecraft.client.particle.ParticleType effect,
                            double x, double y, double z,
                            double vx, double vy, double vz) {}
}"""),

# --- Minecraft : client ---
("net.minecraft.client.util", "InputUtil", """
public class InputUtil { public enum Type { KEYSYM, MOUSE, SCANCODE } }"""),

("net.minecraft.client.option", "KeyBinding", """
public class KeyBinding {
    public KeyBinding(String id, net.minecraft.client.util.InputUtil.Type type, int code, String category) {}
    public boolean isPressed() { return false; }
    /* Ajoutes le 07/12/2026 : membres reels du jar 1.8.9 employes par les
       corrections de la revue (bascules, combo, portee, particules). */
    public int getCode() { return 0; }
    public static void setKeyPressed(int code, boolean pressed) {}
    /* Macros (1.27) : le nom de l'action, pour dire avec quelle touche du
       jeu une macro entre en conflit. */
    public String getTranslationKey() { return ""; }
}"""),

("net.minecraft.client.option", "Perspective", """
public enum Perspective { FIRST_PERSON, THIRD_PERSON_BACK, THIRD_PERSON_FRONT }"""),

("net.minecraft.client.option", "GameOptions", """
public class GameOptions {
    /* Lus par SourisMod et les reperes. */
    public float sensitivity, fov;
    public int maxFramerate;
    public boolean vsync;
    public net.minecraft.client.option.KeyBinding forwardKey;
    public net.minecraft.client.option.KeyBinding backKey;
    public net.minecraft.client.option.KeyBinding leftKey;
    public net.minecraft.client.option.KeyBinding rightKey;
    public net.minecraft.client.option.KeyBinding attackKey;
    public net.minecraft.client.option.KeyBinding sprintKey;
    public net.minecraft.client.option.KeyBinding sneakKey;
    public boolean hudHidden;
    public Perspective getPerspective() { return Perspective.FIRST_PERSON; }
    public void setPerspective(Perspective p) {}
    /* Champ entier en 1.8.9 (0 premiere personne, 1 troisieme personne
       derriere), avant l'enum Perspective : FreelookMod le lit et l'ecrit
       directement — voir son commentaire d'en-tete. */
    public int perspective;
    /* 1.27, releves au javap sur le jar mappe 1.8.9 (build 604) :
       gamma (lu par LuminositeMixin), allKeys (conflits des macros),
       viewDistance (portee du releve de la Mini Map). */
    public float gamma;
    public net.minecraft.client.option.KeyBinding[] allKeys;
    public int viewDistance;
}"""),

("net.minecraft.client.font", "TextRenderer", """
public class TextRenderer {
    /* getStringWidth(String), pas getWidth(String) : confirme par le
       premier vrai build Gradle (reseau + Loom disponibles en local, voir
       le commentaire d'en-tete de Draw.java). */
    public int getStringWidth(String text) { return 0; }
    public int drawWithShadow(String text, float x, float y, int color) { return 0; }
    public static final int fontHeight = 9;
    /* Forme d'origine (texte, x, y, couleur, ombre) que fr.evergreen.mods.
       compat.DrawContext.drawText relaie telle quelle. */
    public int draw(String text, int x, int y, int color, boolean shadow) { return 0; }
    public int draw(String text, int x, int y, int color) { return 0; }
}"""),

# Les deux classes ci-dessous — Window et DrawableHelper — sont les
# primitives 1.8.9 reelles au-dessus desquelles fr.evergreen.mods.compat.
# DrawContext reconstitue la tranche moderne dont les mods se servent (voir
# ce fichier pour le detail). Ce n'est pas la classe DrawContext elle-meme
# qui est modelisee ici : elle n'existe pas en 1.8.9, d'ou le besoin du
# compat.
("net.minecraft.client.util", "Window", """
public class Window {
    public Window(net.minecraft.client.MinecraftClient client) {}
    public double getScaledWidth() { return 0; }
    public double getScaledHeight() { return 0; }
    /* Police dessine a l'echelle reelle de l'ecran. */
    public int getScaleFactor() { return 1; }
    /* Taille du tableau des scores (1.27) : largeur et hauteur mises a
       l'echelle, en entiers. */
    public int getWidth() { return 0; }
    public int getHeight() { return 0; }
}"""),

("net.minecraft.client.resource.language", "I18n", """
/* PotionEffectsMod traduit les noms d'effets dans la langue du jeu. */
public class I18n { public static String translate(String cle, Object... args) { return cle; } }"""),

("net.minecraft.client.render", "DiffuseLighting", """
/* L'apercu 3D de la boutique eclaire le modele comme le fait l'inventaire. */
public class DiffuseLighting {
    public static void enable() {}
    public static void enableNormally() {}
    public static void disable() {}
}"""),

("net.minecraft.client.gui", "DrawableHelper", """
public class DrawableHelper {
    /* Ajoutee le 03/10 : la boutique dessine la vignette d une piece en
       decoupant une region d une planche de taille connue. */
    public static void drawTexture(int x, int y, float u, float v,
                                   int largeur, int hauteur,
                                   float largeurTexture, float hauteurTexture) { }
    /* protected static, et non public : fr.evergreen.mods.compat.
       DrawContext.fill() la redeclare en public static (masquage autorise),
       exactement comme le commente ce fichier. */
    protected static void fill(int x1, int y1, int x2, int y2, int colour) {}
    /* protected d'instance, pas static : compat.DrawContext.fillGradient()
       en fait un override classique qui elargit l'acces. */
    protected void fillGradient(int x1, int y1, int x2, int y2, int colorStart, int colorEnd) {}
}"""),

("net.minecraft.client.gui", "DrawContext", """
public class DrawContext {
    public int getScaledWindowWidth() { return 0; }
    public int getScaledWindowHeight() { return 0; }
    public void fill(int x1, int y1, int x2, int y2, int colour) {}
    public void fillGradient(int x1, int y1, int x2, int y2, int top, int bottom) {}
    public int drawCenteredTextWithShadow(net.minecraft.client.font.TextRenderer r,
        String text, int centerX, int y, int colour) { return 0; }
    public void drawTexture(net.minecraft.util.Identifier tex, int x, int y,
        int u, int v, int w, int h) {}
    public void enableScissor(int x1, int y1, int x2, int y2) {}
    public void disableScissor() {}
    public int drawText(net.minecraft.client.font.TextRenderer r, String text,
                        int x, int y, int colour, boolean shadow) { return 0; }
}"""),

("net.minecraft.client.render", "RenderTickCounter", "public class RenderTickCounter {}"),
("net.minecraft.client.render", "Camera", "public class Camera {}"),
("net.minecraft.client.render", "GameRenderer", "public class GameRenderer {}"),

("net.minecraft.item.tooltip", "TooltipType", "public interface TooltipType {}"),

("net.minecraft.client.gui.hud", "ClientBossBar", """
public class ClientBossBar extends net.minecraft.entity.boss.BossBar {}"""),

("net.minecraft.client.gui.hud", "BossBarHud", "public class BossBarHud {}"),

("net.minecraft.client.gui.hud", "ChatHud", """
public class ChatHud {
    /* Signature non confirmee par un vrai build depuis cet environnement —
       voir ChatHudMixin, dont l'injecteur passe require = 0 pour cette
       raison. */
    public void addMessage(net.minecraft.text.Text message) {}
}"""),

("net.minecraft.client.gui.hud", "InGameHud", """
public class InGameHud {
    public net.minecraft.client.gui.hud.BossBarHud getBossBarHud() { return null; }
    /* Ajoute le 03/10 : ChatCommandeMixin repond au joueur dans le chat. */
    public net.minecraft.client.gui.hud.ChatHud getChatHud() { return null; }
}"""),

("net.minecraft.client.gui.hud", "ChatHud", """
public class ChatHud {
    public void addMessage(net.minecraft.text.Text message) { }
}"""),

("net.minecraft.client.network", "PlayerListEntry", """
public class PlayerListEntry {
    public int getLatency() { return 0; }
    public com.mojang.authlib.GameProfile getProfile() { return null; }
}"""),

("com.mojang.authlib", "GameProfileId", "public class GameProfileId {}"),

("net.minecraft.client.network", "ClientPlayNetworkHandler", """
public class ClientPlayNetworkHandler {
    public net.minecraft.network.ClientConnection getConnection() { return null; }
    public net.minecraft.network.ClientConnection getClientConnection() { return null; }
    public java.util.Collection<PlayerListEntry> getPlayerList() { return null; }
    public PlayerListEntry getPlayerListEntry(java.util.UUID uuid) { return null; }
    public PlayerListEntry getPlayerListEntry(String profileName) { return null; }
    public void sendChatMessage(String message) {}
    public void sendChatCommand(String command) {}
    public void sendPacket(net.minecraft.network.Packet packet) {}
}"""),

# Le paquet « charge utile », par lequel passent les emotes. Il existe dans
# les deux sens depuis toujours : c'est le mecanisme que tous les clients
# emploient pour parler a un plugin.
("net.minecraft.network", "Packet", "public interface Packet {}"),

("net.minecraft.network.packet.c2s.play", "CustomPayloadC2SPacket", """
public class CustomPayloadC2SPacket implements net.minecraft.network.Packet {
    public CustomPayloadC2SPacket() {}
    public CustomPayloadC2SPacket(String channel, net.minecraft.util.PacketByteBuf payload) {}
    public String getChannel() { return ""; }
    public net.minecraft.util.PacketByteBuf getPayload() { return null; }
}"""),

("net.minecraft.network.packet.s2c.play", "CustomPayloadS2CPacket", """
public class CustomPayloadS2CPacket implements net.minecraft.network.Packet {
    public CustomPayloadS2CPacket() {}
    public CustomPayloadS2CPacket(String channel, net.minecraft.util.PacketByteBuf payload) {}
    public String getChannel() { return ""; }
    public net.minecraft.util.PacketByteBuf getPayload() { return null; }
}"""),

# En 1.8.9 le tampon vit sous net.minecraft.util, pas net.minecraft.network :
# la declaration ci-dessus, heritee de la 1.21, ne vaut pas pour cet arbre.
("net.minecraft.util", "PacketByteBuf", """
public class PacketByteBuf {
    public PacketByteBuf(io.netty.buffer.ByteBuf wrapped) {}
    public PacketByteBuf writeByte(int v) { return this; }
    public PacketByteBuf writeLong(long v) { return this; }
    public byte readByte() { return 0; }
    public long readLong() { return 0L; }
    public int readableBytes() { return 0; }
    public java.util.UUID readUuid() { return null; }
    public PacketByteBuf writeString(String s) { return this; }
    public String readString(int max) { return ""; }
}"""),

# Netty, que le jeu embarque. Seules les deux formes employees ici.
("io.netty.buffer", "ByteBuf", "public class ByteBuf {}"),
("io.netty.buffer", "Unpooled", """
public class Unpooled {
    public static io.netty.buffer.ByteBuf buffer() { return null; }
}"""),

# La session du joueur. `getSessionId` est ce que le jeu ecrit dans son
# journal, et que JetonJournalMixin remplace.
("net.minecraft.client.util", "Session", """
public class Session {
    public String getSessionId() { return ""; }
    public String getUuid() { return ""; }
    public String getUsername() { return ""; }
    public String getAccessToken() { return ""; }
}"""),

("net.minecraft.network", "ClientConnection", """
public class ClientConnection {
    public java.net.SocketAddress getAddress() { return null; }
    public boolean isLocal() { return false; }
}"""),

("net.minecraft.client.util", "SkinTextures", """
public record SkinTextures(net.minecraft.util.Identifier texture,
                           String textureUrl,
                           net.minecraft.util.Identifier capeTexture,
                           net.minecraft.util.Identifier elytraTexture,
                           Model model,
                           boolean secure) {
    public enum Model { SLIM, WIDE }
}"""),

("net.minecraft.client.network", "AbstractClientPlayerEntity", """
public class AbstractClientPlayerEntity extends net.minecraft.entity.player.PlayerEntity {
    /* getSkinTextures()/SkinTextures : forme 1.21, laissee ici sans etre
       utilisee par aucun mod 1.8.9 — la 1.20-ish unification texture+cape+
       elytre en un seul objet est tres probablement posterieure a 1.8.9.
       getCapeTexture(), ci-dessous, est la meilleure hypothese pour cette
       version : la cape geree comme un simple Identifier separe, forme
       plus ancienne. Ni l'une ni l'autre n'est confirmee par un vrai build
       depuis cet environnement — voir PlayerCapeMixin. */
    public net.minecraft.client.util.SkinTextures getSkinTextures() { return null; }
    public net.minecraft.util.Identifier getCapeTexture() { return null; }
}"""),

# net.minecraft.entity.player, pas net.minecraft.client.network : confirme
# par le premier vrai build Gradle (ArmorStatusMod.java etait le seul
# fichier a nommer le type explicitement plutot que de chainer depuis
# client.player). AbstractClientPlayerEntity, elle, reste bien dans
# client.network.
("net.minecraft.entity.player", "ClientPlayerEntity", """
public class ClientPlayerEntity extends net.minecraft.client.network.AbstractClientPlayerEntity {
    public net.minecraft.client.network.ClientPlayNetworkHandler networkHandler;
    /* Seul chemin en 1.8.9, confirme par le premier vrai build Gradle :
       la chaine brute, barre oblique comprise — le serveur distingue
       lui-meme commande et message. sendChatCommand(), separe, n'arrive
       qu'avec les commandes signees, bien plus tard. Voir AutoTextMod. */
    public void sendChatMessage(String text) {}
    public float getHandSwingProgress(float partiel) { return 0f; }
}"""),

# --- Pile de transformation OpenGL ---
#
# Echelle rend les ecrans EverGreen a une echelle plus fine que celle du jeu :
# elle empile une matrice, applique un facteur, dessine, puis depile. En 1.8.9
# ces trois appels passent par GlStateManager, deja dans blaze3d a cette
# version — le paquet existe bien avant la refonte du rendu, il ne portait
# alors que la gestion d'etat.
("com.mojang.blaze3d.platform", "GlStateManager", """
public class GlStateManager {
    public static void pushMatrix() {}
    public static void popMatrix() {}
    public static void scale(float x, float y, float z) {}
    /* Releve sur le vrai jar mappe, comme le bloc de rendu d'entite plus
       haut : WingsRenderer s'en sert pour poser, tourner et fusionner les
       ailes. */
    public static void translate(float x, float y, float z) {}
    public static void rotate(float angle, float x, float y, float z) {}
    public static void color(float r, float g, float b, float a) {}
    public static void enableBlend() {}
    public static void disableBlend() {}
    public static void blendFunc(int src, int dst) {}
    public static void alphaFunc(int func, float ref) {}
    public static void enableAlphaTest() {}
    public static void disableAlphaTest() {}
    public static void enableCull() {}
    public static void disableCull() {}
    public static void enableLighting() {}
    public static void disableLighting() {}
    /* FondMenu, LogoMenu et Police : quads textures avec alpha separe. */
    public static void blendFuncSeparate(int srcRgb, int dstRgb, int srcA, int dstA) {}
    public static void enableTexture() {}
    /* Apercu 3D de la boutique. */
    public static void enableColorMaterial() {}
    public static void disableColorMaterial() {}
    public static void enableDepthTest() {}
    public static void disableDepthTest() {}
    public static void enableRescaleNormal() {}
    public static void disableRescaleNormal() {}
}"""),

("net.minecraft.client.gui.screen", "Screen", """
public class Screen {
    /* Ajoutes apres que le filet de secours a cesse de compiler le code
       reel : ces membres existent dans le vrai jar 1.8.9 (verifies au javap)
       mais manquaient ici. Tant que Gradle avait compile recemment, le
       controle sur stubs etait saute et personne ne le voyait ; sur une
       machine sans cache Loom — un clone neuf, la CI hors reseau — il
       echouait d entree. Un filet qui ne tient que lorsqu on n en a pas
       besoin ne sert a rien. */
    public void renderBackground() { }
    /* Ajoute le 03/10 : MenuPauseMixin ajoute son bouton a cette liste. */
    protected java.util.List<net.minecraft.client.gui.widget.ButtonWidget> buttons;
    protected void mouseDragged(int x, int y, int bouton, long depuis) { }
    protected void mouseReleased(int x, int y, int etat) { }

    /* Surface confirmee par le premier vrai build Gradle local (reseau +
       Loom disponibles, indisponibles dans le sandbox qui a ecrit la
       premiere version de ce fichier) : shouldPauseGame() et non
       shouldPause() ; pas de shouldCloseOnEsc() du tout, retire ;
       mouseClicked(int,int,int) renvoie void et est protected, pas
       boolean/public. DrawContext (1.20+), le titre Text au constructeur et
       les coordonnees de souris en double (refonte HiDPI, 1.13) restent
       absents, coherent avec le reste de cette surface. */
    public int width;
    public int height;
    protected net.minecraft.client.MinecraftClient client;
    protected net.minecraft.client.font.TextRenderer textRenderer;
    protected void init() {}
    public void render(int mouseX, int mouseY, float delta) {}
    protected void mouseClicked(int mouseX, int mouseY, int button) {}
    /* Les deux entrees de la 1.8.9, confirmees par le vrai build du 10/09 :
       handleMouse() est le point ou un ecran lit la molette (il n'y a pas de
       mouseScrolled avant la refonte plus tardive), et keyPressed recoit le
       CARACTERE puis le code de touche — l'ordre inverse de ce que suggere
       l'habitude, et sans valeur de retour. */
    public void handleMouse() {}
    public void handleKeyboard() {}
    protected void keyPressed(char caractere, int touche) {}
    public void close() {}
    public boolean shouldPauseGame() { return true; }
    public void tick() {}
}"""),

("net.minecraft.client.gui.screen", "TitleScreen", """
public class TitleScreen extends Screen {
}"""),

("net.minecraft.client.gui.screen.world", "SelectWorldScreen", """
public class SelectWorldScreen extends net.minecraft.client.gui.screen.Screen {
    public SelectWorldScreen(net.minecraft.client.gui.screen.Screen parent) {}
}"""),

("net.minecraft.client.gui.screen.multiplayer", "MultiplayerScreen", """
public class MultiplayerScreen extends net.minecraft.client.gui.screen.Screen {
    public MultiplayerScreen(net.minecraft.client.gui.screen.Screen parent) {}
}"""),

# ConnectScreen — LE point d'API le moins sur de tout le portage.
#
# C'est l'ecran d'attente pendant l'etablissement de la connexion. En 1.8.9
# vanilla il s'appelle GuiConnecting, avec deux constructeurs :
#   GuiConnecting(GuiScreen parent, Minecraft mc, String host, int port)
#   GuiConnecting(GuiScreen parent, Minecraft mc, ServerData server)
#
# Le nom Yarn retenu ici, ConnectScreen, suit la convention moderne — la
# meme que TitleScreen, MultiplayerScreen, SelectWorldScreen et
# SettingsScreen, qui sont TOUS confirmes justes par le desassemblage du
# jar reellement produit par Loom. La convention tient donc pour quatre
# ecrans sur quatre, ce qui rend celui-ci probable sans le rendre certain.
#
# Si le nom ou la signature differe, l'echec sera un refus de compilation
# au ./gradlew build — bruyant, immediat, et corrigeable en une ligne. Ce
# n'est pas un risque de panne silencieuse en jeu, et c'est pour cela qu'on
# se permet de le prendre plutot que de renoncer a la connexion directe.
#
# La forme (Screen, MinecraftClient, String, int) est preferee a celle qui
# prend un ServerInfo : elle demande une classe de moins, donc une
# hypothese de moins.
("net.minecraft.client.gui.screen", "ConnectScreen", """
public class ConnectScreen extends Screen {
    public ConnectScreen(net.minecraft.client.gui.screen.Screen parent,
                         net.minecraft.client.MinecraftClient client,
                         String host, int port) {}
}"""),

# SettingsScreen, pas OptionsScreen sous un sous-paquet .option inexistant
# — confirme par le meme build reel. Directement sous
# net.minecraft.client.gui.screen.
("net.minecraft.client.gui.screen", "SettingsScreen", """
public class SettingsScreen extends Screen {
    public SettingsScreen(net.minecraft.client.gui.screen.Screen parent,
                          net.minecraft.client.option.GameOptions options) {}
}"""),

# SurvivalInventoryScreen — le seul endroit d'ou l'on sait dessiner un
# joueur dans une interface, en 1.8.9.
#
# En vanilla c'est GuiInventory.drawEntityOnScreen(int x, int y, int scale,
# float mouseDeltaX, float mouseDeltaY, EntityLivingBase) : une methode
# STATIQUE, publique, qui prend le point des PIEDS et deux ecarts de souris
# dont elle deduit l'orientation de la tete et du corps.
#
# Le nom Yarn retenu suit la convention deja confirmee pour les cinq autres
# ecrans (TitleScreen, MultiplayerScreen, SelectWorldScreen, SettingsScreen,
# ConnectScreen) : SurvivalInventoryScreen sous .screen.ingame, renderEntity
# pour drawEntityOnScreen.
#
# Ce stub manquait, et son absence faisait echouer `npm test` a la
# compilation sur stubs — sans rapport avec le code ecrit ce jour-la, ce qui
# rendait l'echec d'autant plus deroutant. L'appel lui-meme est deja
# enveloppe d'un catch(Throwable) cote ecran : si le nom reel differait, le
# cadre resterait vide au lieu de faire tomber la boutique.
("net.minecraft.client.gui.screen.ingame", "SurvivalInventoryScreen", """
public class SurvivalInventoryScreen extends net.minecraft.client.gui.screen.Screen {
    public static void renderEntity(int x, int y, int scale,
                                    float mouseDeltaX, float mouseDeltaY,
                                    net.minecraft.entity.LivingEntity entity) {}
}"""),

("net.minecraft.client.gui.widget", "ClickableWidget", """
public abstract class ClickableWidget {
    public int getX() { return 0; }
    public int getY() { return 0; }
    public int getWidth() { return 0; }
    public int getHeight() { return 0; }
    public void setX(int x) {}
    public void setY(int y) {}
    public void setWidth(int w) {}
    public net.minecraft.text.Text getMessage() { return null; }
    public void setMessage(net.minecraft.text.Text t) {}
    public boolean visible;
}"""),

("net.minecraft.client.gui.widget", "ButtonWidget", """
public class ButtonWidget extends ClickableWidget {
    /* Ajoutes le 03/10 : MenuPauseMixin pose un bouton dans le menu Echap et
       reconnait le sien par son identifiant. */
    public int id;
    public ButtonWidget(int id, int x, int y, String libelle) { }
    public ButtonWidget(int id, int x, int y, int largeur, int hauteur, String libelle) { }
}"""),

("net.fabricmc.fabric.api.client.screen.v1", "Screens", """
public class Screens {
    public static java.util.List<net.minecraft.client.gui.widget.ClickableWidget> getButtons(
        net.minecraft.client.gui.screen.Screen screen) { return null; }
}"""),

("net.fabricmc.fabric.api.client.screen.v1", "ScreenEvents", """
public class ScreenEvents {
    public interface AfterInit {
        void afterInit(net.minecraft.client.MinecraftClient client,
                       net.minecraft.client.gui.screen.Screen screen,
                       int scaledWidth, int scaledHeight);
    }
    public interface BeforeRender {
        void beforeRender(net.minecraft.client.gui.screen.Screen screen,
                          net.minecraft.client.gui.DrawContext context,
                          int mouseX, int mouseY, float tickDelta);
    }
    public static final Event<AfterInit> AFTER_INIT = null;
    public static Event<BeforeRender> beforeRender(
        net.minecraft.client.gui.screen.Screen screen) { return null; }
    public static class Event<T> { public void register(T listener) {} }
}"""),

("net.minecraft.client", "Mouse", "public class Mouse {}"),

("net.minecraft.client.gui.hud", "PlayerListHud", """
public class PlayerListHud {
    /* 1.8.9 : une String (releve sur le jar mappe). */
    public String getPlayerName(
        net.minecraft.client.network.PlayerListEntry entry) { return null; }
}"""),

# --- Textures et particules, pour le rendu des cosmetiques ---
("net.minecraft.client.texture", "NativeImage", """
public class NativeImage {
    public static NativeImage read(java.io.InputStream in) throws java.io.IOException { return null; }
}"""),

# Confirme par le premier vrai build Gradle contre le jar mappe : en
# 1.8.9, NativeImageBackedTexture se construit directement depuis un
# BufferedImage AWT — le nom moderne (NativeImage/NativeImageBackedTexture)
# recouvre ici une implementation plus ancienne, sans le detour par
# NativeImage que son nom suggere. C'est cette classe que CapeTexture
# utilise, via javax.imageio pour la lecture disque.
# --- Rendu d'entite -------------------------------------------------------
#
# RELEVE SUR LE VRAI JAR MAPPE, pas reconstitue : une etape temporaire de la
# CI a lance `javap` sur le jar que Loom resout (LegacyFabric Yarn 1.8.9
# build 604) et les signatures ci-dessous en sont la transcription. C'est la
# difference entre ces classes et le reste du fichier — ailleurs on ecrit de
# memoire, ici on recopie.
#
# ModelPart vit dans net.minecraft.client.render.model, PAS dans
# net.minecraft.client.model : une premiere recherche l'y cherchait et
# revenait « class not found ».
("net.minecraft.client.render.entity.model", "EntityModel", """
/* ABSTRAITE dans le vrai jeu. Le stub l'avait omis, et ce seul mot manquant
   a laisse passer un `new EntityModel()` que javac a refuse contre le vrai
   Minecraft : le stub etait plus permissif que la realite, exactement le
   risque que ce fichier documente en tete. */
public abstract class EntityModel {
    public float handSwingProgress;
    public boolean riding;
    public boolean child;
    public java.util.List<net.minecraft.client.render.model.ModelPart> parts;
    public int textureWidth;
    public int textureHeight;
}"""),

("net.minecraft.client.render.model", "ModelPart", """
public class ModelPart {
    public float textureWidth, textureHeight;
    public float pivotX, pivotY, pivotZ;
    public float posX, posY, posZ;
    public boolean mirror, visible, hide;
    public final String name = null;
    public float offsetX, offsetY, offsetZ;
    public ModelPart(net.minecraft.client.render.entity.model.EntityModel m) {}
    public ModelPart(net.minecraft.client.render.entity.model.EntityModel m, String n) {}
    public ModelPart(net.minecraft.client.render.entity.model.EntityModel m, int u, int v) {}
    public void add(ModelPart p) {}
    public ModelPart setTextureOffset(int u, int v) { return null; }
    public ModelPart addCuboid(float x, float y, float z, int w, int h, int d) { return null; }
    public ModelPart addCuboid(float x, float y, float z, int w, int h, int d, boolean b) { return null; }
    public void addCuboid(float x, float y, float z, int w, int h, int d, float f) {}
    public void setPivot(float x, float y, float z) {}
    public void render(float scale) {}
    public void rotateAndRender(float scale) {}
    public void preRender(float scale) {}
    public ModelPart setTextureSize(int w, int h) { return null; }
}"""),

# La classe mere de tous les rendus d'entite. EtiquetteMixin la vise pour
# intercepter renderLabelIfPresent, qui dessine le nom flottant au-dessus d'un
# joueur : c'est le seul endroit ou ce texte passe, quel que soit le type
# d'entite. Elle manquait au generateur, donc le mixin ne compilait pas.
("net.minecraft.client.render.entity", "EntityRenderer", """
public abstract class EntityRenderer<T extends net.minecraft.entity.Entity> {
    protected void renderLabelIfPresent(T e, String texte, double x, double y, double z, int i) {}
}"""),

("net.minecraft.client.render.entity", "LivingEntityRenderer", """
public abstract class LivingEntityRenderer<T extends net.minecraft.entity.LivingEntity> {
    protected void renderFeatures(T e, float a, float b, float c, float d, float f, float g, float h) {}
}"""),

# setFilter(flou, mipmap) est sur AbstractTexture, dont herite la texture
# dynamique ; FondMenu la cree vide a la taille de la video et ecrit
# directement dans getPixels() avant upload().
("net.minecraft.client.texture", "AbstractTexture", """
public abstract class AbstractTexture {
    public void setFilter(boolean flou, boolean mipmap) {}
}"""),

("net.minecraft.client.texture", "NativeImageBackedTexture", """
public class NativeImageBackedTexture extends AbstractTexture {
    public NativeImageBackedTexture(java.awt.image.BufferedImage image) {}
    public NativeImageBackedTexture(int largeur, int hauteur) {}
    public int[] getPixels() { return null; }
    public void upload() {}
    public void clearGlId() {}
}"""),

# loadTexture()/close(), pas registerTexture()/destroyTexture() : ces
# derniers sont les noms 1.21. CapeTexture appelle loadTexture() pour
# poser la cape et close() pour l'oublier au changement de fichier.
("net.minecraft.client.texture", "TextureManager", """
public class TextureManager {
    public void loadTexture(net.minecraft.util.Identifier id, Object texture) {}
    public void bindTexture(net.minecraft.util.Identifier id) {}
    public Object getTexture(net.minecraft.util.Identifier id) { return null; }
    public void close(net.minecraft.util.Identifier id) {}
}"""),

# ParticleType, pas ParticleEffect/ParticleTypes : ces deux derniers sont
# les noms 1.21 (registre extensible, effet = instance). La 1.8.9 vise un
# ENUM ferme sur net.minecraft.client.particle — pas de registre, pas
# d'instance a construire. CosmeticKillEffectMod et CosmeticParticlesMod
# choisissent, pour chaque style de boutique, le membre le plus proche
# parmi les quarante-deux que possede cette version ; les constantes
# ci-dessous sont exactement celles que ces deux mods referencent.
("net.minecraft.client.particle", "ParticleType", """
public enum ParticleType {
    CRIT, CRIT_MAGIC, FIRE, SMOKE_LARGE, SNOW_SHOVEL, SPELL,
    ENCHANTMENT_TABLE, NETHER_PORTAL, BUBBLE, HAPPY_VILLAGER,
    FIREWORK_SPARK, TOWN_AURA, LAVA_DRIP, WATER;
}"""),

# --- Reseau : reception des messages de plugin ---
("net.minecraft.network", "PacketByteBuf", """
public class PacketByteBuf {
    public byte[] readByteArray() { return new byte[0]; }
    public void writeByteArray(byte[] b) {}
    public int readableBytes() { return 0; }
}"""),

("net.minecraft.network", "RegistryByteBuf", "public class RegistryByteBuf extends PacketByteBuf {}"),

("net.minecraft.network.codec", "PacketCodec", """
public interface PacketCodec<B, V> {
    static <B, V> PacketCodec<B, V> of(
        java.util.function.BiConsumer<V, B> encoder,
        java.util.function.Function<B, V> decoder) { return null; }
}"""),

("net.minecraft.network.packet", "CustomPayload", """
public interface CustomPayload {
    Id<? extends CustomPayload> getId();
    class Id<T extends CustomPayload> {
        public Id(net.minecraft.util.Identifier id) {}
    }
}"""),

("net.fabricmc.fabric.api.networking.v1", "PayloadTypeRegistry", """
public class PayloadTypeRegistry<B> {
    public static PayloadTypeRegistry<net.minecraft.network.RegistryByteBuf> playS2C() { return null; }
    public <T extends net.minecraft.network.packet.CustomPayload> void register(
        net.minecraft.network.packet.CustomPayload.Id<T> id,
        net.minecraft.network.codec.PacketCodec<B, T> codec) {}
}"""),

("net.fabricmc.fabric.api.client.networking.v1", "ClientPlayNetworking", """
public class ClientPlayNetworking {
    public interface PlayPayloadHandler<T extends net.minecraft.network.packet.CustomPayload> {
        void receive(T payload, Context context);
    }
    public interface Context {
        net.minecraft.client.MinecraftClient client();
    }
    public static <T extends net.minecraft.network.packet.CustomPayload> void registerGlobalReceiver(
        net.minecraft.network.packet.CustomPayload.Id<T> id, PlayPayloadHandler<T> handler) {}
}"""),

("net.minecraft.client.render.entity.feature", "CapeFeatureRenderer", """
public class CapeFeatureRenderer {}"""),

("net.minecraft.client.option", "ServerList", """
public class ServerList {}"""),

("net.minecraft.client.network", "ServerInfo", """
public class ServerInfo {
    public String address;
    public String name;
}"""),

("net.minecraft.client", "MinecraftClient", """
public class MinecraftClient {
    public boolean isIntegratedServerRunning() { return false; }
    public net.minecraft.entity.Entity getCameraEntity() { return null; }
    /* Ajoutes apres que le filet de secours a cesse de compiler le code
       reel : ces membres existent dans le vrai jar 1.8.9 mais manquaient
       ici. Tant que Gradle avait compile recemment, le controle sur stubs
       etait saute et personne ne le voyait ; sur une machine sans cache
       Loom — un clone neuf, la CI hors reseau — il echouait d entree. Un
       filet qui ne tient que lorsqu on n en a pas besoin ne sert a rien. */
    public static boolean isHudEnabled() { return true; }
    public int width, height;
    public net.minecraft.client.render.entity.EntityRenderDispatcher getEntityRenderManager() { return null; }

    public net.minecraft.entity.player.ClientPlayerEntity player;
    public net.minecraft.client.world.ClientWorld world;
    public net.minecraft.client.option.GameOptions options;
    public net.minecraft.client.font.TextRenderer textRenderer;
    public net.minecraft.client.gui.hud.InGameHud inGameHud;
    public net.minecraft.client.gui.screen.Screen currentScreen;
    public net.minecraft.entity.Entity targetedEntity;
    /* Ajoutes le 07/12/2026 : membres reels du jar 1.8.9 employes par les
       corrections de la revue (bascules, combo, portee, particules). */
    public net.minecraft.util.hit.BlockHitResult result;
    public <V> java.util.concurrent.Future<V> execute(java.util.concurrent.Callable<V> c) { return null; }
    public static MinecraftClient getInstance() { return null; }
    public int getCurrentFps() { return 0; }
    public boolean isInSingleplayer() { return false; }
    public net.minecraft.client.network.ClientPlayNetworkHandler getNetworkHandler() { return null; }
    public net.minecraft.client.network.ServerInfo getCurrentServerEntry() { return null; }
    public net.minecraft.client.texture.TextureManager getTextureManager() { return null; }
    public net.minecraft.client.render.item.ItemRenderer getItemRenderer() { return null; }
    public void setScreen(net.minecraft.client.gui.screen.Screen screen) {}
    public void scheduleStop() {}
    public String getGameVersion() { return ""; }
    public java.io.File runDirectory;
    /* Mini Map (1.27) : le nom du monde solo, pour ranger sa memoire. */
    public net.minecraft.server.integrated.IntegratedServer getServer() { return null; }
}"""),

# --- Rendu immediat 1.8.9 : FondMenu, LogoMenu et Police dessinent leurs
# quads textures a la main (begin / vertex.texture.next / draw). ---
("net.minecraft.client.render", "VertexFormat", """
public class VertexFormat {}"""),

("net.minecraft.client.render", "VertexFormats", """
public class VertexFormats {
    public static final VertexFormat POSITION_TEXTURE = null;
    public static final VertexFormat POSITION_COLOR = null;
}"""),

("net.minecraft.client.render", "BufferBuilder", """
public class BufferBuilder {
    public void begin(int mode, VertexFormat format) {}
    public BufferBuilder vertex(double x, double y, double z) { return this; }
    public BufferBuilder texture(double u, double v) { return this; }
    public BufferBuilder color(int r, int g, int b, int a) { return this; }
    public void next() {}
}"""),

("net.minecraft.client.render", "Tessellator", """
public class Tessellator {
    public static Tessellator getInstance() { return null; }
    public BufferBuilder getBuffer() { return null; }
    public void draw() {}
}"""),

# --- Apercu 3D de la boutique : le modele du joueur, piece par piece. ---
("net.minecraft.client.render.entity.model", "PlayerEntityModel", """
public class PlayerEntityModel extends EntityModel {
    private net.minecraft.client.render.model.ModelPart cloak;
    public net.minecraft.client.render.model.ModelPart head, hat, body, rightArm, leftArm, rightLeg, leftLeg;
    public net.minecraft.client.render.model.ModelPart jacket, rightSleeve, leftSleeve, rightPants, leftPants;
    public PlayerEntityModel(float dilatation, boolean mince) {}
}"""),

]


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)

    for pkg, name, body in STUBS:
        d = os.path.join(OUT, *pkg.split("."))
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, name + ".java"), "w", encoding="utf-8") as f:
            f.write(HEADER + "package " + pkg + ";\n" + body.strip() + "\n")

    print(f"{len(STUBS)} declarations ecrites dans {OUT}")


if __name__ == "__main__":
    main()
