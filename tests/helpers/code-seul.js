"use strict";

/* ==========================================================================
   Trois lectures d'un meme source, et pourquoi il en faut trois
   ==========================================================================

   assertion sur la STRUCTURE du code -> codeSeul(), sinon un commentaire
                                         qui decrit le code la satisfait ;
   assertion sur un CONTENU LITTERAL  -> sansCommentaires(), qui garde les
                                         chaines mais coupe la prose ;
   rien du tout                       -> source brut, et l'on accepte alors
                                         qu'un commentaire puisse mentir.

   L'erreur a ete faite dans les DEUX sens dans ce depot, d'ou ces lignes.

   --------------------------------------------------------------------------
   Le defaut que la version precedente portait
   --------------------------------------------------------------------------

   Elle balayait commentaires et chaines en UNE passe — ce qui etait le bon
   choix, et son commentaire expliquait pourquoi : trois `replace` enchaines
   desynchronisent l'appariement des guillemets. Mais elle declarait une
   limite « connue et assumee » : les litteraux d'expression reguliere
   n'etaient pas reconnus.

   Cette limite n'etait pas tenable, et on l'a mesuree. Dans main.js, deux
   lignes portent ce filtre de metacaracteres d'interpreteur de commandes :

       if (/[;&|`$\n\r<>"']/.test(brut)) continue;

   Le litteral contient un accent grave, un guillemet ET une apostrophe. Le
   balayage prend l'accent grave pour le debut d'un gabarit et avale tout
   jusqu'au suivant — cent huit mille caracteres, soit les deux tiers du
   fichier. Vingt-deux des cinquante-neuf `ipcMain.handle` disparaissaient,
   et avec eux la moitie des gardes que des tests croyaient verifier : une
   assertion de PRESENCE echouait sur du code pourtant present, et — bien
   plus grave — une assertion d'ABSENCE passait a vide.

   « Un outil de test qui ment sur le code qu'il lit est pire que pas
   d'outil », disait deja le commentaire d'origine. Il le faisait encore.

   --------------------------------------------------------------------------
   Comment un litteral d'expression reguliere est reconnu
   --------------------------------------------------------------------------

   On ne peut pas distinguer `/` ouvrant une regex de `/` divisant par le
   seul caractere : il faut savoir si une EXPRESSION peut commencer la. Un
   vrai analyseur le saurait ; on s'en approche avec ce qui PRECEDE, car une
   regex ne suit jamais une valeur. Apres `(`, `,`, `=`, `:`, `[`, `{`, `!`,
   `&`, `|`, `?`, un operateur, `=>`, `return`, `typeof`, `case`, `in`, `of`,
   ou un debut de ligne : une expression commence. Apres un identifiant, un
   nombre ou `)` : c'est une division.

   Le litteral est alors consomme D'UN BLOC, et rendu TEL QUEL par les deux
   lectures. Ce n'est pas une omission : une regex est du code, et plusieurs
   tests de ce depot verifient justement la presence de ce filtre-ci. La
   vider pour « faire comme les chaines » les aurait casses, et aurait retire
   d'un fichier de securite la seule ligne qui compte.

   Limite restante, bien plus petite que la precedente : `a = b / c / d` sur
   une meme ligne peut etre lu comme une regex. La consequence se borne alors
   a cette ligne — la ou l'ancienne limite emportait le reste du fichier.
   ========================================================================== */

/* Ce apres quoi une expression peut commencer. L'accent grave n'y est pas :
   il ouvre un gabarit, et c'est l'alternative suivante qui s'en occupe. */
const AVANT_EXPRESSION =
  "(^|[\\n\\r(,=:;\\[{!&|?+*%~^<>]|=>|\\breturn|\\btypeof|\\bcase|\\bin|\\bof|-)";

/* Le corps d'un litteral : un caractere echappe, une classe `[...]` — ou
   un `/` nu y est licite et ne termine rien — ou tout le reste. */
const CORPS_REGEX =
  "(/(?![*/])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\\\n])*\\]|[^/\\\\\\n\\[])+/[dgimsuvy]*)";

function motif() {
  return new RegExp([
    AVANT_EXPRESSION + "([ \\t]*)" + CORPS_REGEX, // litteral d'expr. reguliere
    "/\\*[\\s\\S]*?\\*/",           // commentaire de bloc
    "//[^\\n]*",                    // commentaire de ligne
    '"(?:[^"\\\\]|\\\\.)*"',        // chaine "..."
    "'(?:[^'\\\\]|\\\\.)*'",        // chaine '...'
    "`(?:[^`\\\\]|\\\\.)*`",        // gabarit `...`
  ].join("|"), "g");
}

/**
 * Retire commentaires et litteraux de chaine d'un source.
 *
 * Les chaines sont VIDEES, delimiteurs conserves : la structure du code
 * reste lisible, son contenu litteral non. Les expressions regulieres sont
 * gardees telles quelles — voir l'en-tete.
 */
function codeSeul(src) {
  return String(src).replace(motif(), (m, avant, espace, regex) => {
    /* `avant` n'est defini que si la premiere alternative a joue : c'est
       ainsi qu'on sait laquelle, sans redecouper la chaine. */
    if (avant !== undefined) return avant + espace + regex;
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
 */
function sansCommentaires(src) {
  return String(src).replace(motif(), (m, avant, espace, regex) => {
    if (avant !== undefined) return avant + espace + regex;
    if (m.startsWith("/*") || m.startsWith("//")) return " ";
    return m;                        // chaine conservee telle quelle
  });
}

module.exports = { codeSeul, sansCommentaires };
