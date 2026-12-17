/**
 * emuso.js — Módulo: Ferramentas em Uso (Em Campo)
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Exibe todas as saídas de ferramentas que ainda não tiveram
 * entrada correspondente registrada, com destaque para atrasos.
 * Permite registrar devolução rápida diretamente da tabela.
 */

let _registrandoDevolucao = false;

window.EmUso = {

    /**
     * Carrega e renderiza a tela de ferramentas em uso.
     * Calcula saldo líquido de cada ferramenta (saídas - entradas)
     * para determinar quantas unidades estão efetivamente em campo.
     */
    async carregar() {
        const vigente = iniciarCarregamento('emuso');
        try {
            const inventario = await DB.lerInventario(true);
            if (!vigente()) return;
            const { ferramentas, movimentos, revisao } = inventario;

            // Calcula quais saídas estão pendentes de devolução
            const emCampo = this.calcularEmCampo(movimentos);
            this.renderizarTabela(emCampo, ferramentas, movimentos, revisao);
            this.filtrarRetiradas();
            registrarListenersRobustos('emuso', [{
                element: document.getElementById('emuso-busca'), event: 'input', handler: () => this.filtrarRetiradas(),
            }]);
            this.atualizarBadge(emCampo.length);
            if (modalPastilha.open && !salvandoPastilha && devolucaoPastilha.sessao === Acesso.sessao()) {
                conciliarDevolucaoPastilha(inventario, emCampo);
            }
        } catch (err) {
            console.error('Erro ao carregar Em Uso:', err);
            if (vigente()) mostrarToast('Erro ao carregar ferramentas em uso.', 'error');
        }
    },

    /**
     * Calcula os movimentos de saída ainda pendentes de devolução.
     * Para cada ferramenta, agrupa movimentos cronologicamente e
     * calcula o saldo (entradas - saídas). Saídas sem retorno ficam abertas.
     *
     * @param {Array} movimentos - Todos os movimentos (ordenados do mais recente)
     * @returns {Array} Lista de movimentos de saída ainda em aberto
     */
    calcularEmCampo: calcularSaidasAbertas,

    filtrarRetiradas() {
        const busca = normalizarBusca(document.getElementById('emuso-busca').value);
        const termos = busca.split(/\s+/);
        let visiveis = 0;
        document.querySelectorAll('#emuso-tbody tr[data-busca]').forEach(linha => {
            linha.hidden = !termos.every(termo => linha.dataset.busca.includes(termo));
            if (!linha.hidden) visiveis++;
        });
        document.getElementById('emuso-busca-status').textContent = busca ? (visiveis
            ? `${visiveis} ${visiveis === 1 ? 'retirada encontrada' : 'retiradas encontradas'}`
            : 'Nenhuma retirada em aberto corresponde à busca.') : '';
    },

    /**
     * Renderiza a tabela de ferramentas em campo.
     * @param {Array} emCampo - Saídas abertas calculadas
     * @param {Array} ferramentas - Lista completa de ferramentas (para referência)
     */
    renderizarTabela(emCampo, ferramentas, movimentos, revisao) {
        const tbody = document.getElementById('emuso-tbody');
        const foco = tbody.contains(document.activeElement) ? document.activeElement.dataset.saidaId : null;
        const hoje = dataLocalISO();
        const atrasadas = emCampo.filter(m => m.previsao_retorno && m.previsao_retorno < hoje);
        const porId = new Map(ferramentas.map(f => [f.id, f]));
        const ultimosIds = new Map();
        const { etiquetasPorRetirada } = reconstituirPastilhas(movimentos);
        for (const m of movimentos) {
            ultimosIds.set(m.ferramenta_id, Math.max(ultimosIds.get(m.ferramenta_id) || 0, m.id));
        }

        document.getElementById('emuso-count').textContent =
            `${emCampo.length} saída${emCampo.length !== 1 ? 's' : ''} aberta${emCampo.length !== 1 ? 's' : ''}`;

        const badgeAtrasado = document.getElementById('emuso-badge-atrasado');
        if (atrasadas.length > 0) {
            badgeAtrasado.textContent = `${atrasadas.length} atrasada${atrasadas.length > 1 ? 's' : ''}`;
            badgeAtrasado.style.display = 'inline-flex';
        } else {
            badgeAtrasado.style.display = 'none';
        }

        if (emCampo.length === 0) {
            tbody.innerHTML = `
                <tr><td colspan="8">
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M20 6L9 17l-5-5"/>
                        </svg>
                        <div class="empty-state-title">Nenhuma ferramenta em campo!</div>
                        <div class="empty-state-sub">Todas as saídas foram devolvidas.</div>
                    </div>
                </td></tr>`;
            if (foco) document.getElementById('emuso-title').focus();
            return;
        }

        const linhas = document.createDocumentFragment();
        emCampo.forEach(m => {
            // Determina status do prazo de retorno
            let statusHtml = '<span class="badge badge-ok"><span class="badge-dot"></span>Em dia</span>';
            if (m.previsao_retorno) {
                const diasRestantes = (Date.parse(m.previsao_retorno) - Date.parse(hoje)) / 86_400_000;
                if (diasRestantes < 0) {
                    const atraso = Math.abs(diasRestantes);
                    statusHtml = `<span class="badge badge-danger"><span class="badge-dot"></span>Atrasado ${atraso}d</span>`;
                } else if (diasRestantes <= 2) {
                    statusHtml = `<span class="badge badge-low"><span class="badge-dot"></span>Vence em ${diasRestantes}d</span>`;
                }
            } else {
                statusHtml = '<span class="badge badge-blue"><span class="badge-dot"></span>Sem previsão</span>';
            }

            // Destaca linha se atrasada
            const linha = document.createElement('tr');
            const etiqueta = etiquetasPorRetirada.get(m.id);
            linha.dataset.busca = normalizarBusca([
                `#${m.id}`, m.ferramenta_codigo, m.ferramenta_nome, m.responsavel, m.maquina_destino, etiqueta,
            ].join(' '));
            linha.classList.toggle('row-overdue', Boolean(m.previsao_retorno && m.previsao_retorno < hoje));

            linha.innerHTML = `
                <td style="white-space:nowrap;font-size:12px;"></td>
                <td>
                    <div style="font-weight:600;"></div>
                    <div style="font-size:11px;color:var(--text-muted);"></div>
                </td>
                <td style="font-weight:700;font-size:15px;"></td>
                <td></td>
                <td></td>
                <td style="white-space:nowrap;"></td>
                <td>${statusHtml}</td>
                <td>
                    <button
                        class="btn btn-success btn-sm"
                        title="Registrar devolução desta ferramenta"
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="13" height="13">
                            <polyline points="20 6 9 17 4 12"/>
                        </svg>
                        Devolver
                    </button>
                </td>`;
            const [data, ferramenta, quantidade, responsavel, maquina, previsao] = linha.cells;
            data.textContent = formatarData(m.data_movimento);
            ferramenta.firstElementChild.textContent = m.ferramenta_nome || '—';
            ferramenta.lastElementChild.textContent = [m.ferramenta_codigo, `#${m.id}`, etiqueta].filter(Boolean).join(' · ');
            quantidade.textContent = m.quantidade;
            responsavel.textContent = m.responsavel || '—';
            maquina.textContent = m.maquina_destino || '—';
            previsao.textContent = m.previsao_retorno ? formatarDataCurta(m.previsao_retorno) : '—';
            if (!m.previsao_retorno) previsao.style.color = 'var(--text-muted)';
            const botao = linha.querySelector('button');
            botao.dataset.saidaId = m.id;
            botao.setAttribute('aria-label', `Devolver ${m.ferramenta_codigo || m.ferramenta_nome || 'ferramenta'}, ${m.quantidade} em aberto`);
            const cadastro = porId.get(m.ferramenta_id);
            if (cadastro) {
                botao.disabled = !Acesso.podeGravar();
                botao.addEventListener('click', () => {
                    if (cadastro.tipo === 'inserto') {
                        abrirDevolucaoPastilha(m, cadastro, revisao, etiqueta);
                    } else {
                        this.registrarDevolucao(m, cadastro, ultimosIds.get(cadastro.id));
                    }
                });
            } else {
                botao.disabled = true;
                botao.dataset.cadastroExcluido = '';
                botao.textContent = 'Cadastro excluído';
                botao.removeAttribute('aria-label');
            }
            linhas.appendChild(linha);
        });
        tbody.replaceChildren(linhas);
        if (foco) {
            (tbody.querySelector(`button[data-saida-id="${CSS.escape(foco)}"]:enabled`) ||
                document.getElementById('emuso-title')).focus();
        }
    },

    /**
     * Atualiza o badge "Em Uso" na sidebar com a quantidade de saídas abertas.
     * @param {number} total
     */
    atualizarBadge(total) {
        const badge = document.getElementById('badge-emuso');
        if (!badge) return;
        if (total > 0) {
            badge.textContent = total;
            badge.classList.add('show');
        } else {
            badge.classList.remove('show');
        }
        badge.closest('button').setAttribute('aria-label', total
            ? `Em Uso, ${total} ${total === 1 ? 'saída aberta' : 'saídas abertas'}`
            : 'Em Uso');
    },

    /** Registra uma devolução parcial ou total para a retirada selecionada. */
    async registrarDevolucao(saida, ferramenta, ultimoMovimentoId) {
        if (_registrandoDevolucao || !Acesso.podeGravar()) return;
        const sessao = Acesso.sessao();
        _registrandoDevolucao = true;
        const nome = saida.ferramenta_nome || ferramenta.nome;
        try {
            const devolucao = await confirmar(
                'Registrar Devolução',
                'Retirada #' + saida.id + ' de "' + nome + '" por ' + saida.responsavel +
                    '. Saldo pendente: ' + saida.quantidade + ' ' + ferramenta.unidade + '.',
                'Continuar', null, saida.quantidade
            );
            if (!devolucao || sessao !== Acesso.sessao()) return;

            const responsavel = await solicitarTexto(
                'Responsável pela Devolução',
                `Informe o nome de quem está devolvendo "${nome}".`,
                'Ex: João Silva'
            );
            if (!responsavel || sessao !== Acesso.sessao()) return;

            await DB.adicionarMovimento({
                ferramenta_id: ferramenta.id,
                tipo: 'entrada',
                ...devolucao,
                saida_id: saida.id,
                responsavel,
                maquina_destino: '',
                previsao_retorno: '',
                observacoes: 'Devolução registrada via "Em Uso"',
            }, { ferramentaOriginal: ferramenta, ultimoMovimentoId });
            mostrarToast(`Devolução de "${nome}" registrada!`, 'success');
            await inventarioAlterado();
        } catch (err) {
            mostrarErroGranular(err, 'registrar-devolucao');
            if (App.paginaAtual === 'emuso') await this.carregar();
        } finally {
            _registrandoDevolucao = false;
        }
    }
};

