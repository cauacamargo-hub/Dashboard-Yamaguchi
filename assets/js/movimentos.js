/**
 * movimentos.js — Módulo: Registro de Entrada e Saída
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Funcionalidades:
 *  - Formulário rápido para registrar entrada ou saída de ferramentas
 *  - Autocomplete de ferramentas baseado no cache
 *  - Validação de quantidade disponível em tempo real
 *  - Exibe os 15 últimos movimentos na mesma tela
 */

window.Movimentos = {
    etiquetas: new Map(),
    ferramentas: [],

    /** Carrega e renderiza a página de movimentos */
    async carregar() {
        const vigente = iniciarCarregamento('movimentos');
        try {
            const { ferramentas, movimentos, revisao } = await DB.lerInventario(true);
            if (!vigente()) return;
            this.revisao = revisao;
            this.etiquetas = new Map();
            for (const [id, { ferramenta_id, etiqueta }] of reconstituirPastilhas(movimentos).reutilizaveis) {
                if (!this.etiquetas.has(ferramenta_id)) this.etiquetas.set(ferramenta_id, []);
                this.etiquetas.get(ferramenta_id).push({ id, etiqueta });
            }
            this.ferramentas = ferramentas;
            this.popularSelectFerramentas();
            this.atualizarTipo();
            this.renderizarUltimos(movimentos.slice(0, 15));
            this.registrarEventos();
        } catch (err) {
            if (vigente()) mostrarErroGranular(err, 'movimentos-carregar');
        }
    },

    /** Preenche o <select> de ferramentas com as opções disponíveis */
    popularSelectFerramentas() {
        const sel = document.getElementById('mov-ferramenta');
        const selecionada = sel.selectedOptions[0];
        const busca = normalizarBusca(document.getElementById('mov-busca').value);
        const termos = busca.split(/\s+/);
        const ferramentas = this.ferramentas.filter(f => {
            const texto = normalizarBusca(`${f.codigo} ${f.nome}`);
            return termos.every(termo => texto.includes(termo));
        });
        const opcoes = document.createDocumentFragment();
        sel.innerHTML = '<option value="">Selecione a ferramenta...</option>';
        ferramentas.forEach(f => {
            const opt = document.createElement('option');
            opt.value = f.id;
            opt.textContent = `[${f.codigo}] ${f.nome}`;
            opt.dataset.codigo = f.codigo;
            opt.dataset.qtd = f.qtd_atual;
            opt.dataset.unidade = f.unidade;
            opt.dataset.minima = f.qtd_minima;
            opt.dataset.cadastro = f.data_cadastro;
            opt.dataset.tipo = f.tipo;
            if (selecionada?.value === opt.value && selecionada.dataset.cadastro === opt.dataset.cadastro) {
                opt.selected = true;
            }
            opcoes.appendChild(opt);
        });
        sel.appendChild(opcoes);
        if (sel.value !== selecionada?.value) document.getElementById('mov-pastilha-origem').value = 'sem_historico';
        const status = document.getElementById('mov-busca-status');
        status.textContent = busca ? (ferramentas.length
            ? `${ferramentas.length} ${ferramentas.length === 1 ? 'ferramenta encontrada' : 'ferramentas encontradas'}`
            : 'Nenhuma ferramenta encontrada.') : '';
        document.getElementById('mov-solicitar-item').hidden = !busca || ferramentas.length > 0;
    },

    /** Registra os event listeners do formulário (com AbortController para limpeza automática) */
    registrarEventos() {
        const selFerramenta = document.getElementById('mov-ferramenta');
        const form = document.getElementById('form-movimento');
        const btnLimpar = document.getElementById('btn-limpar-mov');
        const busca = document.getElementById('mov-busca');
        const radios = document.querySelectorAll('input[name="mov-tipo"]');

        // Registra listeners com gerenciador robusto
        const listeners = [
            { element: document.getElementById('mov-solicitar-item'), event: 'click', handler: () => {
                const item = busca.value.trim();
                navegarPara('ferramentas');
                Solicitacoes.abrirPedido(item);
            } },
            { element: busca, event: 'input', handler: () => {
                this.popularSelectFerramentas();
                this.atualizarTipo();
            } },
            { element: busca, event: 'keydown', handler: evento => {
                if (evento.key !== 'Enter' || evento.isComposing) return;
                evento.preventDefault();
                if (selFerramenta.options.length === 2 && !selFerramenta.value) {
                    selFerramenta.selectedIndex = 1;
                    selFerramenta.dispatchEvent(new Event('change'));
                }
                if (selFerramenta.options.length > 1) selFerramenta.focus();
            } },
            { element: document.getElementById('mov-localizar-retirada'), event: 'click', handler: () => {
                const filtro = document.getElementById('emuso-busca');
                filtro.value = selFerramenta.selectedOptions[0]?.dataset.codigo ?? '';
                navegarPara('emuso');
                filtro.focus();
            } },
            { element: selFerramenta, event: 'change', handler: () => {
                document.getElementById('mov-pastilha-origem').value = 'sem_historico';
                this.atualizarTipo();
            } },
            { element: document.getElementById('mov-pastilha-origem'), event: 'change', handler: () => this.atualizarTipo() },
            { element: btnLimpar, event: 'click', handler: () => {
                form.reset();
                this.popularSelectFerramentas();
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
        const cor     = qtd === 0 ? 'var(--danger)' : qtd <= Number(opt.dataset.minima) ? 'var(--warning)' : 'var(--success)';

        const valor = document.createElement('strong');
        valor.style.color = tipo === 'saida' ? cor : 'var(--primary)';
        valor.textContent = `${qtd} ${unidade}`;
        info.replaceChildren(tipo === 'saida' ? 'Disponível: ' : 'Estoque atual: ', valor);
        if (tipo === 'saida' && opt.dataset.tipo === 'inserto') {
            const reservadas = this.etiquetas.get(Number(sel.value))?.length ?? 0;
            info.append(` · ${qtd - reservadas} ${unidade} sem etiqueta`);
        }
        if (tipo === 'entrada' && opt.dataset.tipo === 'inserto') info.append(' · Para devolver uma pastilha, use Em Uso.');
    },

    atualizarPastilha(saida, ocupado) {
        const ferramenta = document.getElementById('mov-ferramenta').selectedOptions[0];
        const origem = document.getElementById('mov-pastilha-origem');
        const etiqueta = document.getElementById('mov-pastilha-etiqueta');
        const quantidade = document.getElementById('mov-quantidade');
        const ativa = saida && ferramenta?.dataset.tipo === 'inserto';
        const unitario = ativa && ferramenta.dataset.unidade === 'un';
        const etiquetas = this.etiquetas.get(Number(ferramenta?.value)) ?? [];
        origem.options[1].disabled = !unitario;
        origem.options[2].disabled = !unitario || (!etiquetas.length && origem.value !== 'reuso');
        if (!ativa || origem.selectedOptions[0]?.disabled) origem.value = 'sem_historico';
        const reuso = ativa && origem.value === 'reuso';
        document.getElementById('mov-pastilha').hidden = !ativa;
        document.getElementById('mov-pastilha-etiquetas').hidden = !reuso;
        origem.disabled = ocupado || !ativa;
        etiqueta.disabled = ocupado || !reuso;
        etiqueta.required = reuso;
        const anterior = etiqueta.selectedOptions[0];
        etiqueta.replaceChildren(new Option('Selecione a etiqueta…', ''), ...etiquetas.map(item => {
            const selecionada = reuso && anterior?.value === String(item.id) && anterior.textContent === item.etiqueta;
            return new Option(item.etiqueta, item.id, false, selecionada);
        }));
        quantidade.readOnly = reuso;
        if (reuso) quantidade.value = '1';
    },

    /** Atualiza o formulário de acordo com o tipo selecionado */
    atualizarTipo() {
        const tipo = document.querySelector('input[name="mov-tipo"]:checked')?.value;
        const grpMaquina  = document.getElementById('grp-maquina');
        const grpRetorno  = document.getElementById('grp-retorno');
        const btnRegistrar = document.getElementById('btn-registrar-mov');
        const saida = tipo === 'saida';
        grpMaquina.hidden = !saida;
        grpRetorno.hidden = !saida;
        const ocupado = btnRegistrar.disabled;
        grpMaquina.querySelector('input').disabled = ocupado || !saida;
        grpRetorno.querySelector('input').disabled = ocupado || !saida;

        if (saida) {
            btnRegistrar.className = 'btn btn-danger w-full';
            btnRegistrar.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/>
                </svg>
                Registrar Saída`;
        } else {
            btnRegistrar.className = 'btn btn-success w-full';
            btnRegistrar.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>
                </svg>
                Registrar Reposição`;
        }

        this.atualizarInfoEstoque();
        this.atualizarPastilha(saida, ocupado);
    },

    /** Valida e registra o movimento no banco */
    async registrar() {
        const btnReg = document.getElementById('btn-registrar-mov');
        if (!App.pageControllers.movimentos) {
            mostrarToast('Aguarde a atualização do estoque para registrar o movimento.', 'warning');
            return;
        }
        if (btnReg.disabled || !Acesso.podeGravar()) return;
        const ferramenta = document.getElementById('mov-ferramenta').selectedOptions[0];
        const tipo        = document.querySelector('input[name="mov-tipo"]:checked')?.value;
        const ferrId      = ferramenta?.value;
        const quantidade  = Number(document.getElementById('mov-quantidade').value);
        const responsavel = document.getElementById('mov-responsavel').value.trim();
        const maquina     = tipo === 'saida' ? document.getElementById('mov-maquina').value.trim() : '';
        const retorno     = tipo === 'saida' ? document.getElementById('mov-retorno').value : '';
        const obs         = document.getElementById('mov-obs').value.trim();
        const pastilha = tipo === 'saida' && ferramenta?.dataset.tipo === 'inserto';
        const origem = document.getElementById('mov-pastilha-origem').value;
        const controle_pastilha = pastilha ? { unidade: ferramenta.dataset.unidade, origem } : undefined;
        if (pastilha && origem === 'reuso') {
            controle_pastilha.devolucao_anterior_id = Number(document.getElementById('mov-pastilha-etiqueta').value);
        }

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

        const form = document.getElementById('form-movimento');
        const focoNoFormulario = form.contains(document.activeElement);
        const controles = [...form.elements].filter(el => !el.disabled);
        controles.forEach(el => { el.disabled = true; });

        try {
            await DB.adicionarMovimento({
                ferramenta_id:    Number(ferrId),
                tipo,
                quantidade,
                responsavel,
                maquina_destino:  maquina,
                previsao_retorno: retorno,
                observacoes:      obs,
                ...(pastilha && { controle_pastilha }),
            }, { ferramentaOriginal: { data_cadastro: ferramenta.dataset.cadastro }, ...(pastilha && { revisao: this.revisao }) });

            const tipoLabel = tipo === 'entrada' ? 'Reposição' : 'Saída';
            mostrarToast(`${tipoLabel} registrada com sucesso!`, tipo === 'entrada' ? 'success' : 'info');

            // Recarrega tudo para atualizar estoque e lista
            form.reset();
            this.popularSelectFerramentas();
            // Sincroniza a UI do botão e dos campos após o reset automático
            this.atualizarTipo();
            await inventarioAlterado();

        } catch (err) {
            mostrarErroGranular(err, 'movimento-registrar');
            if (App.paginaAtual === 'movimentos') await this.carregar();
        } finally {
            controles.forEach(el => { el.disabled = false; });
            this.atualizarTipo();
            if (focoNoFormulario && App.paginaAtual === 'movimentos' && document.activeElement === document.body) {
                document.getElementById('mov-ferramenta').focus();
            }
        }
    },

    /** Renderiza a tabela dos últimos movimentos */
    renderizarUltimos(movimentos) {
        const tbody = document.getElementById('mov-recentes-tbody');

        if (movimentos.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding:32px;">Nenhum movimento registrado ainda.</td></tr>`;
            return;
        }

        const linhas = movimentos.map(m => {
            const linha = document.createElement('tr');
            linha.innerHTML = `
                <td style="white-space:nowrap;"></td>
                <td>
                    <div style="font-weight:600;"></div>
                    <div style="font-size:11px;color:var(--text-muted);"></div>
                </td>
                <td><span class="badge"><span class="badge-dot"></span></span></td>
                <td style="font-weight:700;"></td>
                <td></td>
                <td></td>`;
            const [data, ferramenta, tipo, quantidade, responsavel, maquina] = linha.cells;
            data.textContent = formatarData(m.data_movimento);
            ferramenta.firstElementChild.textContent = m.ferramenta_nome || '—';
            ferramenta.lastElementChild.textContent = m.ferramenta_codigo || '';
            preencherBadgeMovimento(tipo.firstElementChild, m);
            const resumo = resumoDevolucaoPastilha(m);
            if (resumo) {
                const detalhe = document.createElement('div');
                detalhe.className = 'form-hint';
                detalhe.textContent = resumo;
                tipo.append(detalhe);
            }
            quantidade.textContent = m.quantidade;
            responsavel.textContent = m.responsavel || '—';
            maquina.textContent = m.maquina_destino || '—';
            return linha;
        });
        tbody.replaceChildren(...linhas);
    }
};

document.getElementById('form-movimento').addEventListener('submit', evento => {
    evento.preventDefault();
    if (App.paginaAtual === 'movimentos') Movimentos.registrar();
});
