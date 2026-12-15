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
            const { ferramentas, movimentos } = await DB.lerInventario();
            if (!vigente()) return;

            // Calcula quais saídas estão pendentes de devolução
            const emCampo = this.calcularEmCampo(movimentos);
            this.renderizarTabela(emCampo, ferramentas, movimentos);
            this.atualizarBadge(emCampo.length);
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
    calcularEmCampo(movimentos) {
        const filas = new Map();
        for (let i = movimentos.length - 1; i >= 0; i--) {
            const movimento = movimentos[i];
            const id = movimento.ferramenta_id;
            if (!filas.has(id)) filas.set(id, { saidas: [], primeiraAberta: 0 });
            const fila = filas.get(id);

            if (movimento.tipo === 'saida') {
                fila.saidas.push({ ...movimento });
                continue;
            }

            // Entradas abatem as saídas mais antigas. O índice nunca revisita uma saída encerrada.
            let restante = movimento.quantidade;
            while (restante > 0 && fila.primeiraAberta < fila.saidas.length) {
                const saida = fila.saidas[fila.primeiraAberta];
                const abate = Math.min(saida.quantidade, restante);
                saida.quantidade -= abate;
                restante -= abate;
                if (saida.quantidade === 0) fila.primeiraAberta++;
            }
        }

        const abertas = [];
        for (const fila of filas.values()) {
            for (let i = fila.primeiraAberta; i < fila.saidas.length; i++) abertas.push(fila.saidas[i]);
        }
        return ordenarMovimentos(abertas).reverse();
    },

    /**
     * Renderiza a tabela de ferramentas em campo.
     * @param {Array} emCampo - Saídas abertas calculadas
     * @param {Array} ferramentas - Lista completa de ferramentas (para referência)
     */
    renderizarTabela(emCampo, ferramentas, movimentos) {
        const tbody = document.getElementById('emuso-tbody');
        const foco = tbody.contains(document.activeElement) ? document.activeElement.dataset.saidaId : null;
        const hoje = dataLocalISO();
        const atrasadas = emCampo.filter(m => m.previsao_retorno && m.previsao_retorno < hoje);
        const porId = new Map(ferramentas.map(f => [f.id, f]));
        const ultimosIds = new Map();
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
            ferramenta.lastElementChild.textContent = m.ferramenta_codigo || '';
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
                botao.addEventListener('click', () => this.registrarDevolucao(m, cadastro, ultimosIds.get(cadastro.id)));
            } else {
                botao.disabled = true;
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

    /** Registra uma entrada pela fila de devoluções da ferramenta. */
    async registrarDevolucao(saida, ferramenta, ultimoMovimentoId) {
        if (_registrandoDevolucao) return;
        _registrandoDevolucao = true;
        const nome = saida.ferramenta_nome || ferramenta.nome;
        try {
            const ok = await confirmar(
                'Registrar Devolução',
                `Devolver ${saida.quantidade} ${ferramenta.unidade} de "${nome}"? A entrada será aplicada às saídas mais antigas desta ferramenta.`,
                'Registrar Entrada'
            );
            if (!ok) return;

            const responsavel = await solicitarTexto(
                'Responsável pela Devolução',
                `Informe o nome de quem está devolvendo "${nome}".`,
                'Ex: João Silva'
            );
            if (!responsavel) return;

            await DB.adicionarMovimento({
                ferramenta_id: ferramenta.id,
                tipo: 'entrada',
                quantidade: saida.quantidade,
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
