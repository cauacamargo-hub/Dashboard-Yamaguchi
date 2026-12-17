const modalPedido = document.getElementById('modal-item-faltante');
const formPedido = document.getElementById('form-item-faltante');
const modalVinculo = document.getElementById('modal-vincular-item');
const formVinculo = document.getElementById('form-vincular-item');
const prioridadesSolicitacao = { normal: 'Normal', urgente: 'Urgente' };
let solicitacaoParaVincular;
let catalogoParaVincular = new Map();

function botaoSolicitacao(texto, item, acao, gravacao = false) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'btn btn-outline btn-sm';
    botao.textContent = texto;
    botao.setAttribute('aria-label', `${texto} · ${item}`);
    if (gravacao) {
        botao.dataset.gravaSolicitacao = '';
        botao.disabled = !Acesso.podeGravar();
    }
    botao.addEventListener('click', () => acao(botao));
    return botao;
}

function abrirEncaminhamentoSolicitacao(solicitacao, ferramenta, botao) {
    const linhas = [
        `Solicitação: ${solicitacao.id}`,
        `Item: ${solicitacao.item}`,
        `Quantidade solicitada: ${solicitacao.quantidade}`,
        `Registrada em: ${formatarData(solicitacao.criada_em)}`,
    ];
    if (solicitacao.maquina) linhas.push(`Máquina: ${solicitacao.maquina}`);
    if (solicitacao.prioridade) linhas.push(`Prioridade: ${prioridadesSolicitacao[solicitacao.prioridade]}`);
    if (ferramenta) linhas.push(`Cadastro vinculado: ${ferramenta.codigo} · ${ferramenta.nome}`);
    exibirSolicitacaoCompra(linhas, botao);
}

async function marcarSolicitacaoEncaminhada(solicitacao, botao) {
    if (!Acesso.podeGravar() || botao.disabled) return;
    const sessao = Acesso.sessao();
    botao.disabled = true;
    try {
        await DB.atualizarSolicitacaoCompra(solicitacao.id, 'encaminhada');
        if (sessao === Acesso.sessao()) mostrarToast('Encaminhamento registrado.');
        await inventarioAlterado();
    } catch (erro) {
        if (sessao === Acesso.sessao()) mostrarToast(erro.message, 'error');
    } finally {
        botao.disabled = !Acesso.podeGravar();
    }
}

function abrirVinculoSolicitacao(solicitacao, ferramentas) {
    if (!Acesso.podeGravar() || modalVinculo.open) return;
    const seletor = document.getElementById('vincular-item-ferramenta');
    solicitacaoParaVincular = solicitacao.id;
    catalogoParaVincular = new Map(ferramentas.map(ferramenta => [String(ferramenta.id), ferramenta]));
    seletor.replaceChildren(new Option('Selecione a ferramenta…', ''), ...ferramentas.map(ferramenta =>
        new Option(`[${ferramenta.codigo}] ${ferramenta.nome}`, ferramenta.id)));
    const codigo = solicitacao.item.toUpperCase();
    const sugestao = ferramentas.find(ferramenta => ferramenta.codigo.toUpperCase() === codigo);
    if (sugestao) seletor.value = String(sugestao.id);
    document.getElementById('vincular-item-descricao').textContent = solicitacao.item;
    document.getElementById('vincular-item-erro').textContent = '';
    modalVinculo.showModal();
}

