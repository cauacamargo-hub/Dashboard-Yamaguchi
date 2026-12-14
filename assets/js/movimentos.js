/**
 * movimentos.js — Módulo: Registro de Entrada e Saída
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Funcionalidades:
 *  - Formulário rápido para registrar entrada ou saída de ferramentas
 *  - Autocomplete de ferramentas baseado no cache
 *  - Validação de quantidade disponível em tempo real
 *  - Exibe os 10 últimos movimentos na mesma tela
 */

window.Movimentos = {

    /** Carrega e renderiza a página de movimentos */
    async carregar() {
        try {
            const [ferramentas, movimentos] = await Promise.all([
                DB.listarFerramentas(),
                DB.listarMovimentos()
            ]);
            App.ferramentasCache = ferramentas;

            this.popularSelectFerramentas(ferramentas);
            this.renderizarUltimos(movimentos.slice(0, 15));
            this.registrarEventos();
        } catch (err) {
            mostrarErroGranular(err, 'movimentos-carregar');
        }
    },

    /** Preenche o <select> de ferramentas com as opções disponíveis */
    popularSelectFerramentas(ferramentas) {
        const sel = document.getElementById('mov-ferramenta');
        sel.innerHTML = '<option value="">Selecione a ferramenta...</option>';
        ferramentas.forEach(f => {
            const opt = document.createElement('option');
            opt.value = f.id;
            opt.textContent = `[${f.codigo}] ${f.nome}`;
            opt.dataset.qtd = f.qtd_atual;
            opt.dataset.unidade = f.unidade;
            sel.appendChild(opt);
        });
    },

    /** Registra os event listeners do formulário (com AbortController para limpeza automática) */
    registrarEventos() {
        const selFerramenta = document.getElementById('mov-ferramenta');
        const form = document.getElementById('form-movimento');
        const btnLimpar = document.getElementById('btn-limpar-mov');
        const radios = document.querySelectorAll('input[name="mov-tipo"]');

        // Registra listeners com gerenciador robusto
        const listeners = [
            { element: selFerramenta, event: 'change', handler: () => this.atualizarInfoEstoque() },
            { element: form, event: 'submit', handler: (e) => {
                e.preventDefault();
                this.registrar();
            }},
            { element: btnLimpar, event: 'click', handler: () => {
                form.reset();
                this.atualizarTipo();
            }},
        ];

        // Adiciona listeners para cada radio button de tipo
        radios.forEach(radio => {
            listeners.push({
                element: radio,
                event: 'change',
                handler: () => this.atualizarTipo()
            });
        });

        registrarListenersRobustos('movimentos', listeners);
    },

    /** Exibe o estoque disponível da ferramenta selecionada */
    atualizarInfoEstoque() {
        const sel    = document.getElementById('mov-ferramenta');
        const info   = document.getElementById('mov-estoque-info');
        const opt    = sel.options[sel.selectedIndex];
        const tipo   = document.querySelector('input[name="mov-tipo"]:checked')?.value || 'saida';

        if (!sel.value) {
            info.textContent = '';
            return;
        }

        const qtd     = Number(opt.dataset.qtd);
        const unidade = opt.dataset.unidade;
        const cor     = qtd === 0 ? 'var(--danger)' : qtd <= 3 ? 'var(--warning)' : 'var(--success)';

        info.innerHTML = tipo === 'saida'
            ? `Disponível: <strong style="color:${cor}">${qtd} ${unidade}</strong>`
            : `Estoque atual: <strong style="color:var(--primary)">${qtd} ${unidade}</strong>`;
    },

    /** Atualiza o formulário de acordo com o tipo selecionado */
    atualizarTipo() {
        const tipo = document.querySelector('input[name="mov-tipo"]:checked')?.value;
        const grpMaquina  = document.getElementById('grp-maquina');
        const grpRetorno  = document.getElementById('grp-retorno');
        const btnRegistrar = document.getElementById('btn-registrar-mov');

        if (tipo === 'saida') {
            grpMaquina.style.display  = '';
            grpRetorno.style.display  = '';
            btnRegistrar.className = 'btn btn-danger w-full';
            btnRegistrar.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/>
                </svg>
                Registrar Saída`;
        } else {
            grpMaquina.style.display  = 'none';
            grpRetorno.style.display  = 'none';
            btnRegistrar.className = 'btn btn-success w-full';
            btnRegistrar.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>
                </svg>
                Registrar Entrada`;
        }

        this.atualizarInfoEstoque();
    },

    /** Valida e registra o movimento no banco */
    async registrar() {
        const tipo        = document.querySelector('input[name="mov-tipo"]:checked')?.value;
        const ferrId      = document.getElementById('mov-ferramenta').value;
        const quantidade  = Number(document.getElementById('mov-quantidade').value);
        const responsavel = document.getElementById('mov-responsavel').value.trim();
        const maquina     = document.getElementById('mov-maquina').value.trim();
        const retorno     = document.getElementById('mov-retorno').value;
        const obs         = document.getElementById('mov-obs').value.trim();

        // Validações rigorosas para evitar corrupção de dados
        if (!tipo) {
            mostrarToast('Selecione o tipo de movimento (entrada/saída).', 'warning');
            return;
        }
        if (!ferrId) {
            mostrarToast('Selecione uma ferramenta.', 'warning');
            return;
        }
        if (!quantidade || isNaN(quantidade) || quantidade <= 0 || !Number.isInteger(quantidade)) {
            mostrarToast('Quantidade deve ser um número inteiro positivo.', 'warning');
            return;
        }
        if (quantidade > 999999) {
            mostrarToast('Quantidade não pode exceder 999.999 unidades.', 'warning');
            return;
        }
        if (!responsavel) {
            mostrarToast('Informe o nome do responsável (máx 100 caracteres).', 'warning');
            return;
        }
        if (responsavel.length > 100) {
            mostrarToast('Nome do responsável muito longo (máx 100 caracteres).', 'warning');
            return;
        }

        const btnReg = document.getElementById('btn-registrar-mov');
        btnReg.disabled = true;

        try {
            await DB.adicionarMovimento({
                ferramenta_id:    Number(ferrId),
                tipo,
                quantidade,
                responsavel,
                maquina_destino:  maquina,
                previsao_retorno: retorno,
                observacoes:      obs,
            });

            const tipoLabel = tipo === 'entrada' ? 'Entrada' : 'Saída';
            mostrarToast(`${tipoLabel} registrada com sucesso!`, tipo === 'entrada' ? 'success' : 'info');

            // Recarrega tudo para atualizar estoque e lista
            document.getElementById('form-movimento').reset();
            // Sincroniza a UI do botão e dos campos após o reset automático
            this.atualizarTipo();
            await this.carregar();

        } catch (err) {
            mostrarErroGranular(err, 'movimento-registrar');
        }

        btnReg.disabled = false;
    },

    /** Renderiza a tabela dos últimos movimentos */
    renderizarUltimos(movimentos) {
        const tbody = document.getElementById('mov-recentes-tbody');

        if (movimentos.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding:32px;">Nenhum movimento registrado ainda.</td></tr>`;
            return;
        }

        tbody.innerHTML = movimentos.map(m => `
            <tr>
                <td style="white-space:nowrap;">${formatarData(m.data_movimento)}</td>
                <td>
                    <div style="font-weight:600;">${m.ferramenta_nome || '—'}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${m.ferramenta_codigo || ''}</div>
                </td>
                <td>
                    <span class="badge badge-${m.tipo}">
                        <span class="badge-dot"></span>
                        ${m.tipo === 'entrada' ? 'Entrada' : 'Saída'}
                    </span>
                </td>
                <td style="font-weight:700;">${m.quantidade}</td>
                <td>${m.responsavel || '—'}</td>
                <td>${m.maquina_destino || '—'}</td>
            </tr>
        `).join('');
    }
};