const modalPastilha = document.getElementById('modal-pastilha');
const formPastilha = document.getElementById('form-pastilha');
const campoPastilha = nome => document.getElementById('pastilha-' + nome);
let devolucaoPastilha;
let salvandoPastilha = false;
let ultimoResponsavelPastilha;

function abrirDevolucaoPastilha(saida, ferramenta, revisao, etiqueta) {
    if (modalPastilha.open || salvandoPastilha || !Acesso.podeGravar()) return;
    const identificador = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('');
    const referencia = `P-${identificador.toUpperCase()}`;
    devolucaoPastilha = { saida, ferramenta, revisao, etiqueta, referencia, sessao: Acesso.sessao() };
    formPastilha.reset();
    if (ultimoResponsavelPastilha?.sessao === devolucaoPastilha.sessao) {
        campoPastilha('responsavel').value = ultimoResponsavelPastilha.nome;
    }
    campoPastilha('atribuicao').open = false;
    campoPastilha('arestas').replaceChildren();
    campoPastilha('erro').textContent = '';
    campoPastilha('atualizacao').textContent = '';
    campoPastilha('atualizacao').hidden = true;
    campoPastilha('quantidade').value = '1';
    atualizarDevolucaoPastilha();
    modalPastilha.showModal();
}

function confirmarDevolucaoPastilha(movimento, recuperada = false) {
    const { sessao, etiqueta } = devolucaoPastilha;
    if (!modalPastilha.open || sessao !== Acesso.sessao()) return;
    modalPastilha.close();
    ultimoResponsavelPastilha = { sessao, nome: movimento.responsavel };
    const { condicao, unidade } = movimento.controle_pastilha;
    const etiquetada = condicao === 'reutilizavel' && unidade === 'un';
    const lote = etiquetada && movimento.quantidade > 1;
    const comprovante = lote ? `${movimento.referencia} a ${referenciaParcelaDevolucao(movimento.referencia, movimento.quantidade)}`
        : (etiquetada ? etiqueta ?? movimento.referencia : movimento.referencia);
    const mensagem = recuperada ? 'Esta devolução já estava registrada.' : 'Devolução de pastilha registrada.';
    const identificacao = lote ? 'Etiquetas' : (etiquetada ? 'Etiqueta' : 'Referência');
    mostrarToast(`${mensagem} ${identificacao} ${comprovante}.`, 'success');
}

