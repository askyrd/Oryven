"use strict";
/*
 * Log4Shell (CVE-2021-44228) sur les anciennes versions de Minecraft.
 *
 * `-Dlog4j2.formatMsgNoLookups=true` n'existe que depuis log4j 2.10. Or la
 * 1.7 a la 1.11 embarquent 2.0-beta9, et la 1.12 a la 1.16 embarquent 2.8.1 :
 * l'option y est ignoree sans un mot, et un simple message de chat contenant
 * une recherche JNDI faisait contacter au jeu l'adresse choisie par son
 * auteur (mesure le 22/12/2026 avec le Java 8u51 du launcher).
 *
 * Fabric porte son propre correctif, mais une version jouee SANS chargeur
 * n'avait rien. On pose donc une configuration log4j qui jette toute ligne
 * contenant « ${ » avant qu'elle soit mise en forme : c'est la parade que
 * Mojang livre pour la 1.7, etendue aux recherches imbriquees. Le format des
 * lignes reste celui du jeu, que le launcher sait lire.
 */
const fs = require("fs");
const path = require("path");

/* Relatif au dossier du jeu, qui est aussi son dossier courant : un nom de
   session accentue ou avec une espace ne peut pas faire echouer la lecture. */
const CHEMIN_RELATIF = "evergreen/log4j-sur.xml";

const CONFIGURATION = `<?xml version="1.0" encoding="UTF-8"?>
<Configuration status="WARN">
    <Appenders>
        <Console name="SysOut" target="SYSTEM_OUT">
            <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: %msg%n" />
        </Console>
        <RollingRandomAccessFile name="File" fileName="logs/latest.log" filePattern="logs/%d{yyyy-MM-dd}-%i.log.gz">
            <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: %msg%n" />
            <Policies>
                <TimeBasedTriggeringPolicy />
                <OnStartupTriggeringPolicy />
            </Policies>
        </RollingRandomAccessFile>
    </Appenders>
    <Loggers>
        <Root level="info">
            <filters>
                <MarkerFilter marker="NETWORK_PACKETS" onMatch="DENY" onMismatch="NEUTRAL" />
                <RegexFilter regex="(?s).*\\$\\{.*" onMatch="DENY" onMismatch="NEUTRAL" />
            </filters>
            <AppenderRef ref="SysOut" />
            <AppenderRef ref="File" />
        </Root>
    </Loggers>
</Configuration>
`;

/**
 * Vrai si l'une des bibliotheques est un log4j-core anterieur a 2.10, donc
 * sourd a formatMsgNoLookups. Une version illisible compte comme ancienne :
 * dans le doute, on protege.
 */
function necessaire(bibliotheques) {
  return (Array.isArray(bibliotheques) ? bibliotheques : []).some((b) => {
    const m = /^org\.apache\.logging\.log4j:log4j-core:([^:@]+)/.exec(String((b && b.name) || ""));
    if (!m) return false;
    const v = /^(\d+)\.(\d+)/.exec(m[1]);
    if (!v) return true;
    return Number(v[1]) < 2 || (Number(v[1]) === 2 && Number(v[2]) < 10);
  });
}

/**
 * Pose le fichier et rend les arguments JVM a ajouter (vide si inutile).
 * Une ecriture impossible leve : mieux vaut un refus clair qu'une partie
 * lancee sans protection.
 */
function arguments_(gameDir, bibliotheques) {
  if (!necessaire(bibliotheques)) return [];
  const cible = path.join(gameDir, CHEMIN_RELATIF);
  fs.mkdirSync(path.dirname(cible), { recursive: true });
  fs.writeFileSync(cible, CONFIGURATION);
  return ["-Dlog4j.configurationFile=" + CHEMIN_RELATIF];
}

module.exports = { necessaire, arguments: arguments_, CONFIGURATION, CHEMIN_RELATIF };
