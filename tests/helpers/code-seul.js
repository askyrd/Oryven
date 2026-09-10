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
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

module.exports = { codeSeul };
