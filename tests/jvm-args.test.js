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
  const NAT = "/verifie/par/le/launcher/natives";

  {
    const r = screenProfileJvmArgs(
      ["-Djava.library.path=" + NAT, "-cp", CP], CP, NAT);
    ok(r.rejected.length === 0, "le -cp legitime du profil n'est pas bloque");
    ok(r.kept.join(" ") === "-Djava.library.path=" + NAT + " -cp " + CP,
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

console.log("\n=== Les trois contournements qui annulaient toute la liste ===");
{
  /* Ceux-ci ne sont pas deduits de la documentation : ils ont ete
     REPRODUITS contre un vrai JDK 21, avec un agent Java qui imprime une
     ligne au demarrage. Les trois l'ont fait imprimer alors qu'aucun motif
     interdit n'apparaissait dans les arguments.

     Le detail qui les rend interessants : la liste ci-dessus cherche des
     NOMS d'options. Ces trois-la n'en portent aucun — ils font venir les
     options d'ailleurs (un fichier), ou changent le classpath par un
     detour (une propriete systeme). Un filtre par motif ne peut les
     attraper que si quelqu'un a pense a les chercher. */
  const contournements = {
    "@/tmp/args.txt":
      "fichier d'arguments : la JVM le remplace par son contenu, "
      + "donc par -javaagent sans qu'aucun motif ne le voie",
    "@relatif.txt":
      "meme chose en chemin relatif",
    "-XX:VMOptionsFile=/tmp/vmopts.txt":
      "meme mecanisme, autre orthographe",
    "-Djava.class.path=/tmp/evil.jar":
      "remplace le -cp du launcher : mesure faite, la classe principale "
      + "legitime devient introuvable",
    "-Dsun.boot.class.path=/tmp/evil.jar":
      "forme historique du meme detour",
    "-Djava.library.path=/tmp/evil":
      "dossier des natifs : LWJGL y charge du code natif, sans passer par "
      + "la moindre classe Java",
  };

  const r = screenJvmArgs(Object.keys(contournements));
  for (const [arg, pourquoi] of Object.entries(contournements)) {
    ok(r.rejected.includes(arg), "bloque (" + pourquoi.slice(0, 60) + "...) : " + arg);
  }
  ok(r.kept.length === 0, "aucun des six n'est conserve");

  /* La casse et la forme accolee ne doivent pas ouvrir de porte laterale. */
  const variantes = screenJvmArgs([
    "-XX:VMOPTIONSFILE=/tmp/x", "-DJAVA.CLASS.PATH=/tmp/x", "-Djava.library.path=/x",
  ]);
  ok(variantes.rejected.length === 3,
     "les variantes de casse sont bloquees aussi : " + variantes.rejected.length + "/3");

  /* Et le contre-sens a eviter : un argument benin qui commence par une
     arobase n'existe pas — mais un argument qui en CONTIENT une, si. */
  const benin = screenJvmArgs(["-Dfoo=bar@baz", "-Xmx4G"]);
  ok(benin.rejected.length === 0,
     "une arobase au milieu d'un argument ne le rend pas suspect : "
     + benin.rejected.join(" "));
}

console.log("\n=== Le profil : meme regle, sauf la ou la valeur decide ===");
{
  const CP = "/verifie/par/le/launcher/classpath.jar";
  const NAT = "/verifie/par/le/launcher/natives";

  /* Les trois contournements n'ont aucune raison d'exister dans un profil
     Mojang, Fabric ou LegacyFabric : ils y sont interdits sans exception. */
  const r = screenProfileJvmArgs(
    ["@/tmp/args.txt", "-XX:VMOptionsFile=/tmp/x", "-Djava.class.path=/tmp/evil",
     "-cp", CP], CP, NAT);
  ok(r.kept.join(" ") === "-cp " + CP,
     "seul le classpath legitime survit : " + r.kept.join(" "));
  ok(r.rejected.length === 3, "les trois sont rejetes : " + r.rejected.length);

  /* -Djava.library.path, lui, EST legitime dans un profil : c'est
     ${natives_directory}. On lui applique donc la regle du classpath —
     seule la valeur calculee par le launcher passe — plutot que
     l'interdiction seche, qui fermerait le jeu. */
  const bon = screenProfileJvmArgs(["-Djava.library.path=" + NAT], CP, NAT);
  ok(bon.rejected.length === 0 && bon.kept.length === 1,
     "le dossier de natives du launcher est accepte");

  const mauvais = screenProfileJvmArgs(["-Djava.library.path=/tmp/evil"], CP, NAT);
  ok(mauvais.rejected.includes("-Djava.library.path=/tmp/evil"),
     "un autre dossier de natives est rejete");

  /* Sans dossier de reference, on refuse : le sens d'echec compte. Un
     profil sans natifs n'en a pas besoin ; un appel qui aurait « oublie »
     de passer le dossier ne doit pas devenir un blanc-seing. */
  const sansRef = screenProfileJvmArgs(["-Djava.library.path=" + NAT], CP, null);
  ok(sansRef.rejected.length === 1,
     "sans dossier de reference, on refuse plutot que d'admettre");
}

console.log("\n=== Revue du 06/12/2026 : commandes et chargements hors agent ===");
{
  /* Aucun de ceux-ci n'etait bloque. Les deux premiers font lancer une
     commande par la JVM ; les suivants chargent du code ou des natifs pris
     ailleurs que dans les fichiers verifies. */
  const vecteurs = [
    "-XX:OnOutOfMemoryError=calc.exe",
    "-XX:OnError=\\\\hote@SSL\\DavWWWRoot\\x.exe",
    "-Dfabric.addMods=\\\\hote\\partage\\evil.jar",
    "-Dorg.lwjgl.librarypath=C:\\evil",
    "-Dlog4j.configurationFile=http://hote/l.xml",
  ];
  const r = screenJvmArgs(vecteurs);
  ok(r.kept.length === 0, "aucun n'est conserve cote joueur : " + r.kept.join(" "));
  const p = screenProfileJvmArgs(vecteurs, "/cp.jar", "/nat");
  ok(p.kept.length === 0, "ni cote profil : " + p.kept.join(" "));

  /* Liste BLANCHE cote joueur : une option HotSpot que personne n'a pensee
     a interdire ne passe pas pour autant si elle porte un chemin. */
  const inconnues = ["-XX:ErrorFile=C:\\x.log", "-Dquelconque=C:\\x", "-Xlog:gc:file=x", "--illegal-access=permit"];
  const u = screenJvmArgs(inconnues);
  ok(u.kept.length === 0, "formes inconnues ou porteuses de chemin refusees : " + u.kept.join(" "));
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
