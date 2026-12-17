import assert from 'node:assert/strict';

export async function testarInterfacePastilhas({ run, call, click, set, text, waitFor, escape, baixarCSV }) {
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
    await set('fer-nome', 'Pastilha de precisão UI');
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

    const devolucao = (saidaId, condicao) => run(`DB.listarMovimentos().then(ms => ms.find(m =>
        m.saida_id === ${saidaId} && m.controle_pastilha?.condicao === ${JSON.stringify(condicao)}))`);
    const saldo = () => run(`DB.obterFerramenta(${id}).then(f => f.qtd_atual)`);
    const preencherSaida = async (origem, qtd, devolvida) => {
        await navegar('movimentos');
        assert.equal(await run('document.getElementById("mov-referencia")'), null);
        const anteriores = await run(`DB.listarMovimentos().then(ms => ms.filter(m => m.ferramenta_id === ${id} && m.tipo === 'saida').map(m => m.id))`);
        const novaSaida = `DB.listarMovimentos().then(ms => ms.find(m => m.ferramenta_id === ${id}
            && m.tipo === 'saida' && !${JSON.stringify(anteriores)}.includes(m.id)))`;
        await set('mov-busca', 'inexistente');
        assert.match(await text('#mov-busca-status'), /Nenhuma ferramenta/);
        await set('mov-busca', 'ins-ui precisao');
        assert.match(await text('#mov-busca-status'), /1 ferramenta encontrada/);
        await run('document.getElementById("mov-busca").focus()');
        await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', windowsVirtualKeyCode: 13 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', windowsVirtualKeyCode: 13 });
        assert.equal(await run('document.getElementById("mov-ferramenta").value'), String(id));
        await set('mov-quantidade', String(qtd));
        await set('mov-pastilha-origem', origem, 'change');
        if (devolvida) {
            assert.equal(await text(`#mov-pastilha-etiqueta option[value="${devolvida.id}"]`), devolvida.etiqueta);
            await set('mov-pastilha-etiqueta', String(devolvida.id));
            assert.equal(await run('document.getElementById("mov-quantidade").readOnly'), true);
            assert.equal(await run('document.getElementById("mov-quantidade").valueAsNumber'), 1);
        }
        await set('mov-responsavel', 'Ana QA');
        await set('mov-maquina', 'Torno de precisão #2');
        await click('#btn-registrar-mov');
        await waitFor(novaSaida, 'retirada salva');
        const retirada = await run(novaSaida);
        assert.equal(retirada.referencia, undefined);
        return retirada;
    };

    const saida = await preencherSaida('nova', 2);
    assert.equal(saida.controle_pastilha.arestas_total, 3);
    assert.equal(await saldo(), 2);
    await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true });
    await set('mov-ferramenta', String(id), 'change');
    await click('#mov-localizar-retirada');
    await waitFor('document.querySelector("#emuso-tbody [data-saida-id]")', 'retiradas após o atalho');
    assert.equal(await run('document.activeElement.id'), 'emuso-busca');
    assert.equal(await run('document.getElementById("emuso-busca").value'), 'INS-UI');
    await set('emuso-busca', 'cnc inexistente');
    assert.match(await text('#emuso-busca-status'), /Nenhuma retirada/);
    await set('emuso-busca', 'torno precisao #2');
    assert.match(await text('#emuso-busca-status'), /1 retirada encontrada/);
    const botao = `[data-saida-id="${saida.id}"]`;
    await run(`document.querySelector('${botao}').focus()`);
    assert.equal(await run('document.activeElement.dataset.saidaId'), String(saida.id));
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await waitFor('document.getElementById("modal-pastilha").open', 'abertura pelo teclado');
    assert.equal(await run('document.activeElement.id'), 'pastilha-condicao');
    assert.equal(await run('formPastilha.scrollWidth <= formPastilha.clientWidth'), true);
    assert.equal(await run('document.getElementById("pastilha-motivos").hidden'), true);

    const tecla = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
        const evento = { key, code, windowsVirtualKeyCode, modifiers };
        await call('Input.dispatchKeyEvent', { ...evento, type: 'keyDown' });
        await call('Input.dispatchKeyEvent', { ...evento, type: 'keyUp' });
    };
    const digitarQuantidade = async (valor) => {
        await run('document.getElementById("pastilha-quantidade").focus()');
        await tecla('a', 'KeyA', 65, 2);
        await call('Input.insertText', { text: String(valor) });
        assert.equal(await run('document.getElementById("pastilha-quantidade").valueAsNumber'), valor);
    };
    const escolherCondicao = async (indice, valor) => {
        await run('document.getElementById("pastilha-condicao").focus()');
        await tecla('Home', 'Home', 36);
        for (let i = 0; i < indice; i++) await tecla('ArrowDown', 'ArrowDown', 40);
        assert.equal(await run('document.getElementById("pastilha-condicao").value'), valor);
        assert.equal(await run('document.getElementById("pastilha-quantidade").readOnly'), false, `quantidade editável após ${valor}`);
    };
    await digitarQuantidade(2);
    for (let i = 0; i < 2; i++) {
        await escolherCondicao(1, 'reutilizavel');
        assert.equal(await run('document.getElementById("pastilha-quantidade").valueAsNumber'), 2);
        assert.equal(await run('document.getElementById("pastilha-quantidade").validity.rangeOverflow'), false);
        assert.match(await text('#pastilha-previa'), /Volta ao estoque: 2 · Restam em aberto: 0/);
        await digitarQuantidade(3);
        assert.equal(await run('document.getElementById("pastilha-quantidade").validity.rangeOverflow'), true);
        await set('pastilha-responsavel', 'Ana QA');
        await click('#pastilha-salvar');
        assert.equal(await run('modalPastilha.open'), true);
        assert.equal(await saldo(), 2);
        await digitarQuantidade(1);
        assert.match(await text('#pastilha-previa'), /Volta ao estoque: 1 · Restam em aberto: 1/);
        await escolherCondicao(3, 'quebrada');
        await set('pastilha-medir', 'medir');
        await digitarQuantidade(2);
        assert.equal(await run('document.getElementById("pastilha-quantidade").validity.rangeOverflow'), false);
        await set('pastilha-medir', '');
        assert.match(await text('#pastilha-previa'), /Volta ao estoque: 0 · Restam em aberto: 0/);
        await escolherCondicao(2, 'desgaste');
        await digitarQuantidade(1);
        await digitarQuantidade(2);
    }
    console.log('PASS quantidade editável por teclado ao alternar condições e apontamento, com limites e prévia válidos');
    await escape();
    await waitFor(`!modalPastilha.open && document.activeElement.dataset.saidaId === "${saida.id}"`, 'Escape e foco na retirada');
    await click(botao);
    await set('pastilha-condicao', 'quebrada');
    await set('pastilha-responsavel', 'Ana QA');
    await click('#pastilha-motivos input[value=""]');
    assert.equal(await run('document.getElementById("pastilha-referencia")'), null);
    await click('#pastilha-salvar');
    assert.equal(await run('document.getElementById("pastilha-observacao").validity.valueMissing'), true);
    assert.equal(await saldo(), 2);
    await click('#pastilha-motivos input[value="Lascou"]');
    assert.equal(await run('document.getElementById("pastilha-observacao").required'), false);
    await set('pastilha-observacao', 'Durante o acabamento; aresta "B"');
    assert.match(await text('#pastilha-previa'), /Volta ao estoque: 0 · Restam em aberto: 1/);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'quebra registrada');
    assert.equal(await saldo(), 2);
    const quebra = await devolucao(saida.id, 'quebrada');
    assert.equal(quebra.quantidade, 1);
    assert.equal(quebra.observacoes, 'Lascou · Durante o acabamento; aresta "B"');
    assert.match(quebra.referencia, /^P-[0-9A-F]{16}$/);

    await click(botao);
    await set('pastilha-condicao', 'reutilizavel');
    assert.equal(await run('document.getElementById("pastilha-responsavel").value'), 'Ana QA');
    assert.equal(await run('document.querySelector("#pastilha-motivos input:checked") === null'), true);
    const etiqueta = (await text('#pastilha-dica-etiqueta')).match(/P-[0-9A-F]{16}/)?.[0];
    assert.ok(etiqueta);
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
    await click('#pastilha-adicionar-aresta');
    await click('#pastilha-arestas fieldset:last-child button');
    assert.equal(await run('document.activeElement.id'), 'pastilha-adicionar-aresta');
    assert.equal(await run('document.querySelectorAll("#pastilha-arestas fieldset").length'), 2);
    assert.equal(await run('document.getElementById("pastilha-observacao").required'), false);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'pastilha reutilizável etiquetada');
    assert.equal(await saldo(), 3);
    const reutilizavel = await devolucao(saida.id, 'reutilizavel');
    assert.equal(reutilizavel.referencia, etiqueta);
    assert.notEqual(reutilizavel.referencia, quebra.referencia);
    assert.ok((await text('#toast-container')).includes(etiqueta));
    assert.equal(reutilizavel.controle_pastilha.operador, 'Ana QA');
    assert.deepEqual(reutilizavel.controle_pastilha.arestas, [
        { fim: 'desgaste', pecas_usinadas: 0 }, { fim: 'continua', pecas_usinadas: 20 },
    ]);
    assert.equal(await run(`Boolean(document.querySelector('${botao}'))`), false);

    await call('Emulation.clearDeviceMetricsOverride');
    const reuso = await preencherSaida('reuso', 3, { id: reutilizavel.id, etiqueta });
    assert.equal(reuso.quantidade, 1);
    assert.equal(reuso.controle_pastilha.devolucao_anterior_id, reutilizavel.id);
    await navegar('emuso');
    await set('emuso-busca', etiqueta.toLowerCase());
    assert.match(await text('#emuso-busca-status'), /1 retirada encontrada/);
    await click(`[data-saida-id="${reuso.id}"]`);
    assert.ok((await text('#pastilha-retirada')).includes(`Etiqueta ${etiqueta}`));
    await set('pastilha-condicao', 'reutilizavel');
    await set('pastilha-responsavel', 'Ana QA');
    assert.ok((await text('#pastilha-dica-etiqueta')).includes(`etiqueta ${etiqueta}`));
    await set('pastilha-medir', 'sem_uso');
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'etiqueta preservada após reuso');
    await set('emuso-busca', '');
    const novoRetorno = await devolucao(reuso.id, 'reutilizavel');
    assert.notEqual(novoRetorno.referencia, etiqueta);
    const ultimoReuso = await preencherSaida('reuso', 1, { id: novoRetorno.id, etiqueta });

    await navegar('relatorios');
    assert.match(await text('#rel-tbody'), /Quebrada ou lascada · Volta ao estoque: 0/);
    assert.match(await text('#rel-tbody'), /Operador: Ana QA/);
    await navegar('emuso');
    await click(`[data-saida-id="${ultimoReuso.id}"]`);
    await set('pastilha-condicao', 'desgaste');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-observacao', 'Arestas esgotadas');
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
    const reposicao = await run(`DB.adicionarMovimento({ ferramenta_id: ${id}, tipo: 'entrada', quantidade: 1, responsavel: 'QA' })`);
    await click('#pastilha-salvar');
    await waitFor('/Inventário atualizado/.test(document.getElementById("pastilha-atualizacao").textContent) && !salvandoPastilha', 'revisão atualizada sem fechar o formulário');
    assert.equal(await run('document.getElementById("pastilha-responsavel").value'), 'Ana QA');
    assert.equal(await run('document.getElementById("pastilha-observacao").value'), 'Arestas esgotadas');
    assert.deepEqual(await run('[...document.querySelectorAll("#pastilha-arestas input")].map(input => input.valueAsNumber)'), [30, 10]);
    assert.equal(await devolucao(ultimoReuso.id, 'desgaste'), undefined);
    assert.equal(await run(`DB.listarMovimentos(1).then(ms => ms[0].id)`), reposicao);

    // A gravação é concluída, mas a interface perde a confirmação e a primeira leitura de recuperação.
    await run(`(() => {
        const adicionar = DB.adicionarMovimento;
        const ler = DB.lerInventario;
        DB.adicionarMovimento = async (...args) => {
            await adicionar(...args);
            DB.adicionarMovimento = adicionar;
            DB.lerInventario = async () => {
                DB.lerInventario = ler;
                throw new Error('Falha simulada ao consultar a devolução');
            };
            throw new Error('Confirmação da gravação interrompida');
        };
    })()`);
    const saldoAntes = await saldo();
    await click('#pastilha-salvar');
    await waitFor('modalPastilha.open && !salvandoPastilha && /Tente novamente/.test(document.getElementById("pastilha-erro").textContent)', 'confirmação perdida após gravação');
    const registrada = await devolucao(ultimoReuso.id, 'desgaste');
    assert.equal(registrada.observacoes, 'Arestas esgotadas');
    assert.equal(await saldo(), saldoAntes);
    const antesDaRepeticao = await run('DB.lerInventario(true)');
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'repetição reconhece devolução já gravada');
    assert.match(await text('#toast-container'), /Esta devolução já estava registrada/);
    assert.deepEqual(await run('DB.lerInventario(true)'), antesDaRepeticao);

    const legado = await run(`DB.listarFerramentas().then(fs => fs.find(f => f.codigo === 'INS-001'))`);
    const retiradaLegada = await run(`DB.adicionarMovimento({ ferramenta_id: ${legado.id}, tipo: 'saida', quantidade: 2, responsavel: 'QA' })`);
    await navegar('emuso');
    await click(`[data-saida-id="${retiradaLegada}"]`);
    await set('pastilha-condicao', 'quebrada');
    await click('#pastilha-motivos input[value="Quebrou"]');
    await set('pastilha-responsavel', 'Ana QA');
    await set('pastilha-quantidade', '2');
    await run(`(async () => {
        await DB.adicionarMovimento({ ferramenta_id: ${legado.id}, tipo: 'entrada', saida_id: ${retiradaLegada},
            quantidade: 1, responsavel: 'Outro encarregado', observacoes: 'Lascou', referencia: 'P-QA-DEVOLUCAO-PARCIAL',
            controle_pastilha: { unidade: 'un', condicao: 'quebrada' } });
        const canal = new BroadcastChannel('yamaguchi-inventario');
        canal.postMessage({ restaurado: false });
        canal.close();
    })()`);
    await waitFor('/1 un em aberto/.test(document.getElementById("pastilha-retirada").textContent)', 'pendência atualizada por alteração concorrente');
    assert.deepEqual(await run(`(() => {
        const quantidade = document.getElementById('pastilha-quantidade');
        return [quantidade.valueAsNumber, quantidade.validity.rangeOverflow, document.querySelector('#pastilha-motivos input:checked').value];
    })()`), [2, true, 'Quebrou']);
    const antesDoExcesso = await run('DB.lerInventario(true)');
    await click('#pastilha-salvar');
    assert.deepEqual(await run('DB.lerInventario(true)'), antesDoExcesso);
    await set('pastilha-quantidade', '1');
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'retirada legada encerrada como quebra');
    assert.equal((await devolucao(retiradaLegada, 'quebrada')).observacoes, 'Quebrou');
    assert.equal(await run(`DB.obterFerramenta(${legado.id}).then(f => f.qtd_atual)`), legado.qtd_atual - 2);

    const retiradaEncerrada = await run(`DB.adicionarMovimento({ ferramenta_id: ${legado.id}, tipo: 'saida', quantidade: 1,
        responsavel: 'QA', controle_pastilha: { unidade: 'un', origem: 'sem_historico' } })`);
    await navegar('emuso');
    await click(`[data-saida-id="${retiradaEncerrada}"]`);
    await set('pastilha-condicao', 'quebrada');
    await set('pastilha-observacao', 'Avaria conferida no posto');
    await run(`DB.adicionarMovimento({ ferramenta_id: ${legado.id}, tipo: 'entrada', saida_id: ${retiradaEncerrada},
        quantidade: 1, responsavel: 'Outro encarregado', referencia: 'P-QA-DEVOLUCAO-TOTAL',
        controle_pastilha: { unidade: 'un', condicao: 'desgaste' } })`);
    const antesDeTentarEncerrada = await run('DB.lerInventario(true)');
    await click('#pastilha-salvar');
    await waitFor('modalPastilha.open && !salvandoPastilha && document.getElementById("pastilha-salvar").disabled', 'retirada encerrada impede novo lançamento');
    assert.match(await text('#pastilha-retirada'), /0 un em aberto/);
    assert.equal(await run('document.getElementById("pastilha-observacao").value'), 'Avaria conferida no posto');
    assert.deepEqual(await run('DB.lerInventario(true)'), antesDeTentarEncerrada);
    await click('#pastilha-cancelar');
    assert.equal(await saldo(), 3);
    assert.equal(await run('DB.listarMovimentos().then(ms => calcularSaidasAbertas(ms).length)'), 0);

    await navegar('relatorios');
    const antesDosRelatorios = await run('DB.lerInventario(true)');
    await set('rel-natureza', 'devolucao', 'change');
    await set('rel-busca', 'torno de precisao #2');
    for (const [condicao, total] of [['quebrada', 1], ['desgaste', 1], ['reutilizavel', 2]]) {
        await set('rel-condicao', condicao, 'change');
        assert.match(await text('#rel-count'), new RegExp(`^${total} registro`));
        assert.deepEqual(await run('[...document.querySelectorAll("#rel-tbody tr")].map(linha => linha.cells[6].textContent)'),
            Array(total).fill('Torno de precisão #2'));
    }
    await set('rel-condicao', 'quebrada', 'change');
    const soQuebra = (await baixarCSV()).trimEnd().split('\r\n');
    assert.equal(soQuebra.length, 2);
    assert.ok(soQuebra[1].endsWith(';"Quebrada ou lascada";"1";"0";"Lascou · Durante o acabamento; aresta ""B"""'));
    await set('rel-condicao', '', 'change');
    const csv = await baixarCSV();
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    const [cabecalho, ...linhas] = csv.trimEnd().split('\r\n');
    assert.deepEqual(cabecalho.split(';').slice(8), ['Condição da pastilha', 'Quantidade devolvida', 'Crédito no estoque', 'Motivo da devolução']);
    const campos = linhas.map(linha => [...linha.matchAll(/"((?:[^"]|"")*)"/g)].map(([, valor]) => valor.replaceAll('""', '"')));
    assert.equal(campos.length, 4);
    assert.ok(campos.every(linha => linha.length === 12 && linha[3] === 'Devolução' && linha[6] === 'Torno de precisão #2'));
    assert.deepEqual(campos.map(linha => linha.slice(8)).sort(), [
        ['Fim de vida por desgaste', '1', '0', 'Arestas esgotadas'],
        ['Quebrada ou lascada', '1', '0', 'Lascou · Durante o acabamento; aresta "B"'],
        ['Reutilizável', '1', '1', ''],
        ['Reutilizável', '1', '1', ''],
    ]);
    await set('rel-natureza', 'retirada', 'change');
    assert.match(await text('#rel-count'), /^3 registros/);
    await set('rel-condicao', 'quebrada', 'change');
    assert.match(await text('#rel-count'), /^0 registros/);
    await click('#btn-limpar-filtros');
    assert.deepEqual(await run('[...document.querySelectorAll("#rel-filtros input, #rel-filtros select")].map(el => el.value)'), Array(6).fill(''));
    assert.deepEqual(await run('DB.lerInventario(true)'), antesDosRelatorios);

    await navegar('bi');
    assert.deepEqual(await run(`['ponta', 'vida', 'taxas'].map(tipo => {
        const chart = Chart.getChart(document.querySelector('#bi-pastilhas-' + tipo + ' canvas'));
        const indice = chart.data.labels.findIndex(rotulo => rotulo.startsWith('INS-UI ·'));
        return chart.data.datasets.map(d => d.data[indice]);
    })`), [[20], [60], [50, 50]]);
    console.log('PASS interface de Pastilhas: cadastro, teclado a 320 px, parcial, revisão, erro recuperável, etiqueta estável e retirada legada');
    console.log('PASS busca da ferramenta, atalho de devolução, filtros por máquina e etiqueta e motivos rápidos sem crédito de estoque');
    console.log('PASS revisão no formulário, redução e encerramento concorrentes da pendência, repetição sem duplicação');
    console.log('PASS filtros do histórico, máquina vinculada e CSV com condição, quantidade, crédito e motivo por coluna');
    console.log('PASS cadeia completa da interface ao Analytics: 20 peças/ponta, 60 peças/pastilha, 50% quebra e 50% desgaste');
}

