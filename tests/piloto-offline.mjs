import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { entrarComoEncarregado } from './chromium-driver.mjs';

const [biblioteca, executavelOpera] = process.argv.slice(2);
if (!biblioteca) throw new Error('Informe o caminho do Playwright e, para Opera, o executável como segundo argumento.');
const require = createRequire(import.meta.url);
const { chromium, firefox } = require(resolve(biblioteca));
const navegador = executavelOpera
    ? await chromium.launch({ executablePath: resolve(executavelOpera) })
    : await firefox.launch();
const ARQUIVO = process.env.YAMAGUCHI_INDEX_HTML
    ? pathToFileURL(resolve(process.env.YAMAGUCHI_INDEX_HTML)).href
    : new URL('../index.html', import.meta.url).href;
const INICIO = Date.now();
const TRINTA_DIAS = 30 * 24 * 60 * 60 * 1000;

try {
    const contexto = await navegador.newContext({ offline: true, acceptDownloads: true, timezoneId: 'America/Sao_Paulo' });
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(15_000);
    const erros = [];
    const requisicoes = [];
    pagina.on('pageerror', erro => erros.push(erro.message));
    pagina.on('request', pedido => {
        if (/^https?:/.test(pedido.url())) requisicoes.push(pedido.url());
    });
    // Simula somente o relógio desta página, sem alterar o horário do computador.
    await pagina.addInitScript(inicio => {
        window.horaDoPiloto = inicio;
        Date.now = () => window.horaDoPiloto;
    }, INICIO);

    const el = seletor => pagina.locator(seletor);
    const senhaAdmin = 'Administrador QA 2026';
    const relatorios = async () => {
        await el('[data-page="relatorios"]').click();
        await pagina.waitForFunction(() => /registros? encontrados?/.test(document.getElementById('rel-count').textContent));
    };
    const entrar = async (perfil, senha) => {
        await el('#acesso-perfil').selectOption(perfil);
        if (perfil === 'admin') await el('#acesso-senha').fill(senha);
        else assert.equal(await el('#acesso-senha').isVisible(), false);
        await el('#acesso-enviar').click();
        if (perfil === 'admin') await el('#acesso-gestao').waitFor();
        else await el('#acesso-entrada').waitFor({ state: 'hidden' });
    };
    const administrar = async acao => {
        await el('#acesso-gerenciar').click();
        await el('#acesso-admin-acao').selectOption(acao);
        await el('#acesso-admin-senha').fill(senhaAdmin);
        await el('#acesso-admin-enviar').click();
        await el('#acesso-admin').waitFor({ state: 'hidden' });
    };
    const baixar = async seletor => {
        const [arquivo] = await Promise.all([pagina.waitForEvent('download'), el(seletor).click()]);
        return { nome: arquivo.suggestedFilename(), conteudo: await readFile(await arquivo.path()) };
    };
    const gravar = async (id, tipo, quantidade) => pagina.evaluate(
        dados => DB.adicionarMovimento(dados), { ferramenta_id: id, tipo, quantidade, responsavel: 'Ana QA' });
    const verificarVencimento = async (id, perfil, esperado) => {
        await pagina.waitForFunction(papel => Acesso.resumo()?.papel === papel && Acesso.resumo().estado === 'expirado', perfil);
        assert.match(await el('#acesso-status').textContent(), /somente leitura/);
        await assert.rejects(gravar(id, 'entrada', 1), /somente leitura/);
        await relatorios();
        assert.equal(await el('#btn-importar-json').isVisible(), false);
        const csv = await baixar('#btn-exportar-csv');
        assert.match(csv.conteudo.toString('utf8'), /Ana QA/);
        const backup = await baixar('#btn-exportar-json');
        const dados = JSON.parse(backup.conteudo);
        assert.deepEqual(Object.keys(dados).sort(), ['exportado_em', 'ferramentas', 'movimentos', 'versao']);
        assert.equal(dados.versao, '1.1');
        assert.deepEqual({ ferramentas: dados.ferramentas, movimentos: dados.movimentos }, esperado);
        console.log(`PASS ${perfil} vencido: gravação e importação bloqueadas; consulta, CSV e JSON disponíveis`);
        return backup;
    };

    await pagina.goto(ARQUIVO);
    assert.equal(await pagina.evaluate(() => navigator.onLine), false);
    assert.equal(await pagina.evaluate(() => location.protocol), 'file:');
    await entrarComoEncarregado(expressao => pagina.evaluate(expressao));
    await pagina.waitForFunction(() => document.querySelector('#kpi-total').textContent === '0');
    assert.equal(await pagina.evaluate(() => Acesso.disponivel()), true);
    assert.equal(await pagina.evaluate(() => Acesso.resumo().expiraEm), INICIO + TRINTA_DIAS);
    const versao = executavelOpera ? `Opera (Chromium ${navegador.version()})` : `Firefox ${navegador.version()}`;
    console.log(`${versao} · index.html offline · banco novo vazio`);

    const id = await pagina.evaluate(() => DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], codigo: 'QA-OFFLINE', qtd_atual: 4 }));
    await pagina.evaluate(id => DB.obterFerramenta(id).then(f => DB.atualizarFerramenta(f, { qtd_atual: 5 }, { responsavel: "QA", motivo: "Contagem" })), id);
    await gravar(id, 'saida', 3);
    await gravar(id, 'entrada', 1);
    const esperado = await pagina.evaluate(() => DB.lerInventario());
    assert.equal(esperado.ferramentas[0].qtd_atual, 3);
    assert.equal(esperado.movimentos.length, 3);
    assert.equal(await pagina.evaluate(() => Acesso.resumo().expiraEm), INICIO + TRINTA_DIAS);
    await el('#acesso-bloquear').click();
    await entrar('admin', senhaAdmin);
    assert.equal(await el('main').isVisible(), false);
    await assert.rejects(gravar(id, 'entrada', 1), /operado pelo encarregado/);
    await administrar('encerrar');
    await el('#acesso-sair-admin').click();
    await entrar('encarregado');
    assert.equal(await pagina.evaluate(() => Acesso.resumo().estado), 'bloqueado');
    await assert.rejects(gravar(id, 'entrada', 1), /somente leitura/);
    await el('#acesso-bloquear').click();
    await entrar('admin', senhaAdmin);
    await administrar('renovar');
    await el('#acesso-sair-admin').click();
    await entrar('encarregado');
    await pagina.evaluate(async hora => { window.horaDoPiloto = hora; await TelaAcesso.reavaliar(); }, INICIO + TRINTA_DIAS - 1);
    assert.equal(await pagina.evaluate(() => Acesso.resumo().estado), 'ativo');
    await pagina.evaluate(async hora => { window.horaDoPiloto = hora; await TelaAcesso.reavaliar(); }, INICIO + TRINTA_DIAS);
    const backup = await verificarVencimento(id, 'encarregado', esperado);
    await assert.rejects(pagina.evaluate(async () => {
        const { backup, revisao } = await DB.prepararRestauracao();
        return DB.importarDados(backup, { revisao, copiaConfirmada: true });
    }), /somente leitura/);

    await el('#acesso-bloquear').click();
    await entrar('admin', senhaAdmin);
    await administrar('renovar');
    await el('#acesso-sair-admin').click();
    await entrar('encarregado');
    const vencimentoRenovado = INICIO + 2 * TRINTA_DIAS;
    assert.equal(await pagina.evaluate(() => Acesso.resumo().expiraEm), vencimentoRenovado);
    await relatorios();
    await gravar(id, 'entrada', 5);
    assert.equal(await pagina.evaluate(id => DB.obterFerramenta(id).then(f => f.qtd_atual), id), 8);
    await el('#input-importar').setInputFiles({ name: backup.nome, mimeType: 'application/json', buffer: backup.conteudo });
    await el('#modal-confirm[open]').waitFor();
    assert.equal(await el('#confirm-btn').isDisabled(), true);
    const arquivoSalvaguarda = await baixar('#confirm-backup');
    const salvaguarda = JSON.parse(arquivoSalvaguarda.conteudo);
    assert.equal(salvaguarda.ferramentas[0].qtd_atual, 8);
    assert.equal(salvaguarda.movimentos.length, 4);
    await el('#confirm-backup-verificado').setInputFiles({ name: arquivoSalvaguarda.nome, mimeType: 'application/json', buffer: arquivoSalvaguarda.conteudo });
    await pagina.waitForFunction(() => !document.querySelector('#confirm-btn').disabled);
    await el('#confirm-btn').click();
    await pagina.waitForFunction(() => !document.querySelector('#btn-importar-json').disabled);
    assert.deepEqual(await pagina.evaluate(() => DB.lerInventario()), esperado);

    await pagina.reload();
    assert.equal(await pagina.evaluate(() => navigator.onLine), false);
    await pagina.evaluate(hora => { window.horaDoPiloto = hora; }, INICIO + TRINTA_DIAS);
    await entrar('encarregado');
    assert.deepEqual(await pagina.evaluate(() => DB.lerInventario()), esperado);
    assert.equal(await pagina.evaluate(() => Acesso.resumo().expiraEm), vencimentoRenovado);
    assert.equal(await pagina.evaluate(() => Acesso.resumo().estado), 'ativo');
    assert.deepEqual(requisicoes, []);
    assert.deepEqual(erros, []);
    console.log('PASS JSON baixado, salvaguarda, restauração e recarga: saldo 3, três registros de histórico, mesmos IDs, credenciais e prazos preservados, zero requisições HTTP(S)');
} finally {
    await navegador.close();
}
