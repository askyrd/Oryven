@extends('layouts.base')

@section('title', trans('messages.home'))

@section('app')
    @include('elements.session-alerts')

    {{-- 1. Ouverture : le titre dans le ciel, le paysage du launcher reste entier --}}
    <section class="o-hero" aria-labelledby="o-titre">
        <div class="o-hero-art" aria-hidden="true">
            <video class="o-hero-video" autoplay muted loop playsinline preload="auto" poster="{{ url('storage/img/oryven-fond.jpg') }}" disablepictureinpicture disableremoteplayback tabindex="-1">
                <source src="{{ url('storage/img/oryven-fond-720.webm') }}" type="video/webm" media="(max-width: 900px)">
                <source src="{{ url('storage/img/oryven-fond.webm') }}" type="video/webm">
            </video>
        </div>
        <div class="o-container" data-enter>
            <h1 id="o-titre">Oryven Client</h1>
            <p class="lead">Le client Minecraft fait pour jouer.</p>
            <div class="actions">
                <a class="o-b o-b-light" href="{{ url('/telecharger') }}">Bientôt sur Windows</a>
                @foreach(social_links() as $link)
                    @if(str_contains($link->value, 'discord'))
                        <a class="o-b o-b-glass" href="{{ $link->value }}" target="_blank" rel="noopener noreferrer">Rejoindre le Discord</a>
                    @endif
                @endforeach
            </div>
        </div>
    </section>

    {{-- 2. Ce que c'est, en une phrase --}}
    <section class="o-state">
        <div class="o-container">
            <p>Un launcher gratuit pour Minecraft 1.8.9 et&nbsp;1.21. <span>Les mods, les cosmétiques et tes amis sont déjà dedans.</span></p>
        </div>
    </section>

    {{-- 3. Le launcher --}}
    <section class="o-section o-launch" aria-labelledby="o-launcher">
        <div class="o-container">
            <h2 class="o-h2" id="o-launcher">Choisis ta version. Joue.</h2>
            <p class="o-p">Le launcher télécharge la bonne version de Java, installe Fabric et se met à jour. Tu n'as rien à configurer.</p>
            <div class="o-shot">
                <img src="{{ url('storage/img/oryven-launcher-v4.webp') }}" alt="Le launcher Oryven Client : Minecraft 1.8.9 sélectionné, le bouton Jouer, les actualités et les amis" width="1600" height="900" loading="lazy" decoding="async">
            </div>
        </div>
    </section>

    {{-- 4. Les mods : la demonstration d'abord, la liste ensuite --}}
    <section class="o-section" aria-labelledby="o-mods">
        <div class="o-container">
            <h2 class="o-h2" id="o-mods">Plus de 50 mods, déjà installés.</h2>
            <p class="o-p">Essaie-en deux ici. Appuie sur <kbd>Z</kbd> <kbd>Q</kbd> <kbd>S</kbd> <kbd>D</kbd>, ou clique dans l'image.</p>
            <div class="o-hud" id="oHud">
                <div class="o-keys" aria-label="Aperçu du mod Keystrokes">
                    <button type="button" data-k="z" style="grid-area:z">Z</button>
                    <button type="button" data-k="q" style="grid-area:q">Q</button>
                    <button type="button" data-k="s" style="grid-area:s">S</button>
                    <button type="button" data-k="d" style="grid-area:d">D</button>
                    <span data-m="0" style="grid-area:l">Clic G</span>
                    <span data-m="2" style="grid-area:r">Clic D</span>
                </div>
                <div class="o-cps"><b id="oCps">0</b> CPS</div>
            </div>
            <dl class="o-list-mods">
                <div><dt>PvP</dt><dd>Keystrokes, CPS Counter, Reach Display, Combo Counter, Armor Status</dd></div>
                <div><dt>Navigation</dt><dd>Waypoints, Mini Map, Coordinates, Direction HUD, Light Level</dd></div>
                <div><dt>Jouabilité</dt><dd>Toggle Sprint, Freelook, Zoom, Motion Blur, Hitboxes, Media Player</dd></div>
                <div><dt>Affichage</dt><dd>FPS, Ping, Scoreboard, Performance Monitor, Clock</dd></div>
                <div><dt>Interface</dt><dd>Inventory HUD, Potion HUD, Chat, Item Tooltip, Emotes</dd></div>
                <div><dt>Captures</dt><dd>Screenshot Uploader, Replay Mod</dd></div>
            </dl>
            <a class="o-arrow" href="{{ url('/fonctionnalites') }}">Voir tous les mods</a>
        </div>
    </section>

    {{-- 5. Les performances : ce que chaque profil change vraiment (core/ProfilsPerf.js, 1.8.9) --}}
    <section class="o-section" aria-labelledby="o-perf">
        <div class="o-container o-row">
            <div>
                <h2 class="o-h2" id="o-perf">Règle la fluidité en un choix.</h2>
                <p class="o-p">Quatre profils ajustent les réglages graphiques à ta place. PvP est choisi par défaut, et ta distance d'affichage n'est jamais modifiée.</p>
            </div>
            <div class="o-perf" id="oPerf">
                <div class="o-seg" role="group" aria-label="Profil de performance">
                    <button type="button" aria-pressed="false">Qualité</button>
                    <button type="button" aria-pressed="false">Équilibré</button>
                    <button type="button" aria-pressed="true">PvP</button>
                    <button type="button" aria-pressed="false">Ultra</button>
                </div>
                <dl aria-live="polite">
                    <div><dt>Particules</dt><dd data-v="Toutes|Réduites|Minimales|Minimales">Minimales</dd></div>
                    <div><dt>Nuages</dt><dd data-v="Affichés|Masqués|Masqués|Masqués">Masqués</dd></div>
                    <div><dt>Ombres des entités</dt><dd data-v="Affichées|Affichées|Masquées|Masquées">Masquées</dd></div>
                    <div><dt>Textures animées</dt><dd data-v="Actives|Actives|Figées|Figées">Figées</dd></div>
                    <div><dt>Soleil et étoiles</dt><dd data-v="Affichés|Affichés|Affichés|Masqués">Affichés</dd></div>
                </dl>
            </div>
        </div>
    </section>

    {{-- 6. Les cosmetiques : de vraies capes de la boutique, sur fond clair --}}
    <section class="o-section o-light" aria-labelledby="o-cos">
        <div class="o-container">
            <h2 class="o-h2" id="o-cos">Trouve ta cape.</h2>
            <p class="o-p">188 capes, mais aussi des ailes, des chapeaux, des compagnons et des émotes. Les autres joueurs d'Oryven les voient en jeu.</p>
            <div id="oCapes">
                <div class="o-cape-big" aria-hidden="true"><i style="--n:1"></i></div>
                <p class="o-cape-nom" aria-live="polite">Cape Phénix</p>
                <div class="o-cape-choix" role="group" aria-label="Choisir une cape">
                    @foreach(['EverGreen', 'Phénix', 'Galaxie', 'Dragon', 'Axolotl', 'Nuit étoilée', 'Océan', 'Cerisier', 'Panda', 'Glace', 'Chevalier', 'Crépuscule'] as $i => $nom)
                        <button type="button" style="--n:{{ $i }}" aria-label="Cape {{ $nom }}" aria-pressed="{{ $i === 1 ? 'true' : 'false' }}"></button>
                    @endforeach
                </div>
            </div>
            <p class="o-fine">Les cosmétiques sont purement visuels. Ils ne donnent aucun avantage en jeu.</p>
            <a class="o-arrow" href="{{ url('/cosmetiques') }}">Découvrir les cosmétiques</a>
        </div>
    </section>

    {{-- 7. Securite --}}
    <section class="o-section" aria-labelledby="o-secu">
        <div class="o-container o-row">
            <div>
                <h2 class="o-h2" id="o-secu">Ton compte reste le tien.</h2>
                <a class="o-arrow" href="{{ url('/confidentialite') }}">Lire la politique de confidentialité</a>
            </div>
            <div class="o-secu">
                <p><b>Tu te connectes chez Microsoft.</b> Le mot de passe se tape sur leur page officielle. Oryven ne le voit jamais.</p>
                <p><b>Ta session reste sur ton PC.</b> Le jeton de connexion y est chiffré.</p>
                <p><b>Aucune fonction de triche.</b> Les mods affichent des informations et règlent ton confort de jeu.</p>
            </div>
        </div>
    </section>

    {{-- 8. Actualites --}}
    @if(! $posts->isEmpty())
        <section class="o-section" aria-labelledby="o-news">
            <div class="o-container">
                <h2 class="o-h2" id="o-news">Actualités</h2>
                <div class="o-news">
                    @foreach($posts->take(3) as $post)
                        <a class="n" href="{{ route('posts.show', $post) }}">
                            <span class="n-date">{{ format_date($post->published_at) }}</span>
                            <span class="n-txt">
                                <b>{{ $post->title }}</b>
                                <span>{{ Str::limit($post->description ?: strip_tags($post->content), 140) }}</span>
                            </span>
                        </a>
                    @endforeach
                </div>
                <a class="o-arrow" href="{{ url('/news') }}">Toutes les actualités</a>
            </div>
        </section>
    @endif

    {{-- 9. Fin --}}
    <section class="o-section o-final" aria-labelledby="o-fin">
        <div class="o-container">
            <h2 class="o-h2" id="o-fin">Bientôt sur ton PC.</h2>
            <p class="o-p">Rejoins le Discord pour être prévenu dès la sortie.</p>
            <div class="actions">
                @foreach(social_links() as $link)
                    @if(str_contains($link->value, 'discord'))
                        <a class="o-b o-b-light" href="{{ $link->value }}" target="_blank" rel="noopener noreferrer">Rejoindre le Discord</a>
                    @endif
                @endforeach
                <a class="o-b o-b-ghost" href="{{ url('/faq') }}">Lire la FAQ</a>
            </div>
        </div>
    </section>

    <script>
    (function () {
        /* Keystrokes et CPS : les vraies touches, tant que l'image est a l'ecran. ZQSD, WASD ou fleches. */
        var hud = document.getElementById('oHud'), cps = document.getElementById('oCps'), clics = [], vu = !('IntersectionObserver' in window);
        if (!vu) new IntersectionObserver(function (e) { vu = e[0].isIntersecting; }).observe(hud);
        var alias = { w: 'z', a: 'q', arrowup: 'z', arrowleft: 'q', arrowdown: 's', arrowright: 'd' };
        function touche(e, on) {
            var k = (e.key || '').toLowerCase(); k = alias[k] || k;
            var b = /^[zqsd]$/.test(k) && hud.querySelector('[data-k="' + k + '"]');
            if (b) b.classList.toggle('on', on);
        }
        addEventListener('keydown', function (e) { if (vu && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) touche(e, true); });
        addEventListener('keyup', function (e) { touche(e, false); });
        addEventListener('blur', function () { hud.querySelectorAll('.on').forEach(function (b) { b.classList.remove('on'); }); });
        function compte() {
            var t = performance.now(); clics = clics.filter(function (c) { return t - c < 1000; });
            cps.textContent = clics.length; if (clics.length) setTimeout(compte, 100);
        }
        hud.addEventListener('pointerdown', function (e) {
            var b = e.target.closest('[data-k]') || e.target.closest('[data-m]') || hud.querySelector('[data-m="' + e.button + '"]');
            if (!b) return;
            b.classList.add('on');
            if (!b.dataset.k) { clics.push(performance.now()); if (clics.length === 1) compte(); else cps.textContent = clics.length; }
            var fin = function () { b.classList.remove('on'); removeEventListener('pointerup', fin); removeEventListener('pointercancel', fin); };
            addEventListener('pointerup', fin); addEventListener('pointercancel', fin);
        });
        hud.addEventListener('contextmenu', function (e) { e.preventDefault(); });

        function choix(boite, faire) {
            var bs = boite.querySelectorAll('button');
            bs.forEach(function (b, i) {
                b.addEventListener('click', function () { bs.forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); faire(i, b); });
            });
        }
        var perf = document.getElementById('oPerf');
        choix(perf, function (i) { perf.querySelectorAll('[data-v]').forEach(function (d) { d.textContent = d.dataset.v.split('|')[i]; }); });
        var capes = document.getElementById('oCapes'), grande = capes.querySelector('.o-cape-big i');
        choix(capes, function (i, b) {
            grande.style.setProperty('--n', i);
            capes.querySelector('.o-cape-nom').textContent = b.getAttribute('aria-label');
            if (grande.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) grande.animate([{ transform: 'rotateX(26deg) rotateY(-30deg)' }, { transform: 'rotateX(8deg) rotateY(-16deg)' }], { duration: 600, easing: 'cubic-bezier(.2,.7,.2,1)' });
        });
    })();
    </script>
@endsection
