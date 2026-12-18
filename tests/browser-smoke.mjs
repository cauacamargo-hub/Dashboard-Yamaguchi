import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { connect, entrarComoEncarregado, entrarPerfil, until } from './chromium-driver.mjs';

const executable = process.argv[2];
if (!executable) throw new Error('Pass the path to Chrome or Edge as the first argument.');
const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await realpath(tmpdir());
const profile = await realpath(await mkdtemp(join(temp, 'yamaguchi-qa-')));
const downloads = join(profile, 'downloads');
await mkdir(downloads);
const browser = spawn(executable, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-gpu', '--disable-software-rasterizer',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--window-size=1280,900',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', process.env.QA_BROWSER_LOG ? 'inherit' : 'ignore'] });
browser.on('error', error => { console.error(error.message); });
const pwaScope = '/qa-pwa/';
const git = promisify(execFile);
let pwaRelease = 'qa-first';
let failedAssetRequests = 0;

const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    const release = pwaRelease;
    const scopedPwa = pathname.startsWith(pwaScope);
    if (scopedPwa) {
        pathname = '/' + pathname.slice(pwaScope.length);
        if (url.searchParams.get('qa-release') === 'qa-incomplete' && pathname === '/assets/js/db.js') {
            failedAssetRequests++;
            response.writeHead(503).end();
            return;
        }
    }

    if (pathname === '/qa-fixture') {
        response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>QA fixture</title>');
        return;
    }
    const recurso = pathname === '/' ? '/index.html' : pathname;
    const path = resolve(root, '.' + recurso);
    if (!path.startsWith(resolve(root) + sep)) {
        response.writeHead(403).end();
        return;
    }

    const types = {
        '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
        '.png': 'image/png', '.woff2': 'font/woff2',
    };
    try {
        const baseline = scopedPwa && release === 'pastilha-baseline';
        const pacoteReal = baseline || release === 'pastilha-current';
        let content = baseline
            ? (await git('git', ['show', '26857bd:' + recurso.slice(1)], { cwd: root, encoding: 'buffer' })).stdout
            : await readFile(path);
        if (scopedPwa && !pacoteReal && extname(path) === '.html') {
            content = content.toString('utf8').replace('<html ', `<html data-qa-release="${release}" `);
        }
        if (scopedPwa && !pacoteReal && pathname === '/sw.js') {
            content = content.toString('utf8').replace(
                /const CACHE_VERSION = CACHE_PREFIX \+ '[^']+';/,
                `const CACHE_VERSION = CACHE_PREFIX + '${release}';`
            );
            if (release === 'qa-incomplete') {
                // Vincula a falha ao worker que a solicitou, mesmo durante uma troca de versão.
                content = content.replace("'./assets/js/db.js'", "'./assets/js/db.js?qa-release=qa-incomplete'");
            }
        }
        response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(content);
    } catch {
        response.writeHead(404).end();
    }
});

