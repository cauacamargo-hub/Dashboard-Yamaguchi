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
let _editandoId = null;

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
        try {
            const ferramentas = await DB.listarFerramentas();
            App.ferramentasCache = ferramentas;
            _fer.todos     = ferramentas;
            _fer.filtrados = ferramentas;
            _fer.pagina    = 1;
            atualizarBadgeSidebar(ferramentas);
            this.renderizarTabela();
            this.registrarEventos();
        } catch (err) {
            mostrarErroGranular(err, 'ferramentas-carregar');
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
            { element: overlay, event: 'click', handler: (e) => {
                if (e.target.id === 'overlay-ferramenta') this.fecharModal();
            }},
        ]);
    },

    /** Filtra a tabela com base na busca e no filtro de categoria */
    filtrar() {
        const termo    = document.getElementById('busca-ferramenta').value.toLowerCase();
        const categoria = document.getElementById('filtro-categoria').value;
        let lista = _fer.todos;

        if (categoria) lista = lista.filter(f => f.categoria === categoria);
        if (termo)     lista = lista.filter(f =>
            f.nome.toLowerCase().includes(termo) ||
            f.codigo.toLowerCase().includes(termo) ||
            (f.fornecedor || '').toLowerCase().includes(termo)
        );

        _fer.filtrados = lista;
        _fer.pagina    = 1;  // Volta para a primeira página ao filtrar
        this.renderizarTabela();
    },

    /** Renderiza a tabela de ferramentas com paginação */
    renderizarTabela() {
        const inicio = (_fer.pagina - 1) * _fer.porPagina;
        const fim    = inicio + _fer.porPagina;
        const lista  = _fer.filtrados.slice(inicio, fim);
        const total  = _fer.filtrados.length;
        const totalPaginas = Math.ceil(total / _fer.porPagina) || 1;
        const tbody = document.getElementById('ferramentas-tbody');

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
            this.renderizarPaginacao(0, 1);
            return;
        }

        tbody.innerHTML = lista.map(f => `
            <tr>
                <td class="font-mono">${f.codigo}</td>
                <td>
                    <div style="font-weight:600;">${f.nome}</div>
                    ${f.fornecedor ? `<div style="font-size:11px;color:var(--text-muted);">${f.fornecedor}</div>` : ''}
                </td>
                <td><span class="badge badge-blue">${CATEGORIAS[f.categoria] || f.categoria}</span></td>
                <td>${TIPOS[f.tipo] || f.tipo}</td>
                <td style="font-weight:700;font-size:15px;">${f.qtd_atual} <span style="font-size:11px;font-weight:400;color:var(--text-muted);">${f.unidade}</span></td>
                <td style="color:var(--text-muted);">${f.qtd_minima} ${f.unidade}</td>
                <td style="color:var(--text-muted);font-size:12px;">${f.custo_unitario ? 'R$ ' + Number(f.custo_unitario).toLocaleString('pt-BR', {minimumFractionDigits:2}) : '—'}</td>
                <td>${badgeEstoque(f)}</td>
                <td>
                    <div class="gap-8">
                        <button class="btn btn-ghost btn-sm btn-icon" title="Editar" onclick="Ferramentas.abrirModal(${f.id})">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                            </svg>
                        </button>
                        <button class="btn btn-sm btn-icon" style="background:var(--danger-light);color:var(--danger);border:none;" title="Excluir" onclick="Ferramentas.excluir(${f.id}, '${f.nome.replace(/'/g,"\\'")}')">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                                <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
                            </svg>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');

        // Renderiza a paginação abaixo da tabela
        this.renderizarPaginacao(total, totalPaginas);
    },

    /** Renderiza os controles de paginação */
    renderizarPaginacao(total, totalPaginas) {
        const el = document.getElementById('fer-paginacao');
        if (!el) return;
        if (total === 0 || totalPaginas <= 1) { el.innerHTML = ''; return; }

        const inicio = Math.min((_fer.pagina - 1) * _fer.porPagina + 1, total);
        const fim    = Math.min(_fer.pagina * _fer.porPagina, total);

        let pagBtns = '';
        const range = 2;
        for (let i = 1; i <= totalPaginas; i++) {
            if (i === 1 || i === totalPaginas || (i >= _fer.pagina - range && i <= _fer.pagina + range)) {
                pagBtns += `<button class="page-btn ${i === _fer.pagina ? 'active' : ''}" onclick="Ferramentas.irPara(${i})">${i}</button>`;
            } else if (i === _fer.pagina - range - 1 || i === _fer.pagina + range + 1) {
                pagBtns += `<span style="padding:5px 4px;color:var(--text-muted);">…</span>`;
            }
        }

        el.innerHTML = `
            <span>Exibindo ${inicio}–${fim} de ${total}</span>
            <div class="pagination-btns">
                <button class="page-btn" onclick="Ferramentas.irPara(${_fer.pagina - 1})" ${_fer.pagina === 1 ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''}>‹ Anterior</button>
                ${pagBtns}
                <button class="page-btn" onclick="Ferramentas.irPara(${_fer.pagina + 1})" ${_fer.pagina === totalPaginas ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''}>Próximo ›</button>
            </div>`;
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
        _editandoId = id;
        document.getElementById('modal-ferramenta-title').textContent = id ? 'Editar Ferramenta' : 'Nova Ferramenta';
        document.getElementById('form-ferramenta').reset();

        if (id) {
            // Modo edição: busca os dados e preenche o formulário
            const f = await DB.obterFerramenta(id);
            if (!f) return;
            document.getElementById('fer-codigo').value     = f.codigo;
            document.getElementById('fer-nome').value       = f.nome;
            document.getElementById('fer-categoria').value  = f.categoria;
            document.getElementById('fer-tipo').value       = f.tipo;
            document.getElementById('fer-unidade').value    = f.unidade;
            document.getElementById('fer-qtd-min').value    = f.qtd_minima;
            document.getElementById('fer-qtd-atual').value  = f.qtd_atual;
            document.getElementById('fer-fornecedor').value = f.fornecedor || '';
            document.getElementById('fer-custo').value      = f.custo_unitario || '';
            document.getElementById('fer-obs').value        = f.observacoes || '';
        }

        // Salva estado inicial para detectar alterações (dirty-check)
        _dadosOriginaisModal = document.getElementById('form-ferramenta').innerHTML;

        document.getElementById('overlay-ferramenta').classList.add('open');
        // Foca no primeiro campo lógico do formulário
        setTimeout(() => document.getElementById('fer-codigo').focus(), 50);
    },

    /** Fecha o modal de ferramenta, com confirmação se houver dados não salvos */
    async fecharModal() {
        // Dirty-check: verifica se o formulário foi modificado
        const estadoAtual = document.getElementById('form-ferramenta').innerHTML;
        const sujo = _dadosOriginaisModal !== null && estadoAtual !== _dadosOriginaisModal;

        if (sujo) {
            const descartar = await confirmar(
                'Descartar alterações?',
                'Você tem alterações não salvas. Deseja descartar e fechar?',
                'Descartar'
            );
            if (!descartar) return;
        }

        document.getElementById('overlay-ferramenta').classList.remove('open');
        _editandoId = null;
        _dadosOriginaisModal = null;
    },

    /** Valida e salva (add ou update) a ferramenta do formulário */
    async salvar() {
        const codigo = document.getElementById('fer-codigo').value.trim().toUpperCase();
        const nome = document.getElementById('fer-nome').value.trim();
        const qtdMin = Number(document.getElementById('fer-qtd-min').value);
        const qtdAtual = Number(document.getElementById('fer-qtd-atual').value);
        const custo = document.getElementById('fer-custo').value ? Number(document.getElementById('fer-custo').value) : null;

        // Validações rigorosas para evitar corrupção
        if (!codigo || codigo.length < 2 || codigo.length > 50) {
            mostrarToast('Código obrigatório (2-50 caracteres).', 'warning');
            return;
        }
        if (!nome || nome.length < 3 || nome.length > 200) {
            mostrarToast('Nome obrigatório (3-200 caracteres).', 'warning');
            return;
        }
        if (!document.getElementById('fer-categoria').value) {
            mostrarToast('Selecione uma categoria.', 'warning');
            return;
        }
        if (!document.getElementById('fer-tipo').value) {
            mostrarToast('Selecione um tipo.', 'warning');
            return;
        }
        if (isNaN(qtdMin) || qtdMin < 0 || !Number.isInteger(qtdMin) || qtdMin > 999999) {
            mostrarToast('Quantidade mínima: número inteiro não-negativo (máx 999.999).', 'warning');
            return;
        }
        if (isNaN(qtdAtual) || qtdAtual < 0 || !Number.isInteger(qtdAtual) || qtdAtual > 999999) {
            mostrarToast('Quantidade atual: número inteiro não-negativo (máx 999.999).', 'warning');
            return;
        }
        if (custo !== null && (isNaN(custo) || custo < 0 || custo > 999999.99)) {
            mostrarToast('Custo unitário: número positivo (máx R$ 999.999,99).', 'warning');
            return;
        }

        const dados = {
            codigo,
            nome,
            categoria:      document.getElementById('fer-categoria').value,
            tipo:           document.getElementById('fer-tipo').value,
            unidade:        document.getElementById('fer-unidade').value,
            qtd_minima:     qtdMin,
            qtd_atual:      qtdAtual,
            fornecedor:     document.getElementById('fer-fornecedor').value.trim().slice(0, 100),
            custo_unitario: custo,
            observacoes:    document.getElementById('fer-obs').value.trim().slice(0, 500),
        };

        try {
            const btnSalvar = document.getElementById('btn-salvar-fer');
            btnSalvar.disabled = true;

            if (_editandoId) {
                // Atualiza ferramenta existente preservando data_cadastro
                const original = await DB.obterFerramenta(_editandoId);
                await DB.atualizarFerramenta({ ...original, ...dados });
                mostrarToast(`"${dados.nome}" atualizada com sucesso!`, 'success');
            } else {
                await DB.adicionarFerramenta(dados);
                mostrarToast(`"${dados.nome}" cadastrada com sucesso!`, 'success');
            }

            btnSalvar.disabled = false;
            this.fecharModal();
            await this.carregar();

        } catch (err) {
            mostrarErroGranular(err, 'ferramentas-salvar');
            document.getElementById('btn-salvar-fer').disabled = false;
        }
    },

    /** Solicita confirmação e exclui a ferramenta (com verificação de integridade referencial) */
    async excluir(id, nome) {
        try {
            // Verifica se há movimentos associados (FK check)
            const numMovimentos = await DB.contarMovimentosPorFerramenta(id);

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

            await DB.excluirFerramenta(id);
            mostrarToast(`"${nome}" removida do estoque.`, 'success');
            await this.carregar();
        } catch (err) {
            mostrarToast(`Erro ao excluir: ${err.message || 'Verifique o console.'}`, 'error');
            console.error('Erro na exclusão de ferramenta:', err);
        }
    }
};
