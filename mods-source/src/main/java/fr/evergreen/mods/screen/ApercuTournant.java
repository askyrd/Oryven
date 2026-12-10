package fr.evergreen.mods.screen;

/**
 * L'etat d'un apercu de joueur qui tourne sur lui-meme.
 *
 * Le helper vanilla qui dessine une entite dans une interface
 * (SurvivalInventoryScreen.renderEntity) borne la rotation a ~±63° : on ne
 * voit jamais le DOS, donc jamais la cape. Pour un vrai tourne-disque, un
 * mixin (ApercuEntiteMixin) detourne l'ecriture du lacet du corps et y met
 * l'angle choisi ici, sans plafond.
 *
 * L'ecran pose {@link #actif} et {@link #yaw} juste avant l'appel au helper,
 * et remet {@link #actif} a faux aussitot apres (dans un finally). Hors de ce
 * court instant l'apercu reste celui du jeu : l'orientation reelle du joueur
 * en partie n'est jamais touchee.
 *
 * {@link #yaw} est en degres depuis la face : 0 = face a la camera,
 * 180 = de dos (la cape est visible).
 */
public final class ApercuTournant {

    /** Vrai le temps d'un seul rendu d'apercu, pose puis retire par l'ecran. */
    public static boolean actif = false;

    /** L'angle a imposer au corps, en degres depuis la face. */
    public static float yaw = 0f;

    private ApercuTournant() {}
}
