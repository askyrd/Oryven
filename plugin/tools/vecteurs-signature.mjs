/* Produit les vecteurs de signature a partir du VRAI code du relais.
 *
 * La chaine signee est reconstruite des deux cotes — JavaScript dans le
 * Worker, Java dans le plugin. C'est le seul endroit du systeme ou deux
 * langages doivent s'accorder au caractere pres, et un desaccord ne se
 * verrait pas : les signatures cesseraient simplement de concorder, et le
 * serveur se fermerait a tout le monde sans rien dire d'utile.
 *
 * On genere donc les vecteurs ici, avec le code qui tourne reellement en
 * production, et ContractTest verifie que le Java les reproduit. Un test
 * qui reimplementerait la chaine de son cote ne prouverait rien du tout.
 */
import { chaineSignee, signerVerdict } from "../../tests/helpers/relais-reference.mjs";
import { writeFileSync } from "fs";

const SECRET = "cle-de-serveur-de-test-longue-et-aleatoire";

const cas = [
  ["a1b2c3d4", "11111111-1111-4111-8111-111111111111", true,  false],
  ["a1b2c3d4", "22222222-2222-4222-8222-222222222222", false, false],
  ["deadbeef", "33333333-3333-4333-8333-333333333333", false, true ],
  ["",         "44444444-4444-4444-8444-444444444444", true,  false],
  ["ff00ff00", "55555555-5555-4555-8555-555555555555", true,  true ],
];

const lignes = [];
for (const [nonce, uuid, licensed, banned] of cas) {
  const emisA = 1700000000000;
  const sig = await signerVerdict(SECRET, nonce, uuid, { licensed, banned }, emisA);
  lignes.push([nonce, uuid, licensed ? "1" : "0", banned ? "1" : "0", String(emisA), sig].join("\t"));

  // Verification de coherence interne : la chaine doit etre stable.
  if (!chaineSignee(nonce, uuid, licensed, banned, emisA).startsWith("v1|")) {
    throw new Error("forme canonique inattendue");
  }
}

writeFileSync(process.argv[2], SECRET + "\n");
writeFileSync(process.argv[3], lignes.join("\n") + "\n");
console.log(lignes.length + " vecteurs produits par le code du relais");
