/* Injection de fautes : chaque faute doit faire echouer banque.test.php.
   PHP=chemin/vers/php node site/plugins/oryven/tests/banque-fautes.cjs */
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const src=require("path").resolve(__dirname,".."),php=process.env.PHP||"php",S=require("os").tmpdir()+"/oryven-fautes";require("fs").mkdirSync(S,{recursive:true});
const fautes=[
 ['double depense / solde negatif','Banque.php',"if ($avant < $montant) {","if (false) {"],
 ['idempotence','Banque.php',"return $this->d->un('SELECT id FROM ledger WHERE idempotency_key = ?', [$cle]) !== null;","return false;"],
 ['transfert partiel au plafond','Banque.php',"if ($chezLui + $montant > (int) $nivDest['courant_max']) {","if ($chezLui > (int) $nivDest['courant_max']) {"],
 ['fenetre glissante','Banque.php',"AND type = 'transfert_recu' AND created_at > ?\", [$uuid, $depuis])","AND type = 'transfert_recu' AND created_at >= ?\", [$uuid, $depuis - 1])"],
 ['interets arrondis au-dessus','Banque.php',"$interet = intdiv($base * (int) $niv['interets_pb'], 10000);","$interet = (int) ceil($base * (int) $niv['interets_pb'] / 10000);"],
 ['interets au-dela des plafonds','Banque.php',"$dansC = min($reste, max(0, $capC - $coins));","$dansC = $reste;"],
 ['expiration qui retire des coins','Banque.php',"                $tier = 'basic';\n                $expire = null;","                $tier = 'basic';\n                $expire = null;\n                $coins = min($coins, 10000);"],
 ['quotas cosmetiques confondus','Banque.php',"if ($this->cosmetiquesSurFenetre($dest['uuid'], 'cosmetique_recu', $t)","if ($this->cosmetiquesSurFenetre($dest['uuid'], 'cosmetique_recu', $t) + $this->cosmetiquesSurFenetre($dest['uuid'], 'cosmetique_envoye', $t)"],
 ['cosmetique equipe accepte','Banque.php',"if (in_array($piece['id'], $equipes, true)) {","if (false) {"],
 ['identite prise dans le corps','Banque.php',"public function envoyerCoins(array $id, array $b): array\n    {","public function envoyerCoins(array $id, array $b): array\n    {\n        if (isset($b['uuid'])) { $id = ['uuid' => $b['uuid'], 'name' => '']; }"],
 ['compte sans Minecraft accepte','Relais.php',"if ($r['statut'] === 404) {\n            return ['ok' => false, 'cause' => 'refuse'];","if ($r['statut'] === 404) {\n            return ['ok' => true, 'identity' => ['uuid' => '11111111-2222-4333-8444-555555555555', 'name' => 'x']];"],
 ['journal oublie','Relais.php',"Banque::journaliserCourant($this->d, $id['uuid'], $avant, $apres, 'temps_de_jeu', '', $t);",""],
 ['Oryven+ vendable a nouveau','Banque.php',"return self::refus(410, 'plus_retire');","/* faute */"],
 ['reduction des modules oubliee','Banque.php',"$prix = intdiv($prix * (100 - max(0, min(100, $pct))), 100);",""],
 ['gain Trader ignore','Relais.php',"$this->banque->moduleActifPour($id['uuid'], 'trader')","false"],
];
let rates=0;
for(const [nom,fic,a,b] of fautes){
  const dst=S+'/mutant';fs.rmSync(dst,{recursive:true,force:true});fs.cpSync(src,dst,{recursive:true});
  const f=dst+'/src/Noyau/'+fic;let s=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
  if(!s.includes(a)){console.log('INTROUVABLE : '+nom);rates++;continue;}
  fs.writeFileSync(f,s.replace(a,b));
  let ok=true;try{execFileSync(php,[dst+'/tests/banque.test.php'],{stdio:'pipe',env:process.env});}catch(e){ok=false;}
  console.log((ok?'NON DETECTEE : ':'detectee     : ')+nom);if(ok)rates++;
}
console.log(rates?rates+' faute(s) non detectee(s)':'toutes les fautes sont detectees');