function conciliarDevolucaoPastilha({ ferramentas, movimentos, revisao }, abertas) {
    const rascunho = devolucaoPastilha;
    const { saida, ferramenta, referencia } = rascunho;
    // A referência única deve ser conferida mesmo quando a própria gravação encerrou a retirada.
    const registrada = rascunho.enviada && movimentos.find(m => m.referencia === referencia && m.saida_id === saida.id
        && m.ferramenta_id === ferramenta.id && m.natureza === 'devolucao' && m.controle_pastilha);
    if (registrada) {
        const quantidade = movimentos.reduce((total, m) => {
            const parcela = Number(m.referencia?.slice(referencia.length + 1));
            return m.saida_id === saida.id && m.ferramenta_id === ferramenta.id && m.data_movimento === registrada.data_movimento && parcela > 1
                && Number.isSafeInteger(parcela) && m.referencia === referenciaParcelaDevolucao(referencia, parcela)
                ? total + m.quantidade : total;
        }, registrada.quantidade);
        confirmarDevolucaoPastilha({ ...registrada, quantidade }, true);
        return true;
    }
    if (revisao <= rascunho.revisao) return false;

    const cadastro = ferramentas.find(f => f.id === ferramenta.id);
    const aberta = (abertas ?? calcularSaidasAbertas(movimentos)).find(m => m.id === saida.id);
    const mesmoCadastro = cadastro?.data_cadastro === ferramenta.data_cadastro && cadastro?.tipo === 'inserto'
        && cadastro.unidade === ferramenta.unidade;
    const mesmaRetirada = aberta?.ferramenta_id === ferramenta.id && aberta.data_movimento === saida.data_movimento;
    const pendente = mesmoCadastro && mesmaRetirada ? aberta.quantidade : 0;
    rascunho.revisao = revisao;
    rascunho.saida = { ...saida, quantidade: pendente };

    const aviso = campoPastilha('atualizacao');
    aviso.hidden = false;
    aviso.textContent = pendente
        ? 'Inventário atualizado. Confira a quantidade em aberto e confirme a devolução.'
        : 'Esta retirada não tem quantidade disponível para devolução. Os dados preenchidos continuam no formulário.';
    if (!salvandoPastilha) atualizarDevolucaoPastilha();
    return false;
}