const clients = [];
try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = await until(async () => {
        try {
            return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
        } catch {
            return null;
        }
    }, 'Chromium debugging port');
    const endpoint = `http://127.0.0.1:${port}`;
    const tab = await (await fetch(endpoint + '/json/new?about:blank', {
        method: 'PUT', signal: AbortSignal.timeout(5000),
    })).json();
    const client = await connect(tab);
    clients.push(client);
    const { call, evaluate: run } = client;
    console.log((await call('Browser.getVersion')).product);
    await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await call('Emulation.setTimezoneOverride', { timezoneId: 'America/Sao_Paulo' });
    const page = pathToFileURL(join(root, 'index.html')).href;
    const waitFor = (expression, label) => until(() => run(`(async () => Boolean(await (${expression})))()`).catch(() => false), label);
    const click = selector => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const text = selector => run(`document.querySelector(${JSON.stringify(selector)}).textContent.trim()`);
    const set = (id, value, event = 'input') => run(`(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
    })()`);
    const conferirSalvaguarda = async () => {
        const anteriores = await readdir(downloads).catch(() => []);
        await click('#confirm-backup');
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), true);
        const nome = await until(async () => (await readdir(downloads)).find(n =>
            n.startsWith('yamaguchi_antes_restauracao_') && n.endsWith('.json') && !anteriores.includes(n)),
        'novo download da salvaguarda');
        const { root } = await call('DOM.getDocument');
        const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#confirm-backup-verificado' });
        await call('DOM.setFileInputFiles', { nodeId, files: [join(downloads, nome)] });
        await waitFor('!document.getElementById("confirm-btn").disabled', 'salvaguarda conferida');
    };
    const escape = async () => {
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    };
    const navigate = async (url, total) => {
        await until(async () => {
            const result = await call('Page.navigate', { url });
            if (result.errorText === 'net::ERR_ABORTED') return false;
            assert.equal(result.errorText, undefined);
            return true;
        }, `navigation to ${url}`);
        await waitFor(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`, 'documento carregado');
        const codigo = await entrarComoEncarregado(run, { demo: total === 9 });
        try {
            await waitFor(`location.href === ${JSON.stringify(url)} &&
                document.querySelector('#kpi-total')?.textContent === '${total}'`, url);
        } catch (error) {
            const state = await run(`({
                url: location.href, title: document.title,
                toast: document.querySelector('#toast-container')?.textContent,
                tools: document.querySelector('#kpi-total')?.textContent
            })`).catch(() => null);
            throw new Error(`${error.message}: ${JSON.stringify(state)}`, { cause: error });
        }
        return codigo;
    };

    const restaurarDireto = dados => run(`(async () => {
        const { revisao } = await DB.prepararRestauracao();
        return DB.importarDados(${JSON.stringify(dados)}, { revisao, copiaConfirmada: true });
    })()`);
    const recarregarComLogin = async () => {
        await call('Page.reload');
        await waitFor('document.body?.hasAttribute("data-painel-bloqueado")', 'sessão bloqueada após recarga');
        await entrarComoEncarregado(run);
    };

    async function testarPiloto() {
        const url = `http://127.0.0.1:${server.address().port}/`;
        const codigo = await navigate(url, 0);
        assert.match(codigo, /^[0-9a-f]{32}$/);
        assert.deepEqual(await run('DB.lerInventario()'), { ferramentas: [], movimentos: [] });
        await run('navegarPara("dashboard")');
        assert.equal(await run('document.getElementById("btn-demonstracao").hidden'), false);
        await run('navegarPara("ferramentas")');
        await click('#btn-solicitar-item');
        await set('pedido-item', 'Primeira solicitação do piloto');
        await set('pedido-prioridade', 'urgente', 'change');
        await click('#pedido-salvar');
        await waitFor('!document.getElementById("modal-item-faltante").open', 'pedido gravado no catálogo vazio');
        assert.equal(await run('DB.listarSolicitacoesCompra().then(s => s.length)'), 1);
        await run('navegarPara("dashboard")');
        assert.deepEqual(await run('DB.lerInventario()'), { ferramentas: [], movimentos: [] });
        assert.equal(await run('document.getElementById("btn-demonstracao").hidden'), true,
            'uma base operacional com solicitação já não pode oferecer dados de demonstração');
        const alvo = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
        const operador = await connect(alvo);
        clients.push(operador);
        const op = operador.evaluate;
        await operador.call('Page.navigate', { url });
        await entrarPerfil(op, 'encarregado');
        assert.equal(await op('document.getElementById("acesso-senha").disabled'), true);
        const fim = await op('Acesso.resumo().expiraEm');
        const id = await op('DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], qtd_atual: 0 })');
        const mover = tipo => `DB.adicionarMovimento({ ferramenta_id: ${id}, tipo: '${tipo}', quantidade: 1, responsavel: 'QA' })`;
        const outroId = await op('DB.adicionarFerramenta(DEMO_FERRAMENTAS[1])');
        await op(`DB.obterFerramenta(${outroId}).then(f => DB.excluirFerramenta(f, false))`);
        assert.equal(await op(`DB.obterFerramenta(${outroId}).then(f => f === undefined)`), true);
        await assert.rejects(op(`Acesso.administrar('renovar', 'Administrador QA 2026')`), /administrador/);
        await op(`DB.obterFerramenta(${id}).then(f => DB.atualizarFerramenta(f, { nome: 'Ferramenta do piloto' }))`);
        await op(mover('entrada'));
        await op(mover('saida'));
        await assert.rejects(run(`DB.obterFerramenta(${id}).then(f => DB.excluirFerramenta(f, true))`), /saídas em aberto/);
        await op(mover('entrada'));
        await run(`DB.obterFerramenta(${id}).then(f => DB.atualizarFerramenta(f, { qtd_atual: 4 }, { responsavel: "QA", motivo: "Contagem" }))`);

        await run('navegarPara("relatorios")');
        await run(`(async () => {
            const json = await DB.exportarDados();
            const input = document.getElementById('input-importar');
            const arquivos = new DataTransfer();
            arquivos.items.add(new File([JSON.stringify(json)], 'piloto.json'));
            input.files = arquivos.files;
            input.dispatchEvent(new Event('change'));
        })()`);
        await waitFor('document.getElementById("modal-confirm").open', 'diálogo de restauração do piloto');
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), true);
        await conferirSalvaguarda();
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), false);
        const revisao = await run('DB.prepararRestauracao().then(copia => copia.revisao)');
        await op(mover('entrada'));
        assert.equal(await run('DB.prepararRestauracao().then(copia => copia.revisao)'), revisao + 1);
        await click('#confirm-btn');
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'fim da tentativa de restauração');
        assert.match(await text('#avisos-painel'), /inventário mudou/);
        assert.equal(await run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`), 5);

        await op('window.horaOriginal = Date.now; Date.now = () => horaOriginal() - 600_000');
        await op('TelaAcesso.reavaliar()');
        assert.equal(await op('Acesso.resumo().estado'), 'relogio');
        await assert.rejects(op(mover('entrada')), /Horário inconsistente/);
        await op('Date.now = horaOriginal');
        await op('TelaAcesso.reavaliar()');
        assert.equal(await op('Acesso.resumo().estado'), 'ativo');
        await op(`Date.now = () => ${fim}`);
        await op('TelaAcesso.reavaliar()');
        assert.equal(await op('Acesso.resumo().estado'), 'expirado');
        await assert.rejects(op(mover('entrada')), /somente leitura/);
        await op('navegarPara("relatorios")');
        assert.equal(await op('document.getElementById("btn-importar-json").hidden'), true);
        await operador.call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
        await op('Relatorios.exportarCSV(); Relatorios.exportarJSON()');
        await until(async () => {
            const nomes = await readdir(downloads);
            return nomes.some(n => n.startsWith('yamaguchi_historico_') && n.endsWith('.csv')) &&
                nomes.some(n => n.startsWith('yamaguchi_backup_') && n.endsWith('.json'));
        }, 'CSV e JSON do perfil vencido');
        await assert.rejects(op('DB.prepararRestauracao().then(({ backup, revisao }) => DB.importarDados(backup, { revisao, copiaConfirmada: true }))'), /somente leitura/);
        await click('#acesso-bloquear');
        await entrarPerfil(run, 'admin', 'Administrador QA 2026');
        assert.equal(await run('document.querySelector("main").checkVisibility()'), false);
        await assert.rejects(run('DB.adicionarFerramenta(DEMO_FERRAMENTAS[1])'), /operado pelo encarregado/);
        await run(`Acesso.administrar('encerrar', 'Administrador QA 2026')`);
        await op('TelaAcesso.reavaliar()');
        assert.equal(await op('Acesso.resumo().estado'), 'bloqueado');
        await assert.rejects(op(mover('entrada')), /somente leitura/);
        await op('Date.now = horaOriginal');
        await run(`Acesso.administrar('relogio', 'Administrador QA 2026')`);
        assert.equal(await op('Acesso.resumo().expiraEm'), fim);
        assert.equal(await op('Acesso.resumo().estado'), 'bloqueado');
        await run(`Acesso.administrar('renovar', 'Administrador QA 2026')`);
        await op('TelaAcesso.reavaliar()');
        assert.ok(await op('Acesso.resumo().expiraEm') >= fim);
        assert.equal(await op('Acesso.resumo().estado'), 'ativo');
        await op(mover('entrada'));
        await operador.call('Page.reload');
        await until(() => op('document.body?.hasAttribute("data-painel-bloqueado")').catch(() => false), 'reload bloqueia sessão');
        await until(() => op('typeof Acesso !== "undefined" && Acesso.sessao() === null').catch(() => false), 'sessão somente em memória');
        await run(`Acesso.administrar('senha', 'Administrador QA 2026', 'Nova senha administrativa QA')`);
        await assert.rejects(run(`Acesso.entrar('admin', 'Administrador QA 2026')`), /senha inválidos/);
        const prazoOperacao = await run('Acesso.resumo().expiraEm');
        await click('#acesso-sair-admin');
        await run(`(() => {
            document.getElementById('acesso-alternar').click();
            document.getElementById('acesso-codigo').value = ${JSON.stringify(codigo)};
            document.getElementById('acesso-senha').value = 'Nova senha administrador QA';
            document.getElementById('acesso-form').requestSubmit();
        })()`);
        await waitFor('document.getElementById("acesso-grupo-codigo").hidden', 'recuperação da senha do administrador');
        await entrarPerfil(run, 'admin', 'Nova senha administrador QA');
        assert.equal(await run('Acesso.resumo().expiraEm'), prazoOperacao);
        // Reproduz a configuração v3 com senha antiga e prazo já vencido para o encarregado.
        const legado = `http://localhost:${server.address().port}/`;
        const prazoAntigo = Date.now() - 60_000;
        await call('Page.navigate', { url: legado + 'qa-fixture' });
        await waitFor('document.title === "QA fixture"', 'origem para atualização da versão anterior');
        await run(`new Promise((resolve, reject) => {
            const req = indexedDB.open('YamaguchiDB', 3);
            req.onupgradeneeded = () => {
                req.result.createObjectStore('configuracoes').put({
                    ultimoHorarioVisto: ${prazoAntigo},
                    perfis: {
                        admin: { versaoCredencial: 1, ativadoEm: 0, expiraEm: 2592000000 },
                        encarregado: {
                            versaoCredencial: 2, verificador: { hash: new Uint8Array(32) },
                            ativadoEm: ${prazoAntigo - 30 * 86_400_000}, expiraEm: ${prazoAntigo},
                        },
                    },
                }, 'controleAcesso');
            };
            req.onerror = () => reject(req.error);
            req.onsuccess = () => { req.result.close(); resolve(); };
        })`);
        await navigate(legado, 0);
        assert.equal(await run('abrirBanco().then(db => db.version)'), 6);
        assert.equal(await run('Acesso.resumo().expiraEm'), prazoAntigo);
        assert.equal(await run('Acesso.resumo().estado'), 'expirado');
        await assert.rejects(run('DB.adicionarFerramenta(DEMO_FERRAMENTAS[0])'), /somente leitura/);
        assert.deepEqual(operador.exceptions, []);
        assert.deepEqual(client.exceptions, []);
        console.log('PASS piloto: estoque, restauração concorrente, relógio, vencimento, exportações, recuperação, renovação e migração');
    }

    async function testarAcessibilidade() {
        await call('Network.emulateNetworkConditions', {
            offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
        });
        await call('Emulation.clearDeviceMetricsOverride');
        await call('Page.navigate', { url: 'chrome://settings/appearance' });
        await waitFor('typeof chrome.settingsPrivate?.setDefaultZoom === "function"', 'browser zoom preference');
        await run('new Promise(resolve => chrome.settingsPrivate.setDefaultZoom(2, resolve))');
        assert.equal(await run('new Promise(resolve => chrome.settingsPrivate.getDefaultZoom(resolve))'), 2);
        await navigate(page, 9);
        const backup = await run('DB.exportarDados()');
        assert.equal(await run('devicePixelRatio'), 2);

        const press = async (key, code = key, windowsVirtualKeyCode) => {
            const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined;
            await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text });
            await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
        };
        const focusId = () => run('document.activeElement.id');
        const ax = async (role, name) => {
            const { nodes } = await call('Accessibility.getFullAXTree');
            const esperado = name.toLocaleLowerCase('pt-BR');
            return nodes.filter(node => !node.ignored && node.role?.value === role &&
                node.name?.value?.trim().toLocaleLowerCase('pt-BR') === esperado);
        };
        const assertFits = async label => {
            const dims = await run('({ width: document.documentElement.clientWidth, content: document.documentElement.scrollWidth })');
            assert.ok(dims.content <= dims.width, `${label} at 200%: ${JSON.stringify(dims)}`);
        };
        const abrirComTeclado = async nome => {
            await run('document.getElementById("btn-hamburger").focus()');
            await press(' ', 'Space', 32);
            await waitFor('document.getElementById("btn-hamburger").getAttribute("aria-expanded") === "true"', 'open menu with Space');
            assert.equal(await run('document.querySelector("main").inert'), true);
            await press('Tab', 'Tab', 9);
            await waitFor('document.querySelector(".sidebar-nav").contains(document.activeElement)', 'Tab enters the open menu');
            await waitFor(`(() => {
                const destino = document.querySelector('[data-page="${nome}"]');
                destino.focus({ preventScroll: true });
                return document.activeElement === destino;
            })()`, `foco no item de menu ${nome}`);
            await press('Enter', 'Enter', 13);
            try {
                await waitFor('document.activeElement.id === "topbar-title"', `foco no título de ${nome}`);
            } catch (erro) {
                const estado = await run(`({ foco: document.activeElement.outerHTML.slice(0, 200),
                    pagina: App.paginaAtual, menu: document.getElementById('btn-hamburger').getAttribute('aria-expanded'),
                    bloqueado: document.querySelector('main').inert })`);
                throw new Error(`${erro.message}: ${JSON.stringify(estado)}`, { cause: erro });
            }
            assert.equal(await run('document.querySelector("main").inert'), false);
        };

        await run('document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute("tabindex")');
        await press('Tab', 'Tab', 9);
        assert.equal(await focusId(), 'skip-content');
        await press('Enter', 'Enter', 13);
        assert.equal(await focusId(), 'topbar-title');
        assert.equal((await ax('heading', 'Visão Geral')).length, 1);
        assert.equal((await ax('navigation', 'Navegação principal')).length, 0);
        assert.equal((await ax('table', 'Últimas Movimentações')).length, 1);
        await assertFits('Visão Geral');
        assert.ok(await run('document.getElementById("topbar-date").getBoundingClientRect().height > 0'));
        await run('document.getElementById("btn-hamburger").focus()');
        await press('Enter', 'Enter', 13);
        await waitFor('document.getElementById("btn-hamburger").getAttribute("aria-expanded") === "true"', 'keyboard-open menu');
        await until(async () => (await ax('navigation', 'Navegação principal')).length === 1, 'menu exposed to assistive technology');
        await escape();
        assert.equal(await focusId(), 'btn-hamburger');

        await abrirComTeclado('ferramentas');
        await waitFor('document.querySelector("#ferramentas-tbody button")', 'tools at 200%');
        await assertFits('Ferramentas');
        assert.equal((await ax('table', 'Ferramentas cadastradas')).length, 1);
        await run('document.getElementById("btn-nova-ferramenta").focus()');
        await press('Enter', 'Enter', 13);
        assert.equal(await focusId(), 'fer-codigo');
        assert.equal((await ax('dialog', 'Nova Ferramenta')).length, 1);
        const doc = await call('DOM.getDocument');
        const { nodeId } = await call('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fer-codigo' });
        const { nodes: codigoAX } = await call('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
        assert.equal(codigoAX[0].name.value.trim().toLocaleLowerCase('pt-BR'), 'código');
        await press('Tab', 'Tab', 9);
        assert.equal(await focusId(), 'fer-nome');
        await escape();
        assert.equal(await focusId(), 'btn-nova-ferramenta');

        await abrirComTeclado('emuso');
        await waitFor('document.querySelector("#emuso-tbody td")', 'open checkouts at 200%');
        await assertFits('Em Uso');
        await abrirComTeclado('movimentos');
        await waitFor('document.getElementById("mov-ferramenta").options.length > 1', 'movement controls at 200%');
        await assertFits('Movimentos');
        assert.equal((await ax('group', 'Tipo de movimento')).length, 1);
        const [saida] = await ax('radio', 'Saída');
        assert.ok(saida.properties.some(p => p.name === 'checked' && p.value.value === 'true'));
        await run('document.querySelector("input[name=mov-tipo]:checked").focus()');
        await press('ArrowRight', 'ArrowRight', 39);
        assert.equal((await ax('textbox', 'Máquina Destino')).length, 0);

        await abrirComTeclado('bi');
        await waitFor('document.querySelector("#bi-heatmap-horas li")', 'hourly activity at 200%');
        assert.equal((await ax('list', 'Atividade por Hora do Dia (Heatmap)')).length, 1);
        const meiaNoite = await text('#bi-heatmap-horas li:first-child .sr-only');
        assert.match(meiaNoite, /^00:00, \d+ movimentos?$/);
        assert.equal((await ax('StaticText', meiaNoite)).length, 1);
        await assertFits('Analytics');

        const ferramenta = backup.ferramentas[0];
        const muitasLinhas = Array.from({ length: 31 }, (_, idx) => ({
            id: idx + 1,
            ferramenta_id: ferramenta.id,
            ferramenta_nome: ferramenta.nome,
            ferramenta_codigo: ferramenta.codigo,
            tipo: 'entrada',
            natureza: 'reposicao',
            quantidade: 1,
            responsavel: 'Operador QA',
            data_movimento: backup.exportado_em,
        }));
        await restaurarDireto({
            ...backup,
            ferramentas: [{ ...ferramenta, qtd_atual: ferramenta.qtd_atual + muitasLinhas.length }],
            movimentos: muitasLinhas,
        });
        await abrirComTeclado('relatorios');
        await waitFor('document.querySelector("#rel-paginacao [data-acao=proximo]")', 'report pagination at 200%');
        await assertFits('Relatórios');
        assert.equal((await ax('navigation', 'Páginas do histórico')).length, 1);
        await run('document.querySelector("#rel-paginacao [data-acao=proximo]").focus()');
        await press('Enter', 'Enter', 13);
        assert.equal(await run('document.activeElement.dataset.acao'), 'proximo');
        assert.equal(await run('document.querySelector("#rel-paginacao [aria-current]").textContent'), '2');
        await press('Enter', 'Enter', 13);
        assert.equal(await run('document.activeElement.getAttribute("aria-current")'), 'page');
        await set('rel-busca', 'SEM RESULTADO');
        await click('#btn-exportar-csv');
        assert.equal(await text('#avisos-painel [role=alert]'), 'Nenhum dado para exportar.');
        assert.equal((await ax('StaticText', 'Nenhum dado para exportar.')).length, 1);

        const luminance = color => {
            const rgb = color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number);
            const linear = rgb.map(value => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
        };
        for (const tema of ['light', 'dark']) {
            await run(`aplicarTema('${tema}')`);
            await delay(300);
            const cores = await run(`[
                ['#topbar-title', '.topbar'],
                ['#topbar-subtitle', '.topbar'],
                ['#btn-exportar-csv', '#btn-exportar-csv']
            ].map(([texto, fundo]) => {
                const bg = document.querySelector(fundo);
                const corDeFundo = getComputedStyle(bg).backgroundColor;
                return [texto, getComputedStyle(document.querySelector(texto)).color,
                    corDeFundo === 'rgba(0, 0, 0, 0)' ? getComputedStyle(bg.closest('.panel')).backgroundColor : corDeFundo];
            })`);
            for (const [elemento, fg, bg] of cores) {
                const [escuro, claro] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
                assert.ok((claro + 0.05) / (escuro + 0.05) >= 4.5, `${elemento} contrast in ${tema}: ${fg} on ${bg}`);
            }
        }
        console.log('PASS 200% real browser zoom, six screens, keyboard focus, accessible names and sampled contrast');
        // Restaurar o backup vazio não reinicia a sequência de IDs do IndexedDB.
        await run(`(async () => {
            (await abrirBanco()).close();
            await new Promise((resolve, reject) => {
                const exclusao = indexedDB.deleteDatabase(DB_NAME);
                exclusao.onsuccess = () => resolve();
                exclusao.onerror = () => reject(exclusao.error);
                exclusao.onblocked = () => reject(new Error('Banco de teste ainda aberto.'));
            });
        })()`);
        await call('Page.navigate', { url: 'chrome://settings/appearance' });
        await waitFor('typeof chrome.settingsPrivate?.setDefaultZoom === "function"', 'reset browser zoom');
        await run('new Promise(resolve => chrome.settingsPrivate.setDefaultZoom(1, resolve))');
    }

    async function conferirEntregaCompra(botao, codigo, nome, quantidade, { fornecedor = '', edicao } = {}) {
        const dialogo = 'document.getElementById("modal-solicitacao-compra")';
        await call('Page.bringToFront');
        await click(botao);
        await waitFor(`${dialogo}.open`, 'solicitação aberta');
        const campo = 'document.getElementById("solicitacao-compra-quantidade")';
        assert.deepEqual(await run(`({ valor: ${campo}.value, obrigatorio: ${campo}.required })`), { valor: '', obrigatorio: false });
        const campoFornecedor = 'document.getElementById("solicitacao-compra-fornecedor")';
        assert.deepEqual(await run(`({ valor: ${campoFornecedor}.value, obrigatorio: ${campoFornecedor}.required })`),
            { valor: fornecedor, obrigatorio: false });
        if (edicao !== undefined) await set('solicitacao-compra-fornecedor', edicao);
        if (quantidade !== undefined) {
            for (const invalida of ['0', '-1', '1.5']) {
                await set('solicitacao-compra-quantidade', invalida);
                await click('#solicitacao-compra-copiar');
                assert.match(await text('#solicitacao-compra-status'), /quantidade inteira maior que zero/);
                assert.equal(await run(`document.activeElement === ${campo}`), true);
            }
            await set('solicitacao-compra-quantidade', String(quantidade));
        }
        const conteudo = await text('#solicitacao-compra-texto');
        assert.ok(conteudo.startsWith(`Código: ${codigo}\nNome: ${nome}\nQuantidade solicitada: ${quantidade ?? '______'} `));
        const fornecedorFinal = (edicao ?? fornecedor).trim();
        assert.deepEqual(conteudo.split('\n').filter(linha => linha.startsWith('Fornecedor')),
            fornecedorFinal ? [`Fornecedor: ${fornecedorFinal}`] : []);
        assert.equal(await run(`(() => {
            const corpo = document.getElementById('solicitacao-compra-texto');
            return corpo.scrollWidth <= corpo.clientWidth;
        })()`), true);
        await run(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: async texto => { window.textoCopiado = texto; }
        } })`);
        await click('#solicitacao-compra-copiar');
        await waitFor('document.getElementById("solicitacao-compra-status").textContent === "Texto copiado."', 'cópia confirmada');
        assert.equal(await run('window.textoCopiado'), `Formulário de Solicitação de Compra\n\n${conteudo}`);
        await run(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: async () => { throw new Error('Cópia bloqueada no teste'); }
        } })`);
        await click('#solicitacao-compra-copiar');
        await waitFor('getSelection().toString().includes("Formulário de Solicitação de Compra")', 'seleção para cópia manual');
        assert.ok((await run('getSelection().toString()')).includes(conteudo));
        await run('delete navigator.clipboard');
        await run('window.imprimirOriginal = window.print; window.imprimirAcionado = false; window.print = () => { window.imprimirAcionado = true; }');
        await click('#solicitacao-compra-imprimir');
        assert.equal(await run('window.imprimirAcionado'), true);
        await run('window.print = window.imprimirOriginal');
        await call('Emulation.setEmulatedMedia', { media: 'print' });
        assert.equal(await run('getComputedStyle(document.querySelector("main")).display'), 'none');
        assert.equal(await run('getComputedStyle(document.querySelector("#modal-solicitacao-compra .modal-footer")).display'), 'none');
        assert.equal(await text('#solicitacao-compra-texto'), conteudo);
        const { data } = await call('Page.printToPDF', { printBackground: true });
        assert.equal(Buffer.from(data, 'base64').subarray(0, 5).toString(), '%PDF-');
        await call('Emulation.setEmulatedMedia', { media: '' });
        await escape();
        await waitFor(`!${dialogo}.open && !document.getElementById("solicitacao-compra-texto").textContent`, 'fechamento e limpeza');
        assert.equal(await run(`${campoFornecedor}.value`), '');
        assert.equal(await run(`document.activeElement === document.querySelector(${JSON.stringify(botao)})`), true);
        return conteudo;
    }

    if (process.argv.includes('--backup-automatico-only')) {
        const host = `http://127.0.0.1:${server.address().port}/`;
        await navigate(host, 9);
        await click('[data-page=relatorios]');
        await waitFor('DB.lerEstadoBackupAutomatico().then(e => e.local?.revisao === e.revisao && e.revisao > 0)', 'cópia automática da base');
        await run(`window.showDirectoryPicker = undefined; BackupAutomatico.agendar(0)`);
        await waitFor('document.querySelector("#backup-status").textContent.includes("indisponível")', 'fallback sem seletor');
        await click('#backup-baixar-local');
        const exportado = await until(async () => (await readdir(downloads)).find(n =>
            n.startsWith('yamaguchi_copia_local_') && n.endsWith('.json')), 'download local concluído');
        assert.equal(JSON.parse(await readFile(join(downloads, exportado), 'utf8')).ferramentas.length, 9);

        // Substitui apenas o seletor nativo. Handles, IndexedDB e streams são reais no OPFS de teste.
        await run(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); BackupAutomatico.agendar(0)`);
        await waitFor('!document.querySelector("#backup-escolher").hidden', 'seletor habilitado');
        await click('#backup-escolher');
        await waitFor('DB.lerEstadoBackupAutomatico().then(e => e.ultimo?.revisao === e.revisao)', 'primeiro arquivo na pasta');
        const primeiro = await run('DB.lerEstadoBackupAutomatico().then(e => e.ultimo)');
        assert.match(primeiro.nome, /^yamaguchi_auto_.*\.json$/);
        await run(`(async () => {
            const { destino, ultimo } = await DB.lerEstadoBackupAutomatico();
            const { pasta } = destino;
            await pasta.getFileHandle('zero.JSON', { create: true });
            const temporario = await pasta.getFileHandle('interrompido.json.2.crswap', { create: true });
            const fluxo = await temporario.createWritable();
            await fluxo.write('Temporário de teste');
            await fluxo.close();
            await pasta.getDirectoryHandle('subpasta.json', { create: true });
            const atual = await (await pasta.getFileHandle(ultimo.nome)).getFile();
            const outra = await (await pasta.getFileHandle('copia-avulsa.json', { create: true })).createWritable();
            await outra.write(atual);
            await outra.close();
            BackupAutomatico.agendar(0);
        })()`);
        await waitFor('document.querySelector("#backup-residuos-lista").children.length === 2', 'classificação de JSON vazio e temporário numerado');
        assert.deepEqual(await run(`Array.from(document.querySelector('#backup-residuos-lista').children, item => item.textContent)`),
            ['Temporário .crswap · interrompido.json.2.crswap', 'JSON vazio · zero.JSON']);
        assert.deepEqual(await run(`(async () => {
            const { destino, ultimo } = await DB.lerEstadoBackupAutomatico();
            const valido = await (await destino.pasta.getFileHandle(ultimo.nome)).getFile();
            return Promise.all([
                lerBackupJSON(new File([], 'zero.JSON')).catch(erro => erro.message),
                lerBackupJSON(new File([valido], 'interrompido.json.crswap')).catch(erro => erro.message)
            ]);
        })()`), [
            'O arquivo JSON está vazio. Selecione um backup completo.',
            'O arquivo .crswap é temporário. Selecione um backup JSON completo.',
        ]);

        const saldoAnterior = await run(`(async () => {
            const ferramenta = (await DB.listarFerramentas()).find(f => f.codigo === 'FRE-001');
            await DB.adicionarMovimento({ ferramenta_id: ferramenta.id, tipo: 'entrada', quantidade: 2,
                responsavel: 'QA', referencia: 'QA-BACKUP' }, { ferramentaOriginal: ferramenta });
            await DB.adicionarSolicitacaoCompra({ item: 'Item QA', quantidade: 3, maquina: 'CNC', prioridade: 'normal' });
            BackupAutomatico.agendar(0);
            return ferramenta.qtd_atual;
        })()`);
        await waitFor('DB.lerEstadoBackupAutomatico().then(e => e.local?.revisao === e.revisao && e.ultimo.revisao < e.revisao)', 'pendência externa após o movimento');
        await waitFor('document.querySelector("#backup-status").textContent.includes("pendente")', 'status de revisão pendente');

        await run(`window.permissaoOriginal = FileSystemHandle.prototype.queryPermission;
            FileSystemHandle.prototype.queryPermission = async () => 'prompt';
            BackupAutomatico.agendar(0)`);
        await waitFor('!document.querySelector("#backup-autorizar").hidden', 'permissão perdida');
        assert.deepEqual(await run('DB.lerEstadoBackupAutomatico().then(e => e.ultimo)'), primeiro);
        await run(`FileSystemHandle.prototype.queryPermission = window.permissaoOriginal;
            window.fecharOriginal = FileSystemWritableFileStream.prototype.close;
            FileSystemWritableFileStream.prototype.close = async () => { throw new DOMException('Interrupção QA', 'AbortError'); };
            BackupAutomatico.agendar(0)`);
        await waitFor('!document.querySelector("#backup-agora").hidden', 'tentativa após recuperar a permissão');
        await click('#backup-agora');
        await waitFor('document.querySelector("#backup-status").textContent.includes("Não foi possível confirmar")', 'falha antes de concluir o arquivo');
        assert.deepEqual(await run('DB.lerEstadoBackupAutomatico().then(e => e.ultimo)'), primeiro);
        await run('FileSystemWritableFileStream.prototype.close = window.fecharOriginal');

        await click('#backup-agora');
        await waitFor('DB.lerEstadoBackupAutomatico().then(e => e.ultimo?.revisao === e.revisao)', 'publicação após falha');
        const { dados, texto: jsonAutomatico, nome: nomeAutomatico } = await run(`(async () => {
            const { destino, ultimo } = await DB.lerEstadoBackupAutomatico();
            const arquivo = await (await destino.pasta.getFileHandle(ultimo.nome)).getFile();
            return { dados: await lerBackupJSON(arquivo), texto: await arquivo.text(), nome: ultimo.nome };
        })()`);
        assert.equal(dados.versao, '1.3');
        assert.equal(dados.movimentos[0].referencia, 'QA-BACKUP');
        assert.equal(dados.ferramentas.find(f => f.codigo === 'FRE-001').qtd_atual, saldoAnterior + 2);
        assert.equal(dados.solicitacoes[0].item, 'Item QA');

        await recarregarComLogin();
        await click('[data-page=relatorios]');
        await waitFor('document.querySelector("#backup-status").textContent.includes("Último arquivo automático confirmado")', 'pasta e status após reabrir');
        const estadoReaberto = await run(`DB.lerEstadoBackupAutomatico().then(({ destino, ultimo, revisao }) => ({
            pasta: destino.pasta.name, ultimo, revisao
        }))`);
        assert.equal(estadoReaberto.pasta, 'Yamaguchi Backups');
        assert.equal(estadoReaberto.ultimo.revisao, estadoReaberto.revisao);

        await call('Page.navigate', { url: host + 'qa-fixture' });
        const abaTurno = await (await fetch(endpoint + '/json/new?' + host, { method: 'PUT' })).json();
        const turno = await connect(abaTurno);
        clients.push(turno);
        await entrarComoEncarregado(turno.evaluate);
        await turno.evaluate(`DB.listarFerramentas().then(fs => DB.adicionarMovimento({
            ferramenta_id: fs.find(f => f.codigo === 'FRE-001').id, tipo: 'entrada',
            quantidade: 1, responsavel: 'QA', referencia: 'QA-FECHAMENTO'
        }))`);
        const fechamento = await call('Target.closeTarget', { targetId: abaTurno.id });
        assert.equal(fechamento.success, true);
        await navigate(host, 9);
        await waitFor('DB.lerCopiaLocalBackup().then(c => JSON.parse(c.texto).movimentos.some(m => m.referencia === "QA-FECHAMENTO"))',
            'revisão recuperada após fechar a última aba do painel');
        await click('[data-page=relatorios]');
        await waitFor('!document.querySelector("#backup-desvincular").hidden', 'pasta ainda configurada');
        await click('#backup-desvincular');
        await waitFor('DB.lerEstadoBackupAutomatico().then(e => e.destino === null)', 'pasta desvinculada');
        await waitFor('document.getElementById("backup-residuos").hidden', 'lista de resíduos oculta após desvincular');
        assert.equal(await run(`navigator.storage.getDirectory().then(r => r.getDirectoryHandle('Yamaguchi Backups'))
            .then(p => p.getFileHandle(${JSON.stringify(primeiro.nome)})).then(a => a.getFile()).then(a => a.size)`), primeiro.tamanho);
        assert.deepEqual(await run(`(async () => {
            const pasta = await (await navigator.storage.getDirectory()).getDirectoryHandle('Yamaguchi Backups');
            const ler = async nome => (await (await pasta.getFileHandle(nome)).getFile()).text();
            return [await ler('zero.JSON'), await ler('interrompido.json.2.crswap'),
                (await ler('copia-avulsa.json')) === (await ler(${JSON.stringify(primeiro.nome)}))];
        })()`), ['', 'Temporário de teste', true]);

        await call('Network.enable');
        await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
        await navigate(page, 0);
        await click('[data-page=relatorios]');
        await waitFor('!document.querySelector("#btn-exportar-csv").disabled', 'relatórios do destino offline');
        await run(`(() => {
            const transferencia = new DataTransfer();
            transferencia.items.add(new File([${JSON.stringify(jsonAutomatico)}], ${JSON.stringify(nomeAutomatico)}, { type: 'application/json' }));
            const input = document.getElementById('input-importar');
            input.files = transferencia.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await waitFor('document.querySelector("#confirm-btn").closest("dialog").open', 'confirmação do JSON automático');
        await click('#confirm-btn');
        await waitFor('DB.lerInventario().then(d => d.ferramentas.length === 9)', 'restauração automática no destino offline');
        assert.deepEqual(await run('DB.lerInventario(false, true)'), {
            ferramentas: dados.ferramentas, movimentos: dados.movimentos, solicitacoes: dados.solicitacoes,
        });
        console.log('PASS backup automático: fallback, permissão, falha na escrita, fechamento, retomada, desvínculo e restauração offline');
    } else if (process.argv.includes('--solicitacao-only')) {
        await call('Network.enable');
        await call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
        await navigate(page, 0);
        assert.equal(await run('navigator.onLine'), false);
        assert.equal(await run('document.querySelectorAll(".alerta-estoque button").length'), 0);
        const nome = 'Fresa Ø & ' + 'descrição longa '.repeat(16).trim();
        const ids = await run(`(async () => {
            const casos = [[0, 0], [0, 3], [1, 2], [2, 2], [3, 2]];
            const ids = [];
            for (const [i, [qtd_atual, qtd_minima]] of casos.entries()) {
                const cadastro = { ...DEMO_FERRAMENTAS[2],
                    codigo: '000' + i, nome: i === 0 ? ${JSON.stringify(nome)} : 'Ferramenta ' + i,
                    fornecedor: ['', 'Fornecedor de teste', '', '   '][i] ?? '', qtd_atual, qtd_minima };
                if (i === 2) delete cadastro.fornecedor;
                ids.push(await DB.adicionarFerramenta(cadastro));
            }
            await Dashboard.carregar();
            return ids;
        })()`);
        const botao = codigo => `.alerta-estoque button[aria-label="Gerar solicitação para ${codigo}"]`;
        assert.deepEqual(await run('Array.from(document.querySelectorAll(".alerta-estoque button"), botao => botao.getAttribute("aria-label"))'),
            ['0000', '0001', '0002', '0003'].map(codigo => `Gerar solicitação para ${codigo}`));
        const antes = await run('DB.lerInventario(true)');
        await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false });
        assert.equal(await conferirEntregaCompra(botao('0000'), '0000', nome),
            `Código: 0000\nNome: ${nome}\nQuantidade solicitada: ______ un`);
        assert.equal(await conferirEntregaCompra(botao('0000'), '0000', nome, 12),
            `Código: 0000\nNome: ${nome}\nQuantidade solicitada: 12 un`);
        const fornecedor = 'Fornecedor de teste';
        for (const edicao of [undefined, '  Comercial <A&B> Óleo  ', '', '   ', undefined]) {
            await conferirEntregaCompra(botao('0001'), '0001', 'Ferramenta 1', undefined, { fornecedor, edicao });
        }
        await conferirEntregaCompra(botao('0002'), '0002', 'Ferramenta 2', undefined, { edicao: 'Fornecedor avulso' });
        await conferirEntregaCompra(botao('0003'), '0003', 'Ferramenta 3');
        assert.deepEqual(await run('DB.lerInventario(true)'), antes);
        await call('Emulation.clearDeviceMetricsOverride');

        for (const campo of ['codigo', 'nome', 'qtd_atual', 'qtd_minima']) {
            const eTexto = ['codigo', 'nome'].includes(campo);
            for (const valor of (eTexto ? [undefined, null, '', '  ', 7] : [undefined, null, '', '0', -1, 0.5])) {
                await run(`window.obterOriginal ||= DB.obterFerramenta;
                    document.getElementById('toast-container').replaceChildren();
                    DB.obterFerramenta = async id => ({ ...(await window.obterOriginal(id)), ${campo}: ${JSON.stringify(valor)} });`);
                await click(botao('0000'));
                await waitFor('document.getElementById("toast-container").textContent.includes("Confira")', `campo inválido: ${campo}`);
                assert.equal(await run('document.getElementById("modal-solicitacao-compra").open'), false);
                assert.equal(await text('#solicitacao-compra-texto'), '');
            }
        }
        await run('DB.obterFerramenta = window.obterOriginal');
        assert.deepEqual(await run('DB.lerInventario(true)'), antes);

        const outra = await connect(await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json());
        clients.push(outra);
        await outra.call('Page.navigate', { url: page });
        await entrarPerfil(outra.evaluate, 'encarregado');
        await outra.evaluate(`DB.adicionarMovimento({ ferramenta_id: ${ids[0]}, tipo: 'entrada', quantidade: 1, responsavel: 'QA' })`);
        await click(botao('0000'));
        await waitFor('document.querySelectorAll(".alerta-estoque button").length === 3', 'reposição em outra aba');
        assert.equal(await run('document.getElementById("modal-solicitacao-compra").open'), false);
        await outra.evaluate(`DB.obterFerramenta(${ids[1]}).then(f => DB.excluirFerramenta(f, true))`);
        await click(botao('0001'));
        await waitFor('document.querySelectorAll(".alerta-estoque button").length === 2', 'exclusão em outra aba');
        await outra.evaluate(`DB.obterFerramenta(${ids[2]}).then(f => DB.atualizarFerramenta(f, { nome: 'Nome atualizado' }))`);
        await click(botao('0002'));
        await waitFor('document.getElementById("modal-solicitacao-compra").open', 'abertura após edição em outra aba');
        assert.match(await text('#solicitacao-compra-texto'), /Nome: Nome atualizado/);
        const fim = await run('Acesso.resumo().expiraEm');
        await run(`Date.now = () => ${fim}; TelaAcesso.reavaliar()`);
        assert.equal(await run('Acesso.resumo().estado'), 'expirado');
        await waitFor('!document.getElementById("modal-solicitacao-compra").open', 'fechamento pelo controle de acesso');
        const inventarioExpirado = await run('DB.lerInventario(true)');
        await conferirEntregaCompra(botao('0002'), '0002', 'Nome atualizado');
        assert.deepEqual(await run('DB.lerInventario(true)'), inventarioExpirado);
        console.log('PASS solicitação offline: limiar, dados inválidos, cópia manual, impressão, concorrência e inventário intacto');
    } else if (process.argv.includes('--pastilha-only')) {
        const { testarPastilhas } = await import('./pastilha-integridade.mjs');
        const url = `http://127.0.0.1:${server.address().port}/`;
        const conectar = async () => {
            const alvo = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
            const outra = await connect(alvo);
            clients.push(outra);
            return outra;
        };
        await testarPastilhas({ client, conectar, url });
    } else if (process.argv.some(arg => ['--pastilha-ui-only', '--pastilha-offline-only', '--pastilha-pwa-offline-only'].includes(arg))) {
        const { testarInterfacePastilhas, testarDevolucaoEmLote } = await import('./pastilha-interface.mjs');
        const arquivoOffline = process.argv.includes('--pastilha-offline-only');
        const pwa = process.argv.includes('--pastilha-pwa-offline-only');
        const offline = arquivoOffline || pwa;
        const host = `http://127.0.0.1:${server.address().port}/`;
        const escopo = new URL(pwaScope, host).href;
        if (pwa) {
            pwaRelease = 'pastilha-baseline';
            await navigate(escopo, 9);
            await waitFor('!!navigator.serviceWorker.controller', 'PWA 1.14 controla o posto de teste');
            assert.equal(await run('abrirBanco().then(db => db.version)'), 5);
            await run(`DB.listarFerramentas().then(fs => DB.adicionarMovimento({
                ferramenta_id: fs.find(f => f.codigo === 'INS-002').id, tipo: 'entrada',
                quantidade: 2, responsavel: 'QA antes da atualização', referencia: 'BASELINE-PWA',
            }))`);
            const anterior = await run('DB.lerInventario()');
            pwaRelease = 'pastilha-current';
            await run('navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true)');
            await waitFor('navigator.serviceWorker.getRegistration().then(r => !!r.waiting)', 'PWA 1.32 aguarda fechar abas');
            assert.equal(await run('abrirBanco().then(db => db.version)'), 5);
            await call('Page.navigate', { url: host + 'qa-fixture' });
            await waitFor(`caches.keys().then(ks => ks.includes('yamaguchi:${escopo}:1.32') && !ks.includes('yamaguchi:${escopo}:1.14'))`,
                'PWA 1.32 ativa e cache antigo removido');
            await call('Network.enable');
            await call('Network.emulateNetworkConditions', {
                offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
            });
            await navigate(escopo + '?rede=offline', 9);
            await waitFor('DB.lerCopiaLocalBackup().then(c => JSON.parse(c.texto).movimentos.some(m => m.referencia === "BASELINE-PWA"))',
                'backup automático da base migrada com a PWA offline');
            assert.equal(await run('abrirBanco().then(db => db.version)'), 6);
            assert.deepEqual(await run('DB.lerInventario()'), anterior);
            const critico = anterior.ferramentas.find(f => f.qtd_atual <= f.qtd_minima);
            await conferirEntregaCompra(`.alerta-estoque button[aria-label="Gerar solicitação para ${critico.codigo}"]`,
                critico.codigo, critico.nome, 12, { fornecedor: critico.fornecedor?.trim() ?? '' });
            assert.deepEqual(await run('DB.lerInventario()'), anterior);
            console.log('PASS pacote real PWA 1.14 → 1.32: espera, ativação, migração v5 → v6 e backup offline da base');
        }
        if (arquivoOffline) {
            await call('Network.enable');
            await call('Network.emulateNetworkConditions', {
                offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
            });
        }
        if (!pwa) await navigate(arquivoOffline ? page : host, 9);
        try {
            const baixarCSV = async () => {
                const anteriores = await readdir(downloads);
                await click('#btn-exportar-csv');
                const nome = await until(async () => (await readdir(downloads)).find(n =>
                    n.startsWith('yamaguchi_historico_') && n.endsWith('.csv') && !anteriores.includes(n)), 'CSV de devoluções');
                return readFile(join(downloads, nome), 'utf8');
            };
            await testarInterfacePastilhas({ run, call, click, set, text, waitFor, escape, baixarCSV });
            await testarDevolucaoEmLote({ run, click, set, text, waitFor });
            if (offline) {
                assert.equal(await run('navigator.onLine'), false);
                const antes = await run('DB.lerInventario()');
                await recarregarComLogin();
                assert.deepEqual(await run('DB.lerInventario()'), antes);
                console.log(`PASS ${pwa ? 'PWA atualizada' : 'arquivo local'} offline: inventário e histórico idênticos após recarga`);
                const { testarSolicitacoesFaltantes } = await import('./solicitacoes-faltantes.mjs');
                await testarSolicitacoesFaltantes({ run, call, click, set, text, waitFor, recarregarComLogin });
            }
        } catch (erro) {
            if (client.exceptions.length) console.error(client.exceptions.map(ex => ex.exception?.description ?? ex.text));
            throw erro;
        }
    } else if (process.argv.includes('--pastilha-bi-only')) {
        const { testarAnalyticsPastilhas } = await import('./pastilha-analytics-browser.mjs');
        await navigate(`http://127.0.0.1:${server.address().port}/`, 9);
        await call('Network.enable');
        await call('Network.emulateNetworkConditions', {
            offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
        });
        const baixarCsvBI = async seletor => {
            const anteriores = await readdir(downloads);
            await click(seletor);
            const nome = await until(async () => (await readdir(downloads)).find(n =>
                n.startsWith('yamaguchi_bi_') && n.endsWith('.csv') && !anteriores.includes(n)), 'CSV do Analytics');
            return readFile(join(downloads, nome), 'utf8');
        };
        await testarAnalyticsPastilhas({ run, call, set, text, waitFor, baixarCsvBI });
    } else if (process.argv.includes('--industrial-only')) {
        const url = `http://127.0.0.1:${server.address().port}/`;
        await navigate(url, 0);
        const alvo = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
        const outra = await connect(alvo);
        clients.push(outra);
        await outra.call('Page.navigate', { url });
        await entrarComoEncarregado(outra.evaluate);
        const id = await run('DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], tipo: "fresa", codigo: "QA-INDUSTRIAL", qtd_atual: 10 })');
        const movimento = (tipo, b) => `DB.adicionarMovimento({
            ferramenta_id: ${id}, tipo: ${JSON.stringify(tipo)}, responsavel: "QA", ...${JSON.stringify(b)}
        })`;
        const ler = () => run(`DB.lerInventario().then(d => ({
            saldo: d.ferramentas.find(f => f.id === ${id}).qtd_atual,
            abertas: calcularSaidasAbertas(d.movimentos).map(m => [m.id, m.quantidade]),
            movimentos: d.movimentos
        }))`);
        const a = await run(movimento('saida', { quantidade: 3, referencia: 'RET-A', maquina_destino: 'A' }));
        const b = await run(movimento('saida', { quantidade: 2, referencia: 'RET-B', maquina_destino: 'B' }));
        await run(movimento('entrada', { quantidade: 2, referencia: 'COMPRA' }));
        assert.deepEqual((await ler()).abertas, [[a, 3], [b, 2]]);
        await assert.rejects(run(movimento('entrada', { quantidade: 3, saida_id: b })), /excede/);
        await run(movimento('entrada', { quantidade: 1, saida_id: b, data_movimento: '2000-01-01T00:00:00.000Z', referencia: 'DEV-B1' }));
        assert.deepEqual((await ler()).abertas, [[a, 3], [b, 1]]);
        await run('navegarPara("emuso")');
        await waitFor(`document.querySelector('[data-saida-id="${b}"]')`, 'retirada B');
        await click(`[data-saida-id="${b}"]`);
        assert.equal(await run('document.getElementById("confirm-referencia") === null'), true);
        await set('confirm-quantidade-valor', '2');
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), true);
        await set('confirm-quantidade-valor', '1');
        await click('#confirm-btn');
        await waitFor('document.getElementById("modal-input-texto").open', 'responsável pela devolução');
        await set('modal-input-field', 'Operador QA');
        await click('#modal-input-ok');
        await waitFor(`DB.listarMovimentos().then(ms => ms.some(m => m.saida_id === ${b} && m.referencia === undefined))`, 'devolução da segunda unidade de B');
        assert.deepEqual((await ler()).abertas, [[a, 3]]);
        console.log('PASS reposição mantém retiradas, devolução parcial vinculada a B, excesso recusado e horário anterior à saída');

        await assert.rejects(run(`DB.obterFerramenta(${id}).then(f => DB.atualizarFerramenta(f, { unidade: 'kg' }))`), /alterar a unidade/);
        await assert.rejects(run(`DB.obterFerramenta(${id}).then(f => DB.excluirFerramenta(f, true))`), /saídas em aberto/);
        const saldoAnterior = (await ler()).saldo;
        await run('navegarPara("ferramentas")');
        await waitFor('document.querySelector("[aria-label=\\"Editar QA-INDUSTRIAL\\"]")', 'editar cadastro industrial');
        await click('[aria-label="Editar QA-INDUSTRIAL"]');
        await waitFor('document.getElementById("overlay-ferramenta").open', 'cadastro industrial aberto');
        await set('fer-qtd-atual', '40');
        await click('#btn-salvar-fer');
        for (const valor of ['Operador QA', 'Contagem de bancada']) {
            await waitFor('document.getElementById("modal-input-texto").open', 'dados de auditoria do ajuste');
            await set('modal-input-field', valor);
            await click('#modal-input-ok');
        }
        await waitFor('!document.getElementById("overlay-ferramenta").open', 'ajuste salvo');
        const ajuste = (await ler()).movimentos.find(m => m.natureza === 'ajuste');
        assert.deepEqual([ajuste.saldo_anterior, ajuste.saldo_novo, ajuste.responsavel, ajuste.observacoes],
            [saldoAnterior, 40, 'Operador QA', 'Contagem de bancada']);
        assert.deepEqual((await ler()).abertas, [[a, 3]]);
        console.log('PASS ajuste audita saldo anterior/novo, responsável e motivo e preserva a retirada aberta');

        const resultados = await Promise.allSettled([
            run(movimento('saida', { quantidade: 1, referencia: ' FICHA-009 ' })),
            outra.evaluate(movimento('saida', { quantidade: 1, referencia: 'ficha-009' })),
        ]);
        assert.equal(resultados.filter(r => r.status === 'fulfilled').length, 1);
        assert.match(resultados.find(r => r.status === 'rejected').reason.message, /referência já foi registrada/);
        assert.equal((await ler()).saldo, 39);
        console.log('PASS duas abas, mesma referência normalizada, uma saída e um único débito');

        const envioPrematuro = await run(`(async () => {
            await navegarPara('movimentos');
            const form = document.getElementById('form-movimento');
            document.getElementById('mov-ferramenta').value = '${id}';
            document.getElementById('mov-quantidade').value = '1';
            document.getElementById('mov-responsavel').value = 'QA';
            await navegarPara('dashboard');
            const carregar = navegarPara('movimentos');
            const ativoNoEnvio = Boolean(App.pageControllers.movimentos);
            form.requestSubmit();
            const aviso = document.getElementById('toast-container').textContent;
            await carregar;
            return { ativoNoEnvio, aviso, mesmaPagina: location.href === ${JSON.stringify(url)} };
        })()`);
        assert.equal(envioPrematuro.ativoNoEnvio, false);
        assert.equal(envioPrematuro.mesmaPagina, true);
        assert.match(envioPrematuro.aviso, /Aguarde a atualização/);
        assert.equal((await ler()).saldo, 39);
        console.log('PASS envio durante reabertura avisa, conserva formulário e não navega nem altera o saldo');

        await run('navegarPara("relatorios")');
        await waitFor('App.pageControllers.relatorios', 'relatórios prontos');
        await run(`(() => {
            const arquivo = new File([JSON.stringify({
                versao: '1.0', exportado_em: new Date().toISOString(), ferramentas: [], movimentos: [],
            })], 'vazio-legado.json');
            void Relatorios.importarJSON(arquivo);
        })()`);
        await waitFor('document.getElementById("modal-confirm").open', 'validação da cópia antes de substituir');
        await call('Page.setDownloadBehavior', { behavior: 'deny' });
        await click('#confirm-backup');
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), true);
        await run(`(() => {
            const input = document.getElementById('confirm-backup-verificado');
            const arquivos = new DataTransfer();
            arquivos.items.add(new File(['{}'], 'copia-incorreta.json'));
            input.files = arquivos.files;
            input.dispatchEvent(new Event('change'));
        })()`);
        await waitFor('document.getElementById("confirm-backup-status").textContent.includes("não corresponde")', 'arquivo incorreto recusado');
        assert.equal(await run('document.getElementById("confirm-btn").disabled'), true);
        assert.equal((await ler()).saldo, 39);
        await call('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
        await conferirSalvaguarda();
        await click('#confirm-btn');
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'restauração conferida');
        assert.deepEqual(await run('DB.lerInventario()'), { ferramentas: [], movimentos: [] });
        console.log('PASS download bloqueado e arquivo errado impedem sobrescrita; cópia correta permite restaurar backup legado');
    } else if (process.argv.includes('--pilot-only')) {
        await testarPiloto();
    } else if (!process.argv.includes('--operational-only')) {
        await testarAcessibilidade();
    }
    if (!process.argv.some(arg => ['--backup-automatico-only', '--solicitacao-only', '--pilot-only', '--accessibility-only', '--industrial-only', '--pastilha-only', '--pastilha-ui-only', '--pastilha-offline-only', '--pastilha-pwa-offline-only', '--pastilha-bi-only'].includes(arg))) {
        await navigate(page, 9);
        assert.equal(await run('DB.lerInventario().then(d => d.movimentos.length)'), 0);
        assert.equal(await run('DB.listarFerramentas().then(f => f.find(f => f.codigo === "INS-001").qtd_atual)'), 24);
        assert.equal(await run('Chart.version'), '4.4.0');

        await click('[data-page=ferramentas]');
        await waitFor('document.querySelectorAll("#ferramentas-tbody tr button").length > 0', 'tools');
        await click('#btn-nova-ferramenta');
        await set('fer-codigo', 'QA-01');
        await escape();
        await waitFor('document.getElementById("modal-confirm").open', 'discard confirmation');
        await escape();
        await waitFor('!document.getElementById("modal-confirm").open', 'cancel discard');
        assert.equal(await run('document.getElementById("overlay-ferramenta").open'), true);
        await set('fer-nome', 'Fresa "Ø" QA');
        await set('fer-categoria', 'torno_cnc');
        await set('fer-tipo', 'fresa');
        await set('fer-qtd-min', '2');
        await set('fer-qtd-atual', '5');
        await set('fer-fornecedor', '=FORNECEDOR');
        await set('fer-custo', '0');
        await click('#btn-salvar-fer');
        await waitFor('document.querySelector("[aria-label=\'Editar QA-01\']")', 'new tool');
        const id = await run('DB.listarFerramentas().then(fs => fs.find(f => f.codigo === "QA-01").id)');
        await set('busca-ferramenta', 'QA-01');
        await click('[aria-label="Editar QA-01"]');
        await waitFor('document.getElementById("overlay-ferramenta").open', 'edit dialog');
        assert.equal(await run('document.getElementById("fer-custo").value'), '0');

        const move = (type, quantity, extra = '') => `DB.adicionarMovimento({
            ferramenta_id: ${id}, tipo: '${type}', quantidade: ${quantity}, responsavel: 'Cacá'
            ${extra}
        })`;
        await run(move('saida', 1));
        await set('fer-nome', 'Fresa "Ø" editada');
        await click('#btn-salvar-fer');
        await waitFor('!document.getElementById("overlay-ferramenta").open', 'saved dialog');
        assert.equal(await run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`), 4);
        assert.equal(await run('document.querySelectorAll("#ferramentas-tbody tr").length'), 1);
        await assert.rejects(run(`DB.obterFerramenta(${id}).then(({ id, ...ferramenta }) =>
            DB.adicionarFerramenta(ferramenta))`), /ConstraintError/);

        await click('[aria-label="Editar QA-01"]');
        await waitFor('document.getElementById("overlay-ferramenta").open', 'edit dialog for conflicting stock');
        await set('fer-qtd-atual', '12');
        await run(move('saida', 2));
        await click('#btn-salvar-fer');
        for (const valor of ['Cacá', 'Contagem']) {
            await waitFor('document.getElementById("modal-input-texto").open', 'audit adjustment');
            await set('modal-input-field', valor);
            await click('#modal-input-ok');
        }
        await waitFor('document.querySelector("#overlay-ferramenta .toast")?.textContent.includes("alterada")', 'stale edit warning');
        assert.equal(await run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`), 2);
        await escape();
        await waitFor('document.getElementById("modal-confirm").open', 'discard stale edit');
        await click('#confirm-btn');
        await waitFor('!document.getElementById("overlay-ferramenta").open', 'dismiss stale edit');

        const beforeAbort = await run('DB.listarMovimentos().then(ms => ms.length)');
        await assert.rejects(run(move('saida', 3)), /Estoque insuficiente/);
        await assert.rejects(run(move('outro', 1)), /Tipo de movimento inválido/);
        await assert.rejects(run(move('entrada', -1)), /quantidade inteira positiva/);
        await assert.rejects(run(move('entrada', 1, ", previsao_retorno: '2026-02-30'")), /Previsão de retorno inválida/);
        await assert.rejects(run(move('entrada', 1, ', id: 1')), /ConstraintError/);
        assert.equal(await run('DB.listarMovimentos().then(ms => ms.length)'), beforeAbort);
        assert.equal(await run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`), 2);
        assert.equal(await run(`Promise.allSettled([${move('saida', 2)}, ${move('saida', 2)}])
            .then(rs => rs.filter(r => r.status === 'fulfilled').length)`), 1);
        assert.equal(await run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`), 0);
        console.log('PASS portable demo, unsaved edits, concurrent stock, validation and atomic rollback');

        await click('[data-page=movimentos]');
        await waitFor(`document.querySelector('#mov-ferramenta option[value="${id}"]')`, 'movement options');
        await set('mov-ferramenta', String(id), 'change');
        await set('mov-quantidade', '1');
        await set('mov-responsavel', 'Cacá');
        assert.equal(await run('document.getElementById("mov-referencia")'), null);
        await set('mov-maquina', 'Ocultar na entrada');
        await set('mov-retorno', '2026-12-15');
        await click('input[name=mov-tipo][value=entrada]');
        await click('#btn-registrar-mov');
        await waitFor(`DB.obterFerramenta(${id}).then(f => f.qtd_atual === 1)`, 'entry commit');
        const entry = await run('DB.listarMovimentos(1).then(ms => ms[0])');
        assert.equal(entry.referencia, undefined);
        assert.equal(entry.maquina_destino, '');
        assert.equal(entry.previsao_retorno, '');
        assert.ok(Number(await text('#badge-alertas')) >= 1);

        await run(move('entrada', 1, ", data_movimento: '2000-01-02T01:30:00.000Z', maquina_destino: '=1+1', observacoes: 'Nota; \"A\"'"));
        await run(move('saida', 1, ', previsao_retorno: dataLocalISO()'));
        await click('[data-page=emuso]');
        await waitFor('document.querySelector("#emuso-tbody tr button")', 'open movements');
        assert.ok(await run('[...document.querySelectorAll("#emuso-tbody tr")].some(tr => tr.textContent.includes("Vence em 0d"))'));
        await run(`[...document.querySelectorAll('#emuso-tbody tr')].find(tr => tr.textContent.includes('QA-01')).querySelector('button').click()`);
        await click('#confirm-btn');
        await waitFor('document.getElementById("modal-input-texto").open', 'return contact');
        await set('modal-input-field', 'Cacá');
        await click('#modal-input-ok');
        await waitFor('DB.listarMovimentos(1).then(ms => ms[0].observacoes?.includes("Em Uso"))', 'return commit');

        await click('[data-page=bi]');
        await waitFor('Chart.getChart("bi-ctx-tendencia-30dias")', 'BI charts');
        await click('[data-page=dashboard]');
        await waitFor('Chart.getChart("grafico-movimentos")', 'dashboard');
        await click('[data-page=bi]');
        await waitFor('DashboardBI.estado.metricas?.kpis.total_ferramentas === 10', 'current BI metrics');
        assert.equal(await run('Object.keys(Chart.instances).length'), 4);
        console.log('PASS movement UI, due dates, returns and Analytics re-entry');

        await click('[data-page=relatorios]');
        await waitFor('document.querySelector("#rel-tbody td.font-mono")', 'history');
        await run(`(() => {
            const listar = DB.listarMovimentos;
            const espera = new Promise(resolve => { window.liberarHistorico = resolve; });
            DB.listarMovimentos = async (...args) => {
                await espera;
                DB.listarMovimentos = listar;
                return listar(...args);
            };
            void Relatorios.carregar();
        })()`);
        assert.equal(await run('document.getElementById("btn-exportar-csv").disabled'), true,
            'o histórico anterior não pode ser exportado durante a recarga');
        await run('window.liberarHistorico()');
        await waitFor('!document.getElementById("btn-exportar-csv").disabled', 'exportação do histórico pronta');
        await set('rel-data-ini', '2000-01-01', 'change');
        await set('rel-data-fim', '2000-01-01', 'change');
        assert.match(await text('#rel-count'), /^1 registro/);
        await set('rel-data-ini', '2000-01-02', 'change');
        assert.match(await text('#rel-count'), /data inicial/);
        await set('rel-data-ini', '2000-01-01', 'change');
        await click('#btn-exportar-csv');
        const csvName = await until(async () => {
            try { return (await readdir(downloads)).find(n => n.endsWith('.csv')); } catch { return null; }
        }, 'CSV download');
        const csv = await readFile(join(downloads, csvName), 'utf8');
        assert.equal(csv.charCodeAt(0), 0xFEFF);
        assert.ok(csv.includes('"Fresa ""Ø"" editada"'));
        assert.ok(csv.includes(`"'=1+1";"Nota; ""A"""`));
        assert.ok(csv.trimEnd().endsWith(';"";"";"";""'));

        await click('#btn-exportar-json');
        const backupName = await until(async () => (await readdir(downloads)).find(n => n.startsWith('yamaguchi_backup_') && n.endsWith('.json')), 'JSON download');
        const backup = JSON.parse(await readFile(join(downloads, backupName), 'utf8'));
        const chooseFile = contents => run(`(() => {
            const input = document.getElementById('input-importar');
            const transfer = new DataTransfer();
            transfer.items.add(new File([${JSON.stringify(contents)}], 'qa-backup.json', { type: 'application/json' }));
            input.files = transfer.files;
            input.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);

        await chooseFile('{');
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'bad import');
        assert.equal(await run('DB.listarFerramentas().then(fs => fs.length)'), 10);
        const invalid = { ...backup, ferramentas: [...backup.ferramentas, { ...backup.ferramentas[0], id: 999 }] };
        await chooseFile(JSON.stringify(invalid));
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'duplicate backup validation');
        assert.equal(await run('DB.listarFerramentas().then(fs => fs.length)'), 10);

        const large = {
            ...backup,
            movimentos: Array.from({ length: 5000 }, (_, i) => ({ ...backup.movimentos.find(m => !m.referencia && m.natureza !== 'devolucao'), id: i + 1 })),
        };
        await chooseFile('\uFEFF' + JSON.stringify(large));
        await waitFor('document.getElementById("modal-confirm").open', 'large backup confirmation');
        await escape();
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'canceled restore');
        assert.equal(await run('DB.listarMovimentos().then(ms => ms.length)'), backup.movimentos.length);
        await chooseFile(JSON.stringify(large));
        await waitFor('document.getElementById("modal-confirm").open', 'retry the same filename');
        await conferirSalvaguarda();
        await click('#confirm-btn');
        await waitFor('!document.getElementById("btn-importar-json").disabled && !document.getElementById("modal-confirm").open', 'restored large backup');
        assert.match(await text('#rel-count'), /^0 registros/);
        await click('#btn-limpar-filtros');
        assert.match(await text('#rel-count'), /^5000 registros/);
        await click('#rel-paginacao [data-pagina="334"]');
        assert.equal(await run('document.querySelector("#rel-tbody").rows.length'), 5);
        assert.equal(await run('DB.listarMovimentos(15).then(ms => ms.map(m => m.id).join(","))'),
            Array.from({ length: 15 }, (_, i) => 5000 - i).join(','));

        const orphan = { ...backup.movimentos.find(m => m.natureza !== 'devolucao'), ferramenta_id: 9000 };
        await chooseFile(JSON.stringify({ ...backup, ferramentas: [], movimentos: [orphan] }));
        await waitFor('document.getElementById("modal-confirm").open', 'orphan backup confirmation');
        await conferirSalvaguarda();
        await click('#confirm-btn');
        await waitFor('!document.getElementById("btn-importar-json").disabled', 'orphan restore completion');
        await recarregarComLogin();
        await waitFor('document.querySelector("#kpi-total")?.textContent === "0"', 'no automatic reseed with historical movements');
        assert.equal(await run('DB.listarMovimentos().then(ms => ms[0].ferramenta_id)'), 9000);
        assert.equal(await run(`DB.adicionarFerramenta(${JSON.stringify({ ...backup.ferramentas[0], id: undefined })})`), 9001);
        console.log('PASS local dates, CSV bytes, backup validation, cancel/retry, 5,000-row pagination and orphan restore');

        const hosted = `http://127.0.0.1:${server.address().port}/`;
        const migra = `http://localhost:${server.address().port}/`;
        await call('Page.navigate', { url: migra + 'qa-fixture' });
        await waitFor('document.title === "QA fixture"', 'legacy DB origin');
        const legado = { ...backup.ferramentas[0], id: 11 };
        const registro = { ...backup.movimentos[0], id: 12, ferramenta_id: 11, tipo: 'entrada' };
        await run(`new Promise((resolve, reject) => {
            const request = indexedDB.open('YamaguchiDB', 1);
            request.onerror = () => reject(request.error);
            request.onupgradeneeded = () => {
                const cadastro = request.result.createObjectStore('ferramentas', { keyPath: 'id', autoIncrement: true });
                cadastro.createIndex('codigo', 'codigo', { unique: true });
                cadastro.createIndex('categoria', 'categoria');
                cadastro.add(${JSON.stringify(legado)});
                const historico = request.result.createObjectStore('movimentos', { keyPath: 'id', autoIncrement: true });
                for (const indice of ['ferramenta_id', 'tipo', 'data_movimento']) historico.createIndex(indice, indice);
                historico.add(${JSON.stringify(registro)});
            };
            request.onsuccess = () => {
                request.result.close();
                resolve();
            };
        })`);
        await navigate(migra, 1);
        assert.equal(await run('abrirBanco().then(db => db.version)'), 6);
        assert.deepEqual(await run('DB.obterFerramenta(11)'), legado);
        assert.deepEqual(await run('DB.listarMovimentos()'), [registro]);
        await click('[data-page=ferramentas]');
        await waitFor('document.querySelector("#ferramentas-tbody tr button")', 'legacy tools');
        await click('#ferramentas-tbody button[title=Excluir]');
        await waitFor('document.getElementById("modal-confirm").open', 'delete with history');
        await click('#confirm-btn');
        await waitFor('DB.listarFerramentas().then(fs => fs.length === 0)', 'legacy tool deleted');
        await recarregarComLogin();
        await waitFor('document.querySelector("#kpi-total")?.textContent === "0"', 'deleted inventory stays empty');
        assert.deepEqual(await run('DB.listarMovimentos()'), [registro]);
        console.log('PASS IndexedDB v1 to v6 upgrade, delete with immutable history and reload');

        const otherTarget = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
        const other = await connect(otherTarget);
        clients.push(other);
        await navigate(hosted, 9);
        await other.call('Page.navigate', { url: hosted });
        await entrarComoEncarregado(other.evaluate);
        await until(() => other.evaluate('document.querySelector("#kpi-total")?.textContent === "9"').catch(() => false), 'second tab demo');
        assert.equal(await other.evaluate('DB.listarMovimentos().then(ms => ms.length)'), 0);
        const initialAlerts = await other.evaluate('Number(document.getElementById("kpi-criticos").textContent)');
        await run(`(async () => {
            const ferramenta = (await DB.listarFerramentas()).find(f => f.codigo === 'INS-001');
            await DB.adicionarMovimento({
                ferramenta_id: ferramenta.id, tipo: 'saida', quantidade: ferramenta.qtd_atual, responsavel: 'QA',
            });
            await inventarioAlterado();
        })()`);
        await until(() => other.evaluate(`Number(document.getElementById('kpi-criticos').textContent) === ${initialAlerts + 1}`),
            'second tab refresh after a committed change');
        await waitFor('!!navigator.serviceWorker.controller', 'offline worker');
        const hostedBackup = await run('DB.exportarDados()');
        await call('Network.enable');
        await call('Network.emulateNetworkConditions', {
            offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
        });
        await navigate(hosted + '?offline=1', 9);
        assert.equal(await run('navigator.onLine'), false);
        assert.equal(await run('Chart.version'), '4.4.0');
        await run('Chart = undefined; recarregarPagina()');
        assert.match(await text('#grafico-movimentos-resumo'), /INS-001/);

        await call('Emulation.setDeviceMetricsOverride', {
            width: 390, height: 640, deviceScaleFactor: 1, mobile: true,
        });
        assert.equal(await run('getComputedStyle(document.getElementById("sidebar-overlay")).display'), 'none');
        await click('#btn-hamburger');
        assert.equal(await run('document.getElementById("btn-hamburger").getAttribute("aria-expanded")'), 'true');
        await click('[data-page=ferramentas]');
        await waitFor('document.querySelector("#ferramentas-tbody tr button")', 'mobile inventory');
        assert.equal(await run('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
        await click('#btn-nova-ferramenta');
        assert.equal(await run('document.activeElement.id'), 'fer-codigo');
        await escape();
        await waitFor('!document.getElementById("overlay-ferramenta").open', 'mobile close');
        await restaurarDireto({ ...hostedBackup, ferramentas: [], movimentos: [] });
        await recarregarComLogin();
        await waitFor('document.querySelector("#kpi-total")?.textContent === "0"', 'empty restore survives offline reload');
        assert.equal(await run('DB.listarMovimentos().then(ms => ms.length)'), 0);
        assert.equal(await run('document.getElementById("btn-demonstracao").hidden'), true);
        console.log('PASS two-tab seed and refresh, localhost offline reload, missing Chart fallback, mobile layout and empty restore');

        await call('Network.emulateNetworkConditions', {
            offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
        });
        await call('Emulation.clearDeviceMetricsOverride');
        await restaurarDireto(hostedBackup);
        const pwaUrl = new URL(pwaScope, hosted).href;
        const scopeWorker = pwaUrl + 'sw.js';
        const controllerMatches = `navigator.serviceWorker.controller?.scriptURL === '${scopeWorker}'`;
        const scopedCache = release => `yamaguchi:${pwaUrl}:${release}`;
        await navigate(pwaUrl, 9);
        await waitFor(controllerMatches, 'first scoped PWA release');
        assert.equal(await run('document.documentElement.dataset.qaRelease'), 'qa-first');
        await run('caches.open("qa-unrelated-app").then(() => true)');
        const pwaInventario = await run(`(async () => {
            const ferramenta = (await DB.listarFerramentas()).find(f => f.codigo === 'INS-001');
            await DB.adicionarMovimento({ ferramenta_id: ferramenta.id, tipo: 'entrada', quantidade: 2, responsavel: 'QA PWA' });
            const mover = (dados, controle) => DB.adicionarMovimento({
                ferramenta_id: ferramenta.id, quantidade: 1, responsavel: 'QA PWA', ...dados,
                controle_pastilha: { unidade: 'un', ...controle },
            });
            const saida_id = await mover({ tipo: 'saida' }, { origem: 'nova' });
            await mover({ tipo: 'entrada', saida_id, referencia: 'PWA-ETIQUETA' }, {
                condicao: 'reutilizavel', arestas: [{ fim: 'desgaste', pecas_usinadas: 8 }],
            });
            await mover({ tipo: 'saida' }, { origem: 'sem_historico' });
            return DB.lerInventario();
        })()`);

        pwaRelease = 'qa-incomplete';
        const brokenWorkerState = await run(`(async () => {
            const registration = await navigator.serviceWorker.getRegistration(location.href);
            const state = new Promise(resolve => {
                registration.addEventListener('updatefound', () => {
                    const worker = registration.installing;
                    worker.addEventListener('statechange', () => {
                        if (worker.state === 'redundant' || worker.state === 'installed') resolve(worker.state);
                    });
                }, { once: true });
            });
            await registration.update();
            return state;
        })()`);
        assert.equal(brokenWorkerState, 'redundant');
        assert.ok(failedAssetRequests > 0);
        await recarregarComLogin();
        await waitFor('document.querySelector("#kpi-total")?.textContent === "9"', 'working snapshot after failed update');
        assert.equal(await run('document.documentElement.dataset.qaRelease'), 'qa-first');
        assert.equal(await run(controllerMatches), true);

        pwaRelease = 'qa-complete';
        await run('navigator.serviceWorker.getRegistration(location.href).then(r => r.update()).then(() => true)');
        await waitFor('navigator.serviceWorker.getRegistration(location.href).then(r => !!r.waiting)', 'complete PWA waiting');
        await recarregarComLogin();
        await waitFor('document.querySelector("#kpi-total")?.textContent === "9"', 'old shell while new worker waits');
        assert.equal(await run('document.documentElement.dataset.qaRelease'), 'qa-first');

        await call('Page.navigate', { url: 'about:blank' });
        await waitFor('location.href === "about:blank"', 'old PWA client disconnected');
        // Inspect the scoped registration from an origin-local page outside the PWA Scope.
        const inspector = hosted + 'qa-fixture';
        await call('Page.navigate', { url: inspector });
        await waitFor('document.title === "QA fixture"', 'PWA inspector');
        await waitFor(`Promise.all([navigator.serviceWorker.getRegistration('${pwaUrl}'), caches.keys()]).then(([r, keys]) =>
            !r.waiting && r.active?.state === 'activated' && keys.includes('${scopedCache('qa-complete')}')
            && !keys.includes('${scopedCache('qa-first')}'))`, 'new PWA activated');
        const cacheKeys = await run('caches.keys()');
        assert.ok(cacheKeys.includes('qa-unrelated-app'));
        assert.ok(cacheKeys.includes(scopedCache('qa-complete')));
        assert.ok(!cacheKeys.includes(scopedCache('qa-first')));
        assert.ok(!cacheKeys.includes(scopedCache('qa-incomplete')));
        await call('Network.emulateNetworkConditions', {
            offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
        });
        await navigate(pwaUrl + '?offline=2', 9);
        assert.equal(await run('document.documentElement.dataset.qaRelease'), 'qa-complete');
        assert.deepEqual(await run('DB.lerInventario()'), pwaInventario);
        assert.equal(await run('navigator.onLine'), false);
        assert.equal(await run('Chart.version'), '4.4.0');
        await run('navegarPara("bi")');
        assert.match(await text('#bi-pastilhas-ponta tbody'), /INS-001.*8/);
        await run('navegarPara("movimentos")');
        await set('mov-ferramenta', String(pwaInventario.ferramentas.find(f => f.codigo === 'INS-001').id), 'change');
        await set('mov-pastilha-origem', 'reuso', 'change');
        assert.match(await text('#mov-pastilha-etiqueta'), /PWA-ETIQUETA/);
        console.log('PASS atualização PWA incompleta recusada, atualização completa offline, estoque, pendências, etiqueta e Analytics preservados');

        await call('Emulation.setDeviceMetricsOverride', {
            width: 320, height: 568, deviceScaleFactor: 1, mobile: true,
        });
        await click('#btn-hamburger');
        await click('[data-page=ferramentas]');
        await waitFor('document.querySelector("#ferramentas-tbody tr button")', '320px inventory');
        assert.equal(await run('document.documentElement.clientWidth'), 320);
        assert.equal(await run('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
        assert.equal(await run(`(() => {
            const table = document.querySelector('#page-ferramentas .table-scroll');
            table.scrollLeft = 40;
            return table.scrollLeft > 0 && table.scrollWidth > table.clientWidth;
        })()`), true);
        await click('#btn-nova-ferramenta');
        assert.equal(await run(`(() => {
            const modal = document.querySelector('#overlay-ferramenta .modal');
            return modal.scrollHeight > modal.clientHeight && getComputedStyle(modal).overflowY === 'auto';
        })()`), true);
        await escape();
        await waitFor('!document.getElementById("overlay-ferramenta").open', '320px editor closes with Escape');
        console.log('PASS table and editor scrolling at 320px');
    }

    for (const connection of clients) assert.deepEqual(connection.exceptions, []);
    console.log('PASS verificações selecionadas do navegador');
} finally {
    server.close();
    if (browser.exitCode === null && browser.signalCode === null && browser.pid) {
        const exited = once(browser, 'exit');
        if (clients[0]) {
            clients[0].call('Browser.close').catch(() => {});
            await Promise.race([exited, delay(3000)]);
        }
        if (browser.exitCode === null && browser.signalCode === null) {
            browser.kill();
            await Promise.race([exited, delay(3000)]);
        }
    }
    for (const client of clients) client.close();

    // Remove only the unique temporary profile created for this run.
    assert.equal(await realpath(profile), profile);
    assert.equal(dirname(profile), temp);
    assert.ok(basename(profile).startsWith('yamaguchi-qa-'));
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(error => {
        console.warn(`Temporary profile could not be removed: ${error.message}`);
    });
}
