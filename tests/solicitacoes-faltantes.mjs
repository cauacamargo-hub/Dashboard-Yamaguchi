import assert from 'node:assert/strict';

export async function testarSolicitacoesFaltantes({ run, call, click, set, text, waitFor, recarregarComLogin }) {
    assert.equal(await run('navigator.onLine'), false);
    const inventario = () => run('DB.lerInventario()');
    const solicitacoes = () => run('DB.listarSolicitacoesCompra()');
    const antes = await inventario();
    const codigo = 'QA-FALTA-01';
    await click('[data-page="movimentos"]');
    await waitFor('App.pageControllers.movimentos', 'busca pronta');
    await set('mov-busca', codigo);
    await click('#mov-solicitar-item');
    await waitFor('document.getElementById("modal-item-faltante").open', 'item faltante em Movimentos');
    assert.equal(await run('document.getElementById("pedido-item").value'), codigo);
    await click('#pedido-salvar');
    await waitFor('/máquina ou/.test(document.getElementById("pedido-erro").textContent)', 'máquina ou prioridade obrigatória');
    assert.deepEqual(await solicitacoes(), []);
    await set('pedido-quantidade', '6');
    await set('pedido-maquina', 'CNC 4');
    await click('#pedido-salvar');
    await waitFor('document.querySelectorAll("#solicitacoes-lista li").length === 1', 'solicitação gravada');
    const [pedido] = await solicitacoes();
    assert.deepEqual([pedido.item, pedido.quantidade, pedido.maquina, pedido.prioridade], [codigo, 6, 'CNC 4', '']);
    const primeiro = `#solicitacao-${pedido.id}`;
    assert.deepEqual(await inventario(), antes);

    await click('#btn-solicitar-item');
    await set('pedido-item', 'Fresa Ø12 de 4 cortes');
    await set('pedido-prioridade', 'urgente', 'change');
    await click('#pedido-salvar');
    await waitFor('document.querySelectorAll("#solicitacoes-lista li").length === 2', 'prioridade aceita sem máquina');
    assert.deepEqual(await inventario(), antes);

    await click(`${primeiro} button[aria-label^="Abrir para Compras"]`);
    assert.match(await text('#solicitacao-compra-texto'), /QA-FALTA-01\nQuantidade solicitada: 6[\s\S]*Máquina: CNC 4/);
    assert.equal(await run('document.getElementById("solicitacao-compra-edicao").hidden'), true);
    assert.equal(await run('document.getElementById("solicitacao-compra-fornecedor").getClientRects().length'), 0);
    await run(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async texto => { window.solicitacaoCopiada = texto; },
    }}); window.print = () => { window.solicitacaoImpressa = true; };`);
    await click('#solicitacao-compra-copiar');
    await waitFor('window.solicitacaoCopiada?.includes("QA-FALTA-01")', 'texto preparado para Compras');
    assert.match(await run('window.solicitacaoCopiada'), /Quantidade solicitada: 6/);
    await click('#solicitacao-compra-imprimir');
    assert.equal(await run('window.solicitacaoImpressa'), true);
    await call('Emulation.setEmulatedMedia', { media: 'print' });
    assert.equal(await run('getComputedStyle(document.querySelector("#modal-solicitacao-compra .modal-footer")).display'), 'none');
    await call('Emulation.setEmulatedMedia', { media: '' });
    assert.equal((await solicitacoes()).find(s => s.id === pedido.id).encaminhada_em, undefined);
    await run('document.getElementById("modal-solicitacao-compra").close()');
    await click(`${primeiro} button[aria-label^="Marcar como encaminhada"]`);
    await waitFor(`document.querySelector('${primeiro}').textContent.includes('Encaminhada em')`, 'encaminhamento registrado pelo operador');
    assert.deepEqual(await inventario(), antes);

    await click('#btn-nova-ferramenta');
    await set('fer-codigo', codigo);
    await set('fer-nome', 'Ferramenta cadastrada depois');
    await set('fer-categoria', 'torno_cnc');
    await set('fer-tipo', 'broca', 'change');
    await set('fer-unidade', 'un', 'change');
    await set('fer-qtd-atual', '0');
    await set('fer-qtd-min', '0');
    await click('#btn-salvar-fer');
    await waitFor(`document.querySelector('[aria-label="Editar ${codigo}"]')`, 'cadastro criado depois da solicitação');
    await recarregarComLogin();
    assert.equal(await run('navigator.onLine'), false);
    await click('[data-page="ferramentas"]');
    await waitFor(`document.querySelector('${primeiro} button[aria-label^="Vincular ferramenta"]')`, 'solicitação preservada após recarga offline');
    const antesVinculo = await inventario();
    const cadastro = antesVinculo.ferramentas.find(f => f.codigo === codigo);
    assert.equal(cadastro.qtd_atual, 0);
    await click(`${primeiro} button[aria-label^="Vincular ferramenta"]`);
    assert.equal(await run('document.getElementById("vincular-item-ferramenta").value'), String(cadastro.id));
    await click('#vincular-item-salvar');
    await waitFor(`document.querySelector('${primeiro}').textContent.includes('Cadastro: ${codigo}')`, 'vínculo persistido');
    assert.deepEqual(await inventario(), antesVinculo);
    assert.deepEqual(antesVinculo.movimentos, antes.movimentos);
    assert.equal((await solicitacoes()).find(s => s.id === pedido.id).vinculo.id, cadastro.id);

    const backup = await run('DB.exportarDados()');
    assert.equal(backup.versao, '1.3');
    assert.deepEqual(backup.solicitacoes, await solicitacoes());
    assert.equal(await run(`(() => {
        const backup = ${JSON.stringify(backup)};
        backup.solicitacoes.push(backup.solicitacoes[0]);
        try { DB.validarBackup(backup); return false; } catch (erro) { return /ID repetido/.test(erro.message); }
    })()`), true);
    const { solicitacoes: pedidosNoBackup, ...semSolicitacoes } = backup;
    await run(`(async () => {
        const { revisao } = await DB.prepararRestauracao();
        await DB.importarDados(${JSON.stringify({ ...semSolicitacoes, versao: '1.2' })}, { revisao, copiaConfirmada: true });
    })()`);
    assert.deepEqual(await solicitacoes(), []);
    assert.deepEqual(await inventario(), antesVinculo);
    await run(`(async () => {
        const { revisao } = await DB.prepararRestauracao();
        const backup = ${JSON.stringify(backup)};
        await DB.importarDados(backup, { revisao, copiaConfirmada: true });
    })()`);
    assert.deepEqual(await solicitacoes(), pedidosNoBackup);
    assert.deepEqual(await inventario(), antesVinculo);
    console.log('PASS solicitação offline: validação, repasse para Compras, cadastro posterior, vínculo e backup 1.3 sem alteração de estoque');
}