function adicionarArestaPastilha() {
    const lista = campoPastilha('arestas');
    const linha = document.createElement('fieldset');
    linha.className = 'form-group mb-16';
    linha.innerHTML = `<legend class="form-label"></legend>
      <label>Peças usinadas <input class="form-control" type="number" min="0" step="1" max="9007199254740991"/></label>
      <label>Estado da aresta
        <select class="form-control" required>
          <option value="continua">Continua utilizável</option>
          <option value="desgaste">Esgotada por desgaste</option>
          <option value="quebra">Quebrou ou lascou</option>
        </select>
      </label>
      <button type="button" class="btn btn-ghost">Remover aresta</button>`;
    linha.querySelector('button').addEventListener('click', () => {
        linha.remove();
        renumerarArestasPastilha();
        atualizarDevolucaoPastilha();
        campoPastilha('adicionar-aresta').focus();
    });
    lista.append(linha);
    renumerarArestasPastilha();
    return linha;
}

function renumerarArestasPastilha() {
    [...campoPastilha('arestas').children].forEach((linha, i) => {
        linha.querySelector('legend').textContent = `Aresta apontada ${i + 1}`;
    });
}

function motivoPastilha() {
    if (campoPastilha('condicao').value !== 'quebrada') return '';
    return campoPastilha('motivos').querySelector('input:checked')?.value ?? '';
}

