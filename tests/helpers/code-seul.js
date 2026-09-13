"use strict";

/**
 * Retire commentaires et litteraux de chaine d'un source.
 *
 * Sert aux assertions qui portent sur la STRUCTURE du code : sans cela, un
 * commentaire qui decrit le code suffit a satisfaire le test — piege deja
 * tombe plusieurs fois dans ce depot, ou les commentaires citent volontiers
 * le code qu'ils remplacent.
 *
 * Quand utiliser laquelle des deux lectures — l'erreur a ete faite dans les
 * DEUX sens, alors autant l'ecrire noir sur blanc :
 *
 *   assertion sur la STRUCTURE du code -> codeSeul(), sinon un commentaire
 *                                         qui decrit le code la satisfait ;
 *   assertion sur un CONTENU LITTERAL  -> source brute, parce que codeSeul()
 *                                         remplace les chaines par "".
 */
function codeSeul(src) {
  /* UNE seule passe, et c'est le point important.
   *
   * La version precedente enchainait trois `replace` et ne connaissait que
   * les guillemets DOUBLES. Sur un source JavaScript qui melange les styles,
   * un `"` a l'interieur d'une chaine en apostrophes desynchronise
   * l'appariement : la regex apparie ce guillemet avec un autre, tres loin,
   * et fait disparaitre tout le code entre les deux.
   *
   * Ce n'est pas theorique — c'est arrive sur main.js : trois fonctions
   * entieres devenaient invisibles aux assertions, qui echouaient en
   * annoncant du code absent alors qu'il etait bien la. Un outil de test qui
   * ment sur le code qu'il lit est pire que pas d'outil.
   *
   * Une alternation unique, balayee de gauche a droite, garde les etats
   * synchronises : ce qui commence une chaine est consomme jusqu'a sa fin
   * avant que quoi que ce soit d'autre puisse commencer.
   *
   * Limite connue et assumee : les litteraux d'expression reguliere ne sont
   * pas reconnus. Une regex contenant un guillemet non echappe reintroduirait
   * le probleme. Les distinguer d'une division demande un vrai analyseur —
   * hors de proportion ici, ou l'on verifie la structure de quelques
   * fonctions.
   */
  const MOTIF = new RegExp([
    "/\\*[\\s\\S]*?\\*/",           // commentaire de bloc
    "//[^\\n]*",                    // commentaire de ligne
    '"(?:[^"\\\\]|\\\\.)*"',            // chaine "..."
    "'(?:[^'\\\\]|\\\\.)*'",            // chaine '...'
    "`(?:[^`\\\\]|\\\\.)*`",            // gabarit `...`
  ].join("|"), "g");

  return String(src).replace(MOTIF, (m) => {
    if (m.startsWith("/*") || m.startsWith("//")) return " ";
    return m[0] + m[0];              // chaine videe, delimiteurs conserves
  });
}

/**
 * Retire les commentaires, GARDE les chaines.
 *
 * Complement necessaire de codeSeul(), et pas un doublon : une assertion qui
 * porte sur un identifiant d'element — $("licGateContinuer") — vise un
 * litteral de chaine, que codeSeul() efface. Elle echouerait donc sur du
 * code parfaitement correct.
 *
 * Utiliser le source brut a la place rouvre l'autre piege, celui que
 * codeSeul() existe pour fermer : dans ce depot les commentaires citent
 * volontiers le code qu'ils decrivent, si bien qu'une phrase en francais
 * peut satisfaire l'assertion sans qu'aucune ligne de code ne le fasse.
 *
 * D'ou cette troisieme lecture, qui coupe les deux : le code et ses chaines,
 * sans la prose. Meme balayage en une passe et meme limite connue sur les
 * litteraux d'expression reguliere.
 */
function sansCommentaires(src) {
  const MOTIF = new RegExp([
    "/\\*[\\s\\S]*?\\*/",           // commentaire de bloc
    "//[^\\n]*",                    // commentaire de ligne
    '"(?:[^"\\\\]|\\\\.)*"',            // chaine "..."
    "'(?:[^'\\\\]|\\\\.)*'",            // chaine '...'
    "`(?:[^`\\\\]|\\\\.)*`",            // gabarit `...`
  ].join("|"), "g");

  return String(src).replace(MOTIF, (m) => {
    if (m.startsWith("/*") || m.startsWith("//")) return " ";
    return m;                        // chaine conservee telle quelle
  });
}

module.exports = { codeSeul, sansCommentaires };