window.Solicitacoes = {
    abrirPedido(item = '') {
        if (!Acesso.podeGravar() || modalPedido.open) return;
        formPedido.reset();
        document.getElementById('pedido-item').value = item.slice(0, 200);
        document.getElementById('pedido-erro').textContent = '';
        modalPedido.showModal();
    },

    renderizar(solicitacoes, ferramentas) {
        const lista = document.getElementById('solicitacoes-lista');
        const foco = lista.contains(document.activeElement) ? document.activeElement.closest('li')?.id : null;
        const porId = new Map(ferramentas.map(ferramenta => [ferramenta.id, ferramenta]));
        document.getElementById('solicitacoes-vazio').hidden = solicitacoes.length > 0;
        lista.replaceChildren(...solicitacoes.map(solicitacao => {
            const { item, vinculo } = solicitacao;
            const cadastro = porId.get(vinculo?.id);
            const ferramenta = cadastro?.data_cadastro === vinculo?.data_cadastro ? cadastro : undefined;
            const linha = document.createElement('li');
            linha.id = `solicitacao-${solicitacao.id}`;
            const titulo = document.createElement('strong');
            titulo.textContent = item;
            const detalhes = document.createElement('p');
            detalhes.textContent = [
                `Quantidade solicitada: ${solicitacao.quantidade}`,
                solicitacao.maquina,
                prioridadesSolicitacao[solicitacao.prioridade],
                `Registrada em ${formatarData(solicitacao.criada_em)}`,
            ].filter(Boolean).join(' · ');
            const status = document.createElement('p');
            status.className = 'form-hint';
            const encaminhamento = solicitacao.encaminhada_em ? `Encaminhada em ${formatarData(solicitacao.encaminhada_em)}` : 'Aguardando encaminhamento';
            const cadastroVinculado = ferramenta ? `Cadastro: ${ferramenta.codigo} · ${ferramenta.nome}`
                : (vinculo ? `Cadastro vinculado indisponível (${vinculo.codigo})` : 'Aguardando vínculo ao cadastro');
            status.textContent = `${encaminhamento} · ${cadastroVinculado}`;
            const acoes = document.createElement('div');
            acoes.className = 'toolbar';
            acoes.append(botaoSolicitacao('Abrir para Compras', item, botao => abrirEncaminhamentoSolicitacao(solicitacao, ferramenta, botao)));
            if (!solicitacao.encaminhada_em) {
                acoes.append(botaoSolicitacao('Marcar como encaminhada', item, botao => marcarSolicitacaoEncaminhada(solicitacao, botao), true));
            }
            if (!vinculo && ferramentas.length) {
                acoes.append(botaoSolicitacao('Vincular ferramenta', item, () => abrirVinculoSolicitacao(solicitacao, ferramentas), true));
            }
            linha.append(titulo, detalhes, status, acoes);
            return linha;
        }));
        if (foco) document.getElementById(foco)?.querySelector('button')?.focus();
    },
};

function registrarFormSolicitacao(form, modal, salvar, cancelar, aviso, executar, mensagem) {
    const botao = document.getElementById(salvar);
    const voltar = document.getElementById(cancelar);
    voltar.addEventListener('click', () => modal.close());
    modal.addEventListener('cancel', evento => { if (botao.disabled) evento.preventDefault(); });
    form.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (botao.disabled || !modal.open || !Acesso.podeGravar()) return;
        const sessao = Acesso.sessao();
        const erro = document.getElementById(aviso);
        erro.textContent = '';
        voltar.disabled = botao.disabled = true;
        try {
            await executar();
            if (sessao === Acesso.sessao() && modal.open) {
                modal.close();
                mostrarToast(mensagem);
            }
            await inventarioAlterado();
        } catch (falha) {
            if (sessao === Acesso.sessao() && modal.open) erro.textContent = falha.message;
        } finally {
            voltar.disabled = botao.disabled = false;
        }
    });
}

document.getElementById('btn-solicitar-item').addEventListener('click', () => Solicitacoes.abrirPedido());

registrarFormSolicitacao(formPedido, modalPedido, 'pedido-salvar', 'pedido-cancelar', 'pedido-erro', () =>
    DB.adicionarSolicitacaoCompra({
        item: document.getElementById('pedido-item').value,
        quantidade: document.getElementById('pedido-quantidade').valueAsNumber,
        maquina: document.getElementById('pedido-maquina').value,
        prioridade: document.getElementById('pedido-prioridade').value,
    }), 'Solicitação registrada.');

registrarFormSolicitacao(formVinculo, modalVinculo, 'vincular-item-salvar', 'vincular-item-cancelar', 'vincular-item-erro', () => {
    const ferramenta = catalogoParaVincular.get(document.getElementById('vincular-item-ferramenta').value);
    if (!ferramenta) throw new Error('Selecione uma ferramenta cadastrada.');
    return DB.atualizarSolicitacaoCompra(solicitacaoParaVincular, 'vinculo', ferramenta);
}, 'Ferramenta vinculada à solicitação.');
