package fr.evergreen.mods.compat;

/**
 * Remplace RenderTickCounter (introduit en 1.20.3), absent en 1.8.9 ou seul
 * un float « partialTicks » circule. L'enveloppe garde la meme forme
 * d'appel que la version moderne : les mods qui lisent l'avancement entre
 * deux ticks continuent d'ecrire tickCounter.getTickProgress(...) sans
 * changement.
 */
public class RenderTickCounter {

    private final float partialTicks;

    public RenderTickCounter(float partialTicks) {
        this.partialTicks = partialTicks;
    }

    public float getTickProgress(boolean pausedAware) {
        return partialTicks;
    }

    public float partialTicks() {
        return partialTicks;
    }
}
