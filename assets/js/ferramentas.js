/**
 * ferramentas.js — Módulo: Cadastro de Ferramentas
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Funcionalidades:
 *  - Listar ferramentas com busca e filtro por categoria
 *  - Adicionar nova ferramenta (modal com formulário validado)
 *  - Editar ferramenta existente (preenche o mesmo formulário)
 *  - Excluir ferramenta com confirmação
 */

// ID da ferramenta sendo editada (null = modo adição)
let _ferramentaOriginal = null;
let _abrindoFerramenta = false;
let _confirmandoExclusao = false;

const camposFerramenta = {
    codigo: 'fer-codigo',
    nome: 'fer-nome',
    categoria: 'fer-categoria',
    tipo: 'fer-tipo',
    unidade: 'fer-unidade',
    arestas_por_pastilha: 'fer-arestas',
    qtd_minima: 'fer-qtd-min',
    qtd_atual: 'fer-qtd-atual',
    fornecedor: 'fer-fornecedor',
    custo_unitario: 'fer-custo',
    observacoes: 'fer-obs',
};

function lerFormularioFerramenta() {
    return Object.fromEntries(Object.entries(camposFerramenta).map(([campo, id]) =>
        [campo, document.getElementById(id).value]
    ));
}

function atualizarCampoArestas() {
    const campos = lerFormularioFerramenta();
    const arestas = document.getElementById('fer-arestas');
    const visivel = campos.tipo === 'inserto' && campos.unidade === 'un';
    document.getElementById('fer-grupo-arestas').hidden = !visivel;
    arestas.disabled = !visivel;
    arestas.required = visivel && !_ferramentaOriginal;
}

document.getElementById('fer-tipo').addEventListener('change', atualizarCampoArestas);
document.getElementById('fer-unidade').addEventListener('change', atualizarCampoArestas);

// Estado de paginação da tela de ferramentas
const _fer = {
    todos:     [],
    filtrados: [],
    pagina:    1,
    porPagina: 20,
};

// Dados originais do modal (para dirty-check)
let _dadosOriginaisModal = null;