function observacoesPastilha() {
    return [motivoPastilha(), campoPastilha('observacao').value.trim()].filter(Boolean).join(' · ');
}

function atualizarDevolucaoPastilha() {
    const { saida, ferramenta, etiqueta, referencia } = devolucaoPastilha;
    const condicao = campoPastilha('condicao').value;
    const quantidade = campoPastilha('quantidade');
    const unidade = ferramenta.unidade === 'un';
    const medicao = campoPastilha('medir');
    if (condicao === 'desgaste' && medicao.value === 'sem_uso') medicao.value = '';
    medicao.options[1].disabled = condicao === 'desgaste';
    const medir = unidade && medicao.value === 'medir';
    const reutilizar = unidade && condicao === 'reutilizavel';
    const apontar = unidade && Boolean(medicao.value);
    quantidade.max = saida.quantidade;
    const qtd = quantidade.valueAsNumber;
    const limite = campoPastilha('limite-quantidade');
    limite.textContent = quantidade.validity.rangeOverflow ? `Restam ${saida.quantidade} ${ferramenta.unidade} para devolver.`
        : (apontar && qtd > 1 ? 'O apontamento vale para a primeira pastilha. As demais ficam sem apontamento.' : '');
    limite.hidden = !limite.textContent;
    campoPastilha('medicao').hidden = !unidade;
    medicao.disabled = !unidade;
    campoPastilha('apontamento').hidden = !medir;
    campoPastilha('operador').disabled = campoPastilha('mesmo-operador').checked;
    if (medir && !campoPastilha('arestas').children.length) adicionarArestaPastilha();
    for (const linha of campoPastilha('arestas').children) {
        const fim = linha.querySelector('select');
        linha.disabled = !medir;
        fim.options[2].disabled = condicao !== 'quebrada';
        if (fim.value === 'quebra' && condicao !== 'quebrada') fim.value = 'continua';
    }
    campoPastilha('adicionar-aresta').disabled = !medir;
    const motivos = campoPastilha('motivos');
    motivos.hidden = motivos.disabled = condicao !== 'quebrada';
    const observacao = campoPastilha('observacao');
    observacao.required = condicao === 'quebrada' && !motivoPastilha();
    observacao.setCustomValidity(observacoesPastilha().length > observacao.maxLength
        ? 'Use até 500 caracteres no total para o motivo e a observação.' : '');
    campoPastilha('observacao-label').textContent = observacao.required ? 'Observação (obrigatória)' : 'Observação (opcional)';
    const dica = campoPastilha('dica-etiqueta');
    dica.hidden = !reutilizar;
    dica.textContent = etiqueta ? `Mantenha a etiqueta ${etiqueta} com a pastilha.`
        : (qtd > 1 && quantidade.validity.valid ? `Use uma etiqueta por unidade, de ${referencia} a ${referenciaParcelaDevolucao(referencia, qtd)}.`
            : `Após registrar, identifique a pastilha ou o porta-pastilha com a etiqueta ${referencia}.`);
    campoPastilha('retirada').textContent =
        `Retirada #${saida.id} · ${saida.ferramenta_nome} · ${saida.quantidade} ${ferramenta.unidade} em aberto`
        + (etiqueta ? ` · Etiqueta ${etiqueta}` : '')
        + (unidade ? '' : '. Unidade legada. Apontamento por aresta indisponível.');
    campoPastilha('salvar').disabled = saida.quantidade === 0;
    const previa = Number.isSafeInteger(qtd) && quantidade.validity.valid && condicao
        ? `Volta ao estoque: ${condicao === 'reutilizavel' ? qtd : 0} · Restam em aberto: ${saida.quantidade - qtd}`
        : '';
    if (campoPastilha('previa').textContent !== previa) campoPastilha('previa').textContent = previa;
}

