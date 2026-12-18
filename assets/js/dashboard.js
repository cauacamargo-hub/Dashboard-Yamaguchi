/**
 * dashboard.js — Módulo: Visão Geral
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Exibe:
 *  - Cards KPI: total de ferramentas, itens críticos, movimentos do dia, última movimentação
 *  - Gráfico de barras: Top 6 ferramentas mais movimentadas
 *  - Lista de alertas de estoque baixo
 *  - Últimas 8 movimentações registradas
 */

// Referência ao objeto Chart.js para poder destruí-lo antes de recriar
let _chartInstance = null;

window.Dashboard = {

    /**
     * Ponto de entrada do módulo.
     * Carrega todos os dados e renderiza os componentes da tela.
     */
    async carregar() {
        const vigente = iniciarCarregamento('dashboard');
        try {
            const [{ ferramentas, movimentos }, baseNova] = await Promise.all([DB.lerInventario(), DB.consultarBaseNova()]);
            if (!vigente()) return;
            atualizarBadgeSidebar(ferramentas);
            TelaAcesso.exibirDemonstracao(baseNova && !ferramentas.length && !movimentos.length);

            this.renderizarKPIs(ferramentas, movimentos);
            this.renderizarAlertas(ferramentas);
            this.renderizarUltimosMovimentos(movimentos);
            this.renderizarGrafico(ferramentas, movimentos);

        } catch (err) {
            console.error('Erro ao carregar dashboard:', err);
            if (vigente()) mostrarToast('Erro ao carregar dados do dashboard.', 'error');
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
        document.getElementById('kpi-ultimo').textContent   = formatarData(movimentos[0]?.data_movimento);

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

        const alertas = document.createDocumentFragment();
        criticos.forEach(f => {
            const alerta = document.createElement('div');
            alerta.className = 'alerta-estoque';
            alerta.innerHTML = `
                <div>
                    <div style="font-weight:600;font-size:13px;"></div>
                    <div style="font-size:11px;color:var(--text-muted);"></div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:18px;font-weight:800;"></div>
                    <div style="font-size:10px;color:var(--text-muted);"></div>
                </div>`;
            const [ferramenta, estoque] = alerta.children;
            const categoria = Object.prototype.hasOwnProperty.call(CATEGORIAS, f.categoria) ? CATEGORIAS[f.categoria] : f.categoria;
            ferramenta.firstElementChild.textContent = f.nome;
            ferramenta.lastElementChild.textContent = `${f.codigo} · ${categoria}`;
            estoque.firstElementChild.textContent = f.qtd_atual;
            estoque.firstElementChild.style.color = f.qtd_atual === 0 ? 'var(--danger)' : 'var(--warning)';
            estoque.lastElementChild.textContent = `mín: ${f.qtd_minima} ${f.unidade}`;
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'btn btn-ghost btn-sm';
            botao.textContent = 'Gerar solicitação';
            botao.setAttribute('aria-label', `Gerar solicitação para ${f.codigo || f.nome || 'a ferramenta do alerta'}`);
            botao.addEventListener('click', () => abrirSolicitacaoCompra(f, botao));
            alerta.appendChild(botao);
            alertas.appendChild(alerta);
        });
        container.replaceChildren(alertas);
    },

    /** Renderiza a tabela com as últimas movimentações */
    renderizarUltimosMovimentos(movimentos) {
        const ultimas = movimentos.slice(0, 8);
        const tbody = document.getElementById('ultimos-mov-tbody');

        if (ultimas.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted" style="padding:32px;">Nenhum movimento registrado.</td></tr>`;
            return;
        }

        const linhas = ultimas.map(m => {
            const linha = document.createElement('tr');
            linha.innerHTML = `
                <td></td>
                <td>
                    <div style="font-weight:600;font-size:13px;"></div>
                    <div style="font-size:11px;color:var(--text-muted);"></div>
                </td>
                <td><span class="badge"><span class="badge-dot"></span></span></td>
                <td style="font-weight:700;"></td>
                <td></td>`;
            const [data, ferramenta, tipo, quantidade, responsavel] = linha.cells;
            data.textContent = formatarData(m.data_movimento);
            ferramenta.firstElementChild.textContent = m.ferramenta_nome || '—';
            ferramenta.lastElementChild.textContent = m.ferramenta_codigo || '';
            preencherBadgeMovimento(tipo.firstElementChild, m);
            quantidade.textContent = m.quantidade;
            responsavel.textContent = m.responsavel || '—';
            return linha;
        });
        tbody.replaceChildren(...linhas);
    },

    /** Renderiza o gráfico de barras com Chart.js */
    renderizarGrafico(ferramentas, movimentos) {
        const porId = new Map(ferramentas.map(f => [f.id, f]));
        const totais = new Map();
        for (const m of movimentos) {
            if (!totais.has(m.ferramenta_id)) {
                const ferramenta = porId.get(m.ferramenta_id);
                totais.set(m.ferramenta_id, {
                    codigo: ferramenta?.codigo ?? m.ferramenta_codigo,
                    nome: ferramenta?.nome ?? m.ferramenta_nome,
                    quantidade: 0,
                });
            }
            totais.get(m.ferramenta_id).quantidade += m.quantidade;
        }
        const top6 = [...totais.values()].sort((a, b) => b.quantidade - a.quantidade).slice(0, 6);
        const nomes = top6.map(f => `[${f.codigo}] ${f.nome}`);
        const labels = nomes.map(nome => nome.length > 25 ? nome.slice(0, 25) + '…' : nome);
        const valores = top6.map(f => f.quantidade);

        const ctx = document.getElementById('grafico-movimentos');
        const fallback = document.getElementById('grafico-movimentos-resumo');
        const disponivel = top6.length > 0 && typeof Chart !== 'undefined';
        ctx.parentElement.hidden = !disponivel;
        fallback.classList.toggle('sr-only', disponivel);
        fallback.replaceChildren();
        if (top6.length) {
            const lista = document.createElement('ol');
            for (const [i, nome] of nomes.entries()) {
                const item = document.createElement('li');
                item.textContent = `${nome}: ${valores[i]}`;
                lista.appendChild(item);
            }
            fallback.appendChild(lista);
        } else {
            fallback.textContent = 'Nenhuma movimentação para exibir.';
        }

        // Destrói instância anterior para evitar vazamento de memória (~2-5MB por ciclo)
        if (_chartInstance) {
            _chartInstance.destroy();
            _chartInstance = null;
        }

        if (!disponivel) return;

        // Lê cores do tema atual via CSS (adapta ao modo claro/escuro)
        const style      = getComputedStyle(document.documentElement);
        const primary    = style.getPropertyValue('--primary').trim()     || '#004080';
        const textMuted  = style.getPropertyValue('--text-muted').trim()  || '#888888';
        const gridColor  = style.getPropertyValue('--border').trim()      || '#E0E6EF';
        const tooltipBg  = style.getPropertyValue('--sidebar-bg').trim()  || '#1A365D';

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
                        callbacks: { title: itens => nomes[itens[0].dataIndex] },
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

const solicitacaoCompra = document.getElementById('modal-solicitacao-compra');
const textoSolicitacaoCompra = document.getElementById('solicitacao-compra-texto');
const statusSolicitacaoCompra = document.getElementById('solicitacao-compra-status');
const quantidadeSolicitacaoCompra = document.getElementById('solicitacao-compra-quantidade');
const unidadeSolicitacaoCompra = document.getElementById('solicitacao-compra-unidade');
const fornecedorSolicitacaoCompra = document.getElementById('solicitacao-compra-fornecedor');
const edicaoSolicitacaoCompra = document.getElementById('solicitacao-compra-edicao');
let solicitacaoEmLeitura = false;
let origemSolicitacaoCompra;
let linhasSolicitacaoCompra;

function atualizarTextoSolicitacaoCompra() {
    const { value, valueAsNumber, validity } = quantidadeSolicitacaoCompra;
    const preenchida = value !== '' || validity.badInput;
    const valida = Number.isSafeInteger(valueAsNumber) && valueAsNumber > 0;
    const unidade = unidadeSolicitacaoCompra.textContent;
    const quantidade = valida ? valueAsNumber : '______';
    const linhas = [...linhasSolicitacaoCompra];
    linhas.splice(2, 0, `Quantidade solicitada: ${quantidade}${unidade ? ` ${unidade}` : ''}`);
    const fornecedor = fornecedorSolicitacaoCompra.value.trim();
    if (fornecedor) linhas.push(`Fornecedor: ${fornecedor}`);
    textoSolicitacaoCompra.textContent = linhas.join('\n');
    return !preenchida || valida;
}

function conferirQuantidadeSolicitada() {
    if (edicaoSolicitacaoCompra.hidden) return true;
    if (atualizarTextoSolicitacaoCompra()) return true;
    statusSolicitacaoCompra.textContent = 'Informe uma quantidade inteira maior que zero ou deixe o campo em branco.';
    quantidadeSolicitacaoCompra.focus();
    return false;
}

function exibirSolicitacaoCompra(linhas, botao, unidade, fornecedor = '') {
    if (solicitacaoCompra.open) return;
    linhasSolicitacaoCompra = linhas;
    edicaoSolicitacaoCompra.hidden = unidade === undefined;
    quantidadeSolicitacaoCompra.value = '';
    fornecedorSolicitacaoCompra.value = fornecedor;
    unidadeSolicitacaoCompra.textContent = unidade ?? '';
    if (edicaoSolicitacaoCompra.hidden) textoSolicitacaoCompra.textContent = linhas.join('\n');
    else atualizarTextoSolicitacaoCompra();
    statusSolicitacaoCompra.textContent = '';
    origemSolicitacaoCompra = botao;
    solicitacaoCompra.showModal();
}

async function abrirSolicitacaoCompra(alerta, botao) {
    const sessao = Acesso.sessao();
    const carregamento = App.carregamento;
    const telaAtiva = () => sessao === Acesso.sessao() && App.paginaAtual === 'dashboard';
    if (sessao?.papel !== 'encarregado' || !telaAtiva() || solicitacaoEmLeitura || solicitacaoCompra.open) return;

    solicitacaoEmLeitura = true;
    try {
        const item = await DB.obterFerramenta(alerta.id);
        if (!telaAtiva()) return;

        const atual = item?.qtd_atual;
        const minima = item?.qtd_minima;
        const saldosValidos = [atual, minima].every(valor => Number.isSafeInteger(valor) && valor >= 0);
        if (!item || item.data_cadastro !== alerta.data_cadastro || (saldosValidos && atual > minima)) {
            mostrarToast('A ferramenta ou seu saldo mudou. Confira os alertas atualizados.', 'warning');
            await Dashboard.carregar();
            return;
        }

        const texto = valor => typeof valor === 'string' ? valor.trim() : '';
        const codigo = texto(item.codigo);
        const nome = texto(item.nome);
        const faltantes = [!codigo && 'Código', !nome && 'Nome'].filter(Boolean);
        if (faltantes.length) {
            mostrarToast(`Confira ${faltantes.join(' e ')} no cadastro para gerar a solicitação.`, 'error');
            return;
        }

        if (!saldosValidos) {
            mostrarToast('Confira a Qtd Atual e a Qtd Mínima no cadastro para gerar a solicitação.', 'error');
            return;
        }
        if (App.carregamento !== carregamento || !botao.isConnected) return;

        const unidade = texto(item.unidade);
        const linhas = [`Código: ${codigo}`, `Nome: ${nome}`];
        exibirSolicitacaoCompra(linhas, botao, unidade, texto(item.fornecedor));
    } catch (erro) {
        if (telaAtiva()) mostrarErroGranular(erro, 'solicitação de compra');
    } finally {
        solicitacaoEmLeitura = false;
    }
}

edicaoSolicitacaoCompra.addEventListener('input', () => {
    if (!solicitacaoCompra.open || edicaoSolicitacaoCompra.hidden) return;
    statusSolicitacaoCompra.textContent = '';
    atualizarTextoSolicitacaoCompra();
});

document.getElementById('solicitacao-compra-copiar').addEventListener('click', async () => {
    if (!solicitacaoCompra.open || !conferirQuantidadeSolicitada()) return;
    const origem = origemSolicitacaoCompra;
    const titulo = document.getElementById('solicitacao-compra-titulo');
    try {
        await navigator.clipboard.writeText(`${titulo.textContent}\n\n${textoSolicitacaoCompra.textContent}`);
        if (solicitacaoCompra.open && origem === origemSolicitacaoCompra) {
            statusSolicitacaoCompra.textContent = 'Texto copiado.';
        }
    } catch {
        if (!solicitacaoCompra.open || origem !== origemSolicitacaoCompra) return;
        textoSolicitacaoCompra.focus();
        const selecao = window.getSelection();
        const intervalo = document.createRange();
        intervalo.setStartBefore(titulo);
        intervalo.setEndAfter(textoSolicitacaoCompra);
        selecao.removeAllRanges();
        selecao.addRange(intervalo);
        statusSolicitacaoCompra.textContent = 'Use o comando de copiar do navegador para copiar o texto selecionado.';
    }
});

document.getElementById('solicitacao-compra-imprimir').addEventListener('click', () => {
    if (solicitacaoCompra.open && conferirQuantidadeSolicitada()) window.print();
});

solicitacaoCompra.addEventListener('close', () => {
    if (solicitacaoCompra.open) return;
    textoSolicitacaoCompra.textContent = '';
    statusSolicitacaoCompra.textContent = '';
    quantidadeSolicitacaoCompra.value = '';
    fornecedorSolicitacaoCompra.value = '';
    unidadeSolicitacaoCompra.textContent = '';
    linhasSolicitacaoCompra = null;
    if (Acesso.sessao()?.papel === 'encarregado') {
        if (origemSolicitacaoCompra?.closest('.page.active')) origemSolicitacaoCompra.focus();
        else if (App.paginaAtual === 'dashboard') document.getElementById('alertas-list').focus();
        else if (App.paginaAtual === 'ferramentas') document.getElementById('solicitacoes-title').focus();
    }
    origemSolicitacaoCompra = null;
});
