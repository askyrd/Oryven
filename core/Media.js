"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

/**
 * Le lecteur multimedia de Windows (SMTC), pour le mod « Media Player » du jeu.
 *
 * Windows expose a toute application le morceau en cours (titre, artiste,
 * pochette, position) et accepte des commandes (pause, suivant, precedent).
 * Spotify de bureau s'y declare : aucune connexion a un compte, aucune cle.
 *
 * Un PROCESSUS d'interrogation reste vivant tant que le jeu demande l'etat
 * (une requete par seconde environ) et s'arrete tout seul apres quelques
 * secondes de silence : rien ne tourne en permanence pour un joueur qui n'a
 * pas le mod. Les commandes passent par un processus separe, a la demande.
 *
 * Spotify est prefere ; a defaut, n'importe quelle session en lecture.
 * Windows seulement : ailleurs, l'etat reste « rien en cours ».
 */

const POWERSHELL = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const INACTIF_MS = 20000;
const COMMANDES = new Set(["toggle", "play", "pause", "next", "prev", "shuffle", "repeat"]);
const COVER_MAX = 400 * 1024;

/* Le script, ecrit dans un fichier a part : powershell ne lit pas dans l'asar. */
const SCRIPT = String.raw`
param([string]$Mode = 'poll', [string]$Cmd = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + "`" + String.raw`1' })[0]
function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
function Choisir($mgr) {
  $tous = @($mgr.GetSessions())
  foreach ($s in $tous) { if ($s.SourceAppUserModelId -match 'spotify') { return $s } }
  foreach ($s in $tous) { if ($s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing') { return $s } }
  return $null
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if ($Mode -eq 'cmd') {
  $s = Choisir $mgr
  if ($s -ne $null) {
    switch ($Cmd) {
      'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
      'play'   { $null = Await ($s.TryPlayAsync()) ([bool]) }
      'pause'  { $null = Await ($s.TryPauseAsync()) ([bool]) }
      'next'   { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
      'prev'   { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
      'shuffle' {
        $actuel = ($s.GetPlaybackInfo().IsShuffleActive -eq $true)
        $null = Await ($s.TryChangeShuffleActiveAsync(-not $actuel)) ([bool])
      }
      'repeat' {
        $m = [string]$s.GetPlaybackInfo().AutoRepeatMode
        $suite = [Windows.Media.MediaPlaybackAutoRepeatMode]::List
        if ($m -eq 'List') { $suite = [Windows.Media.MediaPlaybackAutoRepeatMode]::Track }
        elseif ($m -eq 'Track') { $suite = [Windows.Media.MediaPlaybackAutoRepeatMode]::None }
        $null = Await ($s.TryChangeAutoRepeatModeAsync($suite)) ([bool])
      }
    }
  }
  exit 0
}
$derniere = ''
while ($true) {
  $o = @{ actif = $false }
  try {
    $s = Choisir $mgr
    if ($s -ne $null) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $tl = $s.GetTimelineProperties(); $pb = $s.GetPlaybackInfo()
      $debut = [double]$tl.StartTime.TotalSeconds
      $duree = [double]$tl.EndTime.TotalSeconds - $debut
      $enCours = ($pb.PlaybackStatus.ToString() -eq 'Playing')
      $position = [double]$tl.Position.TotalSeconds - $debut
      if ($enCours) {
        try {
          $taux = 1.0; if ($pb.PlaybackRate -ne $null) { $taux = [double]$pb.PlaybackRate }
          $ecoule = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
          if ($ecoule -gt 0 -and $ecoule -lt 36000) { $position += $ecoule * $taux }
        } catch { $position = $position }
      }
      if ($duree -gt 0 -and $position -gt $duree) { $position = $duree }
      if ($position -lt 0) { $position = 0 }
      $id = ($p.Title + '|' + $p.Artist)
      $o = @{ actif = $true; app = [string]$s.SourceAppUserModelId; titre = [string]$p.Title; artiste = [string]$p.Artist;
              lecture = ($pb.PlaybackStatus.ToString() -eq 'Playing'); pos = $position; duree = $duree; id = $id;
              shuffle = ($pb.IsShuffleActive -eq $true); repeat = [string]$pb.AutoRepeatMode }
      if ($id -ne $derniere) {
        $derniere = $id
        $o.cover = ''
        try {
          if ($p.Thumbnail -ne $null) {
            $flux = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
            $m = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
            $lire = $m.Invoke($null, @($flux))
            $ms = New-Object System.IO.MemoryStream; $lire.CopyTo($ms)
            if ($ms.Length -gt 0 -and $ms.Length -lt 400000) { $o.cover = [Convert]::ToBase64String($ms.ToArray()) }
          }
        } catch { $o.cover = '' }
      }
    }
  } catch { $o = @{ actif = $false } }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}
`;

class Media {
  /** @param {string} dossier  dossier de donnees ou ecrire le script */
  constructor(dossier) {
    this.dossier = dossier;
    this.proc = null;
    this.tampon = "";
    this.etatCourant = { actif: false };
    this.cover = { id: "", base64: "" };
    this.derniereDemande = 0;
    this.minuteur = null;
  }

  _script() {
    const f = path.join(this.dossier, "media.ps1");
    try {
      if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== SCRIPT) fs.writeFileSync(f, SCRIPT, "utf8");
    } catch { return null; }
    return f;
  }

  _demarrer() {
    if (this.proc || process.platform !== "win32") return;
    const f = this._script();
    if (!f) return;
    let p;
    try {
      p = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", f, "-Mode", "poll"],
        { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    } catch { return; }
    this.proc = p;
    this.tampon = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => {
      this.tampon += d;
      if (this.tampon.length > COVER_MAX * 2) this.tampon = "";
      let i;
      while ((i = this.tampon.indexOf("\n")) >= 0) {
        const ligne = this.tampon.slice(0, i).trim();
        this.tampon = this.tampon.slice(i + 1);
        if (ligne) this._lire(ligne);
      }
    });
    const fin = () => { if (this.proc === p) { this.proc = null; this.etatCourant = { actif: false }; } };
    p.on("exit", fin);
    p.on("error", fin);
    if (!this.minuteur) {
      this.minuteur = setInterval(() => {
        if (Date.now() - this.derniereDemande > INACTIF_MS) this.arreter();
      }, 5000);
      if (this.minuteur.unref) this.minuteur.unref();
    }
  }

  _lire(ligne) {
    let o;
    try { o = JSON.parse(ligne); } catch { return; }
    if (!o || typeof o !== "object") return;
    if (!o.actif) { this.etatCourant = { actif: false }; return; }
    const t = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f\u00a7]/g, " ").trim().slice(0, n);
    const id = t(o.id, 200);
    if (typeof o.cover === "string") {
      this.cover = { id, base64: /^[A-Za-z0-9+/=]*$/.test(o.cover) && o.cover.length <= COVER_MAX * 1.4 ? o.cover : "" };
    }
    this.etatCourant = {
      actif: true,
      app: t(o.app, 60),
      titre: t(o.titre, 120),
      artiste: t(o.artiste, 120),
      lecture: o.lecture === true,
      shuffle: o.shuffle === true,
      repeat: o.repeat === "List" || o.repeat === "Track" ? o.repeat : "None",
      pos: Number.isFinite(o.pos) ? Math.max(0, o.pos) : 0,
      duree: Number.isFinite(o.duree) ? Math.max(0, o.duree) : 0,
      cover_id: this.cover.id === id && this.cover.base64 ? id : "",
      recu: Date.now(),
    };
  }

  /** L'etat courant ; demarre l'interrogation si besoin. */
  etat() {
    this.derniereDemande = Date.now();
    this._demarrer();
    return Object.assign({ ok: true }, this.etatCourant);
  }

  /** La pochette du morceau en cours (base64), ou rien. */
  pochette() {
    this.derniereDemande = Date.now();
    return { ok: true, id: this.cover.id, image: this.cover.base64 };
  }

  /** pause / lecture / suivant / precedent. Liste fermee. */
  commande(cmd) {
    if (!COMMANDES.has(cmd) || process.platform !== "win32") return { ok: false };
    const f = this._script();
    if (!f) return { ok: false };
    try {
      const p = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", f, "-Mode", "cmd", "-Cmd", cmd],
        { windowsHide: true, stdio: "ignore" });
      p.on("error", () => {});
      const k = setTimeout(() => { try { p.kill(); } catch { /* deja termine */ } }, 10000);
      p.on("exit", () => clearTimeout(k));
    } catch { return { ok: false }; }
    return { ok: true };
  }

  arreter() {
    if (this.minuteur) { clearInterval(this.minuteur); this.minuteur = null; }
    const p = this.proc;
    this.proc = null;
    this.etatCourant = { actif: false };
    if (p) { try { p.kill(); } catch { /* deja termine */ } }
  }
}

module.exports = { Media, COMMANDES };
