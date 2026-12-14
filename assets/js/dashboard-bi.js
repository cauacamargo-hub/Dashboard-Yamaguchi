/**
 * dashboard-bi.js — BI Dashboard UI Module
 * Renders charts, KPIs, and interactive reports
 */

let _biChartInstance = null;

window.DashboardBI = {
    estado: {
        metricas: null,
        filtrosAplicados: {},
    },

    async carregar() {
        try {
            const [ferramentas, movimentos] = await Promise.all([
                DB.listarFerramentas(),
                DB.listarMovimentos(),
            ]);

            // Calculate metrics (with caching via BI engine)
            const metricas = await BI.calcularMetricasBI(ferramentas, movimentos);
            this.estado.metricas = metricas;

            // Render all components
            this.renderizarKPIs(metricas.kpis);
            this.renderizarGraficoTopFerramentas(metricas.top_ferramentas);
            this.renderizarGraficoUsoPorCategoria(metricas.uso_por_categoria);
            this.renderizarGraficoTendencia(metricas.tendencia_30dias);
            this.renderizarHeatmapHoras(metricas.movimentos_por_hora);
            this.renderizarTabelaFornecedores(metricas.qualidade_fornecedor);
            this.renderizarAnaliseCustos(metricas.analise_custos);
            this.renderizarTabelaMaquinas(metricas.utilizacao_maquinas);

            this.registrarEventos();
        } catch (err) {
            mostrarErroGranular(err, 'dashboard-bi-carregar');
        }
    },

    // ============ KPI CARDS ============
    renderizarKPIs(kpis) {
        const container = document.getElementById('bi-kpis');
        if (!container) return;

        const htmlKPIs = `
            <div class="kpi-grid-bi">
                <div class="kpi-card-bi" style="--accent: var(--primary);">
                    <div class="kpi-label">Total de Ferramentas</div>
                    <div class="kpi-value">${kpis.total_ferramentas}</div>
                    <div class="kpi-sub">${kpis.ferramentas_disponiveis} disponíveis</div>
                </div>
                <div class="kpi-card-bi" style="--accent: var(--warning);">
                    <div class="kpi-label">Valor Total do Estoque</div>
                    <div class="kpi-value">R$ ${(kpis.total_valor_estoque / 1000).toFixed(1)}K</div>
                    <div class="kpi-sub">Investimento</div>
                </div>
                <div class="kpi-card-bi" style="--accent: ${kpis.ferramentas_criticas > 0 ? 'var(--danger)' : 'var(--success)'};">
                    <div class="kpi-label">Estoque Crítico</div>
                    <div class="kpi-value">${kpis.ferramentas_criticas}</div>
                    <div class="kpi-sub">ferramentas abaixo do mínimo</div>
                </div>
                <div class="kpi-card-bi" style="--accent: var(--info-light);">
                    <div class="kpi-label">Movimentos Hoje</div>
                    <div class="kpi-value">${kpis.movimentos_hoje}</div>
                    <div class="kpi-sub">registros no dia</div>
                </div>
            </div>
        `;

        container.innerHTML = htmlKPIs;
    },

    // ============ CHARTS ============
    renderizarGraficoTopFerramentas(topFerramentas) {
        const container = document.getElementById('bi-chart-top-ferramentas');
        if (!container || typeof Chart === 'undefined') return;

        const dados = topFerramentas.map(f => ({
            nome: f.nome.slice(0, 18) + (f.nome.length > 18 ? '…' : ''),
            quantidade: f.quantidade_movida,
        }));

        const ctx = document.getElementById('bi-ctx-top-ferramentas');
        if (!ctx) return;

        // Destroy previous instance
        if (_biChartInstance) {
            _biChartInstance.destroy();
        }

        const style = getComputedStyle(document.documentElement);
        const primary = style.getPropertyValue('--primary').trim() || '#004080';

        _biChartInstance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: dados.map(d => d.nome),
                datasets: [{
                    label: 'Quantidade Movida',
                    data: dados.map(d => d.quantidade),
                    backgroundColor: primary,
                    borderRadius: 4,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: 'y',
                plugins: { legend: { display: false } },
                scales: {
                    x: { beginAtZero: true, ticks: { font: { size: 11 } } },
                    y: { ticks: { font: { size: 11 } } },
                },
            },
        });
    },

    renderizarGraficoUsoPorCategoria(uso) {
        const container = document.getElementById('bi-chart-uso-categoria');
        if (!container || typeof Chart === 'undefined') return;

        const ctx = document.getElementById('bi-ctx-uso-categoria');
        if (!ctx) return;

        const cores = [
            '#004080', '#0059b3', '#3B82F6', '#60A5FA', '#7C3AED', '#D97706', '#1E7E34', '#059669',
        ];

        new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: uso.map(u => u.categoria),
                datasets: [{
                    data: uso.map(u => u.quantidade),
                    backgroundColor: cores.slice(0, uso.length),
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom' },
                },
            },
        });
    },

    renderizarGraficoTendencia(tendencia) {
        const container = document.getElementById('bi-chart-tendencia-30dias');
        if (!container || typeof Chart === 'undefined') return;

        const ctx = document.getElementById('bi-ctx-tendencia-30dias');
        if (!ctx) return;

        const style = getComputedStyle(document.documentElement);
        const primary = style.getPropertyValue('--primary').trim() || '#004080';

        new Chart(ctx, {
            type: 'line',
            data: {
                labels: tendencia.map(t => t.data.slice(5)), // MM-DD
                datasets: [{
                    label: 'Movimentos por Dia',
                    data: tendencia.map(t => t.count),
                    borderColor: primary,
                    backgroundColor: primary + '15', // Add transparency
                    tension: 0.4,
                    fill: true,
                    pointRadius: 3,
                    pointBackgroundColor: primary,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                },
                scales: {
                    y: { beginAtZero: true, ticks: { font: { size: 10 } } },
                    x: { ticks: { font: { size: 10 } } },
                },
            },
        });
    },

    renderizarHeatmapHoras(horas) {
        const container = document.getElementById('bi-heatmap-horas');
        if (!container) return;

        const maxValue = Math.max(...horas, 1);
        // Nomes dos períodos para contexto no tooltip
        const periodos = ['Madrugada','Madrugada','Madrugada','Madrugada','Madrugada','Madrugada',
                          'Manhã','Manhã','Manhã','Manhã','Manhã','Manhã',
                          'Tarde','Tarde','Tarde','Tarde','Tarde','Tarde',
                          'Noite','Noite','Noite','Noite','Noite','Noite'];

        const html = horas.map((count, hora) => {
            const intensidade = count / maxValue;
            // Gradiente: azul claro → azul escuro conforme intensidade
            const bg = `rgba(0, 64, 128, ${0.08 + intensidade * 0.85})`;
            const label = `${String(hora).padStart(2,'0')}:00 — ${count} mov. (${periodos[hora]})`;
            return `
                <div class="heatmap-cell" style="background:${bg}" data-label="${label}" title="${label}">
                    <span>${String(hora).padStart(2,'0')}h</span>
                </div>`;
        }).join('');

        container.innerHTML = `<div class="heatmap-container">${html}</div>`;
    },

    // ============ TABLES ============
    renderizarTabelaFornecedores(fornecedores) {
        const tbody = document.getElementById('bi-table-fornecedores-tbody');
        if (!tbody) return;

        if (fornecedores.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Nenhum fornecedor cadastrado</td></tr>';
            return;
        }

        tbody.innerHTML = fornecedores.slice(0, 10).map(f => `
            <tr style="cursor: pointer; transition: background 0.2s;">
                <td style="font-weight: 600;">${f.nome || 'Sem fornecedor'}</td>
                <td style="text-align: center;">${f.quantidade_ferramentas}</td>
                <td style="text-align: right;">R$ ${(f.valor_total / 1000).toFixed(1)}K</td>
                <td style="text-align: center; color: var(--text-muted); font-size: 12px;">${f.estoque_medio.toFixed(0)} méd</td>
            </tr>
        `).join('');
    },

    renderizarTabelaMaquinas(maquinas) {
        const tbody = document.getElementById('bi-table-maquinas-tbody');
        if (!tbody) return;

        if (maquinas.length === 0) {
            tbody.innerHTML = '<tr><td colspan="2" class="text-center text-muted">Nenhuma máquina registrada</td></tr>';
            return;
        }

        tbody.innerHTML = maquinas.map(m => `
            <tr>
                <td>${m.maquina}</td>
                <td style="text-align: right; font-weight: 600;">${m.quantidade}</td>
            </tr>
        `).join('');
    },

    renderizarAnaliseCustos(custos) {
        const container = document.getElementById('bi-analise-custos');
        if (!container) return;

        // Rankings com medalhas visuais
        const medalhas = ['gold', 'silver', 'bronze', '', ''];
        const rankingHtml = custos.ferramentas_mais_caras.length > 0 ? `
            <div style="margin-top:20px">
                <div style="font-size:12px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">
                    Top 5 Ferramentas por Custo Unitário
                </div>
                <ul class="bi-ranking-list">
                    ${custos.ferramentas_mais_caras.map((f, i) => `
                        <li>
                            <span class="bi-rank-num ${medalhas[i] || ''}">${i + 1}</span>
                            <span style="flex:1;font-weight:600">${f.nome.slice(0,30)}${f.nome.length>30?'…':''}</span>
                            <span style="font-size:12px;font-weight:700;color:var(--primary)">
                                R$ ${Number(f.custo_unitario).toLocaleString('pt-BR',{minimumFractionDigits:2})}
                            </span>
                            <span style="font-size:10px;color:var(--text-muted);min-width:36px;text-align:right">${f.codigo}</span>
                        </li>
                    `).join('')}
                </ul>
            </div>` : '';

        const html = `
            <div class="analise-custos-grid">
                <div class="analise-card">
                    <div class="label">Valor Total do Estoque</div>
                    <div class="valor">${custos.valor_total_estoque.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                </div>
                <div class="analise-card">
                    <div class="label">Custo Médio por Item</div>
                    <div class="valor">${(custos.custo_medio).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                </div>
                <div class="analise-card">
                    <div class="label">Total de Ferramentas</div>
                    <div class="valor">${custos.quantidade_ferramentas}</div>
                </div>
            </div>
            ${rankingHtml}`;

        container.innerHTML = html;
    },

    registrarEventos() {
        // Future: Add filter interactions, drill-down, etc.
    },

    // ============ EXPORTS ============
    exportarCSV() {
        if (!this.estado.metricas) {
            mostrarToast('Carregue o dashboard primeiro.', 'warning');
            return;
        }

        try {
            const { top_ferramentas, qualidade_fornecedor } = this.estado.metricas;
            let csv = 'Top Ferramentas\n';
            csv += 'Código,Nome,Categoria,Quantidade Movida,Valor Total\n';
            top_ferramentas.forEach(f => {
                csv += `"${f.codigo}","${f.nome}","${f.categoria}",${f.quantidade_movida},"R$ ${f.valor_total.toFixed(2)}"\n`;
            });
            csv += '\n\nFornecedores\n';
            csv += 'Fornecedor,Ferramentas,Valor Total,Estoque Médio\n';
            qualidade_fornecedor.forEach(f => {
                csv += `"${f.nome}",${f.quantidade_ferramentas},"R$ ${f.valor_total.toFixed(2)}",${f.estoque_medio.toFixed(0)}\n`;
            });

            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `yamaguchi_bi_${new Date().toISOString().split('T')[0]}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            mostrarToast('Relatório exportado em CSV!', 'success');
        } catch (err) {
            mostrarErroGranular(err, 'dashboard-bi-exportar-csv');
        }
    },
};
