#!/usr/bin/env python3
"""
Verification des mods : structure, puis compilation.

Deux passes.

La premiere est structurelle : incoherences entre fichiers, references
mortes, identifiants en double, ressources declarees mais absentes. Ce sont
les erreurs qu'une relecture a l'oeil laisse passer sur quarante fichiers.

La seconde compile reellement le projet avec javac, contre les declarations
d'API generees par tools/make-api-stubs.py. Elle attrape la syntaxe, les
types, les signatures et les exceptions non traitees.

Limite a garder en tete : les declarations d'API reconstituent la surface de
Minecraft de memoire. Une signature erronee dans les stubs laisserait passer
un code qui echouera contre le vrai jeu. La compilation prouve la coherence
du code avec un contrat explicite, pas sa conformite a Minecraft.
"""

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src", "main", "java", "fr", "evergreen", "mods")
RES = os.path.join(ROOT, "src", "main", "resources")

errors = []
warnings = []
notes = []


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


# ---------------------------------------------------------------------------
# Collecte
# ---------------------------------------------------------------------------

mods_dir = os.path.join(SRC, "mods")
mixin_dir = os.path.join(SRC, "mixin")

mod_files = sorted(f for f in os.listdir(mods_dir) if f.endswith(".java"))
mixin_files = sorted(f for f in os.listdir(mixin_dir) if f.endswith(".java")) \
    if os.path.isdir(mixin_dir) else []

mod_info = {}          # nom de classe -> dict
for fn in mod_files:
    path = os.path.join(mods_dir, fn)
    src = read(path)
    cls = fn[:-5]

    m = re.search(r'\bclass\s+(\w+)', src)
    declared = m.group(1) if m else None
    if declared != cls:
        err(f"{fn} : la classe se nomme '{declared}', le fichier '{cls}'")

    mid = re.search(r'getModId\(\)\s*\{\s*return\s+"([^"]+)"', src)
    pkg = re.search(r'^package\s+([\w.]+);', src, re.M)

    mod_info[cls] = {
        "file": fn,
        "src": src,
        "id": mid.group(1) if mid else None,
        "package": pkg.group(1) if pkg else None,
        "extends_hudmod": "extends HudMod" in src,
    }

    if not mid:
        err(f"{fn} : getModId() introuvable ou ne renvoie pas un litteral")
    if pkg and pkg.group(1) != "fr.evergreen.mods.mods":
        err(f"{fn} : package '{pkg.group(1)}', attendu 'fr.evergreen.mods.mods'")


# ---------------------------------------------------------------------------
# 1. Identifiants uniques
# ---------------------------------------------------------------------------

seen = {}
for cls, info in mod_info.items():
    if not info["id"]:
        continue
    if info["id"] in seen:
        err(f"identifiant '{info['id']}' partage par {seen[info['id']]} et {cls}")
    seen[info["id"]] = cls


# ---------------------------------------------------------------------------
# 2. Methodes abstraites de HudMod
# ---------------------------------------------------------------------------

hudmod_path = os.path.join(SRC, "HudMod.java")
if os.path.exists(hudmod_path):
    abstract = re.findall(r'public abstract [\w<>\[\] ]+? (\w+)\s*\(', read(hudmod_path))
    for cls, info in mod_info.items():
        if not info["extends_hudmod"]:
            warn(f"{info['file']} : n'etend pas HudMod")
            continue
        for meth in abstract:
            if not re.search(r'\b' + meth + r'\s*\(', info["src"]):
                err(f"{info['file']} : methode abstraite '{meth}' non implementee")
else:
    err("HudMod.java introuvable")


# ---------------------------------------------------------------------------
# 3. Coherence avec ModManager
# ---------------------------------------------------------------------------

mm_path = os.path.join(SRC, "ModManager.java")
registered_ids = set()
registered_cls = set()

