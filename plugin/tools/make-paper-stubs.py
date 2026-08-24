#!/usr/bin/env python3
"""
Declarations minimales de l'API Paper/Bukkit.

Meme demarche que pour les mods : les depots Maven sont inaccessibles, donc
la surface d'API est reconstituee a partir de la documentation, sans corps de
methode. Compiler contre ces declarations verifie la syntaxe, les types et la
coherence interne du plugin.

La surface de Bukkit utilisee ici est petite et tres stable — JavaPlugin,
Player, Server, les evenements de connexion — ce qui rend l'exercice
nettement plus sur que pour l'API Minecraft interne.
"""
import os, shutil

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "build", "apistubs")
HEADER = ("// Declaration generee — surface d'API seulement.\n"
          "// Voir tools/make-paper-stubs.py. NE PAS empaqueter.\n\n")

STUBS = [
("org.bukkit", "Bukkit", """
public class Bukkit {
    public static Server getServer() { return null; }
    public static java.util.Collection<? extends org.bukkit.entity.Player> getOnlinePlayers() { return null; }
}"""),

("org.bukkit", "Server", """
public class Server {
    public java.util.Collection<? extends org.bukkit.entity.Player> getOnlinePlayers() { return null; }
    public int getMaxPlayers() { return 0; }
    public String getName() { return ""; }
    public org.bukkit.scheduler.BukkitScheduler getScheduler() { return null; }
    public org.bukkit.plugin.messaging.Messenger getMessenger() { return null; }
}"""),

("org.bukkit.entity", "Player", """
public interface Player {
    String getName();
    java.util.UUID getUniqueId();
    void sendPluginMessage(org.bukkit.plugin.Plugin source, String channel, byte[] message);
    boolean isOnline();
}"""),

("org.bukkit.plugin", "Plugin", """
public interface Plugin {
    java.util.logging.Logger getLogger();
    org.bukkit.configuration.file.FileConfiguration getConfig();
    void saveDefaultConfig();
}"""),

("org.bukkit.plugin.java", "JavaPlugin", """
public abstract class JavaPlugin implements org.bukkit.plugin.Plugin {
    public void onEnable() {}
    public void onDisable() {}
    public java.util.logging.Logger getLogger() { return null; }
    public org.bukkit.configuration.file.FileConfiguration getConfig() { return null; }
    public void saveDefaultConfig() {}
    public org.bukkit.Server getServer() { return null; }
}"""),

("org.bukkit.plugin.messaging", "Messenger", """
public interface Messenger {
    void registerOutgoingPluginChannel(org.bukkit.plugin.Plugin p, String channel);
    void unregisterOutgoingPluginChannel(org.bukkit.plugin.Plugin p);
}"""),

("org.bukkit.configuration.file", "FileConfiguration", """
public class FileConfiguration {
    public String getString(String path, String def) { return def; }
    public int getInt(String path, int def) { return def; }
    public boolean getBoolean(String path, boolean def) { return def; }
}"""),

("org.bukkit.scheduler", "BukkitScheduler", """
public interface BukkitScheduler {
    BukkitTask runTaskTimerAsynchronously(org.bukkit.plugin.Plugin p, Runnable r, long delay, long period);
    void cancelTasks(org.bukkit.plugin.Plugin p);
}"""),

("org.bukkit.scheduler", "BukkitTask", """
public interface BukkitTask { void cancel(); int getTaskId(); }"""),

("org.bukkit.event", "Event", "public abstract class Event {}"),
("org.bukkit.event", "Listener", "public interface Listener {}"),

("org.bukkit.event", "EventHandler", """
@java.lang.annotation.Retention(java.lang.annotation.RetentionPolicy.RUNTIME)
@java.lang.annotation.Target(java.lang.annotation.ElementType.METHOD)
public @interface EventHandler {}"""),

("org.bukkit.event.player", "PlayerEvent", """
public abstract class PlayerEvent extends org.bukkit.event.Event {
    public org.bukkit.entity.Player getPlayer() { return null; }
}"""),

("org.bukkit.event.player", "PlayerJoinEvent", "public class PlayerJoinEvent extends PlayerEvent {}"),
("org.bukkit.event.player", "PlayerQuitEvent", "public class PlayerQuitEvent extends PlayerEvent {}"),

("org.bukkit.plugin", "PluginManager", """
public interface PluginManager {
    void registerEvents(org.bukkit.event.Listener l, org.bukkit.plugin.Plugin p);
}"""),
]

def main():
    shutil.rmtree(OUT, ignore_errors=True)
    for pkg, name, body in STUBS:
        d = os.path.join(OUT, *pkg.split("."))
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, name + ".java"), "w", encoding="utf-8").write(
            HEADER + "package " + pkg + ";\n" + body.strip() + "\n")
    print(f"{len(STUBS)} declarations Paper ecrites")

if __name__ == "__main__":
    main()
