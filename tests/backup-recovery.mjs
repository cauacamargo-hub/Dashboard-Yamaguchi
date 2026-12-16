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

assert.ok(['1.0', '1.1', '1.2'].includes(formato), 'Informe uma versão JSON entre 1.0, 1.1 e 1.2.');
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
    return until(() => cliente.evaluate(`Boolean(${expressao})`).catch(() => false), descricao);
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
        await selecionarBackup(cliente, salvaguarda, '#confirm-backup-verificado');
        await esperar(cliente, '!document.getElementById("confirm-btn").disabled', 'salvaguarda conferida').catch(async erro => {
            const aviso = await cliente.evaluate('document.getElementById("confirm-backup-status").textContent');
            throw new Error(`A salvaguarda baixada não liberou a restauração. ${aviso}`, { cause: erro });
        });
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

try {
    await mkdir(arquivos);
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
    await clicar(fonte, '#btn-exportar-json');
    const baixado = await arquivoBaixado('yamaguchi_backup_');
    const exportado = JSON.parse(await readFile(baixado));
    const { ferramentas, movimentos, versao, exportado_em } = exportado;
    assert.equal(versao, formato === '1.2' ? '1.2' : '1.1');
    assert.ok(Number.isFinite(Date.parse(exportado_em)));
    assert.deepEqual({ ferramentas, movimentos }, esperado);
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
    assert.deepEqual(alvo.exceptions, []);
    await fecharPerfil(receptor);

    const reaberto = await iniciarPerfil(navegadorDestino, destino);
    await abrirPainel(reaberto, esperado.ferramentas.length);
    const con = reaberto.cliente;
    assert.deepEqual(await inventario(con), esperado);
    console.log('PASS recuperação entre navegadores e persistência após fechar e reabrir, com IDs, campos e saldos idênticos');

    await abrirRelatorios(con, esperado.movimentos.length);
    await confirmarRestauracao(con, caminhoSalvaguarda);
    assert.deepEqual(await inventario(con), baseAnterior);
    await confirmarRestauracao(con, copia);
    assert.deepEqual(await inventario(con), esperado);
    if (formato === '1.2') {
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
} finally {
    await Promise.all([...processos].map(fecharPerfil));
    assert.equal(await realpath(raiz), raiz);
    assert.equal(dirname(raiz), temporarios);
    assert.ok(basename(raiz).startsWith('yamaguchi-recuperacao-'));
    await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(erro => {
        console.warn(`Pasta temporária de teste: ${erro.message}`);
    });
}
