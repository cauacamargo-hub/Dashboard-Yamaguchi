import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { entrarComoEncarregado } from './chromium-driver.mjs';

const playwrightPath = process.argv[2];
if (!playwrightPath) throw new Error('Informe o caminho do pacote node_modules/playwright.');
const require = createRequire(import.meta.url);
const { firefox } = require(resolve(playwrightPath));
const navegador = await firefox.launch();

try {
    console.log(`Firefox ${navegador.version()} (Playwright)`);
    const contexto = await navegador.newContext({
        timezoneId: 'America/Sao_Paulo',
        viewport: { width: 320, height: 568 },
        acceptDownloads: true,
        offline: true,
    });
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(6000);
    const erros = [];
    pagina.on('pageerror', erro => erros.push(erro.message));

    const abrirTela = async nome => {
        await pagina.locator('#btn-hamburger').click();
        await pagina.locator(`[data-page="${nome}"]`).click();
    };

    await pagina.goto(new URL('../index.html', import.meta.url).href);
    await entrarComoEncarregado(expressao => pagina.evaluate(expressao), { demo: true });
    await pagina.waitForFunction(() => document.getElementById('kpi-total').textContent === '9');
    assert.equal(await pagina.evaluate(() => navigator.onLine), false);
    assert.equal(await pagina.evaluate(() => Chart.version), '4.4.0');

    await abrirTela('ferramentas');
    await pagina.locator('#ferramentas-tbody button').first().waitFor();
    assert.equal(await pagina.evaluate(() => window.innerWidth), 320);
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    assert.equal(await pagina.locator('#page-ferramentas .table-scroll').evaluate(tabela => {
        tabela.scrollLeft = 40;
        return tabela.scrollLeft > 0;
    }), true);
    await pagina.locator('#btn-nova-ferramenta').click();
    assert.equal(await pagina.evaluate(() => document.activeElement.id), 'fer-codigo');
    await pagina.locator('#fer-codigo').fill('FX-01');
    await pagina.keyboard.press('Escape');
    await pagina.locator('#modal-confirm[open]').waitFor();
    await pagina.keyboard.press('Escape');
    await pagina.locator('#modal-confirm').waitFor({ state: 'hidden' });
    assert.equal(await pagina.locator('#overlay-ferramenta').evaluate(el => el.open), true);

    await pagina.locator('#fer-nome').fill('Fresa Ø de teste');
    await pagina.locator('#fer-categoria').selectOption('torno_cnc');
    await pagina.locator('#fer-tipo').selectOption('fresa');
    await pagina.locator('#fer-qtd-min').fill('1');
    await pagina.locator('#fer-qtd-atual').fill('2');
    await pagina.locator('#btn-salvar-fer').click();
    await pagina.locator('[aria-label="Editar FX-01"]').waitFor();
    const ferramenta = await pagina.evaluate(async () => (await DB.listarFerramentas()).find(f => f.codigo === 'FX-01'));
    assert.equal(ferramenta.qtd_atual, 2);

    await abrirTela('movimentos');
    await pagina.locator('#mov-ferramenta').selectOption(String(ferramenta.id));
    await pagina.locator('input[name="mov-tipo"][value="saida"]').evaluate(input => input.click());
    await pagina.locator('#mov-quantidade').fill('2');
    await pagina.locator('#mov-responsavel').fill('João QA');
    assert.equal(await pagina.locator('#mov-referencia').count(), 0);
    await pagina.locator('#mov-maquina').fill('Centro #1');
    await pagina.locator('#btn-registrar-mov').click();
    await pagina.waitForFunction(async id => (await DB.obterFerramenta(id)).qtd_atual === 0, ferramenta.id);

    await abrirTela('relatorios');
    await pagina.locator('#rel-tbody td.font-mono').first().waitFor();
    await pagina.locator('#rel-busca').fill('FX-01');
    const [download] = await Promise.all([
        pagina.waitForEvent('download'),
        pagina.locator('#btn-exportar-csv').click(),
    ]);
    const csv = await readFile(await download.path(), 'utf8');
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.match(csv, /"FX-01";"Fresa Ø de teste";"Saída";"2";"João QA";"Centro #1"/);

    const backup = await pagina.evaluate(() => DB.exportarDados());
    const vazio = { ...backup, ferramentas: [], movimentos: [] };
    const selecionarBackup = async dados => pagina.locator('#input-importar').setInputFiles({
        name: 'qa-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(dados)),
    });
    await selecionarBackup(vazio);
    await pagina.locator('#modal-confirm[open]').waitFor();
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.getElementById('btn-importar-json').disabled);
    assert.equal(await pagina.evaluate(() => DB.listarFerramentas().then(fs => fs.length)), 10);

    await selecionarBackup(vazio);
    const [salvaguarda] = await Promise.all([pagina.waitForEvent('download'), pagina.locator('#confirm-backup').click()]);
    await pagina.locator('#confirm-backup-verificado').setInputFiles({
        name: salvaguarda.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await salvaguarda.path()),
    });
    await pagina.waitForFunction(() => !document.getElementById('confirm-btn').disabled);
    await pagina.locator('#confirm-btn').click();
    await pagina.waitForFunction(() => !document.getElementById('btn-importar-json').disabled);
    await pagina.reload();
    await entrarComoEncarregado(expressao => pagina.evaluate(expressao));
    await pagina.waitForFunction(() => document.getElementById('kpi-total').textContent === '0');
    assert.equal(await pagina.evaluate(() => DB.listarMovimentos().then(ms => ms.length)), 0);
    assert.deepEqual(erros, []);
    console.log('PASS arquivo local offline, layout a 320px, editor, estoque zero, CSV, cancelamento e restauração persistente');
} finally {
    await navegador.close();
}
