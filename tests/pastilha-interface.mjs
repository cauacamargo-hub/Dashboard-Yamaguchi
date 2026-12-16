import assert from 'node:assert/strict';

export async function testarInterfacePastilhas({ run, call, click, set, text, waitFor, escape }) {
    const navegar = pagina => run(`navegarPara(${JSON.stringify(pagina)})`);
    await navegar('ferramentas');
    await click('[aria-label="Editar INS-001"]');
    await waitFor('document.getElementById("overlay-ferramenta").open', 'cadastro legado');
    assert.equal(await run('document.getElementById("fer-arestas").value'), '');
    assert.equal(await run('document.getElementById("fer-arestas").required'), false);
    await click('#btn-cancelar-fer');
    await click('#btn-nova-ferramenta');
    await set('fer-tipo', 'inserto', 'change');
    await set('fer-unidade', 'un', 'change');
    assert.equal(await run('document.getElementById("fer-arestas").required'), true);
    await set('fer-codigo', 'INS-UI');
    await set('fer-nome', 'Pastilha de teste UI');
    await set('fer-categoria', 'torno_cnc');
    await set('fer-qtd-atual', '4');
    await set('fer-qtd-min', '0');
    await click('#btn-salvar-fer');
    assert.equal(await run('document.getElementById("overlay-ferramenta").open'), true);
    await set('fer-arestas', '3');
    await click('#btn-salvar-fer');
    await waitFor('document.querySelector(\'[aria-label="Editar INS-UI"]\')', 'pastilha cadastrada');
    const ferramenta = await run('DB.listarFerramentas().then(fs => fs.find(f => f.codigo === "INS-UI"))');
    const id = ferramenta.id;
    assert.equal(ferramenta.arestas_por_pastilha, 3);

    const movimento = ref => run(`DB.listarMovimentos().then(ms => ms.find(m => m.referencia === ${JSON.stringify(ref)}))`);
    const saldo = () => run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`);
    const preencherSaida = async (origem, referencia, qtd, etiqueta) => {
        await navegar('movimentos');
        await set('mov-ferramenta', String(id), 'change');
        await set('mov-quantidade', String(qtd));
        await set('mov-pastilha-origem', origem, 'change');
        if (etiqueta) {
            assert.equal(await text(`#mov-pastilha-etiqueta option[value="${etiqueta}"]`), 'ETIQUETA-UI');
            await set('mov-pastilha-etiqueta', String(etiqueta));
            assert.equal(await run('document.getElementById("mov-quantidade").readOnly'), true);
            assert.equal(await run('document.getElementById("mov-quantidade").valueAsNumber'), 1);
        }
        await set('mov-responsavel', 'Ana QA');
        await set('mov-referencia', referencia);
        await click('#btn-registrar-mov');
        await waitFor(`DB.listarMovimentos().then(ms => ms.some(m => m.referencia === "${referencia}"))`, 'retirada salva');
        return movimento(referencia);
    };

    const saida = await preencherSaida('nova', 'SAIDA-UI', 2);
    assert.equal(saida.controle_pastilha.arestas_total, 3);
    assert.equal(await saldo(), 2);
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
    await navegar('emuso');
    const botao = `[data-saida-id="${saida.id}"]`;
    await run(`document.querySelector('${botao}').focus()`);
    assert.equal(await run('document.activeElement.dataset.saidaId'), String(saida.id));
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await waitFor('document.getElementById("modal-pastilha").open', 'abertura pelo teclado');
    assert.equal(await run('document.activeElement.id'), 'pastilha-condicao');
    assert.equal(await run('formPastilha.scrollWidth <= formPastilha.clientWidth'), true);
    await escape();
    await waitFor(`!modalPastilha.open && document.activeElement.dataset.saidaId === "${saida.id}"`, 'Escape e foco na retirada');
    await click(botao);
    await set('pastilha-condicao', 'quebrada');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-referencia', 'SAIDA-UI');
    await click('#pastilha-salvar');
    assert.equal(await run('document.getElementById("pastilha-observacao").validity.valueMissing'), true);
    assert.equal(await saldo(), 2);
    await set('pastilha-observacao', 'Lascou ao usinar');
    await click('#pastilha-salvar');
    await waitFor('/referência já foi registrada/.test(document.getElementById("pastilha-erro").textContent)', 'erro recuperável');
    assert.equal(await run('document.getElementById("pastilha-observacao").value'), 'Lascou ao usinar');
    await set('pastilha-referencia', 'QUEBRA-UI');
    assert.match(await text('#pastilha-previa'), /Volta ao estoque: 0 · Restam em aberto: 1/);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'quebra registrada');
    assert.equal(await saldo(), 2);
    assert.equal((await movimento('QUEBRA-UI')).quantidade, 1);

    await click(botao);
    await set('pastilha-condicao', 'reutilizavel');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-referencia', 'ETIQUETA-UI');
    await click('#pastilha-atribuicao summary');
    await click('#pastilha-mesmo-operador');
    await set('pastilha-medir', 'medir');
    await run(`(() => {
        const fim = document.querySelector('#pastilha-arestas select');
        fim.value = 'desgaste';
        document.querySelector('#pastilha-arestas input').value = '0';
    })()`);
    await click('#pastilha-adicionar-aresta');
    await run(`document.querySelector('#pastilha-arestas fieldset:last-child input').value = '20'`);
    assert.equal(await run('document.getElementById("pastilha-observacao").required'), false);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'pastilha reutilizável etiquetada');
    assert.equal(await saldo(), 3);
    const etiqueta = await movimento('ETIQUETA-UI');
    assert.equal(etiqueta.controle_pastilha.operador, 'Ana QA');
    assert.deepEqual(etiqueta.controle_pastilha.arestas, [
        { fim: 'desgaste', pecas_usinadas: 0 }, { fim: 'continua', pecas_usinadas: 20 },
    ]);
    assert.equal(await run(`Boolean(document.querySelector('${botao}'))`), false);

    await call('Emulation.clearDeviceMetricsOverride');
    const reuso = await preencherSaida('reuso', 'REUSO-UI', 3, etiqueta.id);
    assert.equal(reuso.quantidade, 1);
    assert.equal(reuso.controle_pastilha.devolucao_anterior_id, etiqueta.id);
    await navegar('emuso');
    await click(`[data-saida-id="${reuso.id}"]`);
    assert.match(await text('#pastilha-retirada'), /Etiqueta ETIQUETA-UI/);
    await set('pastilha-condicao', 'reutilizavel');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-referencia', 'RETORNO-UI');
    await set('pastilha-medir', 'sem_uso');
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'etiqueta preservada após reuso');
    const novoRetorno = await movimento('RETORNO-UI');
    const ultimoReuso = await preencherSaida('reuso', 'REUSO-UI-2', 1, novoRetorno.id);

    await navegar('relatorios');
    assert.match(await text('#rel-tbody'), /Quebrada ou lascada · Volta ao estoque: 0/);
    assert.match(await text('#rel-tbody'), /Operador: Ana QA/);
    await navegar('emuso');
    await click(`[data-saida-id="${ultimoReuso.id}"]`);
    await set('pastilha-condicao', 'desgaste');
    await set('pastilha-referencia', 'DESGASTE-UI');
    await set('pastilha-responsavel', 'Ana QA');
    const reposicao = await run(`DB.adicionarMovimento({ ferramenta_id: ${id}, tipo: 'entrada', quantidade: 1, responsavel: 'QA' })`);
    await click('#pastilha-salvar');
    await waitFor('/inventário mudou/.test(document.getElementById("pastilha-erro").textContent)', 'revisão desatualizada');
    assert.equal(await run('document.getElementById("pastilha-referencia").value'), 'DESGASTE-UI');
    assert.equal(await movimento('DESGASTE-UI'), undefined);
    assert.equal(await run(`DB.listarMovimentos(1).then(ms => ms[0].id)`), reposicao);
    await run('TelaAcesso.fecharAcoes()');
    await waitFor('!modalPastilha.open', 'fechamento ao invalidar o diálogo');

    const legado = await run(`DB.listarFerramentas().then(fs => fs.find(f => f.codigo === 'INS-001'))`);
    const retiradaLegada = await run(`DB.adicionarMovimento({ ferramenta_id: ${legado.id}, tipo: 'saida', quantidade: 1, responsavel: 'QA' })`);
    await navegar('emuso');
    await click(`[data-saida-id="${retiradaLegada}"]`);
    await set('pastilha-condicao', 'desgaste');
    await set('pastilha-referencia', 'LEGADO-UI');
    await set('pastilha-responsavel', 'Ana QA');
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'retirada legada encerrada como desgaste');
    assert.equal((await movimento('LEGADO-UI')).saida_id, retiradaLegada);
    assert.equal(await run(`DB.obterFerramenta(${legado.id}).then(f => f.qtd_atual)`), legado.qtd_atual - 1);
    await click(`[data-saida-id="${ultimoReuso.id}"]`);
    await set('pastilha-condicao', 'desgaste');
    await set('pastilha-referencia', 'DESGASTE-UI');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-medir', 'medir');
    await run(`(() => {
        document.querySelector('#pastilha-arestas input').value = '30';
        document.querySelector('#pastilha-arestas select').value = 'desgaste';
    })()`);
    await click('#pastilha-adicionar-aresta');
    await run(`(() => {
        const linha = document.querySelector('#pastilha-arestas fieldset:last-child');
        linha.querySelector('input').value = '10';
        linha.querySelector('select').value = 'desgaste';
    })()`);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'fim de vida da cadeia reutilizada');
    assert.equal(await saldo(), 3);
    assert.equal(await run('DB.listarMovimentos().then(ms => calcularSaidasAbertas(ms).length)'), 0);
    await navegar('bi');
    assert.deepEqual(await run(`['ponta', 'vida', 'taxas'].map(tipo => {
        const chart = Chart.getChart(document.querySelector('#bi-pastilhas-' + tipo + ' canvas'));
        const indice = chart.data.labels.findIndex(rotulo => rotulo.startsWith('INS-UI ·'));
        return chart.data.datasets.map(d => d.data[indice]);
    })`), [[20], [60], [50, 50]]);
    console.log('PASS interface de Pastilhas: cadastro, teclado a 320 px, parcial, revisão, erro recuperável, etiqueta estável e retirada legada');
    console.log('PASS cadeia completa da interface ao Analytics: 20 peças/ponta, 60 peças/pastilha, 50% quebra e 50% desgaste');
}
