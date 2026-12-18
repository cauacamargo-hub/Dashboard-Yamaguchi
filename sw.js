/**
 * Mantém um snapshot completo dos arquivos locais para uso offline.
 * Uma versão nova aguarda o fechamento das abas da versão anterior.
 */
const CACHE_PREFIX = `yamaguchi:${self.registration.scope}:`;
const CACHE_VERSION = CACHE_PREFIX + '1.31';

// Lista de todos os assets a serem cacheados na instalação
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './assets/css/style.css',
    './assets/css/fonts.css',
    './assets/fonts/inter-UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2',
    './assets/js/chart.umd.min.js',
    './assets/js/db.js',
    './assets/js/backup-automatico.js',
    './assets/js/app.js',
    './assets/js/acesso.js',
    './assets/js/dashboard.js',
    './assets/js/solicitacoes.js',
    './assets/js/ferramentas.js',
    './assets/js/movimentos.js',
    './assets/js/relatorios.js',
    './assets/js/emuso.js',
    // --- Módulo Analytics (BI) — ausentes na v1.1, corrigido em B1 ---
    './assets/js/bi.js',
    './assets/js/dashboard-bi.js',
    './assets/css/dashboard-bi.css',
    './assets/img/logo-yamaguchi.jpeg',
    './assets/img/icon-192.png',
    './assets/img/icon-512.png',
];

const urls = ASSETS_TO_CACHE.map(path => new URL(path, self.registration.scope).href);
const assets = new Set(urls);
const entrada = new URL('./index.html', self.registration.scope).href;
const raiz = self.registration.scope;

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE_VERSION).then(cache =>
        cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })))
    ));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const nomes = await caches.keys();
        await Promise.all(nomes.filter(nome => nome.startsWith(CACHE_PREFIX) && nome !== CACHE_VERSION)
            .map(nome => caches.delete(nome)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (event.request.mode === 'navigate') url.search = '';
    const cacheKey = url.href === raiz ? entrada : url.href;
    if (!assets.has(cacheKey)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_VERSION);
        return await cache.match(cacheKey) || fetch(event.request);
    })());
});
