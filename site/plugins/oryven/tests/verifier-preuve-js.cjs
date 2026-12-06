"use strict";

/* Fait verifier par core/CertificatMojang.js (le code du launcher et de
   l'ancien Worker) une preuve fabriquee par le test PHP. Les deux
   implementations doivent rendre le meme verdict. */

const fs = require("fs");
const path = require("path");
const { verifierPreuve } = require(path.join(__dirname, "..", "..", "..", "..", "core", "CertificatMojang.js"));

const { preuve, cles, maintenant } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
verifierPreuve(preuve, cles, { maintenant }).then((v) => process.stdout.write(JSON.stringify(v)));
