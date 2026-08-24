package fr.evergreen.mods.compat;

/**
 * Remplace org.slf4j.Logger, absent du classpath en 1.8.9.
 *
 * La 1.21 s'appuyait sur SLF4J, fourni par le loader Fabric moderne pour ses
 * propres besoins. LegacyFabric ne l'embarque pas pour cette version : le
 * declarer en dependance explicite ajouterait un jar entier pour trois
 * methodes. Console standard suffit — c'est deja ce que Minecraft lui-meme
 * emploie pour son propre journal en 1.8.9.
 */
public final class Log {

    private final String name;

    private Log(String name) {
        this.name = name;
    }

    public static Log getLogger(String name) {
        return new Log(name);
    }

    public void info(String msg) {
        System.out.println("[" + name + "/INFO] " + msg);
    }

    public void warn(String msg) {
        System.out.println("[" + name + "/WARN] " + msg);
    }

    public void error(String msg) {
        System.err.println("[" + name + "/ERROR] " + msg);
    }

    public void error(String msg, Throwable t) {
        System.err.println("[" + name + "/ERROR] " + msg);
        if (t != null) t.printStackTrace();
    }
}