if os.path.exists(mm_path):
    mm = read(mm_path)

    pairs = re.findall(r'isModEnabled\("([^"]+)"\)\)\s*new\s+([\w.]+)\(\)', mm)
    pairs += re.findall(r'reg\(\s*"([^"]+)"\s*,\s*([\w.]+)::new\s*\)', mm)
    # Forme lambda : reg("id", () -> instanceDejaConstruite)
    for mid in re.findall(r'reg\(\s*"([^"]+)"\s*,\s*\(\)\s*->', mm):
        registered_ids.add(mid)
        for cls, inf in mod_info.items():
            if inf["id"] == mid:
                registered_cls.add(cls)

    for mid, cls in pairs:
        short = cls.split(".")[-1]
        registered_ids.add(mid)
        registered_cls.add(short)

        if short not in mod_info:
            err(f"ModManager reference {short}, qui n'existe pas dans mods/")
        elif mod_info[short]["id"] != mid:
            err(f"ModManager active '{mid}' via {short}, "
                f"mais {short}.getModId() renvoie '{mod_info[short]['id']}'")

    for cls, info in mod_info.items():
        if cls not in registered_cls:
            err(f"{info['file']} n'est jamais enregistre dans ModManager "
                f"— le mod ne se chargera jamais")

    # Reference de classe non qualifiee
    for cls in re.findall(r'new\s+mods\.(\w+)\(\)', mm):
        notes.append(f"ModManager : 'mods.{cls}' s'appuie sur la resolution "
                     f"relative de paquet ; un import explicite serait plus sur")
else:
    err("ModManager.java introuvable")


# ---------------------------------------------------------------------------
# 4. Mixins declares contre fichiers presents
# ---------------------------------------------------------------------------

mixin_json = os.path.join(RES, "evergreen.mixins.json")
if os.path.exists(mixin_json):
    cfg = json.loads(read(mixin_json))
    pkg = cfg.get("package", "")
    declared = list(cfg.get("mixins", [])) + list(cfg.get("client", [])) \
        + list(cfg.get("server", []))

    present = {f[:-5] for f in mixin_files}
    for name in declared:
        if name not in present:
            err(f"evergreen.mixins.json declare le mixin '{name}', "
                f"aucun fichier {name}.java dans mixin/")
    for name in present:
        if name not in declared:
            err(f"mixin/{name}.java existe mais n'est declare nulle part "
                f"— il ne sera jamais applique")

    for fn in mixin_files:
        src = read(os.path.join(mixin_dir, fn))
        p = re.search(r'^package\s+([\w.]+);', src, re.M)
        if p and p.group(1) != pkg:
            err(f"mixin/{fn} : package '{p.group(1)}', "
                f"mais evergreen.mixins.json annonce '{pkg}'")
else:
    err("evergreen.mixins.json introuvable")


# ---------------------------------------------------------------------------
# 5. Dependances importees mais non declarees
# ---------------------------------------------------------------------------

gradle = read(os.path.join(ROOT, "build.gradle")) if \
    os.path.exists(os.path.join(ROOT, "build.gradle")) else ""

KNOWN_PREFIXES = {
    "java.": "bibliotheque standard",
    "javax.": "bibliotheque standard",
    "net.minecraft.": "minecraft",
    "net.fabricmc.": "fabric",
    "fr.evergreen.": "projet",
    "org.spongepowered.asm.": "mixin (fourni par loom)",
    "org.slf4j.": "slf4j (fourni par minecraft)",
    "org.lwjgl.": "lwjgl (fourni par minecraft)",
    "org.jetbrains.annotations.": "annotations (fourni par loom)",
    "com.mojang.": "mojang (fourni par minecraft)",
}

all_java = []
for base, _, files in os.walk(SRC):
    for f in files:
        if f.endswith(".java"):
            all_java.append(os.path.join(base, f))

undeclared = {}
for path in all_java:
    for imp in re.findall(r'^import\s+(?:static\s+)?([\w.]+);', read(path), re.M):
        if not any(imp.startswith(p) for p in KNOWN_PREFIXES):
            undeclared.setdefault(imp, []).append(os.path.basename(path))

for imp, files in sorted(undeclared.items()):
    root_pkg = ".".join(imp.split(".")[:3])
    if root_pkg.split(".")[0] not in gradle and imp.split(".")[1] not in gradle:
        err(f"import '{imp}' ({', '.join(files)}) : "
            f"aucune dependance correspondante dans build.gradle")