export async function testarDevolucaoEmLote({ run, click, set, text, waitFor }) {
    const dados = await run(`(async () => {
        const id = await DB.adicionarFerramenta({ ...DEMO_FERRAMENTAS[0], codigo: 'INS-LOTE', qtd_atual: 8, arestas_por_pastilha: 3 });
        const saida = await DB.adicionarMovimento({ ferramenta_id: id, tipo: 'saida', quantidade: 8,
            responsavel: 'QA lote', referencia: 'QA-LOTE-2', controle_pastilha: { unidade: 'un', origem: 'nova' } });
        return { id, saida };
    })()`);
    const { id, saida } = dados;
    const antes = await run('DB.lerInventario(true)');
    const tentativa = (quantidade, referencia) => run(`DB.adicionarMovimento({ ferramenta_id: ${id}, tipo: 'entrada',
        saida_id: ${saida}, quantidade: ${quantidade}, responsavel: 'QA lote', referencia: '${referencia}',
        controle_pastilha: { unidade: 'un', condicao: 'reutilizavel' } })`);
    await assert.rejects(tentativa(9, 'QA-EXCESSO'), /excede o saldo pendente/);
    await assert.rejects(tentativa(2, 'QA-LOTE'), /ConstraintError|unique|exist/i);
    assert.deepEqual(await run('DB.lerInventario(true)'), antes);

    await run('navegarPara("emuso")');
    const botao = `[data-saida-id="${saida}"]`;
    await click(botao);
    await set('pastilha-quantidade', 3);
    await set('pastilha-condicao', 'reutilizavel');
    await set('pastilha-responsavel', 'QA lote');
    await set('pastilha-medir', 'medir');
    await run('document.querySelector("#pastilha-arestas input").value = "7"');
    assert.match(await text('#pastilha-previa'), /Volta ao estoque: 3 · Restam em aberto: 5/);
    await run(`(() => {
        const adicionar = DB.adicionarMovimento;
        DB.adicionarMovimento = async (...args) => {
            DB.adicionarMovimento = adicionar;
            await adicionar(...args);
            throw new Error('Confirmação do lote interrompida');
        };
    })()`);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'lote reutilizável gravado');
    const parciais = await run(`DB.listarMovimentos().then(ms => ms.filter(m => m.saida_id === ${saida}).reverse())`);
    assert.deepEqual(parciais.map(m => m.quantidade), [1, 1, 1]);
    assert.deepEqual(parciais.map(m => m.controle_pastilha.arestas), [[{ fim: 'continua', pecas_usinadas: 7 }], undefined, undefined]);
    const etiquetas = await run(`DB.listarMovimentos().then(ms => [...reconstituirPastilhas(ms).reutilizaveis.values()]
        .filter(p => p.ferramenta_id === ${id}).map(p => p.etiqueta))`);
    assert.deepEqual(etiquetas, parciais.map(m => m.referencia));
    assert.match(await text('#toast-container'), new RegExp(`Etiquetas ${etiquetas[0]} a ${etiquetas[2]}`));

    await waitFor(`document.querySelector('${botao}')?.getAttribute('aria-label').includes('5 em aberto')`, 'pendência após lote reutilizável');
    await click(botao);
    await set('pastilha-condicao', 'quebrada');
    await set('pastilha-quantidade', 5);
    await click('#pastilha-motivos input[value="Quebrou"]');
    await set('pastilha-medir', 'medir');
    assert.match(await text('#pastilha-previa'), /Volta ao estoque: 0 · Restam em aberto: 0/);
    await click('#pastilha-salvar');
    await waitFor('!modalPastilha.open && !salvandoPastilha', 'lote de avaria gravado');
    const final = await run(`DB.lerInventario().then(({ ferramentas, movimentos }) => ({
        saldo: ferramentas.find(f => f.id === ${id}).qtd_atual,
        pendente: calcularSaidasAbertas(movimentos).some(m => m.id === ${saida}),
        baixadas: movimentos.filter(m => m.saida_id === ${saida} && m.controle_pastilha.condicao === 'quebrada').reduce((n, m) => n + m.quantidade, 0),
    }))`);
    assert.deepEqual(final, { saldo: 3, pendente: false, baixadas: 5 });
    assert.equal(await run('DB.exportarDados().then(dados => Boolean(DB.validarBackup(dados)))'), true);
    console.log('PASS devolução em lote: parcial e total, etiquetas únicas, apontamento sem duplicação, excesso recusado e rollback integral');
}
