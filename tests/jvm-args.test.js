const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* Filtrage des arguments JVM.

   L'utilisateur peut ajouter des arguments Java dans les options. Certains
   permettent de charger du code arbitraire dans le processus Minecraft, ce
   qui contourne toute autre protection du launcher. Ce test verifie les deux
   sens : que les arguments dangereux sont bloques, et que les arguments
   legitimes ne le sont pas — un filtre trop large empeche de regler la
   memoire ou le ramasse-miettes, ce qui pousse a le desactiver. */

const { screenJvmArgs } = require(ROOT + "/launcher.js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Arguments qui chargent du code arbitraire ===");
{
  const vectors = {
    "-javaagent:/tmp/evil.jar": "agent Java au demarrage",
    "-agentlib:jdwp=transport=dt_socket,server=y": "debogueur distant",
    "-agentpath:/tmp/evil.so": "agent natif",
    "-Xrunjdwp:transport=dt_socket": "ancienne forme d'agent",
    "-Xbootclasspath/a:/tmp/evil": "ajout au classpath d'amorcage",

    /* Ceux-ci passaient avant correction. --patch-module remplace des
       classes du JDK lui-meme : interdire -javaagent ne sert a rien si l'on
       peut reecrire java.base. */
    "--patch-module=java.base=/tmp/evil": "remplacement de classes du JDK",
    "--add-opens=java.base/java.lang=ALL-UNNAMED": "ouverture des modules internes",
    "--add-exports=java.base/jdk.internal.misc=ALL-UNNAMED": "export force",
    "--upgrade-module-path=/tmp/evil": "remplacement de modules",
    "-XX:SharedArchiveFile=/tmp/evil.jsa": "archive de classes prechargees",

    "-XX:+UnlockDiagnosticVMOptions": "options de diagnostic",
    "-XX:+UnlockExperimentalVMOptions": "options experimentales",
    "-Djava.security.manager=allow": "gestionnaire de securite",
    "-Djdk.attach.allowAttachSelf=true": "auto-attachement",
    "-XX:FlightRecorderOptions=stackdepth=2048": "enregistreur de vol",
    "-cp": "redefinition du classpath",
    "--class-path=/tmp/evil": "redefinition du classpath, forme longue",
  };

  const all = Object.keys(vectors);
  const r = screenJvmArgs(all);

  for (const [arg, why] of Object.entries(vectors)) {
    ok(r.rejected.includes(arg), `bloque (${why}) : ${arg.slice(0, 44)}`);
  }
  ok(r.kept.length === 0, "aucun argument dangereux conserve");
}

console.log("\n=== Arguments legitimes : ne doivent PAS etre bloques ===");
{
  /* Un filtre trop large est un probleme reel : il empeche de regler la
     memoire ou le ramasse-miettes, et pousse l'utilisateur a chercher un
     moyen de le contourner. */
  const legit = [
    "-Xmx4G", "-Xms2G", "-Xmn512M",
    "-XX:+UseG1GC", "-XX:+UseZGC", "-XX:MaxGCPauseMillis=50",
    "-XX:G1NewSizePercent=20", "-XX:+ParallelRefProcEnabled",
    "-Dfile.encoding=UTF-8",
    "-Dlog4j2.formatMsgNoLookups=true",   // protection Log4Shell
    "-Djava.net.preferIPv4Stack=true",
    "-Dfml.ignoreInvalidMinecraftCertificates=true",
  ];

  const r = screenJvmArgs(legit);
  for (const a of legit) {
    ok(r.kept.includes(a), "conserve : " + a);
  }
  ok(r.rejected.length === 0,
     "aucun argument legitime rejete" +
     (r.rejected.length ? " — " + r.rejected.join(", ") : ""));
}

console.log("\n=== Entrees degenerees ===");
{
  const r = screenJvmArgs([]);
  ok(r.kept.length === 0 && r.rejected.length === 0, "liste vide");

  // La casse ne doit pas permettre de contourner le filtre.
  const casse = screenJvmArgs(["-JavaAgent:/tmp/e.jar", "--PATCH-MODULE=java.base=/tmp"]);
  ok(casse.rejected.length === 2, "insensible a la casse : " + casse.rejected.length + "/2");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