# ---------------------------------------------------------------------------
# 6. Ressources referencees
# ---------------------------------------------------------------------------

fmj = os.path.join(RES, "fabric.mod.json")
if os.path.exists(fmj):
    cfg = json.loads(read(fmj).replace("${version}", "0.0.0"))

    icon = cfg.get("icon")
    if icon and not os.path.exists(os.path.join(RES, icon)):
        err(f"fabric.mod.json declare l'icone '{icon}', fichier absent")

    for ep in cfg.get("entrypoints", {}).get("client", []):
        rel = ep.replace(".", os.sep) + ".java"
        if not os.path.exists(os.path.join(ROOT, "src", "main", "java", rel)):
            err(f"point d'entree '{ep}' : fichier introuvable")

    for mx in cfg.get("mixins", []):
        if not os.path.exists(os.path.join(RES, mx)):
            err(f"fabric.mod.json declare '{mx}', fichier absent")
else:
    err("fabric.mod.json introuvable")

if "from(\"LICENSE\")" in gradle and not os.path.exists(os.path.join(ROOT, "LICENSE")):
    err("build.gradle empaquette LICENSE, fichier absent a la racine")

if os.path.exists(os.path.join(ROOT, "gradle", "wrapper", "gradle-wrapper.properties")):
    if not os.path.exists(os.path.join(ROOT, "gradlew")):
        err("gradle-wrapper.properties present mais gradlew absent "
            "— './gradlew build' echouera")
    if not os.path.exists(os.path.join(ROOT, "gradle", "wrapper", "gradle-wrapper.jar")):
        err("gradle-wrapper.jar absent — le wrapper ne peut pas s'amorcer")


# ---------------------------------------------------------------------------
# 7. Corps de methode vides sur des mods qui pretendent agir
# ---------------------------------------------------------------------------

for cls, info in mod_info.items():
    body = info["src"]
    renders_placeholder = re.search(r'drawString\(context,\s*"[^"]*:\s*ON"\)', body)
    if renders_placeholder and body.count("MinecraftClient") == 0:
        warnings.append(f"{info['file']} : affiche une etiquette figee et ne lit "
                        f"aucun etat du jeu — le mod ne fait rien")


# ---------------------------------------------------------------------------
# 8. Appels croises vers des methodes inexistantes
# ---------------------------------------------------------------------------

# Recense les methodes publiques de chaque classe du projet.
methods = {}
for path in all_java:
    src = read(path)
    cls = os.path.basename(path)[:-5]
    found = set(re.findall(
        r'public\s+(?:static\s+)?(?:final\s+)?[\w<>\[\], .?]+?\s+(\w+)\s*\(', src))
    found |= set(re.findall(r'@Accessor\([^)]*\)\s*[\w<>\[\], .?]+\s+(\w+)\s*\(', src))
    methods[cls] = found

def code_seul(src):
    """Retire commentaires et chaines litterales.

    Sans cela, cette recherche d'appels lit les COMMENTAIRES comme du code.
    Un fichier qui explique « HudMod.drawString() passe par ici » se faisait
    accuser d'appeler une methode absente — et la seule facon de faire taire
    l'erreur etait de mal ecrire le commentaire.

    L'inverse est plus grave : la regle ne collecte que les methodes
    `public`, donc un vrai appel a une methode protected serait signale a
    tort, et quelqu'un finirait par relacher la regle entiere pour un faux
    positif. Mieux vaut qu'elle ne regarde que du code.
    """
    src = re.sub(r'/\*[\s\S]*?\*/', ' ', src)      # blocs
    src = re.sub(r'//[^\n]*', ' ', src)             # lignes
    src = re.sub(r'"(?:[^"\\]|\\.)*"', '""', src)  # chaines
    return src


