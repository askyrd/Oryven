<style>
/* Oryven Client : feuille du site, refonte du 21/12/2026.
   Noir franc, grands titres calmes, boutons en pilule, beaucoup d'air. Le paysage du launcher et les capes
   apportent la couleur ; l'ocre ne sert qu'aux liens. Source : site/themes/oryven dans le depot. */
:root, [data-bs-theme=dark] {
    --o-bg: #000; --o-bg2: #161617; --o-surface: #1d1d1f; --o-surface2: #2a2a2d;
    --o-line: #2a2a2d; --o-line2: #424245; --o-text: #f5f5f7; --o-muted: #a1a1a6; --o-dim: #86868b;
    --o-accent: #f08a4b; --o-accent-h: #ff9c5e; --o-accent-t: #ffb685; --o-ok: #4ade80;
    --o-radius: 10px; --o-font: Geist, Inter, 'Segoe UI', system-ui, sans-serif; --o-mono: 'Geist Mono', 'Cascadia Mono', Consolas, monospace;
    --o-ease: cubic-bezier(.2, .7, .2, 1);
    --bs-body-bg: #000; --bs-body-color: #f5f5f7; --bs-secondary-bg: #1d1d1f; --bs-tertiary-bg: #2a2a2d;
    --bs-border-color: #2a2a2d; --bs-link-color: #ffb685; --bs-link-color-rgb: 255,182,133;
    --bs-link-hover-color: #ffffff; --bs-link-hover-color-rgb: 255,255,255;
    --bs-primary: #f08a4b; --bs-primary-rgb: 240,138,75; --bs-emphasis-color: #fff; --bs-secondary-color: #a3a3a8;
    --bs-body-font-family: var(--o-font);
}
html { scroll-behavior: smooth; }
body.oryven { background: var(--o-bg) !important; color: var(--o-text); font-family: var(--o-font); font-size: 16px; line-height: 1.6; -webkit-font-smoothing: antialiased; overflow-x: hidden; min-height: 100vh; display: flex; flex-direction: column; }
body.oryven #app { flex: 1 0 auto; }
a { text-decoration: none; }
img { max-width: 100%; height: auto; }
h1, h2, h3, h4, h5, h6 { color: #fff; font-weight: 600; letter-spacing: -0.02em; }
::selection { background: #f08a4b55; color: #fff; }
:focus-visible { outline: 2px solid var(--o-accent); outline-offset: 3px; border-radius: 4px; }
.o-skip { position: absolute; left: -999px; top: 8px; background: #fff; color: #000; padding: 10px 14px; border-radius: 8px; z-index: 2000; font-weight: 600; }
.o-skip:focus { left: 8px; }
.o-container { width: 100%; max-width: 1144px; margin: 0 auto; padding: 0 32px; }
@media (max-width: 600px) { .o-container { padding: 0 20px; } }

/* Navigation : transparente sur l'image d'accueil, pleine ailleurs */
.o-nav { position: sticky; top: 0; z-index: 1030; background: rgba(0,0,0,.72); backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px); }
.o-nav .o-container { display: flex; align-items: center; height: 56px; gap: 24px; }
.o-logo { display: inline-flex; align-items: center; gap: 10px; color: #fff !important; font-weight: 600; font-size: 16px; letter-spacing: -0.02em; }
.o-logo img { width: 26px; height: 26px; transition: transform .5s var(--o-ease); }
.o-logo:hover img { transform: rotate(-12deg); }
.o-nav-links { display: flex; align-items: center; gap: 2px; margin: 0; padding: 0; list-style: none; flex: 1; }
.o-nav-links a, .o-nav-links .dropdown-toggle { position: relative; color: #d2d2d7; font-size: 14px; font-weight: 400; padding: 10px 12px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; transition: color .15s; }
.o-nav-links a:hover, .o-nav-links a.active, .o-nav-links .dropdown-toggle:hover { color: #fff; }
.o-nav-links i { display: none; }
.o-nav-right { display: flex; align-items: center; gap: 8px; }
.o-icon-btn { width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center; border-radius: 9px; color: #c9c9cd; border: 1px solid transparent; font-size: 18px; transition: color .15s, background .15s; }
.o-icon-btn:hover { color: #fff; background: #ffffff10; }
.o-burger { display: none; background: none; border: 1px solid var(--o-line2); color: #fff; border-radius: 9px; width: 44px; height: 44px; font-size: 20px; }
@media (max-width: 900px) {
    .o-nav-links, .o-nav-right .o-hide-sm { display: none; }
    .o-burger { display: inline-flex; align-items: center; justify-content: center; margin-left: auto; }
    .o-nav-right { margin-left: auto; }
    .o-nav.open .o-nav-links { display: flex; flex-direction: column; align-items: stretch; position: absolute; top: 56px; left: 0; right: 0; min-height: calc(100vh - 56px); background: var(--o-bg); border-top: 1px solid var(--o-line); padding: 16px 20px 24px; gap: 4px; }
    .o-nav.open .o-nav-links a, .o-nav.open .o-nav-links .dropdown-toggle { font-size: 20px; padding: 14px 4px; color: #fff; }
}
.dropdown-menu { background: var(--o-surface); border: 1px solid var(--o-line2); border-radius: 12px; padding: 6px; box-shadow: 0 20px 50px #000a; }
.dropdown-item { color: #c9c9cd; border-radius: 7px; font-size: 14px; padding: 9px 12px; }
.dropdown-item:hover, .dropdown-item:focus, .dropdown-item.active { background: #ffffff0f; color: #fff; }

/* Boutons en pilule : blanc plein, contour, et verre sur le paysage */
.o-b, .o-btn, .o-btn2 { display: inline-flex; align-items: center; justify-content: center; gap: 9px; height: 48px; padding: 0 24px; border-radius: 999px; font-weight: 500; font-size: 16px; border: 1px solid transparent; white-space: nowrap; transition: transform .18s var(--o-ease), background .15s, border-color .15s, color .15s; }
.o-b:active, .o-btn:active, .o-btn2:active { transform: scale(.97); }
.o-b-light, .o-b-primary, .o-btn { background: #fff !important; color: #000 !important; border-color: #fff !important; }
.o-b-light:hover, .o-b-primary:hover, .o-btn:hover { background: #ececea !important; }
.o-b-ghost, .o-btn2, .o-b-soon { background: #ffffff0a !important; border-color: #ffffff2e !important; color: #fff !important; }
.o-b-ghost:hover, .o-btn2:hover, .o-b-soon:hover { background: #ffffff16 !important; border-color: #ffffff4d !important; }
.o-b-glass { background: #1d1d1f8c; color: #fff; backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px); }
.o-b-glass:hover { background: #1d1d1fbf; color: #fff; }
.o-b-sm { height: 34px; padding: 0 15px; font-size: 13.5px; }
.o-b[aria-disabled=true] { cursor: default; }
.o-b .bi, .o-btn .bi { font-size: 16px; }
.o-arrow { display: inline-flex; align-items: center; color: var(--o-accent-t); font-size: 18px; }
.o-arrow::after { content: ""; width: 7px; height: 7px; margin: 1px 0 0 8px; border-top: 2px solid; border-right: 2px solid; transform: rotate(45deg); }
.o-arrow:hover { color: var(--o-accent-t); text-decoration: underline; text-underline-offset: 4px; }

/* Entree de l'accueil, une seule fois au chargement */
@keyframes o-enter { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
@keyframes o-pose { from { opacity: 0; transform: scale(1.06); } to { opacity: 1; transform: scale(1); } }
[data-enter] > * { animation: o-enter .8s var(--o-ease) both; }
[data-enter] > *:nth-child(2) { animation-delay: .08s; } [data-enter] > *:nth-child(3) { animation-delay: .16s; }
[data-enter] > *:nth-child(4) { animation-delay: .24s; } [data-enter] > *:nth-child(5) { animation-delay: .32s; }

/* Accueil : le titre se pose dans le ciel, le paysage reste entier dessous */
.o-hero { position: relative; min-height: min(calc(100svh - 56px), 1000px); overflow: hidden; isolation: isolate; text-align: center; padding: 0; }
.o-hero-art { position: absolute; inset: 0; z-index: -2; background: #1d2a1a url('/storage/img/oryven-fond.jpg') 50% 60% / cover no-repeat; }
.o-hero-video { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 60%; animation: o-pose 1.6s var(--o-ease) both; pointer-events: none; }
.o-hero::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, #00000099 0%, #00000059 36%, #0000000d 60%, #00000000 80%, #000 100%); }
.o-hero .o-container { padding-top: clamp(64px, 11vh, 120px); }
.o-hero h1 { font-size: clamp(52px, 8.4vw, 112px); line-height: 1; letter-spacing: -0.045em; font-weight: 600; margin: 0; }
.o-hero .lead { font-size: clamp(21px, 2.4vw, 32px); font-weight: 500; letter-spacing: -0.02em; color: #fff; margin: 14px 0 30px; line-height: 1.25; }
.o-hero .actions, .o-final .actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }

/* Sections : une idee par ecran, separees par le vide */
.o-section { position: relative; padding: 96px 0; }
.o-h2 { font-size: clamp(36px, 5.2vw, 64px); line-height: 1.06; letter-spacing: -0.04em; font-weight: 600; margin: 0 0 18px; max-width: 18ch; text-wrap: balance; }
.o-p { color: var(--o-muted); font-size: clamp(18px, 1.7vw, 21px); max-width: 34em; margin: 0 0 32px; line-height: 1.45; letter-spacing: -0.01em; text-wrap: pretty; }
.o-row { display: grid; grid-template-columns: 1fr 1fr; gap: 80px; align-items: start; }
.o-state { padding: 112px 0 40px; }
.o-state p { font-size: clamp(30px, 4.4vw, 54px); line-height: 1.14; letter-spacing: -0.035em; font-weight: 600; color: #fff; margin: 0; max-width: 20em; text-wrap: pretty; }
.o-state span { color: var(--o-dim); }

.o-launch, .o-light, .o-final { text-align: center; }
.o-launch .o-h2, .o-launch .o-p, .o-light .o-h2, .o-light .o-p, .o-final .o-h2, .o-final .o-p { margin-left: auto; margin-right: auto; }
.o-shot { margin-top: 48px; }
.o-shot img { display: block; width: 100%; height: auto; border-radius: 20px; }
@supports (animation-timeline: view()) {
    .o-shot { animation: o-develop linear both; animation-timeline: view(); animation-range: entry 0% cover 40%; }
    @keyframes o-develop { from { transform: scale(.9); } to { transform: none; } }
}

/* Les mods : une scene de jeu, avec les memes touches qu'en partie */
.o-hud { position: relative; aspect-ratio: 16 / 8; border-radius: 28px; overflow: hidden; margin-top: 44px; background: url('/storage/img/oryven-fond.jpg') 50% 45% / cover no-repeat; cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.o-keys { position: absolute; left: clamp(16px, 4vw, 44px); bottom: clamp(16px, 4vw, 44px); display: grid; gap: 6px; grid-template: ". . z z . ." 1fr "q q s s d d" 1fr "l l l r r r" .8fr / 1fr 1fr 1fr 1fr 1fr 1fr; width: clamp(168px, 21vw, 232px); aspect-ratio: 1 / .94; }
.o-keys > * { display: flex; align-items: center; justify-content: center; border: 0; padding: 0; border-radius: 10px; background: #1d1d1fb8; color: #fff; font: 600 20px/1 var(--o-font); transition: background .12s, color .12s, transform .12s; }
.o-keys > span { font-size: 14px; font-weight: 500; }
.o-keys > .on { background: #fff; color: #000; transform: scale(.95); }
.o-cps { position: absolute; right: clamp(16px, 4vw, 44px); bottom: clamp(16px, 4vw, 44px); min-width: 108px; text-align: center; padding: 12px 18px; border-radius: 14px; background: #1d1d1fb8; color: #fff; font-size: 16px; }
.o-cps b { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; margin-right: 4px; }
.o-list-mods { display: grid; grid-template-columns: repeat(3, 1fr); gap: 36px 48px; margin: 56px 0 44px; }
.o-list-mods dt { color: #fff; font-size: 19px; font-weight: 600; letter-spacing: -0.02em; margin-bottom: 6px; }
.o-list-mods dd { color: var(--o-muted); font-size: 16px; line-height: 1.5; margin: 0; }

/* Performances : le selecteur, et ce qu'il change */
.o-perf { background: var(--o-bg2); border-radius: 28px; padding: 28px; }
.o-seg { display: grid; grid-template-columns: repeat(4, 1fr); padding: 4px; border-radius: 999px; background: #000; }
.o-seg button { border: 0; background: none; color: var(--o-muted); height: 44px; border-radius: 999px; font: 500 15px/1 var(--o-font); padding: 0; transition: background .2s, color .2s; }
.o-seg button:hover { color: #fff; }
.o-seg button[aria-pressed=true] { background: #f5f5f7; color: #000; }
.o-perf dl { margin: 18px 4px 0; }
.o-perf dl div { display: flex; justify-content: space-between; gap: 16px; padding: 15px 0; font-size: 17px; }
.o-perf dl div + div { border-top: 1px solid var(--o-line); }
.o-perf dt { font-weight: 400; color: var(--o-muted); }
.o-perf dd { margin: 0; color: #fff; font-weight: 500; }

/* Les capes : posees sur du clair, comme un produit. Planche de 12 dos de 10 x 16 pixels, tires des fichiers du jeu. */
.o-light { background: #f5f5f7; color: #1d1d1f; }
.o-light .o-h2 { color: #1d1d1f; }
.o-light .o-p { color: #6e6e73; }
.o-light .o-arrow { color: #a8480c; }
.o-cape-big i, .o-cape-choix button { display: block; background: url('data:image/png;base64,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') calc(var(--n) * 100% / 11) 0 / 1200% 100% no-repeat; image-rendering: pixelated; }
.o-cape-big { perspective: 1100px; width: clamp(200px, 25vw, 290px); margin: 52px auto 0; }
.o-cape-big i { aspect-ratio: 10 / 16; transform-origin: 50% 0; transform: rotateX(8deg) rotateY(-16deg); box-shadow: 24px 50px 60px -18px #0000004d; }
.o-cape-nom { font-size: 21px; font-weight: 600; letter-spacing: -0.02em; margin: 44px 0 20px; }
.o-cape-choix { display: flex; justify-content: center; flex-wrap: wrap; gap: 12px; }
.o-cape-choix button { width: 44px; height: 70px; padding: 0; border: 0; border-radius: 4px; transition: transform .2s var(--o-ease); }
.o-cape-choix button:hover { transform: translateY(-3px); }
.o-cape-choix button[aria-pressed=true] { outline: 2px solid #1d1d1f; outline-offset: 3px; }
.o-fine { color: #6e6e73; font-size: 15px; margin: 36px 0 14px; }

.o-secu p { color: var(--o-muted); font-size: 21px; line-height: 1.42; letter-spacing: -0.015em; margin: 0 0 30px; }
.o-secu p:last-child { margin-bottom: 0; }
.o-secu b { color: #fff; font-weight: 600; }

/* Actualites */
.o-news { margin: 20px 0 36px; }
.o-news a.n { display: grid; grid-template-columns: 200px 1fr; gap: 24px; padding: 28px 0; border-top: 1px solid var(--o-line); color: inherit; }
.o-news .n-date { color: var(--o-dim); font-size: 16px; padding-top: 3px; }
.o-news b { display: block; color: #fff; font-size: 22px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; margin-bottom: 6px; }
.o-news a.n:hover b { text-decoration: underline; text-underline-offset: 4px; text-decoration-thickness: 1px; }
.o-news .n-txt span { color: var(--o-muted); font-size: 17px; }
.o-final { padding: 120px 0 150px; }

@media (max-width: 900px) {
    .o-section { padding: 72px 0; }
    .o-state { padding: 80px 0 24px; }
    .o-row { grid-template-columns: 1fr; gap: 28px; }
    .o-list-mods { grid-template-columns: 1fr 1fr; gap: 28px; }
}
@media (max-width: 600px) {
    .o-hero { min-height: min(calc(100svh - 56px), 760px); }
    .o-hud { aspect-ratio: 1 / 1; border-radius: 22px; }
    .o-list-mods { grid-template-columns: 1fr; gap: 22px; }
    .o-perf { padding: 18px; border-radius: 22px; }
    .o-seg button { font-size: 14px; }
    .o-news a.n { grid-template-columns: 1fr; gap: 6px; }
    .o-shot img { border-radius: 10px; }
}

/* Contenu generique (pages, articles, extensions) */
main.content { max-width: 1144px; }
/* Changelog, Telecharger... : la page et le conteneur sont le meme element ; l'image doit quand meme tenir toute la largeur */
main.o-container.o-page-wrap { padding: 96px 32px 110px; }
main.o-container.o-page-wrap::before { left: 50%; right: auto; width: 100vw; margin-left: -50vw; }
@media (max-width: 600px) { main.o-container.o-page-wrap { padding: 64px 20px 80px; } }
body.oryven .list-group { --bs-list-group-bg: var(--o-bg2); --bs-list-group-color: var(--o-muted); --bs-list-group-border-color: transparent; --bs-list-group-border-radius: 16px; --bs-list-group-item-padding-y: 13px; --bs-list-group-active-bg: var(--o-surface2); --bs-list-group-active-border-color: transparent; --bs-list-group-active-color: #fff; }
body.oryven .badge.bg-primary { background: var(--o-line2) !important; color: #f5f5f7; font-weight: 500; border-radius: 999px; padding: .45em .8em; }
body.oryven .card { --bs-card-spacer-x: 26px; --bs-card-spacer-y: 24px; background: var(--o-bg2); border: 0; border-radius: 20px; color: var(--o-text); }
body.oryven .card-header, body.oryven .card-footer { background: transparent; border-color: var(--o-line); color: var(--o-muted); }
body.oryven .btn-primary { background: #fff; border-color: #fff; color: #000; font-weight: 600; }
body.oryven .btn-primary:hover { background: #ececea; border-color: #ececea; color: #000; }
body.oryven .btn-outline-primary { color: #fff; border-color: var(--o-line2); }
body.oryven .btn-outline-primary:hover { background: #ffffff10; border-color: #46464c; color: #fff; }
body.oryven .form-control, body.oryven .form-select { background-color: var(--o-surface); border-color: var(--o-line2); color: #fff; border-radius: 10px; min-height: 46px; }
body.oryven .form-control:focus, body.oryven .form-select:focus { border-color: var(--o-accent); box-shadow: 0 0 0 3px #f08a4b33; background-color: var(--o-surface); color: #fff; }
body.oryven .form-label { color: #dcdcd9; font-weight: 500; font-size: 14px; }
body.oryven .form-check-input { background-color: var(--o-surface2); border: 1px solid #4a4a50; }
body.oryven .form-check-input:checked { background-color: var(--o-accent); border-color: var(--o-accent); }
body.oryven .table { --bs-table-bg: transparent; --bs-table-color: var(--o-text); border-color: var(--o-line); }
body.oryven .alert { border-radius: 10px; }
body.oryven .page-link { background: var(--o-bg2); border-color: var(--o-line); color: var(--o-muted); }
body.oryven .text-body-secondary, body.oryven .text-muted { color: var(--o-muted) !important; }
.post-preview .card-text { color: var(--o-muted); }

/* Pages interieures : un bandeau taille dans le paysage du launcher */
.o-page-wrap { position: relative; padding: 0 0 110px; isolation: isolate; }
.o-page-wrap::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 420px; z-index: -1; background: linear-gradient(180deg, #00000099 0%, #000000cc 55%, #000 100%), url('/storage/img/oryven-fond.jpg') 50% 62% / cover no-repeat; }
.o-page-wrap > .o-container { padding-top: 96px; }
.o-page-title { font-size: clamp(38px, 5.4vw, 68px); line-height: 1; letter-spacing: -0.04em; font-weight: 600; margin: 0 0 16px; }
.o-page-desc { color: #d4d3cf; font-size: 19px; max-width: 640px; margin: 0 0 56px; }
.o-page-wrap h1 { font-size: clamp(36px, 5vw, 60px); line-height: 1.02; letter-spacing: -0.04em; font-weight: 600; margin-bottom: 24px; }
.o-page-wrap #comments .card { background: var(--o-bg2); }
.o-page-wrap > img.img-fluid.rounded { display: none; }

/* Blocs des pages (contenu en base), restyles */
.o-full { width: auto; position: static; left: auto; margin: 0; }
.o-page-head { padding: 0 0 32px; margin-bottom: 16px; background: none !important; }
.o-page-head .o-wrap, .o-hero .o-wrap { max-width: none; padding: 0; }
/* Les petites etiquettes au-dessus des titres : retirees (demande du 21/12/2026). */
.o-kicker { display: none; }
.o-h1 { font-size: clamp(38px, 5.4vw, 68px); line-height: 1; letter-spacing: -0.04em; font-weight: 600; color: #fff; margin: 0 0 18px; max-width: 16ch; text-wrap: balance; }
.o-grad, .o-h1 .o-grad, h2 .o-grad { background: none !important; -webkit-background-clip: initial !important; background-clip: initial !important; color: #fff !important; -webkit-text-fill-color: #fff !important; }
.o-lead { color: #d4d3cf; font-size: 19px; max-width: 640px; margin: 0 0 30px; line-height: 1.55; }
.o-btn, .o-btn2 { margin: 0 8px 8px 0; box-shadow: none !important; text-decoration: none !important; }
.o-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; background: none; border: 0; border-radius: 0; overflow: visible; margin: 22px 0 36px; }
.o-card { background: var(--o-bg2) !important; border: 0 !important; border-radius: 20px !important; padding: 26px !important; color: var(--o-text); box-shadow: none !important; transition: transform .2s var(--o-ease), border-color .2s, background .2s !important; }
.o-card h4, .o-card h5 { color: #fff; font-size: 17px; font-weight: 600; margin: 16px 0 8px; letter-spacing: -0.02em; }
.o-card h5[style*="margin-top:0"] { margin-top: 0; }
.o-card p { color: var(--o-muted); font-size: 15px; margin: 0; line-height: 1.55; }
.o-ico { display: inline-flex !important; align-items: center; background: none !important; color: var(--o-text) !important; font-size: 26px; }
.o-sec { padding: 64px 0 8px; }
.o-sec + .o-sec { margin-top: 24px; }
.o-sec h2, .o-prose h2 { font-size: clamp(26px, 3vw, 36px); line-height: 1.1; letter-spacing: -0.04em; font-weight: 600; color: #fff; margin: 0 0 12px; border: 0; }
.o-sub { color: var(--o-muted); max-width: 640px; font-size: 17px; }
.o-note { background: var(--o-bg2) !important; border: 1px solid var(--o-line) !important; border-radius: 16px; padding: 18px 22px; margin: 28px 0; color: #dcdcd9; }
.o-cta { position: relative; margin: 80px 0 24px; padding: 72px 28px; text-align: center; border-radius: 28px; overflow: hidden; isolation: isolate; background: #000 !important; }
.o-cta::before { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, #00000099, #000000d9), url('/storage/img/oryven-fond.jpg') 50% 60% / cover no-repeat; }
.o-cta h2 { font-size: clamp(30px, 3.6vw, 46px); letter-spacing: -0.045em; }
.o-split { display: grid; grid-template-columns: 1fr 1fr; gap: 56px; }
@media (max-width: 900px) { .o-split { grid-template-columns: 1fr; } }
.o-prose { max-width: 760px; color: #d0d0cd; font-size: 17px; line-height: 1.75; }
.o-prose h2 { margin-top: 56px; }
.o-prose h3 { color: #fff; font-size: 20px; letter-spacing: -0.02em; margin: 32px 0 10px; }
.o-prose a, .o-page-wrap a:not([class]) { color: #fff; text-decoration: underline; text-underline-offset: 4px; text-decoration-thickness: 1px; text-decoration-color: var(--o-accent); transition: text-decoration-color .15s; }
.o-prose a:hover, .o-page-wrap a:not([class]):hover { text-decoration-color: #fff; }
.o-prose strong { color: #fff; }
.o-prose ul, .o-prose ol { padding-left: 1.2em; } .o-prose li { margin: 8px 0; }
.o-prose table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 22px 0; border: 1px solid var(--o-line); border-radius: 12px; overflow: hidden; font-size: 15px; }
.o-prose th { background: var(--o-surface) !important; color: #fff; font-weight: 600; }
.o-prose th, .o-prose td { padding: 13px 16px; border-bottom: 1px solid var(--o-line); text-align: left; }
.o-prose tr:last-child td { border-bottom: 0; }
details.o-q { background: transparent !important; border: 0 !important; border-bottom: 1px solid var(--o-line) !important; border-radius: 0 !important; margin: 0 !important; }
details.o-q summary { cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 24px 0; font-weight: 500; font-size: 18px; letter-spacing: -0.01em; color: #fff; transition: color .15s; }
details.o-q summary:hover { color: var(--o-accent-t); }
details.o-q summary::-webkit-details-marker { display: none; }
details.o-q summary::after { content: "+"; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--o-line2); font-size: 18px; line-height: 1; color: var(--o-muted); transition: transform .25s var(--o-ease), color .15s, border-color .15s; }
details.o-q[open] summary::after { transform: rotate(45deg); color: #fff; border-color: #fff; }
details.o-q > div { padding: 0 0 26px; color: var(--o-muted); max-width: 720px; font-size: 16px; }
details.o-q a { color: #fff; text-decoration: underline; text-decoration-color: var(--o-accent); text-underline-offset: 3px; }
.o-pills, .o-pill, .o-list { all: unset; }
kbd { background: var(--o-surface2); color: #fff; border: 1px solid var(--o-line2); border-bottom-width: 2px; border-radius: 6px; padding: 1px 7px; font-family: var(--o-mono); font-size: .82em; }

/* Pied de page */
.o-footer { background: var(--o-bg2); color: var(--o-muted); padding: 72px 0 32px; flex-shrink: 0; }
.o-footer-top { display: grid; grid-template-columns: 1.3fr 2fr; gap: 56px; }
.o-footer-brand p { margin: 16px 0 20px; max-width: 320px; font-size: 15px; }
.o-footer-cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
.o-footer h6 { color: #fff; font-size: 14px; font-weight: 600; margin: 0 0 12px; letter-spacing: 0; }
.o-footer-cols a { display: block; width: fit-content; color: var(--o-muted); font-size: 15px; padding: 6px 0; background: linear-gradient(currentColor, currentColor) 0 calc(100% - 4px) / 0 1px no-repeat; transition: color .15s, background-size .25s var(--o-ease); }
.o-footer-cols a:hover { color: #fff; background-size: 100% 1px; }
.o-social { display: flex; gap: 8px; }
.o-social a { width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: var(--o-surface2); color: #f5f5f7; font-size: 18px; transition: color .15s, border-color .15s, transform .18s var(--o-ease); }
.o-social a:hover { color: #fff; background: var(--o-line2); }
.o-footer-bottom { margin-top: 56px; padding-top: 24px; border-top: 1px solid var(--o-line); display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13px; color: var(--o-dim); }
@media (max-width: 760px) { .o-footer-top { grid-template-columns: 1fr; } .o-footer-cols { grid-template-columns: 1fr 1fr; } }

/* Mouvement reduit : tout est pose, rien ne reste cache */
@media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
    .o-shot { transform: none !important; opacity: 1 !important; }
    /* Sans mouvement : l affiche fixe du fond de .o-hero-art reste seule. */
    .o-hero-video { display: none; }
}
</style>