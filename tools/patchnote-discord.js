#!/usr/bin/env node
/*
 * patchnote-discord.js
 * -----------------------------------------------------------------------------
 * Publie automatiquement les nouveaux commits (patchnotes) dans un salon Discord
 * via un webhook, avec date & heure. Concu pour etre appele par un hook `Stop`
 * de Claude Code (voir .claude/settings.json).
 *
 * SECRET : l'URL du webhook n'est JAMAIS dans ce fichier ni dans git.
 *   Elle est lue, dans l'ordre :
 *     1. variable d'environnement  DISCORD_PATCHNOTE_WEBHOOK
 *     2. fichier (gitignore)       .claude/discord-webhook
 *
 * COMPORTEMENT SANS ECHEC :
 *   - Si aucun webhook n'est configure  -> ne fait rien, sort 0.
 *   - Si Discord est injoignable (reseau bloque, ex: sessions distantes) -> log
 *     discret, sort 0. Ne casse JAMAIS le flux de travail.
 *
 * ETAT :
 *   - Le dernier commit publie est memorise dans .claude/.patchnote-last (gitignore).
 *   - Au tout premier lancement, seul le commit HEAD est publie (pas tout l'historique).
 *   - Plafonne a MAX_COMMITS commits par execution.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const https = require('https');
const { URL } = require('url');

const REPO_ROOT = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return process.cwd();
  }
})();

const CLAUDE_DIR = path.join(REPO_ROOT, '.claude');
const WEBHOOK_FILE = path.join(CLAUDE_DIR, 'discord-webhook');
const STATE_FILE = path.join(CLAUDE_DIR, '.patchnote-last');
const MAX_COMMITS = 15;
const TIMEOUT_MS = 8000;

function log(msg) {
  // Discret : sur stderr, jamais bloquant.
  process.stderr.write(`[patchnote-discord] ${msg}\n`);
}

function readWebhook() {
  const fromEnv = (process.env.DISCORD_PATCHNOTE_WEBHOOK || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const fromFile = fs.readFileSync(WEBHOOK_FILE, 'utf8').trim();
    if (fromFile) return fromFile;
  } catch {
    /* fichier absent : normal */
  }
  return '';
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', cwd: REPO_ROOT }).trim();
}

function readLastSha() {
  try {
    return fs.readFileSync(STATE_FILE, 'utf8').trim();
  } catch {
    return '';
  }
}

function writeLastSha(sha) {
  try {
    fs.mkdirSync(CLAUDE_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, sha + '\n', 'utf8');
  } catch (e) {
    log(`impossible d'ecrire l'etat: ${e.message}`);
  }
}

// Retourne la liste des commits [ancien..HEAD] a publier, du plus ancien au plus recent.
function commitsToPost(lastSha) {
  const head = git(['rev-parse', 'HEAD']);
  if (!lastSha) {
    // Premier lancement : uniquement HEAD.
    return { head, range: [head] };
  }
  if (lastSha === head) {
    return { head, range: [] };
  }
  let out;
  try {
    // commits apres lastSha jusqu'a HEAD (inclus), ordre chronologique.
    out = git([
      'rev-list',
      '--reverse',
      `${lastSha}..HEAD`,
    ]);
  } catch {
    // lastSha inconnu (historique reecrit ?) -> on repart de HEAD seul.
    return { head, range: [head] };
  }
  const list = out ? out.split('\n').filter(Boolean) : [];
  return { head, range: list };
}

function commitInfo(sha) {
  // format: sujet \x1f date-iso \x1f auteur \x1f hash-court
  const raw = git([
    'show',
    '-s',
    '--format=%s%x1f%cI%x1f%an%x1f%h',
    sha,
  ]);
  const [subject, isoDate, author, shortHash] = raw.split('\x1f');
  return { subject, isoDate, author, shortHash };
}

function formatFrDateTime(isoDate) {
  // isoDate ex: 2026-09-11T14:32:05+02:00
  try {
    const d = new Date(isoDate);
    const fmt = new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'full',
      timeStyle: 'medium',
    });
    return fmt.format(d);
  } catch {
    return isoDate;
  }
}

function postToDiscord(webhook, payload) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(webhook);
    } catch {
      log('URL de webhook invalide.');
      return resolve(false);
    }
    const body = JSON.stringify(payload);
    const opts = {
      method: 'POST',
      hostname: url.hostname,
      path: url.pathname + url.search,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'EverGreen-Patchnote/1.0',
      },
      timeout: TIMEOUT_MS,
    };
    const req = https.request(opts, (res) => {
      // Consommer la reponse.
      res.resume();
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      if (!ok) log(`Discord a repondu ${res.statusCode}.`);
      res.on('end', () => resolve(ok));
    });
    req.on('timeout', () => {
      log('delai depasse en contactant Discord.');
      req.destroy();
      resolve(false);
    });
    req.on('error', (e) => {
      log(`reseau indisponible: ${e.message}`);
      resolve(false);
    });
    req.write(body);
    req.end();
  });
}

function buildEmbed(info) {
  const when = formatFrDateTime(info.isoDate);
  return {
    title: `📝 ${info.subject}`.slice(0, 256),
    description: `**Commit** \`${info.shortHash}\`\n**Auteur** ${info.author}\n**Date & heure** ${when}`,
    color: 0x2ecc71, // vert "evergreen"
    timestamp: (() => {
      try {
        return new Date(info.isoDate).toISOString();
      } catch {
        return new Date().toISOString();
      }
    })(),
    footer: { text: 'EverGreen — Patchnotes automatiques' },
  };
}

async function main() {
  const webhook = readWebhook();
  if (!webhook) {
    log(
      'aucun webhook configure (ni env DISCORD_PATCHNOTE_WEBHOOK, ni .claude/discord-webhook) — rien a faire.'
    );
    return 0;
  }

  let plan;
  try {
    plan = commitsToPost(readLastSha());
  } catch (e) {
    log(`git indisponible: ${e.message}`);
    return 0;
  }

  const { head, range } = plan;
  if (range.length === 0) {
    log('aucun nouveau commit a publier.');
    return 0;
  }

  // Plafonner : ne garder que les MAX_COMMITS plus recents.
  let toPost = range;
  let truncated = 0;
  if (range.length > MAX_COMMITS) {
    truncated = range.length - MAX_COMMITS;
    toPost = range.slice(range.length - MAX_COMMITS);
  }

  let anyFailure = false;
  let lastPosted = readLastSha();

  for (const sha of toPost) {
    const info = commitInfo(sha);
    const embed = buildEmbed(info);
    const payload = { embeds: [embed] };
    if (truncated > 0 && sha === toPost[0]) {
      payload.content = `(${truncated} commit(s) plus anciens non affiches)`;
    }
    // eslint-disable-next-line no-await-in-loop
    const ok = await postToDiscord(webhook, payload);
    if (!ok) {
      anyFailure = true;
      break; // on s'arrete au premier echec pour ne pas perdre l'ordre
    }
    lastPosted = sha;
  }

  // On memorise le dernier commit reellement publie. Si tout a echoue des le
  // depart, on ne touche pas l'etat (on reessaiera plus tard, ex: en local).
  if (lastPosted && lastPosted !== readLastSha()) {
    writeLastSha(lastPosted);
  } else if (!anyFailure) {
    // Tout publie (y compris cas ou lastPosted == head).
    writeLastSha(head);
  }

  return 0;
}

main()
  .then((code) => process.exit(code || 0))
  .catch((e) => {
    log(`erreur inattendue: ${e && e.message}`);
    process.exit(0); // ne JAMAIS casser le flux
  });
