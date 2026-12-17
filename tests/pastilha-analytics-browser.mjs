import assert from 'node:assert/strict';

export async function testarAnalyticsPastilhas({ run, call, set, text, waitFor, baixarCsvBI }) {
    assert.equal(await run('navigator.onLine'), false);
    await run('navegarPara("bi")');
    assert.match(await text('#bi-pastilhas-status'), /Sem dados suficientes/);
    assert.equal(await run('Chart.getChart(document.querySelector("#bi-pastilhas-ponta canvas")) === undefined'), true);

    await run(`(async () => {
        const ferramenta_id = await DB.adicionarFerramenta({
            ...DEMO_FERRAMENTAS[0], codigo: 'INS-BI', nome: 'Pastilha BI', qtd_atual: 2, arestas_por_pastilha: 3,
        });
        const mover = (campos, controle) => DB.adicionarMovimento({
            ferramenta_id, quantidade: 1, responsavel: 'QA', ...campos, controle_pastilha: { unidade: 'un', ...controle },
        });
        const saida_id = await mover({ tipo: 'saida' }, { origem: 'nova' });
        const devolucao_anterior_id = await mover({
            tipo: 'entrada', saida_id, referencia: 'BI-REUSO', data_movimento: '2026-12-05T02:00:00.000Z',
        }, {
            condicao: 'reutilizavel', operador: 'Ana', arestas: [{ fim: 'desgaste', pecas_usinadas: 50 },
                { fim: 'continua', pecas_usinadas: 20 }],
        });
        const reuso = await mover({ tipo: 'saida' }, { origem: 'reuso', devolucao_anterior_id });
        await mover({
            tipo: 'entrada', saida_id: reuso, referencia: 'BI-QUEBRA', observacoes: 'Lascada',
            data_movimento: '2026-12-06T02:00:00.000Z',
        }, {
            condicao: 'quebrada', operador: 'Bruno', arestas: [{ fim: 'desgaste', pecas_usinadas: 30 },
                { fim: 'quebra', pecas_usinadas: 10 }],
        });
        const outra = await mover({ tipo: 'saida' }, { origem: 'sem_historico' });
        await mover({ tipo: 'entrada', saida_id: outra, referencia: 'BI-DESGASTE', data_movimento: '2026-12-08T02:00:00.000Z' },
            { condicao: 'desgaste', operador: 'Bruno' });
        await DashboardBI.carregar();
    })()`);

    const dados = id => run(`Chart.getChart(document.querySelector('#bi-pastilhas-${id} canvas')).data.datasets.map(d => d.data)`);
    assert.deepEqual(await dados('ponta'), [[110 / 3]]);
    assert.deepEqual(await dados('vida'), [[110]]);
    assert.deepEqual(await dados('taxas'), [[50], [50]]);
    assert.match(await text('#bi-pastilhas-ponta tbody'), /36,67/);
    assert.deepEqual(await run(`[...document.querySelectorAll('#bi-pastilhas-taxas tbody td')].map(el => el.textContent)`),
        ['1', '1', '1', '3', '50%', '50%']);

    await set('bi-pastilhas-grupo', 'operador', 'change');
    assert.match(await text('#bi-pastilhas-ponta tbody'), /Compartilhado/);
    assert.match(await text('#bi-pastilhas-taxas tbody'), /Bruno/);
    await set('bi-pastilhas-inicio', '2026-12-05', 'change');
    await set('bi-pastilhas-fim', '2026-12-05', 'change');
    assert.deepEqual(await dados('taxas'), [[100], [0]]);
    assert.deepEqual(await dados('vida'), [[110]]);
    await set('bi-pastilhas-inicio', '2026-12-06', 'change');
    assert.match(await text('#bi-pastilhas-status'), /data inicial/);
    assert.equal(await run('document.getElementById("bi-pastilhas-taxas").hidden'), true);
    await set('bi-pastilhas-inicio', '', 'change');
    await set('bi-pastilhas-fim', '', 'change');

    const btnCsv = '[onclick="DashboardBI.exportarCSV()"]';
    await run(`(() => {
        const ler = DB.lerInventario;
        const espera = new Promise(resolve => { window.liberarLeituraBI = resolve; });
        DB.lerInventario = async (...args) => {
            await espera;
            DB.lerInventario = ler;
            return ler(...args);
        };
        void DashboardBI.carregar();
    })()`);
    assert.equal(await run(`document.querySelector(${JSON.stringify(btnCsv)}).disabled`), true,
        'o CSV não pode usar o resultado anterior enquanto o Analytics recarrega');
    await run('window.liberarLeituraBI()');
    await waitFor(`!document.querySelector(${JSON.stringify(btnCsv)}).disabled`, 'exportação do Analytics pronta');
    const csv = await baixarCsvBI(btnCsv);
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    assert.match(csv, /"Top Ferramentas"[\s\S]*"INS-BI"[\s\S]*"Fornecedores"/);
    console.log('PASS CSV offline do Analytics com ranking e fornecedores, bloqueado durante recarga');

    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
    await run(`(async () => {
        for (const chart of Object.values(window.Chart.instances)) chart.destroy();
        window.Chart = undefined;
        await DashboardBI.carregar();
    })()`);
    assert.equal(await run('document.querySelector("#bi-pastilhas-taxas .chart-wrap").hidden'), true);
    assert.match(await text('#bi-pastilhas-taxas tbody'), /50%.*50%/);
    assert.equal(await run('document.documentElement.scrollWidth <= window.innerWidth'), true);
    console.log('PASS Analytics de Pastilhas: gráficos, modelo e operador, datas locais, legado, tabela a 320 px sem Chart.js');
}