formPastilha.addEventListener('input', () => {
    campoPastilha('erro').textContent = '';
    atualizarDevolucaoPastilha();
});
campoPastilha('adicionar-aresta').addEventListener('click', () => {
    adicionarArestaPastilha().querySelector('input').focus();
    atualizarDevolucaoPastilha();
});
campoPastilha('cancelar').addEventListener('click', () => modalPastilha.close());
modalPastilha.addEventListener('cancel', evento => {
    if (salvandoPastilha) evento.preventDefault();
});
modalPastilha.addEventListener('close', () => {
    if (modalPastilha.open || App.paginaAtual !== 'emuso' || devolucaoPastilha?.sessao !== Acesso.sessao()) return;
    (document.querySelector(`#emuso-tbody [data-saida-id="${devolucaoPastilha.saida.id}"]:enabled`)
        || document.getElementById('emuso-title')).focus();
});

formPastilha.addEventListener('submit', async evento => {
    evento.preventDefault();
    if (!modalPastilha.open || salvandoPastilha || !Acesso.podeGravar()) return;
    const rascunho = devolucaoPastilha;
    const { saida, ferramenta, revisao, referencia, sessao } = rascunho;
    const vigente = () => modalPastilha.open && devolucaoPastilha === rascunho && sessao === Acesso.sessao();
    if (!vigente() || !saida.quantidade) return;
    const responsavel = campoPastilha('responsavel').value.trim();
    const controle_pastilha = { unidade: ferramenta.unidade, condicao: campoPastilha('condicao').value };
    const operador = campoPastilha('mesmo-operador').checked ? responsavel : campoPastilha('operador').value.trim();
    if (operador) controle_pastilha.operador = operador;
    if (ferramenta.unidade === 'un') {
        const medicao = campoPastilha('medir').value;
        if (medicao === 'sem_uso') controle_pastilha.arestas = [];
        if (medicao === 'medir') {
            controle_pastilha.arestas = [...campoPastilha('arestas').children].map(linha => {
                const pecas = linha.querySelector('input');
                return { fim: linha.querySelector('select').value, ...(pecas.value !== '' && { pecas_usinadas: pecas.valueAsNumber }) };
            });
        }
    }
    const dados = {
        ferramenta_id: ferramenta.id, tipo: 'entrada', saida_id: saida.id,
        quantidade: campoPastilha('quantidade').valueAsNumber, responsavel,
        observacoes: observacoesPastilha(), referencia, controle_pastilha,
    };
    const controles = [...formPastilha.elements].filter(el => !el.disabled);
    campoPastilha('erro').textContent = '';
    salvandoPastilha = true;
    rascunho.enviada = true;
    controles.forEach(el => { el.disabled = true; });
    let registrada = false;
    try {
        await DB.adicionarMovimento(dados, { ferramentaOriginal: ferramenta, revisao });
        registrada = true;
        if (vigente()) confirmarDevolucaoPastilha(dados);
    } catch (erro) {
        if (!vigente()) return;
        let inventario;
        try {
            inventario = await DB.lerInventario(true);
        } catch {
            // A próxima tentativa mantém a mesma referência protegida pelo índice único.
        }
        if (!vigente()) return;
        if (inventario) registrada = conciliarDevolucaoPastilha(inventario);
        if (!registrada && rascunho.revisao !== revisao) {
            campoPastilha('atualizacao').focus();
        } else if (!registrada) {
            const aviso = campoPastilha('erro');
            aviso.textContent = inventario ? erro.message : 'Não foi possível conferir a gravação. Tente novamente neste formulário.';
            aviso.focus();
        }
    } finally {
        controles.forEach(el => { el.disabled = false; });
        salvandoPastilha = false;
        if (vigente()) atualizarDevolucaoPastilha();
    }
    if (registrada) await inventarioAlterado();
});
