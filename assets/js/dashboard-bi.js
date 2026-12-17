/**
 * dashboard-bi.js — BI Dashboard UI Module
 * Renders charts, KPIs, and interactive reports
 */

window.DashboardBI = {
    estado: {
        metricas: null,
        filtrosAplicados: {},
    },

    async carregar() {
        const vigente = iniciarCarregamento('bi');
        const exportar = document.getElementById('bi-exportar-csv');
        exportar.disabled = true;
        try {
            const { ferramentas, movimentos } = await DB.lerInventario();
            if (!vigente()) return;
            const metricas = BI.calcularMetricasBI(ferramentas, movimentos);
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
            this.renderizarPastilhas(metricas.eventos_pastilhas);

            this.registrarEventos();
            exportar.disabled = false;
        } catch (err) {
            if (vigente()) mostrarErroGranular(err, 'dashboard-bi-carregar');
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
                    <div class="kpi-sub">${kpis.ferramentas_disponiveis} acima do mínimo</div>
                </div>
                <div class="kpi-card-bi" style="--accent: var(--warning);">
                    <div class="kpi-label">Valor Total do Estoque</div>
                    <div class="kpi-value">R$ ${(kpis.total_valor_estoque / 1000).toFixed(1)}K</div>
                    <div class="kpi-sub">Investimento</div>
                </div>
                <div class="kpi-card-bi" style="--accent: ${kpis.ferramentas_criticas > 0 ? 'var(--danger)' : 'var(--success)'};">
                    <div class="kpi-label">Estoque Crítico</div>
                    <div class="kpi-value">${kpis.ferramentas_criticas}</div>
                    <div class="kpi-sub">ferramentas no mínimo ou abaixo</div>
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

    renderizarGrafico(canvas, config) {
        const painel = canvas.parentElement.parentElement;
        let resumo = painel.querySelector('.chart-summary');
        if (!resumo) {
            resumo = document.createElement('div');
            resumo.className = 'chart-summary';
            resumo.setAttribute('role', 'group');
            resumo.setAttribute('aria-labelledby', painel.previousElementSibling.querySelector('h2').id);
            painel.appendChild(resumo);
        }
        const disponivel = typeof Chart !== 'undefined';
        canvas.parentElement.hidden = !disponivel;
        canvas.setAttribute('aria-hidden', 'true');
        resumo.classList.toggle('sr-only', disponivel);
        const lista = document.createElement('ul');
        config.data.labels.forEach((label, i) => {
            const item = document.createElement('li');
            item.textContent = `${label}: ${config.data.datasets[0].data[i]}`;
            lista.appendChild(item);
        });
        if (lista.childElementCount) resumo.replaceChildren(lista);
        else resumo.textContent = 'Nenhum dado para exibir.';
        if (disponivel) {
            Chart.getChart(canvas)?.destroy();
            new Chart(canvas, config);
        }
    },

    // ============ CHARTS ============
    renderizarGraficoTopFerramentas(topFerramentas) {
        const container = document.getElementById('bi-chart-top-ferramentas');
        if (!container) return;

        const dados = topFerramentas.map(f => ({
            nome: f.nome.slice(0, 18) + (f.nome.length > 18 ? '…' : ''),
            quantidade: f.quantidade_movida,
        }));

        const ctx = document.getElementById('bi-ctx-top-ferramentas');
        if (!ctx) return;

        const style = getComputedStyle(document.documentElement);
        const primary = style.getPropertyValue('--primary').trim() || '#004080';

        this.renderizarGrafico(ctx, {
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
        if (!container) return;

        const ctx = document.getElementById('bi-ctx-uso-categoria');
        if (!ctx) return;

        const cores = [
            '#004080', '#0059b3', '#3B82F6', '#60A5FA', '#7C3AED', '#D97706', '#1E7E34', '#059669',
        ];

        this.renderizarGrafico(ctx, {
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
        if (!container) return;

        const ctx = document.getElementById('bi-ctx-tendencia-30dias');
        if (!ctx) return;

        const style = getComputedStyle(document.documentElement);
        const primary = style.getPropertyValue('--primary').trim() || '#004080';

        this.renderizarGrafico(ctx, {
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
        const html = horas.map((count, hora) => {
            const intensidade = Math.round(count / maxValue * 100);
            const horario = String(hora).padStart(2, '0');
            const label = `${horario}:00, ${count} ${count === 1 ? 'movimento' : 'movimentos'}`;
            return `
                <li class="heatmap-cell" style="--intensidade:${intensidade}%">
                    <span class="sr-only">${label}</span>
                    <span aria-hidden="true">${horario}h</span>
                    <strong aria-hidden="true">${count}</strong>
                </li>`;
        }).join('');

        container.innerHTML = `<ul class="heatmap-container" role="list" aria-labelledby="bi-horas-title">${html}</ul>`;
    },

    // ============ TABLES ============
    renderizarTabelaFornecedores(fornecedores) {
        const tbody = document.getElementById('bi-table-fornecedores-tbody');
        if (!tbody) return;

        if (fornecedores.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Nenhum fornecedor cadastrado</td></tr>';
            return;
        }

        const linhas = fornecedores.slice(0, 10).map(f => {
            const linha = document.createElement('tr');
            linha.style.cssText = 'cursor: pointer; transition: background 0.2s;';
            linha.innerHTML = `
                <td style="font-weight: 600;"></td>
                <td style="text-align: center;"></td>
                <td style="text-align: right;"></td>
                <td style="text-align: center; color: var(--text-muted); font-size: 12px;"></td>`;
            const [nome, quantidade, valor, estoque] = linha.cells;
            nome.textContent = f.nome || 'Sem fornecedor';
            quantidade.textContent = f.quantidade_ferramentas;
            valor.textContent = `R$ ${(f.valor_total / 1000).toFixed(1)}K`;
            estoque.textContent = `${f.estoque_medio.toFixed(0)} méd`;
            return linha;
        });
        tbody.replaceChildren(...linhas);
    },

    renderizarTabelaMaquinas(maquinas) {
        const tbody = document.getElementById('bi-table-maquinas-tbody');
        if (!tbody) return;

        if (maquinas.length === 0) {
            tbody.innerHTML = '<tr><td colspan="2" class="text-center text-muted">Nenhuma máquina registrada</td></tr>';
            return;
        }

        const linhas = maquinas.map(m => {
            const linha = document.createElement('tr');
            linha.innerHTML = '<td></td><td style="text-align: right; font-weight: 600;"></td>';
            linha.cells[0].textContent = m.maquina;
            linha.cells[1].textContent = m.quantidade;
            return linha;
        });
        tbody.replaceChildren(...linhas);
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
                <ul class="bi-ranking-list"></ul>
            </div>` : '';

        const html = `
            <div class="analise-custos-grid">
                <div class="analise-card">
                    <div class="label">Valor Total do Estoque</div>
                    <div class="valor"></div>
                </div>
                <div class="analise-card">
                    <div class="label">Custo Médio por Item</div>
                    <div class="valor"></div>
                </div>
                <div class="analise-card">
                    <div class="label">Total de Ferramentas</div>
                    <div class="valor"></div>
                </div>
            </div>
            ${rankingHtml}`;

        container.innerHTML = html;
        const [total, medio, quantidade] = container.querySelectorAll('.analise-card .valor');
        const moeda = { style: 'currency', currency: 'BRL' };
        total.textContent = custos.valor_total_estoque.toLocaleString('pt-BR', moeda);
        medio.textContent = custos.custo_medio.toLocaleString('pt-BR', moeda);
        quantidade.textContent = custos.quantidade_ferramentas;
        const ranking = container.querySelector('.bi-ranking-list');
        custos.ferramentas_mais_caras.forEach((f, i) => {
            const item = document.createElement('li');
            item.innerHTML = `
                <span class="bi-rank-num ${medalhas[i] || ''}">${i + 1}</span>
                <span style="flex:1;font-weight:600"></span>
                <span style="font-size:12px;font-weight:700;color:var(--primary)"></span>
                <span style="font-size:10px;color:var(--text-muted);min-width:36px;text-align:right"></span>`;
            const [, nome, valor, codigo] = item.children;
            nome.textContent = f.nome.length > 30 ? `${f.nome.slice(0, 30)}…` : f.nome;
            valor.textContent = `R$ ${Number(f.custo_unitario).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
            codigo.textContent = f.codigo;
            ranking.appendChild(item);
        });
    },

    renderizarPastilhas(eventos) {
        const por = document.getElementById('bi-pastilhas-grupo').value;
        const inicio = document.getElementById('bi-pastilhas-inicio').value;
        const fim = document.getElementById('bi-pastilhas-fim').value;
        const periodoInvalido = inicio && fim && inicio > fim;
        const grupos = periodoInvalido ? [] : BI.agruparEventosPastilhas(eventos, { por, inicio, fim });
        const status = document.getElementById('bi-pastilhas-status');
        status.textContent = periodoInvalido ? 'A data inicial deve ser anterior ou igual à final.'
            : grupos.length ? '' : 'Sem dados suficientes para o período.';
        const agrupar = por === 'operador' ? 'Operador' : 'Modelo';
        const inteiro = new Intl.NumberFormat('pt-BR');
        const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
        const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
        const media = valor => valor === null ? '—' : decimal.format(valor);
        const taxa = valor => valor === null ? '—' : percentual.format(valor);
        const tema = getComputedStyle(document.documentElement);
        const cores = ['--primary', '--danger', '--warning'].map(chave => tema.getPropertyValue(chave).trim());

        for (const [id, metrica] of [['ponta', 'ponta'], ['vida', 'pastilha']]) {
            const medidas = grupos.filter(g => g[metrica].amostras);
            const grafico = [...medidas].sort((a, b) => b[metrica].amostras - a[metrica].amostras).slice(0, 10);
            this.renderizarPainelPastilhas(id, grupos.length, [agrupar, 'Peças', 'Amostras', 'Média'],
                medidas.map(g => [g.nome, inteiro.format(g[metrica].pecas), inteiro.format(g[metrica].amostras), media(g[metrica].media)]),
                grafico, [{ label: 'Média', backgroundColor: cores[0], data: grafico.map(g => g[metrica].media) }], {
                    tooltip: g => `${media(g[metrica].media)} · ${inteiro.format(g[metrica].amostras)} amostra(s)`,
                });
        }

        const grafico = grupos.filter(g => g.descartes)
            .sort((a, b) => a.descartes === b.descartes ? 0 : a.descartes > b.descartes ? -1 : 1).slice(0, 10);
        this.renderizarPainelPastilhas('taxas', grupos.length,
            [agrupar, 'Reutilizáveis', 'Quebradas', 'Desgaste', 'Total devolvido', 'Taxa de quebra', 'Taxa de desgaste'],
            grupos.map(g => [g.nome, ...[g.reutilizavel, g.quebrada, g.desgaste, g.total].map(n => inteiro.format(n)),
                taxa(g.taxaQuebra), taxa(g.taxaDesgaste)]),
            grafico, [
                { label: 'Quebra', backgroundColor: cores[1], data: grafico.map(g => g.taxaQuebra * 100) },
                { label: 'Desgaste', backgroundColor: cores[2], data: grafico.map(g => g.taxaDesgaste * 100) },
            ], {
                empilhado: true,
                tooltip: (g, i) => i === 0
                    ? `Quebra: ${taxa(g.taxaQuebra)} · ${inteiro.format(g.quebrada)} de ${inteiro.format(g.descartes)} descartes`
                    : `Desgaste: ${taxa(g.taxaDesgaste)} · ${inteiro.format(g.desgaste)} de ${inteiro.format(g.descartes)} descartes`,
            });
    },

    renderizarPainelPastilhas(id, mostrar, colunas, linhas, grafico, datasets, { empilhado = false, tooltip }) {
        const painel = document.getElementById('bi-pastilhas-' + id);
        const canvas = painel.querySelector('canvas');
        const wrap = canvas.parentElement;
        const dados = painel.querySelector('.bi-pastilhas-dados');
        painel.hidden = !mostrar;
        const temChart = typeof Chart !== 'undefined';
        if (temChart) Chart.getChart(canvas)?.destroy();
        wrap.hidden = !temChart || !grafico.length;
        dados.replaceChildren();
        dados.removeAttribute('tabindex');
        dados.removeAttribute('role');
        dados.removeAttribute('aria-labelledby');
        if (!mostrar) return;
        if (!linhas.length) {
            dados.textContent = 'Sem dados suficientes para esta medida.';
            return;
        }
        const titulo = painel.querySelector('h3').id;
        dados.classList.add('table-scroll');
        dados.tabIndex = 0;
        dados.setAttribute('role', 'region');
        dados.setAttribute('aria-labelledby', titulo);
        const tabela = document.createElement('table');
        tabela.className = 'data-table compact';
        tabela.setAttribute('aria-labelledby', titulo);
        const cabecalho = tabela.createTHead().insertRow();
        colunas.forEach(coluna => {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = coluna;
            cabecalho.append(th);
        });
        const corpo = tabela.createTBody();
        for (const [grupo, ...valores] of linhas) {
            const linha = corpo.insertRow();
            const th = document.createElement('th');
            th.scope = 'row';
            th.textContent = grupo;
            linha.append(th);
            valores.forEach(valor => { linha.insertCell().textContent = valor; });
        }
        dados.append(tabela);
        if (wrap.hidden) return;
        wrap.style.height = `${Math.max(180, grafico.length * 30 + 65)}px`;
        new Chart(canvas, {
            type: 'bar',
            data: { labels: grafico.map(g => g.nome), datasets },
            options: {
                responsive: true, maintainAspectRatio: false, indexAxis: 'y',
                scales: {
                    x: { beginAtZero: true, stacked: empilhado, ...(empilhado && { max: 100, ticks: { callback: v => v + '%' } }) },
                    y: { stacked: empilhado, ticks: { callback(i) {
                        const nome = this.getLabelForValue(i);
                        return nome.length > 22 ? nome.slice(0, 21) + '…' : nome;
                    } } },
                },
                plugins: {
                    legend: { display: empilhado },
                    tooltip: { callbacks: { label: item => tooltip(grafico[item.dataIndex], item.datasetIndex) } },
                },
            },
        });
    },

    registrarEventos() {
        registrarListenersRobustos('bi', [{
            element: document.getElementById('bi-pastilhas-filtros'),
            event: 'change',
            handler: () => this.renderizarPastilhas(this.estado.metricas.eventos_pastilhas),
        }]);
    },

    // ============ EXPORTS ============
    exportarCSV() {
        if (document.getElementById('bi-exportar-csv').disabled) return;
        if (!this.estado.metricas) {
            mostrarToast('Carregue o dashboard primeiro.', 'warning');
            return;
        }

        try {
            const { top_ferramentas, qualidade_fornecedor } = this.estado.metricas;
            const linhas = [
                ['Top Ferramentas'],
                ['Código', 'Nome', 'Categoria', 'Quantidade Movida', 'Valor Total'],
                ...top_ferramentas.map(f => [
                    f.codigo, f.nome, f.categoria, f.quantidade_movida, `R$ ${f.valor_total.toFixed(2)}`,
                ]),
                [],
                ['Fornecedores'],
                ['Fornecedor', 'Ferramentas', 'Valor Total', 'Estoque Médio'],
                ...qualidade_fornecedor.map(f => [
                    f.nome, f.quantidade_ferramentas, `R$ ${f.valor_total.toFixed(2)}`, f.estoque_medio.toFixed(0),
                ]),
            ];
            const csv = '\uFEFF' + linhas.map(linha => linha.map(celulaCSV).join(',')).join('\r\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            baixarArquivo(blob, `yamaguchi_bi_${dataLocalISO()}.csv`);

            mostrarToast('Relatório exportado em CSV!', 'success');
        } catch (err) {
            mostrarErroGranular(err, 'dashboard-bi-exportar-csv');
        }
    },
};
