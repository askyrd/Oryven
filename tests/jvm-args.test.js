const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* Filtrage des arguments JVM.

   L'utilisateur peut ajouter des arguments Java dans les options. Certains
   permettent de charger du code arbitraire dans le processus Minecraft, ce
   qui contourne toute autre protection du launcher. Ce test verifie les deux
   sens : que les arguments dangereux sont bloques, et que les arguments
   legitimes ne le sont pas — un filtre trop large empeche de regler la
   memoire ou le ramasse-miettes, ce qui pousse a le desactiver. */

const { screenJvmArgs, screenProfileJvmArgs } = require(ROOT + "/launcher.js");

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

console.log("\n=== Filtrage du profil de version (screenProfileJvmArgs) ===");
{
  /* screenJvmArgs() ne protegeait que les options de l'UTILISATEUR
     (extraJvm). Le profil de version — lu localement, sans verification
     d'empreinte des qu'il existe deja sur le disque — n'etait filtre par
     rien du tout : un profil pose a la main pouvait glisser -javaagent, ou
     dupliquer -cp avec une valeur differente pour charger d'autres classes
     avant celles de Minecraft. screenProfileJvmArgs() couvre ce chemin,
     avec une regle plus fine que screenJvmArgs : un profil legitime
     (Mojang/Fabric) contient toujours exactement une paire -cp/${valeur},
     que screenJvmArgs rejetterait a tort. */

  const CP = "/verifie/par/le/launcher/classpath.jar";

  {
    const r = screenProfileJvmArgs(
      ["-Djava.library.path=/natives", "-cp", CP], CP);
    ok(r.rejected.length === 0, "le -cp legitime du profil n'est pas bloque");
    ok(r.kept.join(" ") === "-Djava.library.path=/natives -cp " + CP,
       "conserve dans l'ordre : " + r.kept.join(" "));
  }

  {
    // Le cas dangereux precis : un second -cp, avec une AUTRE valeur, place
    // APRES le legitime — c'est lui qui gagnerait sur la ligne de commande
    // (java retient la derniere occurrence d'un flag repete).
    const r = screenProfileJvmArgs(["-cp", CP, "-cp", "/tmp/evil.jar"], CP);
    ok(r.kept.join(" ") === "-cp " + CP, "seul le vrai classpath est conserve : " + r.kept.join(" "));
    ok(r.rejected.includes("-cp /tmp/evil.jar"), "le doublon est rejete, avec sa valeur");
  }

  {
    // Meme chose, mais le faux -cp est place AVANT le vrai. Une regle qui se
    // contenterait de « garder la premiere occurrence » garderait ici la
    // MAUVAISE — c'est la valeur qui doit decider, jamais la position.
    const r = screenProfileJvmArgs(["-cp", "/tmp/evil.jar", "-cp", CP], CP);
    ok(r.kept.join(" ") === "-cp " + CP,
       "le vrai classpath gagne meme place en second : " + r.kept.join(" "));
    ok(r.rejected.includes("-cp /tmp/evil.jar"), "le faux, place en premier, est bien rejete");
  }

  {
    const r = screenProfileJvmArgs(["--class-path=/tmp/evil.jar"], CP);
    ok(r.rejected.includes("--class-path=/tmp/evil.jar"),
       "forme longue accolee toujours rejetee, meme absente de vecteurs connus");
  }

  {
    // Les memes vecteurs d'injection de code que pour extraJvm doivent
    // rester bloques quand ils viennent du profil.
    const r = screenProfileJvmArgs(
      ["-cp", CP, "-javaagent:/tmp/evil.jar", "--add-opens"], CP);
    ok(r.kept.join(" ") === "-cp " + CP, "seul le classpath legitime survit : " + r.kept.join(" "));
    ok(r.rejected.includes("-javaagent:/tmp/evil.jar"), "javaagent du profil bloque");
    ok(r.rejected.includes("--add-opens"), "add-opens du profil bloque");
  }

  {
    // Les reglages memoire/GC restent traites normalement quand ils
    // viennent du profil (rare en pratique, mais rien ne doit les bloquer).
    const r = screenProfileJvmArgs(["-cp", CP, "-XX:+UseG1GC"], CP);
    ok(r.kept.includes("-XX:+UseG1GC"), "argument benin du profil conserve");
  }

  {
    // -cp en toute fin de tableau, sans valeur : ne doit pas planter en
    // lisant au-dela du tableau.
    const r = screenProfileJvmArgs(["-Xms1G", "-cp"], CP);
    ok(r.kept.join(" ") === "-Xms1G", "survit a un -cp sans valeur : " + r.kept.join(" "));
    ok(r.rejected.includes("-cp"), "signale comme rejete : " + r.rejected.join(" "));
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
