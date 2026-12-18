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
    # Methodes protegees ou de paquetage (un mod du meme paquet peut les appeler) :
    # sans cela, un appel legal etait signale comme « methode absente ».
    found |= set(re.findall(
        r'(?m)^\s*(?:protected\s+)?(?:static\s+)?(?:final\s+)?(?:[\w<>\[\], .?]+?)\s+(\w+)\s*\([^;{)]*\)\s*(?:throws[\w, .]+)?\{',
        src)) - {"if", "for", "while", "switch", "catch", "synchronized", "return", "new", "else"}
    found |= set(re.findall(r'@Accessor\([^)]*\)\s*[\w<>\[\], .?]+\s+(\w+)\s*\(', src))
    methods[cls] = found

# Cherche les appels de la forme Classe.instance.methode( ou Classe.methode(
def sans_commentaires(t):
    # Un nom cite dans un commentaire (« HudMod.drawString() passe par ici ») n'est pas un appel.
    t = re.sub(r'/\*.*?\*/', ' ', t, flags=re.S)
    return re.sub(r'//[^\n]*', ' ', t)


for path in all_java:
    src = sans_commentaires(read(path))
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

stub_dir = os.path.join(ROOT, "build", "apistubs")
if not os.path.isdir(stub_dir):
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "make-api-stubs.py")],
                   check=True, capture_output=True)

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
print("Rappel : compile contre des declarations d'API reconstituees,")
print("         pas contre les vraies classes de Minecraft.")
sys.exit(0)