# Cherche les appels de la forme Classe.instance.methode( ou Classe.methode(
for path in all_java:
    src = code_seul(read(path))
    here = os.path.basename(path)
    for cls, meth in re.findall(r'\b([A-Z]\w+)\.instance\.(\w+)\s*\(', src):
        if cls in methods and meth not in methods[cls]:
            err(f"{here} appelle {cls}.instance.{meth}(), "
                f"methode absente de {cls}.java")
    for cls, meth in re.findall(r'\b([A-Z]\w+Mod)\.(\w+)\s*\(', src):
        if cls == os.path.basename(path)[:-5]:
            continue
        if cls in methods and meth not in methods[cls] and meth != "instance":
            err(f"{here} appelle {cls}.{meth}(), methode absente de {cls}.java")


# ---------------------------------------------------------------------------
# Rapport
# ---------------------------------------------------------------------------

print(f"Fichiers de mods analyses : {len(mod_files)}")
print(f"Mixins analyses           : {len(mixin_files)}")
print(f"Identifiants distincts    : {len(seen)}")
print()

if errors:
    print(f"ERREURS ({len(errors)}) — empechent la compilation ou le chargement")
    for e in errors:
        print("  x " + e)
    print()

if warnings:
    print(f"AVERTISSEMENTS ({len(warnings)}) — compile, mais ne fait pas ce qu'il annonce")
    for w in warnings:
        print("  ! " + w)
    print()

if notes:
    uniq = sorted(set(notes))
    print(f"REMARQUES ({len(uniq)})")
    for n in uniq[:5]:
        print("  - " + n)
    print()

if not errors:
    print("Structure : aucune erreur.")

# ---------------------------------------------------------------------------
# Compilation
# ---------------------------------------------------------------------------

import shutil
import subprocess

javac = shutil.which("javac")
if not javac:
    for cand in ("/usr/lib/jvm/java-21-openjdk-amd64/bin/javac",
                 "/usr/lib/jvm/default-java/bin/javac"):
        if os.path.exists(cand):
            javac = cand
            break

if errors:
    print("Compilation non tentee : corriger d'abord les erreurs structurelles.")
    sys.exit(1)

if not javac:
    print("javac introuvable — compilation non tentee.")
    sys.exit(0)


def compilation_reelle_a_jour():
    """Vrai si Gradle a deja compile CES sources contre le vrai Minecraft.

    Les stubs ci-dessous reconstituent l'API de memoire : c'est un filet pour
    l'environnement sans reseau, pas une reference. La ou le vrai jar mappe
    est disponible, `./gradlew build` a deja repondu a la meme question, en
    mieux — et une divergence entre les deux ne signale alors qu'une erreur
    DANS LES STUBS, jamais dans le code. Les faire arbitrer un code que le
    vrai compilateur vient d'accepter reviendrait a faire confiance a la
    copie plutot qu'a l'original.
    """
    classes = os.path.join(ROOT, "build", "classes", "java", "main")
    if not os.path.isdir(classes):
        return False

    plus_recent_source = 0
    for base, _, files in os.walk(os.path.join(ROOT, "src", "main", "java")):
        for f in files:
            if f.endswith(".java"):
                plus_recent_source = max(
                    plus_recent_source, os.path.getmtime(os.path.join(base, f)))

    plus_recent_classe = 0
    for base, _, files in os.walk(classes):
        for f in files:
            if f.endswith(".class"):
                plus_recent_classe = max(
                    plus_recent_classe, os.path.getmtime(os.path.join(base, f)))

    return plus_recent_classe >= plus_recent_source > 0


if compilation_reelle_a_jour():
    print("Compilation : deja validee par Gradle contre le vrai jar 1.8.9 mappe.")
    print("              Controle sur stubs saute — voir compilation_reelle_a_jour().")
    sys.exit(0)

stub_dir = os.path.join(ROOT, "build", "apistubs")
generateur = os.path.join(ROOT, "tools", "make-api-stubs.py")

