import assert from 'node:assert/strict';
import { entrarComoEncarregado, until } from './chromium-driver.mjs';

export async function testarPastilhas({ client, conectar, url }) {
    const run = client.evaluate;
    const data = '2024-01-15T15:00:00.000Z';
    const cadastro = {
        id: 40, codigo: 'INS-LEGADO', nome: 'Pastilha legada', tipo: 'inserto', categoria: 'torno_cnc',
        unidade: 'un', qtd_atual: 8, qtd_minima: 1, data_cadastro: data,
    };
    const baseMovimento = {
        ferramenta_id: 40, ferramenta_codigo: cadastro.codigo, ferramenta_nome: cadastro.nome,
        responsavel: 'Operadora QA', data_movimento: data,
    };
    const retiradaLegada = { ...baseMovimento, id: 10, tipo: 'saida', quantidade: 3 };
    const entradaLegada = { ...baseMovimento, id: 11, tipo: 'entrada', quantidade: 1 };
    const backupLegado = {
        versao: '1.0', exportado_em: data, ferramentas: [cadastro], movimentos: [retiradaLegada, entradaLegada],
    };

    const antiga = await conectar();
    await antiga.call('Page.navigate', { url: `${url}qa-fixture` });
    await until(() => antiga.evaluate('document.title === "QA fixture"'), 'fixture IndexedDB v5');
    await antiga.evaluate(`new Promise((resolve, reject) => {
        const req = indexedDB.open('YamaguchiDB', 5);
        req.onerror = () => reject(req.error);
        req.onupgradeneeded = () => {
            const db = req.result;
            const ferramentas = db.createObjectStore('ferramentas', { keyPath: 'id', autoIncrement: true });
            ferramentas.createIndex('codigo', 'codigo', { unique: true });
            ferramentas.createIndex('categoria', 'categoria');
            ferramentas.add(${JSON.stringify(cadastro)});
            const movimentos = db.createObjectStore('movimentos', { keyPath: 'id', autoIncrement: true });
            for (const nome of ['ferramenta_id', 'tipo', 'data_movimento']) movimentos.createIndex(nome, nome);
            movimentos.createIndex('referencia', 'referencia', { unique: true });
            movimentos.add(${JSON.stringify(retiradaLegada)});
            db.createObjectStore('bi_cache', { keyPath: 'id', autoIncrement: true });
            db.createObjectStore('configuracoes');
        };
        req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = event => { window.versaoRecebida = event.newVersion; db.close(); };
            resolve();
        };
    })`);
    await client.call('Page.navigate', { url });
    await entrarComoEncarregado(run);
    await until(() => run('Acesso.podeGravar()'), 'sessão apta a gravar');
    assert.equal(await run('abrirBanco().then(db => db.version)'), 6);
    assert.equal(await antiga.evaluate('window.versaoRecebida'), 6);
    assert.equal(await antiga.evaluate(`new Promise(resolve => {
        const req = indexedDB.open('YamaguchiDB', 5);
        req.onerror = () => resolve(req.error.name);
        req.onsuccess = () => { req.result.close(); resolve('aberto'); };
    })`), 'VersionError');
    assert.deepEqual(await run('DB.lerInventario()'), { ferramentas: [cadastro], movimentos: [retiradaLegada] });

    const restaurar = backup => run(`(async () => {
        const { revisao } = await DB.prepararRestauracao();
        return DB.importarDados(${JSON.stringify(backup)}, { revisao, copiaConfirmada: true });
    })()`);
    const abertas = () => run('DB.listarMovimentos().then(ms => calcularSaidasAbertas(ms).map(m => [m.id, m.quantidade]))');
    const inventario = () => run('DB.lerInventario(true)');
    const saldo = id => run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`);
    const movimento = (id, campos) => `DB.adicionarMovimento(${JSON.stringify({
        ferramenta_id: id, quantidade: 1, responsavel: 'Operadora QA', ...campos,
    })})`;
    const recusarSemGravar = async (expressao, motivo) => {
        const antes = await inventario();
        await assert.rejects(run(expressao), motivo);
        assert.deepEqual(await inventario(), antes);
    };
    const devolver = (id, saida_id, condicao, referencia, { controle, ...campos } = {}) => movimento(id, {
        tipo: 'entrada', saida_id, referencia, ...campos, controle_pastilha: { unidade: 'un', condicao, ...controle },
    });
    const retirar = (id, origem, campos = {}, controle = {}) => movimento(id, {
        tipo: 'saida', ...campos, controle_pastilha: { unidade: 'un', origem, ...controle },
    });

    await restaurar(backupLegado);
    assert.deepEqual(await abertas(), [[10, 2]]);
    const backup11 = { ...backupLegado, versao: '1.1', movimentos: [...backupLegado.movimentos, {
        ...entradaLegada, id: 12, natureza: 'devolucao', saida_id: 10,
    }] };
    await restaurar(backup11);
    assert.deepEqual(await abertas(), [[10, 1]]);
    const exportadoLegado = await run('DB.exportarDados()');
    assert.equal(exportadoLegado.versao, '1.1');
    assert.deepEqual(exportadoLegado.ferramentas, backup11.ferramentas);
    assert.deepEqual(exportadoLegado.movimentos, [...backup11.movimentos].reverse());
    await run(devolver(40, 10, 'quebrada', 'LEG-DEV', { observacoes: 'Trinca na devolução' }));
    assert.deepEqual(await abertas(), []);
    assert.equal(await saldo(40), 8);
    const legadoKg = await run(`DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], codigo: 'INS-KG', unidade: 'kg', qtd_atual: 4 })`);
    const saidaKg = await run(movimento(legadoKg, { tipo: 'saida', quantidade: 2 }));
    await recusarSemGravar(devolver(legadoKg, saidaKg, 'reutilizavel', 'KG-MEDIDA', { controle: {
        unidade: 'kg', arestas: [{ fim: 'continua', pecas_usinadas: 10 }],
    } }), /uma pastilha por vez/);
    await run(devolver(legadoKg, saidaKg, 'reutilizavel', 'KG-DEV', { quantidade: 2, controle: { unidade: 'kg' } }));
    assert.equal(await saldo(legadoKg), 4);
    await run(`DB.obterFerramenta(${legadoKg}).then(f => DB.atualizarFerramenta(f, { unidade: 'un' }))`);
    console.log('PASS migração v5→v6, conexão v5 recusada, FIFO 1.0, vínculo 1.1 e devolução de saída legada');

    const id = await run(`DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], codigo: 'INS-QA', qtd_atual: 10, arestas_por_pastilha: 3 })`);
    const outra = await conectar();
    await outra.call('Page.navigate', { url });
    await entrarComoEncarregado(outra.evaluate);
    const saida = await run(retirar(id, 'nova', { quantidade: 5 }));
    assert.equal(await saldo(id), 5);
    assert.equal(await run(`DB.listarMovimentos().then(ms => ms.find(m => m.id === ${saida}).controle_pastilha.arestas_total)`), 3);
    await recusarSemGravar(movimento(id, { tipo: 'entrada', saida_id: saida }), /controle de pastilha/);
    await recusarSemGravar(devolver(id, saida, 'quebrada', 'DEV-SEM-MOTIVO', { observacoes: '  ' }), /observação/);
    await recusarSemGravar(devolver(id, saida, 'quebrada', undefined, { observacoes: 'Lascada' }), /referência/);
    await recusarSemGravar(devolver(id, saida, 'desgaste', 'DEV-EXCESSO', { quantidade: 6 }), /excede/);
    await recusarSemGravar(devolver(40, saida, 'desgaste', 'DEV-FERRAMENTA-ERRADA'), /excede/);
    await recusarSemGravar(devolver(id, saida, 'reutilizavel', 'DEV-ESGOTADA', { controle: {
        arestas: Array.from({ length: 3 }, () => ({ fim: 'desgaste' })),
    } }), /sem arestas/);
    await recusarSemGravar(devolver(id, saida, 'desgaste', 'DEV-PREMATURA', { controle: {
        arestas: [{ fim: 'desgaste', pecas_usinadas: 0 }],
    } }), /todas as arestas/);
    for (const pecas_usinadas of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '5', null]) {
        await recusarSemGravar(devolver(id, saida, 'reutilizavel', 'DEV-CONTAGEM', { controle: {
            arestas: [{ fim: 'continua', pecas_usinadas }],
        } }), /peças usinadas/);
    }

    const estadoAntesDescarte = await inventario();
    const quebrar = ref => devolver(id, saida, 'quebrada', ref, { observacoes: 'Lascada', data_movimento: data });
    const concorrencia = await Promise.allSettled([run(quebrar('  Quebra-01 ')), outra.evaluate(quebrar('QUEBRA-01'))]);
    assert.equal(concorrencia.filter(r => r.status === 'fulfilled').length, 1);
    assert.match(concorrencia.find(r => r.status === 'rejected').reason.message, /referência já foi registrada/);
    assert.equal((await inventario()).revisao, estadoAntesDescarte.revisao + 1);
    assert.equal(await saldo(id), 5);
    await run(devolver(id, saida, 'desgaste', 'DEV-FIM-DE-VIDA'));
    const etiqueta = await run(devolver(id, saida, 'reutilizavel', 'ETIQUETA-1', { controle: {
        operador: 'Operadora QA', arestas: [{ fim: 'desgaste', pecas_usinadas: 0 }, { fim: 'continua', pecas_usinadas: 20 }],
    } }));
    assert.equal(await saldo(id), 6);
    assert.deepEqual(await abertas(), [[saida, 2]]);
    await recusarSemGravar(retirar(id, 'nova', { quantidade: 6 }), /Disponível sem etiqueta/);
    await recusarSemGravar(`DB.obterFerramenta(${id}).then(f => DB.atualizarFerramenta(f, { qtd_atual: 0 }, { responsavel: 'QA', motivo: 'Conferência' }))`, /etiquetadas/);
    await recusarSemGravar(`DB.obterFerramenta(${id}).then(f => DB.atualizarFerramenta(f, { tipo: 'fresa', arestas_por_pastilha: undefined }))`, /retiradas em aberto/);
    const reuso = retirar(id, 'reuso', {}, { devolucao_anterior_id: etiqueta });
    const etiquetas = await Promise.allSettled([run(reuso), outra.evaluate(reuso)]);
    assert.equal(etiquetas.filter(r => r.status === 'fulfilled').length, 1);
    assert.match(etiquetas.find(r => r.status === 'rejected').reason.message, /etiqueta.*disponível/);
    const reemitida = etiquetas.find(r => r.status === 'fulfilled').value;
    assert.equal(await saldo(id), 5);
    await run(devolver(id, reemitida, 'quebrada', 'DEV-REEMITIDA', { observacoes: 'Aresta lascada', controle: {
        arestas: [{ fim: 'desgaste', pecas_usinadas: 30 }, { fim: 'quebra', pecas_usinadas: 10 }],
    } }));
    const disputar = ref => devolver(id, saida, 'desgaste', ref, { quantidade: 2 });
    const retornos = await Promise.allSettled([run(disputar('CONC-A')), outra.evaluate(disputar('CONC-B'))]);
    assert.equal(retornos.filter(r => r.status === 'fulfilled').length, 1);
    assert.match(retornos.find(r => r.status === 'rejected').reason.message, /excede/);
    assert.deepEqual(await abertas(), []);
    assert.equal(await saldo(id), 5);
    console.log('PASS parcial misto, baixa sem crédito, observação obrigatória, limites de arestas e concorrência por referência, quantidade e etiqueta');

    await run(`(() => {
        const add = IDBObjectStore.prototype.add;
        window.reporAdd = () => { IDBObjectStore.prototype.add = add; };
        IDBObjectStore.prototype.add = function (registro) {
            const pedido = add.call(this, registro);
            if (registro.referencia === 'FORCAR-ABORTO') {
                pedido.addEventListener('success', () => { window.gravouAntesDoAborto = true; this.transaction.abort(); });
            }
            return pedido;
        };
    })()`);
    await recusarSemGravar(retirar(id, 'nova', { referencia: 'FORCAR-ABORTO' }), /interrompida|abortad/i);
    assert.equal(await run('window.gravouAntesDoAborto'), true);
    await run('window.reporAdd()');
    await outra.evaluate('Acesso.bloquear()');
    const antesDoBloqueio = await inventario();
    await assert.rejects(outra.evaluate(retirar(id, 'nova')), /sessão mudou/);
    assert.deepEqual(await inventario(), antesDoBloqueio);
    const extra = await run(retirar(id, 'sem_historico'));
    await run(devolver(id, extra, 'reutilizavel', 'ETIQUETA-ATIVA', { controle: { arestas: [] } }));
    await recusarSemGravar(`DB.obterFerramenta(${id}).then(f => DB.excluirFerramenta(f, true))`, /etiquetadas/);
    const exportado = await run('DB.exportarDados()');
    assert.equal(exportado.versao, '1.2');
    const valido = structuredClone(exportado);
    const invalido = structuredClone(exportado);
    invalido.ferramentas.find(f => f.id === id).qtd_atual = 0;
    const baseParaRestaurar = await inventario();
    await assert.rejects(restaurar(invalido), /etiquetadas sem estoque/);
    await assert.rejects(restaurar({ ...valido, versao: '1.1' }), /exige a versão 1.2/);
    const reusoDuplicado = structuredClone(valido);
    const retiradaDeReuso = reusoDuplicado.movimentos.find(m => m.id === reemitida);
    reusoDuplicado.movimentos.push({ ...retiradaDeReuso, id: Math.max(...valido.movimentos.map(m => m.id)) + 1 });
    await assert.rejects(restaurar(reusoDuplicado), /etiqueta.*disponível/);
    const semCondicao = structuredClone(valido);
    delete semCondicao.movimentos.find(m => m.referencia === 'DEV-FIM-DE-VIDA').controle_pastilha;
    await assert.rejects(restaurar(semCondicao), /condição/);
    assert.deepEqual(await inventario(), baseParaRestaurar);
    await assert.rejects(run(`DB.importarDados(${JSON.stringify(valido)}, { revisao: ${baseParaRestaurar.revisao} })`), /confirme o backup/);
    await restaurar(valido);
    assert.deepEqual(await run('DB.lerInventario()'), { ferramentas: valido.ferramentas, movimentos: valido.movimentos });
    await recusarSemGravar(`DB.adicionarMovimento({ ferramenta_id: ${id}, tipo: 'entrada', quantidade: 1, responsavel: 'QA' },
        { revisao: ${baseParaRestaurar.revisao} })`, /inventário mudou/);
    await recusarSemGravar(`(async () => {
        const agora = Date.now;
        const expiraEm = Acesso.resumo().expiraEm;
        Date.now = () => expiraEm;
        try { return await ${retirar(id, 'nova')}; }
        finally { Date.now = agora; }
    })()`, /somente leitura/);
    console.log('PASS aborto atômico, sessão bloqueada e expirada, ida e volta em JSON 1.2, salvaguarda e revisão');
}
