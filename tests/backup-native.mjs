import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, entrarComoEncarregado, until } from './chromium-driver.mjs';

const [executavel, pastaOuArquivo, opcao] = process.argv.slice(2);
const modo = pastaOuArquivo === '--interromper' ? pastaOuArquivo : opcao;
assert.ok(executavel && pastaOuArquivo, 'Informe o executável e a pasta de teste ou o arquivo JSON com --restaurar.');
const perfis = await mkdtemp(join(await realpath(tmpdir()), 'yamaguchi-perfis-qa-'));
const raiz = fileURLToPath(new URL('../', import.meta.url));
const tipos = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpeg': 'image/jpeg',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const servidor = createServer(async (req, res) => {
    const rota = new URL(req.url, 'http://localhost').pathname;
    const arquivo = resolve(raiz, '.' + (rota === '/' ? '/index.html' : rota));
    if (!arquivo.startsWith(resolve(raiz) + sep)) {
        res.writeHead(403).end();
        return;
    }
    try {
        const conteudo = await readFile(arquivo);
        res.writeHead(200, { 'Content-Type': tipos[extname(arquivo)] ?? 'application/octet-stream' }).end(conteudo);
    } catch {
        res.writeHead(404).end();
    }
});
const navegadores = [];

async function abrirPerfil(nome, argumentos, reabrir = false) {
    const perfil = join(perfis, nome);
    if (reabrir) await rm(join(perfil, 'DevToolsActivePort'), { force: true });
    else await mkdir(perfil);
    const processo = spawn(executavel, [
        '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--disable-sync', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, ...argumentos,
    ], { stdio: 'ignore' });
    processo.on('error', erro => console.error(erro.message));
    const navegador = { processo };
    navegadores.push(navegador);
    const aba = await until(async () => {
        try {
            const porta = (await readFile(join(perfil, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
            return (await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json()).find(a => a.type === 'page');
        } catch {
            return null;
        }
    }, `janela do perfil descartável ${nome}`);
    navegador.cliente = await connect(aba);
    return navegador;
}

function movimento(avaliar, referencia, quantidade) {
    return avaliar(`DB.listarFerramentas().then(fs => {
        const ferramenta = fs.find(f => f.codigo === 'FRE-001');
        return DB.adicionarMovimento({ ferramenta_id: ferramenta.id, tipo: 'entrada',
            quantidade: ${quantidade}, responsavel: 'Homologação fictícia', referencia: ${JSON.stringify(referencia)}
        }, { ferramentaOriginal: ferramenta });
    })`);
}

async function servirPainel() {
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    return `http://127.0.0.1:${servidor.address().port}/`;
}

async function interromperEscrita(origem, primeiro) {
    const { evaluate } = origem.cliente;
    await evaluate(`FileSystemWritableFileStream.prototype.close = function () {
        window.qaAguardandoFecharStream = true;
        return new Promise(() => {});
    }`);
    await movimento(evaluate, 'QA-NATIVO-INTERROMPIDO', 1);
    await evaluate('document.getElementById("backup-agora").click()');
    await until(() => evaluate('window.qaAguardandoFecharStream === true'), 'gravação no ponto anterior ao close');
    const anterior = await evaluate('DB.lerEstadoBackupAutomatico().then(e => ({ revisao: e.revisao, ultimo: e.ultimo }))');
    assert.equal(anterior.revisao, primeiro.revisao + 1);
    assert.deepEqual(anterior.ultimo, primeiro);
    const saiu = once(origem.processo, 'exit');
    assert.ok(origem.processo.kill());
    await saiu;
}

async function ensaiarPasta() {
    const laboratorio = await mkdtemp(join(await realpath(pastaOuArquivo), 'yamaguchi-backup-qa-'));
    const pastaPai = laboratorio;
    const url = await servirPainel();
    const origem = await abrirPerfil('origem', [`--app=${url}`, '--window-size=1100,820']);
    const { call, evaluate } = origem.cliente;
    console.log((await call('Browser.getVersion')).product);
    try {
        await until(() => evaluate('typeof Acesso !== "undefined"').catch(() => false), 'módulo de acesso');
        // A senha fictícia configura apenas este perfil, sem disparar o gerenciador de senhas.
        await evaluate("Acesso.configurar('Administrador QA 2026').then(() => true)");
        await call('Page.reload');
        await until(() => evaluate('document.querySelector("#acesso-form")?.hidden === false').catch(() => false),
            'tela de login após configuração do perfil');
        await entrarComoEncarregado(evaluate, { demo: true });
    } catch (erro) {
        const estado = await evaluate(`({
            origem: location.href,
            erro: document.querySelector('#acesso-erro')?.textContent,
            enviando: document.querySelector('#acesso-enviar')?.disabled,
            formularioOculto: document.querySelector('#acesso-form')?.hidden,
            opcoesOcultas: document.querySelector('#acesso-opcoes')?.hidden
        })`).catch(() => null);
        throw new Error(`Configuração do perfil de teste: ${JSON.stringify(estado)}`, { cause: erro });
    }
    assert.equal(await evaluate('location.href'), url);
    await movimento(evaluate, 'QA-NATIVO-CONFIRMADO', 3);
    await evaluate(`DB.adicionarSolicitacaoCompra({ item: 'Item fictício QA', quantidade: 2, maquina: 'QA', prioridade: 'normal' })`);
    await evaluate(`(() => {
        document.title = 'Homologação Yamaguchi — perfil descartável';
        const seletorNativo = window.showDirectoryPicker.bind(window);
        window.showDirectoryPicker = async opcoes => {
            try {
                const pasta = await seletorNativo({ ...opcoes, startIn: 'desktop' });
                if (pasta.name !== ${JSON.stringify(basename(pastaPai))}) {
                    window.qaSelecao = 'O Chrome retornou outra pasta. A seleção foi recusada pelo ensaio.';
                    throw new Error('Selecione a pasta descartável informada pelo ensaio.');
                }
                window.qaSelecao = 'O seletor retornou a pasta descartável.';
                return pasta;
            } catch (erro) {
                if (erro.name === 'AbortError') window.qaSelecao = 'O seletor foi fechado sem conceder acesso.';
                throw erro;
            }
        };
        navegarPara('relatorios');
        BackupAutomatico.agendar(0);
    })()`);
    await until(() => evaluate('!document.getElementById("backup-escolher").hidden'), 'seletor nativo habilitado');
    console.log(`Perfil isolado PID ${origem.processo.pid}. Selecione no diálogo: ${pastaPai}`);
    await call('Page.bringToFront');

    let selecaoExibida;
    const primeiro = await until(async () => {
        const { selecao, ultimo } = await evaluate(`DB.lerEstadoBackupAutomatico().then(e => ({
            selecao: window.qaSelecao, ultimo: e.ultimo?.revisao === e.revisao && e.ultimo
        }))`);
        if (selecao && selecao !== selecaoExibida) {
            console.log(selecao);
            selecaoExibida = selecao;
        }
        return ultimo;
    }, 'permissão pelo seletor nativo e primeiro arquivo confirmado', 480_000);
    const pastaReal = join(pastaPai, 'Yamaguchi Backups');
    const arquivoConfirmado = join(pastaReal, primeiro.nome);
    const bytes = await readFile(arquivoConfirmado);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const esperado = JSON.parse(bytes.toString('utf8'));
    assert.equal(esperado.versao, '1.3');
    assert.deepEqual(esperado.movimentos.map(m => m.referencia), ['QA-NATIVO-CONFIRMADO']);
    assert.equal(bytes.length, primeiro.tamanho);
    const outraCopiaValida = join(pastaReal, 'outra-copia-valida.json');
    await writeFile(outraCopiaValida, bytes, { flag: 'wx' });
    console.log(`PASS seletor nativo, gravação real e releitura da revisão ${primeiro.revisao}: ${arquivoConfirmado}`);
    console.log(`SHA-256 da cópia confirmada: ${sha256}`);

    // Pausa a tentativa depois da escrita real e antes do fechamento do stream.
    // A interrupção encerra apenas o processo cujo perfil foi criado por este ensaio.
    await interromperEscrita(origem, primeiro);
    assert.deepEqual(await readFile(arquivoConfirmado), bytes);
    const resquicios = await Promise.all((await readdir(pastaReal))
        .filter(nome => nome !== primeiro.nome && nome !== basename(outraCopiaValida))
        .map(async nome => ({ nome, conteudo: await readFile(join(pastaReal, nome)) })));
    const vazio = resquicios.find(({ nome, conteudo }) => nome.endsWith('.json') && conteudo.length === 0);
    const temporario = resquicios.find(({ nome }) => nome.endsWith('.crswap'));
    assert.ok(vazio && temporario, 'O Chrome deve deixar ambos os resíduos no cenário de interrupção antes de fechar.');
    console.log(`PASS encerramento abrupto antes de close; arquivo anterior idêntico. Entradas da tentativa: ${
        JSON.stringify(resquicios.map(({ nome, conteudo }) => ({ nome, bytes: conteudo.length }))) }`);

    const inspecao = await abrirPerfil('origem', [`--app=${url}`, '--window-size=1100,820'], true);
    const lerInspecao = inspecao.cliente.evaluate;
    await entrarComoEncarregado(lerInspecao);
    await lerInspecao(`document.title = 'Inspeção Yamaguchi — perfil descartável'; navegarPara('relatorios')`);
    const selector = '#backup-residuos-lista';
    await until(() => lerInspecao(`!document.getElementById('backup-autorizar').hidden || document.querySelector('${selector}').children.length > 0`),
        'inspeção reaparece após reabrir o perfil descartável');
    if (await lerInspecao("!document.getElementById('backup-autorizar').hidden")) {
        console.log('Na janela “Inspeção Yamaguchi — perfil descartável”, autorize a mesma pasta de teste, se o Chrome solicitar.');
        await inspecao.cliente.call('Page.bringToFront');
        await inspecao.cliente.call('Runtime.evaluate', { expression: "document.getElementById('backup-autorizar').click()", userGesture: true });
    }
    await until(() => lerInspecao(`document.querySelector('${selector}').children.length >= 2`),
        'detecção dos dois resíduos na interface', 420_000);
    assert.deepEqual(await lerInspecao(`Array.from(document.querySelector('${selector}').children, item => item.textContent)`),
        [`JSON vazio · ${vazio.nome}`, `Temporário .crswap · ${temporario.nome}`]);
    assert.deepEqual(await readFile(arquivoConfirmado), bytes);
    assert.deepEqual(await readFile(outraCopiaValida), bytes);
    for (const { nome, conteudo } of resquicios) {
        assert.deepEqual(await readFile(join(pastaReal, nome)), conteudo);
    }
    console.log('PASS a interface identificou o JSON vazio e o .crswap após reabrir; os dois JSONs válidos e os resíduos ficaram intactos.');

    await restaurarOffline(arquivoConfirmado, esperado);
    console.log(`Artefatos: ${laboratorio}`);
}

async function ensaiarInterrupcaoPrivada() {
    const url = await servirPainel();
    const argumentos = ['--headless=new', url];
    const origem = await abrirPerfil('origem', argumentos);
    const { evaluate } = origem.cliente;
    await entrarComoEncarregado(evaluate, { demo: true });
    await movimento(evaluate, 'QA-NATIVO-CONFIRMADO', 3);
    await evaluate(`window.showDirectoryPicker = () => navigator.storage.getDirectory();
        navegarPara('relatorios'); BackupAutomatico.agendar(0)`);
    await until(() => evaluate('!document.getElementById("backup-escolher").hidden'), 'pasta de ensaio habilitada');
    await evaluate('document.getElementById("backup-escolher").click()');
    const obterUltimo = 'DB.lerEstadoBackupAutomatico().then(e => e.ultimo?.revisao === e.revisao && e.ultimo)';
    const primeiro = await until(() => evaluate(obterUltimo), 'primeira cópia no diretório privado do navegador');
    const arquivoAnterior = `(async () => {
        const raiz = await navigator.storage.getDirectory();
        const pasta = await raiz.getDirectoryHandle('Yamaguchi Backups');
        const arquivo = await (await pasta.getFileHandle(${JSON.stringify(primeiro.nome)})).getFile();
        return arquivo.text();
    })()`;
    const texto = await evaluate(arquivoAnterior);
    await interromperEscrita(origem, primeiro);

    const reaberto = await abrirPerfil('origem', argumentos, true);
    const ler = reaberto.cliente.evaluate;
    await entrarComoEncarregado(ler);
    assert.equal(await ler(arquivoAnterior), texto);
    assert.deepEqual(await ler('DB.lerEstadoBackupAutomatico().then(e => e.ultimo)'), primeiro);
    const movimentos = await ler('DB.listarMovimentos()');
    assert.equal(movimentos.filter(m => m.referencia === 'QA-NATIVO-INTERROMPIDO').length, 1);
    const copiaPendente = await until(() => ler('DB.lerCopiaLocalBackup().then(c => c.revisao === ' + (primeiro.revisao + 1) + ' && c)'),
        'cópia local da revisão pendente após reabrir');
    assert.ok(JSON.parse(copiaPendente.texto).movimentos.some(m => m.referencia === 'QA-NATIVO-INTERROMPIDO'));
    await ler("navegarPara('relatorios')");
    const relatorio = await until(() => ler(`(() => {
        const itens = [...document.querySelectorAll('#backup-residuos-lista li')].map(item => item.textContent);
        return itens.some(item => item.startsWith('JSON vazio · ')) &&
            itens.some(item => item.startsWith('Temporário .crswap · ')) && itens;
    })()`), 'JSON vazio e .crswap reais identificados no diretório privado após reabrir');
    assert.ok(relatorio.every(item => !item.includes(primeiro.nome)));
    console.log(`PASS interrupção do processo, detecção de ambos os resíduos no diretório privado e preservação da revisão ${primeiro.revisao}. A revisão ${copiaPendente.revisao} permaneceu no inventário e na cópia local.`);
}

async function restaurarOffline(arquivo, esperado) {
    const destino = await abrirPerfil('destino', ['--headless=new', 'about:blank']);
    await destino.cliente.call('Network.enable');
    await destino.cliente.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await destino.cliente.call('Page.navigate', { url: new URL('../index.html', import.meta.url).href });
    const lerDestino = destino.cliente.evaluate;
    await entrarComoEncarregado(lerDestino);
    assert.equal(await lerDestino('navigator.onLine'), false);
    assert.equal(await lerDestino('DB.listarFerramentas().then(fs => fs.length)'), 0);
    await lerDestino("navegarPara('relatorios')");
    const { root } = await destino.cliente.call('DOM.getDocument');
    const { nodeId } = await destino.cliente.call('DOM.querySelector', { nodeId: root.nodeId, selector: '#input-importar' });
    await destino.cliente.call('DOM.setFileInputFiles', { nodeId, files: [arquivo] });
    await until(() => lerDestino('document.querySelector("#confirm-btn").closest("dialog").open'), 'diálogo de restauração');
    await lerDestino('document.getElementById("confirm-btn").click()');
    await until(() => lerDestino(`DB.listarFerramentas().then(fs => fs.length === ${esperado.ferramentas.length})`), 'restauração offline concluída');
    const restaurado = await lerDestino('DB.lerInventario(false, true)');
    assert.deepEqual(restaurado, {
        ferramentas: esperado.ferramentas, movimentos: esperado.movimentos, solicitacoes: esperado.solicitacoes,
    });
    await destino.cliente.call('Page.reload');
    await until(() => lerDestino('document.body?.hasAttribute("data-painel-bloqueado")').catch(() => false), 'recarga offline');
    await entrarComoEncarregado(lerDestino);
    assert.equal(await lerDestino('navigator.onLine'), false);
    assert.deepEqual(await lerDestino('DB.lerInventario(false, true)'), restaurado);
    console.log(`PASS restauração offline persistiu após recarga: ${restaurado.ferramentas.length} ferramentas, ${restaurado.movimentos.length} movimento e ${restaurado.solicitacoes.length} solicitação.`);
}

try {
    if (modo === '--restaurar') {
        const arquivo = await realpath(pastaOuArquivo);
        const esperado = JSON.parse(await readFile(arquivo, 'utf8'));
        await restaurarOffline(arquivo, esperado);
    } else if (modo === '--interromper') {
        await ensaiarInterrupcaoPrivada();
    } else {
        await ensaiarPasta();
    }
} finally {
    for (const { processo, cliente } of navegadores) {
        if (processo.exitCode === null && processo.signalCode === null) {
            const saiu = once(processo, 'exit');
            processo.kill();
            await saiu;
        }
        cliente?.close();
    }
    servidor.close();
}