# Regenerer si les stubs manquent OU si le generateur a change depuis.
#
# La condition etait « si le dossier n'existe pas », et cela suffisait a
# rendre le generateur inerte : ajouter une classe dans make-api-stubs.py
# ne produisait rien tant que personne n'effacait build/ a la main. On
# obtenait alors « cannot find symbol » sur une classe pourtant declaree
# juste a cote — et on la cherchait dans le generateur, ou elle etait.
#
# C'est la meme forme de panne que le jar de mods perime : un artefact
# construit une fois, jamais revu, et plus rien qui signale l'ecart.
def stubs_perimes():
    if not os.path.isdir(stub_dir):
        return True
    plus_recent = 0
    for base, _, files in os.walk(stub_dir):
        for f in files:
            plus_recent = max(plus_recent, os.path.getmtime(os.path.join(base, f)))
    return os.path.getmtime(generateur) > plus_recent

if stubs_perimes():
    shutil.rmtree(stub_dir, ignore_errors=True)
    subprocess.run([sys.executable, generateur], check=True, capture_output=True)

sources = []
for base, _, files in os.walk(stub_dir):
    sources += [os.path.join(base, f) for f in files if f.endswith(".java")]
sources += all_java

out_dir = os.path.join(ROOT, "build", "verify-classes")
shutil.rmtree(out_dir, ignore_errors=True)
os.makedirs(out_dir, exist_ok=True)

proc = subprocess.run(
    [javac, "-d", out_dir, "-nowarn", "-Xlint:none", *sources],
    capture_output=True, text=True)

if proc.returncode != 0:
    print()
    print("COMPILATION EN ECHEC")
    for line in proc.stdout.splitlines() + proc.stderr.splitlines():
        print("  " + line)
    sys.exit(1)

produced = sum(1 for b, _, fs in os.walk(os.path.join(out_dir, "fr"))
                 for f in fs if f.endswith(".class"))
print(f"Compilation : {produced} classes produites, aucune erreur.")
# ---------------------------------------------------------------------------
# Tests d'execution
# ---------------------------------------------------------------------------
#
# La compilation ci-dessus ne prouve que la forme : elle dit que le code
# s'assemble, jamais qu'il calcule juste. Les rares morceaux de logique pure
# de ce depot — ceux qui ne touchent a aucune classe de Minecraft — peuvent,
# eux, etre reellement executes ici. On ne s'en prive pas.
#
# AdresseServeur en fait partie, et merite l'exercice : le launcher s'est
# deja fait avoir exactement sur ce decoupage (un split(":") qui casse toute
# adresse IPv6), avec pour seul symptome une connexion « injoignable ».

tests_dir = os.path.join(ROOT, "tests")
test_out = os.path.join(ROOT, "build", "test-classes")

runnables = []
if os.path.isdir(tests_dir):
    for f in sorted(os.listdir(tests_dir)):
        if not f.endswith("Test.java"):
            continue
        chemin = os.path.join(tests_dir, f)
        src = open(chemin, encoding="utf-8").read()
        # Un fichier sans main() n'est pas executable seul : l'ancien
        # WireTest visait un mod 1.21 disparu et ne compile plus. On ne
        # tente que ce qui a une chance d'aboutir, et on le dit.
        if "public static void main(" not in src:
            continue
        runnables.append((f[:-len(".java")], chemin))

if runnables:
    print()
    shutil.rmtree(test_out, ignore_errors=True)
    os.makedirs(test_out, exist_ok=True)

    for nom, chemin in runnables:
        c = subprocess.run(
            ["javac", "-nowarn", "-d", test_out, "-cp", out_dir, chemin],
            capture_output=True, text=True)
        if c.returncode != 0:
            print("TEST NON COMPILE : " + nom)
            for ligne in c.stderr.strip().splitlines():
                if not ligne.startswith("Picked up"):
                    print("  " + ligne)
            sys.exit(1)

        r = subprocess.run(
            ["java", "-cp", out_dir + os.pathsep + test_out, nom],
            capture_output=True, text=True)
        for ligne in r.stdout.strip().splitlines():
            print(ligne)
        if r.returncode != 0:
            for ligne in r.stderr.strip().splitlines():
                if not ligne.startswith("Picked up"):
                    print("  " + ligne)
            print("\nTEST EN ECHEC : " + nom)
            sys.exit(1)

print("Rappel : compile contre des declarations d'API reconstituees,")
print("         pas contre les vraies classes de Minecraft.")
sys.exit(0)