window.Ferramentas = {

    /** Carrega e renderiza a página de ferramentas */
    async carregar() {
        const vigente = iniciarCarregamento('ferramentas');
        try {
            const [ferramentas, solicitacoes] = await Promise.all([DB.listarFerramentas(), DB.listarSolicitacoesCompra()]);
            if (!vigente()) return;
            _fer.todos = ferramentas;
            atualizarBadgeSidebar(ferramentas);
            this.filtrar(false);
            Solicitacoes.renderizar(solicitacoes, ferramentas);
            this.registrarEventos();
        } catch (err) {
            if (vigente()) mostrarErroGranular(err, 'ferramentas-carregar');
        }
    },

    /** Registra os eventos de busca e filtro (com AbortController para limpeza automática) */
    registrarEventos() {
        const busca    = document.getElementById('busca-ferramenta');
        const filtro   = document.getElementById('filtro-categoria');
        const btnNova  = document.getElementById('btn-nova-ferramenta');
        const form     = document.getElementById('form-ferramenta');
        const btnFechar = document.getElementById('btn-fechar-modal-fer');
        const overlay  = document.getElementById('overlay-ferramenta');

        // Registra listeners com gerenciador robusto que limpa automaticamente ao navegar
        registrarListenersRobustos('ferramentas', [
            { element: busca, event: 'input', handler: () => this.filtrar() },
            { element: filtro, event: 'change', handler: () => this.filtrar() },
            { element: btnNova, event: 'click', handler: () => this.abrirModal() },
            { element: form, event: 'submit', handler: (e) => {
                e.preventDefault();
                this.salvar();
            }},
            { element: btnFechar, event: 'click', handler: () => this.fecharModal() },
            { element: overlay, event: 'keydown', handler: (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.fecharModal();
                }
            }},
            { element: overlay, event: 'cancel', handler: (e) => {
                e.preventDefault();
                this.fecharModal();
            }},
            { element: overlay, event: 'click', handler: (e) => {
                if (e.target === overlay) this.fecharModal();
            }},
        ]);
    },

    /** Filtra a tabela com base na busca e no filtro de categoria */
    filtrar(reiniciarPagina = true) {
        const termo    = document.getElementById('busca-ferramenta').value.trim().toLowerCase();
        const categoria = document.getElementById('filtro-categoria').value;
        let lista = _fer.todos;

        if (categoria) lista = lista.filter(f => f.categoria === categoria);
        if (termo)     lista = lista.filter(f =>
            f.nome.toLowerCase().includes(termo) ||
            f.codigo.toLowerCase().includes(termo) ||
            (f.fornecedor || '').toLowerCase().includes(termo)
        );

        _fer.filtrados = lista;
        const max = Math.ceil(lista.length / _fer.porPagina) || 1;
        _fer.pagina = reiniciarPagina ? 1 : Math.min(_fer.pagina, max);
        this.renderizarTabela();
    },

    /** Renderiza a tabela de ferramentas com paginação */
    renderizarTabela() {
        const inicio = (_fer.pagina - 1) * _fer.porPagina;
        const fim    = inicio + _fer.porPagina;
        const lista  = _fer.filtrados.slice(inicio, fim);
        const total  = _fer.filtrados.length;
        const tbody = document.getElementById('ferramentas-tbody');
        const foco = tbody.contains(document.activeElement) ? document.activeElement.dataset.acaoFerramenta : null;

        if (lista.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9">
                        <div class="empty-state">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
                            </svg>
                            <div class="empty-state-title">Nenhuma ferramenta encontrada</div>
                            <div class="empty-state-sub">Tente outro filtro ou cadastre uma nova ferramenta.</div>
                        </div>
                    </td>
                </tr>`;
            if (foco) document.getElementById('btn-nova-ferramenta').focus();
            this.renderizarPaginacao(0);
            return;
        }

        const linhas = lista.map(f => {
            const linha = document.createElement('tr');
            linha.innerHTML = `
                <td class="font-mono"></td>
                <td>
                    <div style="font-weight:600;"></div>
                    <div style="font-size:11px;color:var(--text-muted);"></div>
                </td>
                <td><span class="badge badge-blue"></span></td>
                <td></td>
                <td style="font-weight:700;font-size:15px;"><span style="font-size:11px;font-weight:400;color:var(--text-muted);"></span></td>
                <td style="color:var(--text-muted);"></td>
                <td style="color:var(--text-muted);font-size:12px;"></td>
                <td>${badgeEstoque(f)}</td>
                <td>
                    <div class="gap-8">
                        <button class="btn btn-ghost btn-sm btn-icon" title="Editar">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                            </svg>
                        </button>
                        <button class="btn btn-sm btn-icon" style="background:var(--danger-light);color:var(--danger);border:none;" title="Excluir">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                                <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
                            </svg>
                        </button>
                    </div>
                </td>`;
            const [codigo, identificacao, categoria, tipo, atual, minima, custo] = linha.cells;
            codigo.textContent = f.codigo;
            identificacao.firstElementChild.textContent = f.nome;
            identificacao.lastElementChild.textContent = f.fornecedor || '';
            identificacao.lastElementChild.hidden = !f.fornecedor;
            categoria.firstElementChild.textContent = Object.prototype.hasOwnProperty.call(CATEGORIAS, f.categoria) ? CATEGORIAS[f.categoria] : f.categoria;
            tipo.textContent = Object.prototype.hasOwnProperty.call(TIPOS, f.tipo) ? TIPOS[f.tipo] : f.tipo;
            atual.prepend(`${f.qtd_atual} `);
            atual.firstElementChild.textContent = f.unidade;
            minima.textContent = `${f.qtd_minima} ${f.unidade}`;
            custo.textContent = f.custo_unitario != null ? 'R$ ' + Number(f.custo_unitario).toLocaleString('pt-BR', {minimumFractionDigits: 2}) : '—';
            const [editar, excluir] = linha.querySelectorAll('button');
            editar.dataset.acaoFerramenta = `editar-${f.id}`;
            excluir.dataset.acaoFerramenta = `excluir-${f.id}`;
            editar.setAttribute('aria-label', `Editar ${f.codigo}`);
            excluir.setAttribute('aria-label', `Excluir ${f.codigo}`);
            editar.disabled = !Acesso.podeGravar();
            excluir.disabled = !Acesso.podeGravar();
            editar.addEventListener('click', () => this.abrirModal(f.id));
            excluir.addEventListener('click', () => this.excluir(f));
            return linha;
        });
        tbody.replaceChildren(...linhas);
        if (foco) {
            (tbody.querySelector(`[data-acao-ferramenta="${CSS.escape(foco)}"]`) ||
                document.getElementById('btn-nova-ferramenta')).focus();
        }

        // Renderiza a paginação abaixo da tabela
        this.renderizarPaginacao(total);
    },

    /** Renderiza os controles de paginação */
    renderizarPaginacao(total) {
        renderizarPaginacao(document.getElementById('fer-paginacao'), {
            pagina: _fer.pagina,
            porPagina: _fer.porPagina,
            total,
            irPara: pagina => this.irPara(pagina),
            mostrarPaginaUnica: false,
        });
    },

    /** Navega para uma página específica da listagem de ferramentas */
    irPara(pagina) {
        const max = Math.ceil(_fer.filtrados.length / _fer.porPagina) || 1;
        if (pagina < 1 || pagina > max) return;
        _fer.pagina = pagina;
        this.renderizarTabela();
    },

    /** Abre o modal para adicionar (sem id) ou editar (com id) */
    async abrirModal(id = null) {
        const overlay = document.getElementById('overlay-ferramenta');
        if (overlay.open || _abrindoFerramenta || !Acesso.podeGravar()) return;
        const sessao = Acesso.sessao();
        _abrindoFerramenta = true;
        try {
            const original = id === null ? null : await DB.obterFerramenta(id);
            if (App.paginaAtual !== 'ferramentas' || sessao !== Acesso.sessao() || !Acesso.podeGravar()) return;
            if (id !== null && !original) throw new Error('Ferramenta não encontrada no banco de dados.');
            _ferramentaOriginal = original;
            document.getElementById('modal-ferramenta-title').textContent = original ? 'Editar Ferramenta' : 'Nova Ferramenta';
            document.getElementById('form-ferramenta').reset();
            if (original) {
                for (const [campo, campoId] of Object.entries(camposFerramenta)) {
                    document.getElementById(campoId).value = original[campo] ?? '';
                }
            }
            atualizarCampoArestas();
            _dadosOriginaisModal = lerFormularioFerramenta();
            overlay.showModal();
        } catch (err) {
            mostrarErroGranular(err, 'ferramenta-abrir');
        } finally {
            _abrindoFerramenta = false;
        }
    },

    /** Fecha o modal de ferramenta, com confirmação se houver dados não salvos. */
    async fecharModal() {
        const overlay = document.getElementById('overlay-ferramenta');
        if (!overlay.open || document.getElementById('btn-salvar-fer').disabled) return;
        const atual = lerFormularioFerramenta();
        if (Object.keys(atual).some(campo => atual[campo] !== _dadosOriginaisModal[campo])) {
            const descartar = await confirmar(
                'Descartar alterações?',
                'Você tem alterações não salvas. Deseja descartar e fechar?',
                'Descartar'
            );
            if (!descartar) return;
        }
        overlay.close();
        _ferramentaOriginal = null;
        _dadosOriginaisModal = null;
    },

    /** Valida e salva (add ou update) a ferramenta do formulário */
    async salvar() {
        const btnSalvar = document.getElementById('btn-salvar-fer');
        const overlay = document.getElementById('overlay-ferramenta');
        if (btnSalvar.disabled || !overlay.open || !Acesso.podeGravar()) return;

        const atual = lerFormularioFerramenta();
        const original = _ferramentaOriginal;
        const mudou = campo => !original || atual[campo] !== _dadosOriginaisModal[campo];
        const configuravel = atual.tipo === 'inserto' && atual.unidade === 'un';
        if (atual.tipo === 'inserto' && atual.unidade && !configuravel && (mudou('tipo') || mudou('unidade'))) {
            mostrarToast('Cadastre pastilhas em unidades (un).', 'warning');
            document.getElementById('fer-unidade').focus();
            return;
        }
        const arestas = configuravel && atual.arestas_por_pastilha !== '' ? Number(atual.arestas_por_pastilha) : undefined;
        if ((configuravel && !original && arestas === undefined)
            || (arestas !== undefined && (!Number.isSafeInteger(arestas) || arestas < 1))) {
            mostrarToast('Informe um número inteiro positivo de pontas utilizáveis.', 'warning');
            return;
        }
        const dados = {
            ...atual,
            arestas_por_pastilha: arestas,
            codigo: atual.codigo.trim().toUpperCase(),
            nome: atual.nome.trim(),
            qtd_minima: Number(atual.qtd_minima),
            qtd_atual: Number(atual.qtd_atual),
            fornecedor: atual.fornecedor.trim().slice(0, 100),
            custo_unitario: atual.custo_unitario === '' ? null : Number(atual.custo_unitario),
            observacoes: atual.observacoes.trim().slice(0, 500),
        };
        const qtdValida = campo => atual[campo] !== '' && Number.isSafeInteger(dados[campo])
            && dados[campo] >= 0 && dados[campo] <= 999999;

        if (mudou('codigo') && (dados.codigo.length < 2 || dados.codigo.length > 50)) {
            mostrarToast('Código obrigatório (2-50 caracteres).', 'warning');
            return;
        }
        if (mudou('nome') && (dados.nome.length < 3 || dados.nome.length > 200)) {
            mostrarToast('Nome obrigatório (3-200 caracteres).', 'warning');
            return;
        }
        if (!dados.categoria || !dados.tipo || !dados.unidade) {
            mostrarToast('Selecione categoria, tipo e unidade.', 'warning');
            return;
        }
        if (['qtd_minima', 'qtd_atual'].some(campo => mudou(campo) && !qtdValida(campo))) {
            mostrarToast('Quantidades de estoque: informe um inteiro de 0 a 999.999.', 'warning');
            return;
        }
        const custo = dados.custo_unitario;
        if (mudou('custo_unitario') && custo !== null && (!Number.isFinite(custo) || custo < 0 || custo > 999999.99)) {
            mostrarToast('Custo unitário: informe um valor de R$ 0 a R$ 999.999,99.', 'warning');
            return;
        }

        const focoNoBotao = document.activeElement === btnSalvar;
        const sessao = Acesso.sessao();
        btnSalvar.disabled = true;
        try {
            if (original) {
                const alteracoes = Object.fromEntries(Object.entries(dados).filter(([campo]) => mudou(campo)));
                if (arestas !== original.arestas_por_pastilha) alteracoes.arestas_por_pastilha = arestas;
                let ajuste;
                if (mudou('qtd_atual') && dados.qtd_atual !== original.qtd_atual) {
                    const responsavel = await solicitarTexto('Responsável pelo ajuste', 'Informe quem conferiu o estoque.');
                    if (!responsavel || sessao !== Acesso.sessao()) return;
                    const motivo = await solicitarTexto('Motivo do ajuste',
                        'Informe o motivo da mudança de ' + original.qtd_atual + ' para ' + dados.qtd_atual + '.');
                    if (!motivo || sessao !== Acesso.sessao()) return;
                    ajuste = { responsavel, motivo };
                }
                await DB.atualizarFerramenta(original, alteracoes, ajuste);
            } else {
                if (arestas === undefined) delete dados.arestas_por_pastilha;
                await DB.adicionarFerramenta(dados);
            }

            overlay.close();
            _ferramentaOriginal = null;
            _dadosOriginaisModal = null;
            mostrarToast(original ? 'Ferramenta atualizada com sucesso!' : 'Ferramenta cadastrada com sucesso!');
            await inventarioAlterado();
        } catch (err) {
            mostrarErroGranular(err, 'ferramentas-salvar');
        } finally {
            btnSalvar.disabled = false;
            if (overlay.open && focoNoBotao && !overlay.contains(document.activeElement)) btnSalvar.focus();
        }
    },

    /** Solicita confirmação e exclui a ferramenta (com verificação de integridade referencial) */
    async excluir(ferramenta) {
        if (!Acesso.podeGravar()) return;
        const sessao = Acesso.sessao();
        if (_confirmandoExclusao) return;
        _confirmandoExclusao = true;
        const { id, nome } = ferramenta;
        try {
            // Verifica se há movimentos associados (FK check)
            const numMovimentos = await DB.contarMovimentosPorFerramenta(id);
            if (sessao !== Acesso.sessao()) return;

            if (numMovimentos > 0) {
                const resposta = await confirmar(
                    'Ferramenta Possui Histórico',
                    `"${nome}" tem ${numMovimentos} movimento(s) registrado(s).\n\nDeseja mesmo excluir? O histórico será preservado no relatório.`,
                    'Sim, Excluir'
                );
                if (!resposta) return;
            } else {
                const ok = await confirmar(
                    'Excluir Ferramenta',
                    `Deseja realmente excluir "${nome}"? Esta ação não pode ser desfeita.`,
                    'Excluir'
                );
                if (!ok) return;
            }

            if (sessao !== Acesso.sessao()) return;
            await DB.excluirFerramenta(ferramenta, numMovimentos > 0);
            mostrarToast(`"${nome}" removida do estoque.`, 'success');
            await inventarioAlterado();
        } catch (err) {
            mostrarErroGranular(err, 'ferramenta-excluir');
        } finally {
            _confirmandoExclusao = false;
        }
    }
};
