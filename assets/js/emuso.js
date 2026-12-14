/**
 * emuso.js — Módulo: Ferramentas em Uso (Em Campo)
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Exibe todas as saídas de ferramentas que ainda não tiveram
 * entrada correspondente registrada, com destaque para atrasos.
 * Permite registrar devolução rápida diretamente da tabela.
 */

window.EmUso = {

    /**
     * Carrega e renderiza a tela de ferramentas em uso.
     * Calcula saldo líquido de cada ferramenta (saídas - entradas)
     * para determinar quantas unidades estão efetivamente em campo.
     */
    async carregar() {
        try {
            const [ferramentas, movimentos] = await Promise.all([
                DB.listarFerramentas(),
                DB.listarMovimentos()
            ]);

            // Calcula quais saídas estão pendentes de devolução
            const emCampo = this.calcularEmCampo(movimentos);
            this.renderizarTabela(emCampo, ferramentas);
            this.atualizarBadge(emCampo);
        } catch (err) {
            console.error('Erro ao carregar Em Uso:', err);
            mostrarToast('Erro ao carregar ferramentas em uso.', 'error');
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
    calcularEmCampo(movimentos) {
        // Agrupa por ferramenta_id, ordem cronológica crescente
        const porFerramenta = {};
        [...movimentos].reverse().forEach(m => {
            if (!porFerramenta[m.ferramenta_id]) {
                porFerramenta[m.ferramenta_id] = [];
            }
            porFerramenta[m.ferramenta_id].push(m);
        });

        const abertas = [];

        Object.values(porFerramenta).forEach(movs => {
            // Saldo acumulado: saídas abertas que ainda não tiveram retorno
            let saldoPendente = 0;
            const saidasPendentes = [];

            movs.forEach(m => {
                if (m.tipo === 'saida') {
                    saldoPendente += m.quantidade;
                    saidasPendentes.push({ ...m, _qtdAberta: m.quantidade });
                } else {
                    // Entrada: abate das saídas mais antigas (FIFO)
                    let restante = m.quantidade;
                    for (const s of saidasPendentes) {
                        if (restante <= 0) break;
                        const abate = Math.min(s._qtdAberta, restante);
                        s._qtdAberta -= abate;
                        restante -= abate;
                    }
                    saldoPendente -= m.quantidade;
                }
            });

            // Adiciona apenas as saídas com saldo ainda aberto
            saidasPendentes
                .filter(s => s._qtdAberta > 0)
                .forEach(s => abertas.push({ ...s, quantidade: s._qtdAberta }));
        });

        // Ordena por data mais antiga primeiro (mais urgentes no topo)
        return abertas.sort((a, b) => new Date(a.data_movimento) - new Date(b.data_movimento));
    },

    /**
     * Renderiza a tabela de ferramentas em campo.
     * @param {Array} emCampo - Saídas abertas calculadas
     * @param {Array} ferramentas - Lista completa de ferramentas (para referência)
     */
    renderizarTabela(emCampo, ferramentas) {
        const tbody = document.getElementById('emuso-tbody');
        const hoje  = new Date();
        hoje.setHours(0, 0, 0, 0);

        // Atualiza contadores no painel
        const atrasadas = emCampo.filter(m => {
            if (!m.previsao_retorno) return false;
            return new Date(m.previsao_retorno) < hoje;
        });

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
            return;
        }

        tbody.innerHTML = emCampo.map(m => {
            // Determina status do prazo de retorno
            let statusHtml = '<span class="badge badge-ok"><span class="badge-dot"></span>Em dia</span>';
            if (m.previsao_retorno) {
                const prevData = new Date(m.previsao_retorno);
                prevData.setHours(0, 0, 0, 0);
                const diasRestantes = Math.round((prevData - hoje) / (1000 * 60 * 60 * 24));
                if (prevData < hoje) {
                    const atraso = Math.abs(diasRestantes);
                    statusHtml = `<span class="badge badge-danger"><span class="badge-dot"></span>Atrasado ${atraso}d</span>`;
                } else if (diasRestantes <= 2) {
                    statusHtml = `<span class="badge badge-low"><span class="badge-dot"></span>Vence em ${diasRestantes}d</span>`;
                }
            } else {
                statusHtml = '<span class="badge badge-blue"><span class="badge-dot"></span>Sem previsão</span>';
            }

            // Destaca linha se atrasada
            const rowClass = (m.previsao_retorno && new Date(m.previsao_retorno) < hoje) ? 'class="row-overdue"' : '';

            return `
            <tr ${rowClass}>
                <td style="white-space:nowrap;font-size:12px;">${formatarData(m.data_movimento)}</td>
                <td>
                    <div style="font-weight:600;">${m.ferramenta_nome || '—'}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${m.ferramenta_codigo || ''}</div>
                </td>
                <td style="font-weight:700;font-size:15px;">${m.quantidade}</td>
                <td>${m.responsavel || '—'}</td>
                <td>${m.maquina_destino || '—'}</td>
                <td style="white-space:nowrap;">
                    ${m.previsao_retorno ? formatarDataCurta(m.previsao_retorno) : '<span style="color:var(--text-muted)">—</span>'}
                </td>
                <td>${statusHtml}</td>
                <td>
                    <button
                        class="btn btn-success btn-sm"
                        onclick="EmUso.registrarDevolucao(${m.ferramenta_id}, '${(m.ferramenta_nome || '').replace(/'/g, "\\'")}', ${m.quantidade})"
                        title="Registrar devolução desta ferramenta"
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="13" height="13">
                            <polyline points="20 6 9 17 4 12"/>
                        </svg>
                        Devolver
                    </button>
                </td>
            </tr>`;
        }).join('');
    },

    /**
     * Atualiza o badge "Em Uso" na sidebar com a quantidade de saídas abertas.
     * @param {Array} emCampo
     */
    atualizarBadge(emCampo) {
        const badge = document.getElementById('badge-emuso');
        if (!badge) return;
        if (emCampo.length > 0) {
            badge.textContent = emCampo.length;
            badge.classList.add('show');
        } else {
            badge.classList.remove('show');
        }
    },

    /**
     * Abre o módulo de movimentos pré-selecionado para registrar
     * uma entrada de devolução da ferramenta especificada.
     *
     * @param {number} ferrId - ID da ferramenta
     * @param {string} nome   - Nome da ferramenta (para contexto)
     * @param {number} qtd    - Quantidade em campo (sugerida para devolução)
     */
    async registrarDevolucao(ferrId, nome, qtd) {
        const ok = await confirmar(
            'Registrar Devolução',
            `Confirmar devolução de ${qtd} un. de "${nome}"? Isso registrará uma entrada.`,
            'Registrar Entrada'
        );
        if (!ok) return;

        // Usa modal estilizado em vez do prompt() nativo (incompatível com PWA standalone)
        const responsavel = await solicitarTexto(
            'Responsável pela Devolução',
            `Informe o nome de quem está devolvendo "${nome}".`,
            'Ex: João Silva'
        );
        if (!responsavel) {
            mostrarToast('Responsável é obrigatório.', 'warning');
            return;
        }

        try {
            await DB.adicionarMovimento({
                ferramenta_id:    ferrId,
                tipo:             'entrada',
                quantidade:       qtd,
                responsavel:      responsavel.trim(),
                maquina_destino:  '',
                previsao_retorno: '',
                observacoes:      'Devolução registrada via "Em Uso"',
            });
            mostrarToast(`Devolução de "${nome}" registrada!`, 'success');
            await this.carregar();
        } catch (err) {
            mostrarToast(err.message || 'Erro ao registrar devolução.', 'error');
        }
    }
};
