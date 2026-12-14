/**
 * dashboard.js — Módulo: Visão Geral
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Exibe:
 *  - Cards KPI: total de ferramentas, itens críticos, movimentos do dia, última movimentação
 *  - Gráfico de barras: Top 5 ferramentas mais movimentadas
 *  - Lista de alertas de estoque baixo
 *  - Últimas 5 movimentações registradas
 */

// Referência ao objeto Chart.js para poder destruí-lo antes de recriar
let _chartInstance = null;

window.Dashboard = {

    /**
     * Ponto de entrada do módulo.
     * Carrega todos os dados e renderiza os componentes da tela.
     */
    async carregar() {
        try {
            const [ferramentas, movimentos] = await Promise.all([
                DB.listarFerramentas(),
                DB.listarMovimentos()
            ]);

            // Atualiza o cache global e o badge da sidebar
            App.ferramentasCache = ferramentas;
            atualizarBadgeSidebar(ferramentas);

            this.renderizarKPIs(ferramentas, movimentos);
            this.renderizarAlertas(ferramentas);
            this.renderizarUltimosMovimentos(movimentos);
            this.renderizarGrafico(ferramentas, movimentos);

        } catch (err) {
            console.error('Erro ao carregar dashboard:', err);
            mostrarToast('Erro ao carregar dados do dashboard.', 'error');
        }
    },

    /** Renderiza os 5 cards KPI no topo da tela */
    renderizarKPIs(ferramentas, movimentos) {
        const total    = ferramentas.length;
        const criticos = ferramentas.filter(f => f.qtd_atual <= f.qtd_minima).length;
        const hoje     = new Date().toDateString();
        const movHoje  = movimentos.filter(m => new Date(m.data_movimento).toDateString() === hoje).length;

        // Calcula ferramentas em campo usando o mesmo algoritmo do módulo EmUso
        const emCampo = (typeof EmUso !== 'undefined')
            ? EmUso.calcularEmCampo(movimentos).length
            : 0;

        // Calcula valor total do estoque (soma de qtd_atual * custo_unitario)
        const valorTotal = ferramentas.reduce((acc, f) => {
            return acc + (f.qtd_atual * (f.custo_unitario || 0));
        }, 0);
        const valorFmt = valorTotal > 0
            ? valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
            : 'R$ 0,00';

        document.getElementById('kpi-total').textContent    = total;
        document.getElementById('kpi-criticos').textContent = criticos;
        document.getElementById('kpi-hoje').textContent     = movHoje;
        document.getElementById('kpi-emcampo').textContent  = emCampo;
        document.getElementById('kpi-valor').textContent    = valorFmt;

        // Destaca o card de críticos em vermelho se houver alertas
        const cardCriticos = document.getElementById('kpi-card-criticos');
        if (criticos > 0) {
            cardCriticos.style.setProperty('--kpi-accent', 'var(--danger)');
            cardCriticos.style.setProperty('--kpi-accent-bg', 'var(--danger-light)');
        } else {
            cardCriticos.style.setProperty('--kpi-accent', 'var(--success)');
            cardCriticos.style.setProperty('--kpi-accent-bg', 'var(--success-light)');
        }

        // Destaca card de Em Campo se houver itens fora
        const cardEmCampo = document.getElementById('kpi-card-emcampo');
        if (cardEmCampo) {
            cardEmCampo.style.setProperty('--kpi-accent', emCampo > 0 ? '#D97706' : 'var(--success)');
            cardEmCampo.style.setProperty('--kpi-accent-bg', emCampo > 0 ? '#FEF3C7' : 'var(--success-light)');
        }

        // Atualiza badge de Em Uso na sidebar
        if (typeof EmUso !== 'undefined') {
            EmUso.atualizarBadge(emCampo);
        }
    },

    /** Renderiza o painel de alertas de estoque baixo */
    renderizarAlertas(ferramentas) {
        const criticos = ferramentas.filter(f => f.qtd_atual <= f.qtd_minima);
        const container = document.getElementById('alertas-list');

        if (criticos.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    <div class="empty-state-title">Tudo em ordem!</div>
                    <div class="empty-state-sub">Nenhuma ferramenta com estoque baixo.</div>
                </div>`;
            return;
        }

        container.innerHTML = criticos.map(f => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);">
                <div>
                    <div style="font-weight:600;font-size:13px;">${f.nome}</div>
                    <div style="font-size:11px;color:var(--text-muted);">${f.codigo} · ${CATEGORIAS[f.categoria] || f.categoria}</div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:18px;font-weight:800;color:${f.qtd_atual === 0 ? 'var(--danger)' : 'var(--warning)'};">
                        ${f.qtd_atual}
                    </div>
                    <div style="font-size:10px;color:var(--text-muted);">mín: ${f.qtd_minima} ${f.unidade}</div>
                </div>
            </div>
        `).join('');
    },

    /** Renderiza a tabela com as últimas movimentações */
    renderizarUltimosMovimentos(movimentos) {
        const ultimas = movimentos.slice(0, 8);
        const tbody = document.getElementById('ultimos-mov-tbody');

        if (ultimas.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted" style="padding:32px;">Nenhum movimento registrado.</td></tr>`;
            return;
        }

        tbody.innerHTML = ultimas.map(m => `
            <tr>
                <td>${formatarData(m.data_movimento)}</td>
                <td>
                    <div style="font-weight:600;font-size:13px;">${m.ferramenta_nome || '—'}</div>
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
            </tr>
        `).join('');
    },

    /** Renderiza o gráfico de barras com Chart.js */
    renderizarGrafico(ferramentas, movimentos) {
        // Agrupa movimentos por ferramenta e conta o total movimentado
        const contagem = {};
        movimentos.forEach(m => {
            contagem[m.ferramenta_nome] = (contagem[m.ferramenta_nome] || 0) + m.quantidade;
        });

        // Ordena e pega o top 6
        const top6 = Object.entries(contagem)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6);

        const labels = top6.map(([nome]) => nome.length > 22 ? nome.slice(0, 22) + '…' : nome);
        const valores = top6.map(([, v]) => v);

        const ctx = document.getElementById('grafico-movimentos');
        if (!ctx) return;

        // Destrói instância anterior para evitar vazamento de memória (~2-5MB por ciclo)
        if (_chartInstance) {
            _chartInstance.destroy();
            _chartInstance = null;
        }

        // Lê cores do tema atual via CSS (adapta ao modo claro/escuro)
        const style      = getComputedStyle(document.documentElement);
        const primary    = style.getPropertyValue('--primary').trim()     || '#004080';
        const textMuted  = style.getPropertyValue('--text-muted').trim()  || '#888888';
        const gridColor  = style.getPropertyValue('--border').trim()      || '#E0E6EF';
        const tooltipBg  = style.getPropertyValue('--sidebar-bg').trim()  || '#1A365D';
        const textColor  = style.getPropertyValue('--text').trim()        || '#121212';

        // Converte hex para rgba com opacidade decrescente para efeito visual
        const hexToRgba = (hex, alpha) => {
            const r = parseInt(hex.slice(1,3), 16);
            const g = parseInt(hex.slice(3,5), 16);
            const b = parseInt(hex.slice(5,7), 16);
            if (isNaN(r)) return `rgba(0,64,128,${alpha})`;
            return `rgba(${r},${g},${b},${alpha})`;
        };

        const alphas = [0.92, 0.78, 0.65, 0.52, 0.40, 0.30];
        const bgColors = alphas.map(a => hexToRgba(primary.startsWith('#') ? primary : '#3B82F6', a));

        _chartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    label: 'Total movimentado',
                    data: valores,
                    backgroundColor: bgColors,
                    borderRadius: 6,
                    borderSkipped: false,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: tooltipBg,
                        titleFont: { size: 12 },
                        bodyFont: { size: 13 },
                        bodyColor: '#fff',
                        titleColor: '#ccc',
                        padding: 10,
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { font: { size: 11 }, color: textMuted }
                    },
                    y: {
                        grid: { color: gridColor },
                        ticks: { font: { size: 11 }, color: textMuted },
                        beginAtZero: true
                    }
                }
            }
        });
    }
};
