import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, entrarComoEncarregado, until } from './chromium-driver.mjs';

const [navegadorOrigem, navegadorDestino, formato = '1.1'] = process.argv.slice(2);
if (!navegadorOrigem || !navegadorDestino) {
    throw new Error('Informe os executáveis dos navegadores de origem e destino.');
}

assert.ok(['1.0', '1.1', '1.2', '1.3'].includes(formato), 'Informe uma versão JSON de 1.0 a 1.3.');
const temporarios = await realpath(tmpdir());
const raiz = await realpath(await mkdtemp(join(temporarios, 'yamaguchi-recuperacao-')));
const origem = join(raiz, 'perfil-origem');
const destino = join(raiz, 'perfil-destino');
const arquivos = join(raiz, 'backups-fora-dos-perfis');
const painel = new URL('../index.html', import.meta.url).href;
const processos = new Set();

async function iniciarPerfil(executavel, perfil) {
    await mkdir(perfil, { recursive: true });
    const arquivoPorta = join(perfil, 'DevToolsActivePort');
    await rm(arquivoPorta, { force: true });
    const processo = spawn(executavel, [
        '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--disable-gpu', '--disable-software-rasterizer', '--remote-debugging-port=0',
        `--user-data-dir=${perfil}`, 'about:blank',
    ], { windowsHide: true, stdio: 'ignore' });
    let erroInicial;
    processo.on('error', erro => { erroInicial = erro; });
    const sessao = { processo, cliente: null };
    processos.add(sessao);

    const aba = await until(async () => {
        if (erroInicial) throw erroInicial;
        let porta;
        try {
            porta = (await readFile(arquivoPorta, 'utf8')).split('\n')[0];
        } catch (erro) {
            if (erro.code !== 'ENOENT') throw erro;
            return null;
        }
        if (!/^\d+$/.test(porta)) return null;
        let resposta;
        try {
            resposta = await fetch(`http://127.0.0.1:${porta}/json/new?about:blank`, {
                method: 'PUT', signal: AbortSignal.timeout(5000),
            });
        } catch (erro) {
            if (erro.cause?.code !== 'ECONNREFUSED') throw erro;
            return null;
        }
        assert.ok(resposta.ok, 'O navegador deve abrir a aba no perfil temporário.');
        return resposta.json();
    }, 'navegador de teste', 45_000);
    sessao.cliente = await connect(aba);
    await sessao.cliente.call('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await sessao.cliente.call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: arquivos });
    await sessao.cliente.call('Network.enable');
    await sessao.cliente.call('Network.emulateNetworkConditions', {
        offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });
    const { product } = await sessao.cliente.call('Browser.getVersion');
    console.log(product);
    return sessao;
}

async function fecharPerfil(sessao) {
    const { processo, cliente } = sessao;
    if (processo.pid && processo.exitCode === null && processo.signalCode === null) {
        const saiu = once(processo, 'exit');
        if (cliente) {
            cliente.call('Browser.close').catch(() => {});
            await Promise.race([saiu, delay(3000)]);
        }
        if (processo.exitCode === null && processo.signalCode === null) {
            processo.kill();
            await Promise.race([saiu, delay(3000)]);
        }
    }
    cliente?.close();
    processos.delete(sessao);
}

async function abrirPainel({ cliente }, total) {
    await until(async () => {
        const pagina = await cliente.call('Page.navigate', { url: painel });
        if (pagina.errorText === 'net::ERR_ABORTED') return false;
        assert.equal(pagina.errorText, undefined);
        return true;
    }, 'abertura pelo arquivo local');
    await entrarComoEncarregado(cliente.evaluate, { demo: total === 9 });
    await esperar(cliente, `document.getElementById('kpi-total')?.textContent === '${total}'`, 'carga do painel');
    assert.equal(await cliente.evaluate('navigator.onLine'), false);
}

function esperar(cliente, expressao, descricao) {
    return until(() => cliente.evaluate(`(async () => Boolean(await (${expressao})))()`).catch(() => false), descricao);
}

function clicar(cliente, seletor) {
    return cliente.evaluate(`document.querySelector(${JSON.stringify(seletor)}).click()`);
}

async function abrirRelatorios(cliente, movimentos) {
    await clicar(cliente, '[data-page="relatorios"]');
    await esperar(cliente, `document.getElementById('rel-count')?.textContent === '${movimentos} registros encontrados'`,
        'relatório carregado');
}

async function arquivoBaixado(prefixo, anteriores = []) {
    return until(async () => {
        for (const nome of await readdir(arquivos)) {
            if (!nome.startsWith(prefixo) || !nome.endsWith('.json') || anteriores.includes(nome)) continue;
            const caminho = join(arquivos, nome);
            try {
                JSON.parse(await readFile(caminho, 'utf8'));
                return caminho;
            } catch (erro) {
                if (!(erro instanceof SyntaxError) && !['ENOENT', 'EBUSY'].includes(erro.code)) throw erro;
            }
        }
        return null;
    }, 'download completo do backup');
}

async function selecionarBackup(cliente, arquivo, selector = '#input-importar') {
    const { root } = await cliente.call('DOM.getDocument');
    const { nodeId } = await cliente.call('DOM.querySelector', { nodeId: root.nodeId, selector });
    assert.notEqual(nodeId, 0);
    await cliente.call('DOM.setFileInputFiles', { nodeId, files: [arquivo] });
}

async function confirmarRestauracao(cliente, arquivo) {
    await selecionarBackup(cliente, arquivo);
    await esperar(cliente, 'document.getElementById("modal-confirm").open', 'confirmação da restauração');
    if (await cliente.evaluate('!document.getElementById("confirm-backup").hidden')) {
        const anteriores = await readdir(arquivos);
        await clicar(cliente, '#confirm-backup');
        const salvaguarda = await arquivoBaixado('yamaguchi_antes_restauracao_', anteriores);
        const { exportado_em } = JSON.parse(await readFile(salvaguarda));
        conferirNomeBackup(salvaguarda, 'yamaguchi_antes_restauracao', exportado_em);
        await selecionarBackup(cliente, salvaguarda, '#confirm-backup-verificado');
        await esperar(cliente, '!document.getElementById("confirm-btn").disabled', 'salvaguarda conferida').catch(async erro => {
            const aviso = await cliente.evaluate('document.getElementById("confirm-backup-status").textContent');
            throw new Error(`A salvaguarda baixada não liberou a restauração. ${aviso}`, { cause: erro });
        });
        await esperar(cliente, `document.getElementById('rel-backup-verificado').textContent.includes(${JSON.stringify(basename(salvaguarda))})`,
            'salvaguarda identificada na última verificação');
    }
    await clicar(cliente, '#confirm-btn');
    await esperar(cliente, '!document.getElementById("btn-importar-json").disabled', 'fim da restauração');
}

async function restauracaoRecusada(cliente, arquivo, aviso) {
    await cliente.evaluate('document.querySelector("#avisos-painel [data-toast-erro]").textContent = ""');
    await selecionarBackup(cliente, arquivo);
    await esperar(cliente,
        `document.querySelector('#avisos-painel [data-toast-erro]').textContent.includes(${JSON.stringify(aviso)})`,
        'mensagem de arquivo inválido');
    assert.equal(await cliente.evaluate('document.getElementById("modal-confirm").open'), false);
}

function inventario(cliente) {
    return cliente.evaluate('DB.lerInventario()');
}

function somarHash(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

function conferirNomeBackup(arquivo, prefixo, dataISO) {
    const noFusoDoTeste = dataISO.replace('T', '_').replace(/[:.]/g, '-').replace(/Z$/, '');
    assert.equal(basename(arquivo), `${prefixo}_${noFusoDoTeste}.json`);
}

function acoesDoPainel(cliente) {
    const run = cliente.evaluate;
    const click = seletor => clicar(cliente, seletor);
    const waitFor = (expressao, descricao) => esperar(cliente, expressao, descricao);
    return {
        run, click, waitFor, call: cliente.call,
        text: seletor => run(`document.querySelector(${JSON.stringify(seletor)}).textContent.trim()`),
        set: (id, valor, evento = 'input') => run(`(() => {
            const campo = document.getElementById(${JSON.stringify(id)});
            campo.value = ${JSON.stringify(valor)};
            campo.dispatchEvent(new Event(${JSON.stringify(evento)}, { bubbles: true }));
        })()`),
        escape: async () => {
            await cliente.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await cliente.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        },
        recarregarComLogin: async () => {
            await cliente.call('Page.reload');
            await waitFor('document.body?.hasAttribute("data-painel-bloqueado")', 'recarga bloqueada');
            await entrarComoEncarregado(run);
            assert.equal(await run('navigator.onLine'), false);
        },
        baixarCSV: async () => {
            const anteriores = await readdir(arquivos);
            await click('#btn-exportar-csv');
            const nome = await until(async () => (await readdir(arquivos)).find(n =>
                n.startsWith('yamaguchi_historico_') && n.endsWith('.csv') && !anteriores.includes(n)), 'CSV baixado offline');
            return readFile(join(arquivos, nome), 'utf8');
        },
    };
}

function estadoTurno(cliente) {
    return cliente.evaluate(`DB.lerInventario(false, true).then(dados => ({
        ...dados,
        pendencias: calcularSaidasAbertas(dados.movimentos),
        etiquetas: [...reconstituirPastilhas(dados.movimentos).reutilizaveis],
    }))`);
}

async function csvDeQuebrasDoCNC(acoes, totalMovimentos) {
    await acoes.click('[data-page="relatorios"]');
    await acoes.waitFor(`document.getElementById('rel-count').textContent.startsWith('${totalMovimentos} registros')`, 'histórico completo disponível');
    await acoes.set('rel-natureza', 'devolucao', 'change');
    await acoes.set('rel-condicao', 'quebrada', 'change');
    await acoes.set('rel-busca', 'torno de precisao #2');
    assert.match(await acoes.text('#rel-count'), /^1 registro\b/);
    const csv = await acoes.baixarCSV();
    assert.match(csv, /"Torno de precisão #2";.*;"Quebrada ou lascada";"1";"0";"Lascou/);
    await acoes.click('#btn-limpar-filtros');
    return csv;
}

async function testarTurnoIntegrado() {
    const { testarInterfacePastilhas } = await import('./pastilha-interface.mjs');
    const { testarSolicitacoesFaltantes } = await import('./solicitacoes-faltantes.mjs');
    const emissor = await iniciarPerfil(navegadorOrigem, origem);
    await abrirPainel(emissor, 9);
    const fonte = acoesDoPainel(emissor.cliente);
    const tema = await fonte.run('document.documentElement.dataset.theme');
    await fonte.click('#btn-theme-toggle');
    const temaAlternado = tema === 'dark' ? 'light' : 'dark';
    assert.equal(await fonte.run('document.documentElement.dataset.theme'), temaAlternado);
    await fonte.run('navegarPara("ferramentas")');
    await fonte.set('filtro-categoria', 'torno_cnc', 'change');
    const codigosCnc = (await inventario(emissor.cliente)).ferramentas.filter(f => f.categoria === 'torno_cnc').map(f => f.codigo);
    assert.deepEqual(await fonte.run('[...document.querySelectorAll("#ferramentas-tbody td.font-mono")].map(td => td.textContent)'), codigosCnc);
    await fonte.set('filtro-categoria', '', 'change');
    await testarInterfacePastilhas(fonte);
    await testarSolicitacoesFaltantes(fonte);
    assert.equal(await fonte.run('document.documentElement.dataset.theme'), temaAlternado);

    const pastilha = (await inventario(emissor.cliente)).ferramentas.find(f => f.codigo === 'INS-UI');
    assert.equal(pastilha.qtd_atual, 3);
    await fonte.click('[data-page="movimentos"]');
    await fonte.waitFor(`document.querySelector('#mov-ferramenta option[value="${pastilha.id}"]')`, 'pastilha disponível');
    await fonte.set('mov-busca', 'INS-UI');
    await fonte.set('mov-ferramenta', pastilha.id, 'change');
    await fonte.set('mov-quantidade', 2);
    await fonte.click('#btn-limpar-mov');
    assert.deepEqual(await fonte.run(`['mov-busca', 'mov-ferramenta', 'mov-quantidade'].map(id => document.getElementById(id).value)`), ['', '', '']);
    await fonte.set('mov-ferramenta', pastilha.id, 'change');
    await fonte.set('mov-quantidade', 3);
    await fonte.set('mov-responsavel', 'Operador E2E');
    await fonte.set('mov-maquina', 'CNC da passagem de turno');
    await fonte.set('mov-pastilha-origem', 'nova', 'change');
    await fonte.click('#btn-registrar-mov');
    await fonte.waitFor(`DB.obterFerramenta(${pastilha.id}).then(f => f.qtd_atual === 0)`, 'três unidades retiradas');
    const retirada = await fonte.run('DB.listarMovimentos(1).then(ms => ms[0])');
    await fonte.click('[data-page="emuso"]');
    const botaoDevolver = `[data-saida-id="${retirada.id}"]`;
    await fonte.waitFor(`document.querySelector('${botaoDevolver}')`, 'retirada em aberto');
    await fonte.click(botaoDevolver);
    await fonte.set('pastilha-condicao', 'reutilizavel', 'change');
    await fonte.set('pastilha-quantidade', 2);
    await fonte.set('pastilha-responsavel', 'Operador E2E');
    await fonte.set('pastilha-observacao', 'Aresta disponível para o próximo turno');
    const antesDaDemanda = await inventario(emissor.cliente);
    await fonte.run(`DB.adicionarSolicitacaoCompra({ item: 'Mandril fora do catálogo', quantidade: 2,
        maquina: 'CNC da passagem de turno', prioridade: 'urgente' })`);
    assert.deepEqual(await inventario(emissor.cliente), antesDaDemanda);
    await fonte.click('#pastilha-salvar');
    await fonte.waitFor('modalPastilha.open && !salvandoPastilha && /Inventário atualizado/.test(document.getElementById("pastilha-atualizacao").textContent)',
        'solicitação concorrente atualiza a revisão da devolução');
    assert.equal(await fonte.run('document.getElementById("pastilha-observacao").value'), 'Aresta disponível para o próximo turno');
    await fonte.click('#pastilha-salvar');
    await fonte.waitFor('!modalPastilha.open && !salvandoPastilha', 'devolução parcial retomada');

    const esperado = await estadoTurno(emissor.cliente);
    assert.equal(esperado.ferramentas.find(f => f.id === pastilha.id).qtd_atual, 2);
    assert.deepEqual(esperado.pendencias.map(m => [m.id, m.quantidade]), [[retirada.id, 1]]);
    assert.equal(esperado.etiquetas.length, 2);
    const [[idDevolucao, { etiqueta }]] = esperado.etiquetas;
    const pedidoVinculado = esperado.solicitacoes.find(s => s.item === 'QA-FALTA-01');
    assert.equal(esperado.solicitacoes.length, 3);
    assert.ok(pedidoVinculado.encaminhada_em && pedidoVinculado.vinculo);
    const csvOrigem = await csvDeQuebrasDoCNC(fonte, esperado.movimentos.length);

    await fonte.click('#btn-exportar-json');
    const caminho = await arquivoBaixado('yamaguchi_backup_');
    const bytes = await readFile(caminho);
    const { versao, exportado_em, ...conteudo } = JSON.parse(bytes);
    assert.equal(versao, '1.3');
    conferirNomeBackup(caminho, 'yamaguchi_backup', exportado_em);
    assert.deepEqual(conteudo, { ferramentas: esperado.ferramentas, movimentos: esperado.movimentos, solicitacoes: esperado.solicitacoes });
    await selecionarBackup(emissor.cliente, caminho, '#input-verificar-json');
    await fonte.waitFor(`document.getElementById('rel-backup-verificado').textContent.includes(${JSON.stringify(basename(caminho))})`,
        'backup exportado e verificado antes da passagem de turno').catch(async erro => {
        const estado = await fonte.run(`(async () => ({
            pagina: App.paginaAtual,
            aviso: document.getElementById('rel-backup-verificado').textContent,
            erro: document.querySelector('#avisos-painel [data-toast-erro]').textContent,
            ultimo: await DB.obterUltimoBackupVerificado(),
        }))()`);
        throw new Error(`Falha ao verificar o backup baixado: ${JSON.stringify(estado)}`, { cause: erro });
    });
    assert.ok((await fonte.run('DB.obterUltimoBackupVerificado()')).verificado_em);
    assert.deepEqual(emissor.cliente.exceptions, []);
    await fecharPerfil(emissor);

    const receptor = await iniciarPerfil(navegadorDestino, destino);
    await abrirPainel(receptor, 9);
    const alvo = receptor.cliente;
    await alvo.evaluate(`DB.adicionarSolicitacaoCompra({ item: 'Pedido anterior do destino', quantidade: 1, maquina: '', prioridade: 'normal' })`);
    const anterior = await estadoTurno(alvo);
    assert.notDeepEqual(anterior, esperado);
    await abrirRelatorios(alvo, anterior.movimentos.length);
    await confirmarRestauracao(alvo, caminho);
    assert.deepEqual(await estadoTurno(alvo), esperado);
    assert.equal(somarHash(await readFile(caminho)), somarHash(bytes));
    const ultimaVerificacao = await alvo.evaluate('DB.obterUltimoBackupVerificado()');
    assert.match(ultimaVerificacao.nome, /^yamaguchi_antes_restauracao_/);
    assert.deepEqual(alvo.exceptions, []);
    await fecharPerfil(receptor);

    const reaberto = await iniciarPerfil(navegadorDestino, destino);
    await abrirPainel(reaberto, esperado.ferramentas.length);
    const confirmado = acoesDoPainel(reaberto.cliente);
    assert.deepEqual(await estadoTurno(reaberto.cliente), esperado);
    assert.deepEqual(await confirmado.run('DB.obterUltimoBackupVerificado()'), ultimaVerificacao);
    assert.equal(await csvDeQuebrasDoCNC(confirmado, esperado.movimentos.length), csvOrigem);
    await confirmado.click('[data-page="ferramentas"]');
    await confirmado.waitFor(`document.getElementById('solicitacao-${pedidoVinculado.id}')`, 'solicitação vinculada visível após restauração');
    const pedidoRestaurado = await confirmado.text(`#solicitacao-${pedidoVinculado.id}`);
    assert.match(pedidoRestaurado, /Encaminhada em.*Cadastro: QA-FALTA-01/);
    await confirmado.click('[data-page="emuso"]');
    await confirmado.waitFor(`document.querySelector('${botaoDevolver}')`, 'pendência restaurada visível');
    assert.match(await confirmado.run(`document.querySelector('${botaoDevolver}').getAttribute('aria-label')`), /1 em aberto/);
    await confirmado.click('[data-page="movimentos"]');
    await confirmado.waitFor(`document.querySelector('#mov-ferramenta option[value="${pastilha.id}"]')`, 'cadastro restaurado disponível');
    await confirmado.set('mov-ferramenta', pastilha.id, 'change');
    await confirmado.set('mov-pastilha-origem', 'reuso', 'change');
    assert.equal(await confirmado.text(`#mov-pastilha-etiqueta option[value="${idDevolucao}"]`), etiqueta);
    await confirmado.set('mov-pastilha-etiqueta', idDevolucao, 'change');
    await confirmado.set('mov-responsavel', 'Operador do perfil restaurado');
    await confirmado.click('#btn-registrar-mov');
    await confirmado.waitFor(`DB.obterFerramenta(${pastilha.id}).then(f => f.qtd_atual === 1)`, 'etiqueta restaurada usada com um débito');
    const depois = await estadoTurno(reaberto.cliente);
    assert.equal(depois.movimentos.length, esperado.movimentos.length + 1);
    assert.equal(depois.movimentos[0].controle_pastilha.devolucao_anterior_id, idDevolucao);
    assert.deepEqual(depois.etiquetas, esperado.etiquetas.slice(1));
    assert.deepEqual(reaberto.cliente.exceptions, []);
    console.log(`PASS turno integrado offline: ${esperado.ferramentas.length} ferramentas, ${esperado.movimentos.length} movimentos, ` +
        `${esperado.solicitacoes.length} solicitações, ${esperado.pendencias.length} retirada em aberto e ${esperado.etiquetas.length} etiqueta restauradas. ` +
        'CSV idêntico e etiqueta reutilizada com um único débito.');
}

async function testarRecuperacao() {
    const emissor = await iniciarPerfil(navegadorOrigem, origem);
    await abrirPainel(emissor, 9);
    const fonte = emissor.cliente;
    await fonte.evaluate(`(async () => {
        const base = await DB.exportarDados();
        const ferramenta = {
            id: 100, codigo: 'QA-FRESA', nome: 'Fresa Ø12 "produção"', categoria: 'centro_usinagem',
            tipo: 'fresa', unidade: 'un', qtd_minima: 2, qtd_atual: 18, fornecedor: 'Aço & Cia',
            custo_unitario: 52.75, observacoes: 'Lote QA\\nRevestimento de teste',
            data_cadastro: '2026-12-10T12:00:00.000Z',
        };
        const ferramentas = [
            ferramenta,
            { ...ferramenta, id: 104, codigo: 'QA-MAC', nome: 'Macho M8', tipo: 'macho', qtd_atual: 0, custo_unitario: null },
            { ...ferramenta, id: 107, codigo: 'QA-FLU', nome: 'Fluido', tipo: 'fluido', unidade: 'litro', qtd_atual: 46 },
        ];
        const movimentos = Array.from({ length: 5000 }, (_, i) => {
            const excluida = i === 0;
            return {
                id: i + 1, ferramenta_id: excluida ? 9000 : 100,
                ferramenta_nome: excluida ? 'Cadastro de teste excluído' : ferramenta.nome,
                ferramenta_codigo: excluida ? 'QA-EXCLUIDA' : ferramenta.codigo,
                tipo: 'saida', quantidade: 1, responsavel: 'João QA', maquina_destino: 'Centro QA',
                observacoes: 'Teste de recuperação', previsao_retorno: '2026-12-20',
                data_movimento: new Date(Date.UTC(2026, 11, 14, 8) + i * 1000).toISOString(),
            };
        });
        const { revisao } = await DB.prepararRestauracao();
        await DB.importarDados({ ...base, ferramentas, movimentos }, { revisao, copiaConfirmada: true });
        if (${JSON.stringify(formato)} === '1.0') {
            const copia = await DB.prepararRestauracao();
            const ultimo = {
                ...movimentos.at(-1), id: 5001, quantidade: 3,
                data_movimento: '2026-12-14T12:00:00.000Z', responsavel: 'Operador QA',
            };
            await DB.importarDados({
                ...base, versao: '1.0', ferramentas: [{ ...ferramenta, qtd_atual: 15 }, ...ferramentas.slice(1)],
                movimentos: [...movimentos, ultimo],
            }, { revisao: copia.revisao, copiaConfirmada: true });
        } else await DB.adicionarMovimento({
            ferramenta_id: 100, tipo: 'saida', quantidade: 3, responsavel: 'Operador QA',
            maquina_destino: 'CNC 1', previsao_retorno: '2026-12-23',
            observacoes: 'Movimento gravado antes do backup',
        });
        if (${JSON.stringify(formato)} === '1.2') {
            const ferramenta_id = await DB.adicionarFerramenta({
                ...DEMO_FERRAMENTAS[0], codigo: 'QA-PASTILHA-REC', qtd_atual: 4, arestas_por_pastilha: 2,
            });
            const mover = (dados, controle) => DB.adicionarMovimento({
                ferramenta_id, quantidade: 1, responsavel: 'QA recuperação', ...dados,
                controle_pastilha: { unidade: 'un', ...controle },
            });
            const saida_id = await mover({ tipo: 'saida', quantidade: 3, referencia: 'REC-SAIDA' }, { origem: 'nova' });
            await mover({ tipo: 'entrada', saida_id, referencia: 'REC-ETIQUETA' }, {
                condicao: 'reutilizavel', operador: 'Ana QA', arestas: [{ fim: 'desgaste', pecas_usinadas: 12 }],
            });
            await mover({ tipo: 'entrada', saida_id, referencia: 'REC-QUEBRA', observacoes: 'Lascada no ensaio' }, {
                condicao: 'quebrada', operador: 'Ana QA', arestas: [{ fim: 'quebra', pecas_usinadas: 6 }],
            });
        }
    })()`);
    const esperado = await inventario(fonte);
    assert.equal(esperado.ferramentas[0].qtd_atual, 15);
    const total = formato === '1.2' ? 5004 : 5001;
    assert.equal(esperado.movimentos.length, total);
    await abrirRelatorios(fonte, total);
    assert.match(await fonte.evaluate('document.getElementById("rel-backup-verificado").textContent'), /Nenhum backup/);
    await clicar(fonte, '#btn-exportar-json');
    const baixado = await arquivoBaixado('yamaguchi_backup_');
    const exportado = JSON.parse(await readFile(baixado));
    const { ferramentas, movimentos, versao, exportado_em } = exportado;
    assert.equal(versao, formato === '1.2' ? '1.2' : '1.1');
    assert.ok(Number.isFinite(Date.parse(exportado_em)));
    conferirNomeBackup(baixado, 'yamaguchi_backup', exportado_em);
    assert.deepEqual({ ferramentas, movimentos }, esperado);
    assert.equal(await fonte.evaluate('DB.obterUltimoBackupVerificado()'), undefined);
    const antesDeVerificar = await fonte.evaluate('DB.lerInventario(true)');
    await selecionarBackup(fonte, baixado, '#input-verificar-json');
    await esperar(fonte, `document.getElementById('rel-backup-verificado').textContent.includes(${JSON.stringify(basename(baixado))})`,
        'data e arquivo selecionado aparecem como última verificação');
    const verificacao = await fonte.evaluate('DB.obterUltimoBackupVerificado()');
    assert.equal(verificacao.nome, basename(baixado));
    assert.equal(verificacao.exportado_em, exportado_em);
    assert.ok(Number.isFinite(Date.parse(verificacao.verificado_em)));
    await esperar(fonte, 'document.getElementById("rel-backup-verificado").textContent.includes(formatarData(' + JSON.stringify(verificacao.verificado_em) + '))',
        'data e hora da verificação exibidas');
    assert.deepEqual(await fonte.evaluate('DB.lerInventario(true)'), antesDeVerificar);
    const arquivoIlegivel = join(arquivos, 'verificacao-invalida.json');
    await writeFile(arquivoIlegivel, '{');
    await selecionarBackup(fonte, arquivoIlegivel, '#input-verificar-json');
    await esperar(fonte, 'document.querySelector("#avisos-painel [data-toast-erro]").textContent.includes("JSON válido")',
        'arquivo inválido recusado na verificação');
    assert.deepEqual(await fonte.evaluate('DB.obterUltimoBackupVerificado()'), verificacao);
    console.log('PASS horário no nome, verificação do JSON baixado e preservação do registro após arquivo inválido');
    let copia = baixado;
    if (formato === '1.0') {
        assert.ok(movimentos.every(m => m.natureza === undefined && m.controle_pastilha === undefined));
        copia = join(arquivos, 'fixture-legada-1.0.json');
        await writeFile(copia, JSON.stringify({ ...exportado, versao: '1.0' }));
    }
    const bytes = await readFile(copia);
    const hash = somarHash(bytes);
    console.log(`PASS inventário baixado sem rede: ${ferramentas.length} ferramentas, ${total} movimentos, recuperação em JSON ${formato}`);

    await fonte.evaluate(`DB.adicionarMovimento({
        ferramenta_id: 100, tipo: 'entrada', quantidade: 2, responsavel: 'QA posterior',
        observacoes: 'Registrado depois do backup',
    })`);
    assert.equal((await inventario(fonte)).movimentos.length, total + 1);
    assert.equal(somarHash(await readFile(copia)), hash);
    assert.deepEqual(emissor.cliente.exceptions, []);
    await fecharPerfil(emissor);
    const origemResolvida = await realpath(origem);
    assert.equal(dirname(origemResolvida), raiz);
    assert.equal(origemResolvida, origem);
    await rm(origemResolvida, { recursive: true, maxRetries: 5, retryDelay: 150 });
    console.log('PASS perfil de origem apagado; arquivo baixado permanece fora do perfil');

    const receptor = await iniciarPerfil(navegadorDestino, destino);
    await abrirPainel(receptor, 9);
    const alvo = receptor.cliente;
    const baseAnterior = await inventario(alvo);
    await abrirRelatorios(alvo, baseAnterior.movimentos.length);
    assert.match(await alvo.evaluate('document.getElementById("rel-backup-verificado").textContent'), /Nenhum backup/);

    const truncado = join(arquivos, 'teste-truncado.json');
    const csv = join(arquivos, 'teste-historico.csv');
    const duplicado = join(arquivos, 'teste-duplicado.json');
    const invalido = JSON.parse(bytes);
    invalido.ferramentas[1].codigo = invalido.ferramentas[0].codigo;
    await writeFile(truncado, bytes.subarray(0, bytes.length - 40));
    await writeFile(csv, 'Data;Código;Quantidade\r\n15/12/2026;QA;1');
    await writeFile(duplicado, JSON.stringify(invalido));
    await restauracaoRecusada(alvo, truncado, 'JSON válido');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    await restauracaoRecusada(alvo, csv, 'JSON válido');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    await restauracaoRecusada(alvo, duplicado, 'Código repetido');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    console.log('PASS JSON truncado, CSV e código duplicado recusados, com a base de destino preservada');

    await selecionarBackup(alvo, copia);
    await esperar(alvo, 'document.getElementById("modal-confirm").open', 'confirmação antes de substituir a base');
    await clicar(alvo, '#confirm-backup');
    const caminhoSalvaguarda = await arquivoBaixado('yamaguchi_antes_restauracao_');
    const salvaguarda = JSON.parse(await readFile(caminhoSalvaguarda));
    assert.deepEqual({ ferramentas: salvaguarda.ferramentas, movimentos: salvaguarda.movimentos }, baseAnterior);
    await clicar(alvo, '#confirm-cancel');
    await esperar(alvo, '!document.getElementById("btn-importar-json").disabled', 'cancelamento da restauração');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    console.log('PASS cópia da base anterior e cancelamento sem alterar registros');

    // Aborta na própria transação nativa, depois dos dois clear() e de inserções concluídas.
    await alvo.evaluate(`(() => {
        const { clear, add } = IDBObjectStore.prototype;
        const executados = [];
        window.testeAborto = { executados, movimentoGravado: null };
        window.reporMetodosIDB = () => { Object.assign(IDBObjectStore.prototype, { clear, add }); };
        IDBObjectStore.prototype.clear = function () {
            const pedido = clear.call(this);
            const store = this.name;
            pedido.addEventListener('success', () => executados.push(store));
            return pedido;
        };
        IDBObjectStore.prototype.add = function (registro) {
            const pedido = add.call(this, registro);
            if (this.name === 'movimentos' && registro.id === 4998) {
                const tx = this.transaction;
                pedido.addEventListener('success', () => {
                    window.testeAborto.movimentoGravado = registro.id;
                    tx.abort();
                });
            }
            return pedido;
        };
    })()`);
    await confirmarRestauracao(alvo, copia);
    await esperar(alvo, 'document.querySelector("#avisos-painel [data-toast-erro]").textContent.includes("Operação interrompida")',
        'aviso de restauração interrompida');
    assert.deepEqual(await alvo.evaluate('window.testeAborto'), {
        executados: ['ferramentas', 'movimentos'], movimentoGravado: 4998,
    });
    await alvo.evaluate('window.reporMetodosIDB()');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    await alvo.call('Page.reload');
    await esperar(alvo, 'document.body?.hasAttribute("data-painel-bloqueado")', 'recarga bloqueada');
    await entrarComoEncarregado(alvo.evaluate);
    await esperar(alvo, 'document.getElementById("kpi-total")?.textContent === "9"', 'base anterior após recarregar');
    assert.deepEqual(await inventario(alvo), baseAnterior);
    console.log('PASS falha simulada após limpezas e gravações: a transação foi revertida por inteiro');

    await abrirRelatorios(alvo, baseAnterior.movimentos.length);
    await confirmarRestauracao(alvo, copia);
    assert.deepEqual(await inventario(alvo), esperado);
    assert.equal(somarHash(await readFile(copia)), hash);
    const ultimaConferencia = await alvo.evaluate('DB.obterUltimoBackupVerificado()');
    assert.deepEqual(alvo.exceptions, []);
    await fecharPerfil(receptor);

    const reaberto = await iniciarPerfil(navegadorDestino, destino);
    await abrirPainel(reaberto, esperado.ferramentas.length);
    const con = reaberto.cliente;
    assert.deepEqual(await inventario(con), esperado);
    console.log('PASS recuperação entre navegadores e persistência após fechar e reabrir, com IDs, campos e saldos idênticos');

    await abrirRelatorios(con, esperado.movimentos.length);
    assert.deepEqual(await con.evaluate('DB.obterUltimoBackupVerificado()'), ultimaConferencia);
    assert.ok((await con.evaluate('document.getElementById("rel-backup-verificado").textContent')).includes(ultimaConferencia.nome));
    console.log('PASS última verificação permanece após fechar e reabrir o perfil de destino');
    await confirmarRestauracao(con, caminhoSalvaguarda);
    assert.deepEqual(await inventario(con), baseAnterior);
    await confirmarRestauracao(con, copia);
    assert.deepEqual(await inventario(con), esperado);
    if (formato === '1.2') {
        const pastilha = ferramentas.find(f => f.codigo === 'QA-PASTILHA-REC');
        await clicar(con, '[data-page="ferramentas"]');
        await esperar(con, `[...document.querySelectorAll('#ferramentas-tbody tr')].some(linha =>
            linha.cells[0].textContent === 'QA-PASTILHA-REC' && linha.cells[4]?.textContent.trim() === '2 un')`, 'saldo restaurado na tela Ferramentas');
        await clicar(con, '[data-page="emuso"]');
        await esperar(con, `[...document.querySelectorAll('#emuso-tbody [data-saida-id]')].some(botao =>
            /Devolver QA-PASTILHA-REC, 1 em aberto/.test(botao.getAttribute('aria-label')))`, 'retirada restaurada em Em Uso');
        await clicar(con, '[data-page="movimentos"]');
        await esperar(con, `document.querySelector('#mov-ferramenta option[value="${pastilha.id}"]')`, 'pastilha restaurada no seletor');
        await con.evaluate(`(() => {
            const ferramenta = document.getElementById('mov-ferramenta');
            ferramenta.value = '${pastilha.id}';
            ferramenta.dispatchEvent(new Event('change'));
            const origem = document.getElementById('mov-pastilha-origem');
            origem.value = 'reuso';
            origem.dispatchEvent(new Event('change'));
        })()`);
        assert.deepEqual(await con.evaluate('[...document.getElementById("mov-pastilha-etiqueta").options].filter(o => o.value).map(o => o.textContent)'), ['REC-ETIQUETA']);
        const controle = await con.evaluate(`(async () => {
            const { ferramentas, movimentos } = await DB.lerInventario();
            const f = ferramentas.find(f => f.codigo === 'QA-PASTILHA-REC');
            const abertura = calcularSaidasAbertas(movimentos).find(m => m.ferramenta_id === f.id);
            const disponiveis = [...reconstituirPastilhas(movimentos).reutilizaveis];
            const [id, { etiqueta }] = disponiveis.find(([, dado]) => dado.ferramenta_id === f.id);
            const [grupo] = BI.agruparEventosPastilhas(BI.calcularMetricasBI(ferramentas, movimentos).eventos_pastilhas);
            await DB.adicionarMovimento({
                ferramenta_id: f.id, tipo: 'saida', quantidade: 1, responsavel: 'QA destino',
                controle_pastilha: { unidade: 'un', origem: 'reuso', devolucao_anterior_id: id },
            });
            return { saldo: f.qtd_atual, pendente: abertura.quantidade, etiqueta, media: grupo.ponta.media,
                mediaVida: grupo.pastilha.media, saldoDepois: (await DB.obterFerramenta(f.id)).qtd_atual };
        })()`);
        assert.deepEqual(controle, { saldo: 2, pendente: 1, etiqueta: 'REC-ETIQUETA', media: 9, mediaVida: 6, saldoDepois: 1 });
        console.log('PASS 1.2: saldo, pendência, métricas e reemissão da etiqueta restaurada em outro navegador');
    }
    const novoId = await con.evaluate(`(async () => {
        const { id, ...ferramenta } = await DB.obterFerramenta(100);
        return DB.adicionarFerramenta({ ...ferramenta, codigo: 'QA-DEPOIS-DA-RECUPERACAO' });
    })()`);
    assert.ok(novoId > 9000);
    assert.deepEqual(con.exceptions, []);
    console.log('PASS retorno à base anterior, segunda restauração e cadastro posterior sem reutilizar o ID do item excluído');
}

try {
    await mkdir(arquivos);
    if (formato === '1.3') await testarTurnoIntegrado();
    else await testarRecuperacao();
} finally {
    await Promise.all([...processos].map(fecharPerfil));
    assert.equal(await realpath(raiz), raiz);
    assert.equal(dirname(raiz), temporarios);
    assert.ok(basename(raiz).startsWith('yamaguchi-recuperacao-'));
    await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(erro => {
        console.warn(`Pasta temporária de teste: ${erro.message}`);
    });
}
