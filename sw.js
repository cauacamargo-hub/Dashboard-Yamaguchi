/**
 * sw.js — Service Worker
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Estratégia: Cache-First com atualização automática ao recarregar.
 * - Na instalação: faz pré-cache de todos os assets estáticos.
 * - Em fetch: serve do cache; atualiza o cache em background.
 * - Ao ativar nova versão: limpa caches antigos automaticamente.
 */

// Incrementar este número força a re-instalação e limpeza do cache antigo
const CACHE_VERSION = 'yamaguchi-v1.2'; // Incrementado para forçar re-cache com novos arquivos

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
    './assets/js/app.js',
    './assets/js/dashboard.js',
    './assets/js/ferramentas.js',
    './assets/js/movimentos.js',
    './assets/js/relatorios.js',
    './assets/js/emuso.js',
    // --- Módulo Analytics (BI) — ausentes na v1.1, corrigido em B1 ---
    './assets/js/bi.js',
    './assets/js/dashboard-bi.js',
    './assets/css/dashboard-bi.css',
    './assets/img/logo.svg',
    './assets/img/icon-192.png',
    './assets/img/icon-512.png',
];

// ============================================================
// INSTALAÇÃO — pré-cache de todos os assets
// ============================================================
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION).then((cache) => {
            console.log('[SW] Pré-cache inicial...');
            // Adiciona cada asset individualmente para não falhar tudo se um falhar
            return Promise.allSettled(
                ASSETS_TO_CACHE.map(url =>
                    cache.add(url).catch(err =>
                        console.warn(`[SW] Não cacheado: ${url}`, err)
                    )
                )
            );
        }).then(() => {
            console.log('[SW] Instalação concluída.');
            // Força ativação imediata sem esperar o browser fechar outras abas
            return self.skipWaiting();
        })
    );
});

// ============================================================
// ATIVAÇÃO — limpa caches de versões anteriores
// ============================================================
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames
                    .filter(name => name !== CACHE_VERSION)
                    .map(name => {
                        console.log('[SW] Removendo cache antigo:', name);
                        return caches.delete(name);
                    })
            );
        }).then(() => {
            console.log('[SW] Ativado. Controlando todas as abas.');
            // Assume controle imediato de todas as abas abertas
            return self.clients.claim();
        })
    );
});

// ============================================================
// FETCH — estratégia Stale-While-Revalidate
// Cache-first para resposta rápida, atualiza em background.
// ============================================================
self.addEventListener('fetch', (event) => {
    // Ignora requisições não-GET e cross-origin (ex: Google Fonts, CDNs)
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== location.origin) return;

    event.respondWith(
        caches.open(CACHE_VERSION).then(async (cache) => {
            const cached = await cache.match(event.request);

            // Busca na rede em background para manter o cache atualizado
            const networkFetch = fetch(event.request)
                .then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        cache.put(event.request, networkResponse.clone());
                    }
                    return networkResponse;
                })
                .catch(() => null); // Rede indisponível: sem problema, usa cache

            // Retorna do cache imediatamente se disponível; senão aguarda a rede
            return cached || networkFetch;
        })
    );
});
