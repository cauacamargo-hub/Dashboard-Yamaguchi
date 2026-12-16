/**
 * bi.js — BI Engine for Yamaguchi Dashboard
 * Aggregates movement + tool data into KPIs and insights
 * Computes metrics from a consistent inventory snapshot
 */

// ============================================================
// MAIN AGGREGATION FUNCTION
// ============================================================

/**
 * Computes all BI metrics and KPIs
 * @param {Array} ferramentas - All tools
 * @param {Array} movimentos - All movements (ordered by date DESC)
 * @returns {Object} Aggregated metrics
 */
function calcularMetricasBI(ferramentas, movimentos) {
    return {
        // === KPI CARDS ===
        kpis: {
            total_ferramentas: ferramentas.length,
            total_valor_estoque: ferramentas.reduce((sum, f) =>
                sum + (f.qtd_atual * (f.custo_unitario || 0)), 0),
            ferramentas_criticas: ferramentas.filter(f => f.qtd_atual <= f.qtd_minima).length,
            ferramentas_disponiveis: ferramentas.filter(f => f.qtd_atual > f.qtd_minima).length,
            movimentos_hoje: contarMovimentosPorData(movimentos, new Date()),
        },

        // === TOP 10 TOOLS ===
        top_ferramentas: calcularTopFerramentas(movimentos, ferramentas),

        // === USAGE BY CATEGORY ===
        uso_por_categoria: calcularUsoPorCategoria(movimentos, ferramentas),

        // === TREND: Last 30 days ===
        tendencia_30dias: calcularTendencia30Dias(movimentos),

        // === TOOL LIFECYCLE ===
        idade_ferramentas: calcularIdadeFerramentas(ferramentas),

        // === SUPPLIER QUALITY ===
        qualidade_fornecedor: calcularQualidadeFornecedor(ferramentas),

        // === HOURLY HEATMAP (24 hours) ===
        movimentos_por_hora: calcularMovimentosPorHora(movimentos),

        // === MACHINE UTILIZATION ===
        utilizacao_maquinas: calcularUtilizacaoMaquinas(movimentos),

        // === COST ANALYSIS ===
        analise_custos: calcularAnaliseCustos(ferramentas),

        eventos_pastilhas: calcularEventosPastilhas(ferramentas, movimentos),
    };
}

// ============================================================
// AGGREGATION FUNCTIONS
// ============================================================

/**
 * Top N ferramentas by total quantidade movimentada
 */
function calcularTopFerramentas(movimentos, ferramentas, n = 10) {
    const contagem = {};
    const porId = new Map(ferramentas.map(f => [f.id, f]));
    const historico = new Map();

    // Count total quantity moved per tool
    movimentos.forEach(m => {
        contagem[m.ferramenta_id] = (contagem[m.ferramenta_id] || 0) + m.quantidade;
        if (!historico.has(m.ferramenta_id)) historico.set(m.ferramenta_id, m);
    });

    // Map to tool details + sort
    return Object.entries(contagem)
        .map(([ferrId, quantidade]) => {
            const ferr = porId.get(Number(ferrId));
            const movimento = historico.get(Number(ferrId));
            return {
                id: ferrId,
                nome: ferr?.nome || movimento.ferramenta_nome || '—',
                codigo: ferr?.codigo || movimento.ferramenta_codigo || '—',
                categoria: ferr?.categoria || '—',
                quantidade_movida: quantidade,
                valor_total: quantidade * (ferr?.custo_unitario || 0),
                qtd_atual: ferr?.qtd_atual || 0,
                margem_estoque: ferr?.qtd_minima ? ferr.qtd_atual / ferr.qtd_minima : 0,
            };
        })
        .sort((a, b) => b.quantidade_movida - a.quantidade_movida)
        .slice(0, n);
}

/**
 * Usage breakdown by machine category
 */
function calcularUsoPorCategoria(movimentos, ferramentas) {
    const uso = {};
    const porId = new Map(ferramentas.map(f => [f.id, f]));

    movimentos.forEach(m => {
        const ferr = porId.get(m.ferramenta_id);
        if (ferr) {
            uso[ferr.categoria] = (uso[ferr.categoria] || 0) + m.quantidade;
        }
    });

    return Object.entries(uso)
        .map(([cat, qty]) => ({
            categoria: cat,
            quantidade: qty,
        }))
        .sort((a, b) => b.quantidade - a.quantidade);
}

/**
 * 30-day movement trend (daily)
 */
function calcularTendencia30Dias(movimentos) {
    const dias = {};
    const agora = new Date();

    // Initialize last 30 days
    for (let i = 0; i < 30; i++) {
        const data = new Date(agora);
        data.setDate(data.getDate() - i);
        const dataStr = dataLocalISO(data);
        dias[dataStr] = 0;
    }

    // Count movements per day
    movimentos.forEach(m => {
        const dataStr = dataLocalISO(new Date(m.data_movimento));
        if (dias.hasOwnProperty(dataStr)) {
            dias[dataStr]++;
        }
    });

    // Return as array sorted by date ASC
    return Object.entries(dias)
        .map(([data, count]) => ({ data, count }))
        .sort((a, b) => new Date(a.data) - new Date(b.data));
}

/**
 * Tool age from purchase (via data_cadastro)
 */
function calcularIdadeFerramentas(ferramentas) {
    const hoje = new Date();

    return ferramentas.map(f => {
        const dataCadastro = new Date(f.data_cadastro || hoje);
        const diasOld = Math.floor((hoje - dataCadastro) / (1000 * 60 * 60 * 24));
        const mesesOld = Math.floor(diasOld / 30);
        const anosOld = Math.floor(diasOld / 365);

        return {
            id: f.id,
            nome: f.nome,
            codigo: f.codigo,
            dias_desde_compra: diasOld,
            meses: mesesOld,
            anos: anosOld,
            status: anosOld >= 3 ? 'aged' : anosOld >= 2 ? 'aging' : 'new',
        };
    }).sort((a, b) => b.dias_desde_compra - a.dias_desde_compra);
}

/**
 * Supplier quality score
 */
function calcularQualidadeFornecedor(ferramentas) {
    const fornecedores = Object.create(null);

    ferramentas.forEach(f => {
        const nome = f.fornecedor || 'Sem fornecedor';
        if (!fornecedores[nome]) {
            fornecedores[nome] = {
                nome,
                quantidade_ferramentas: 0,
                valor_total: 0,
                estoque_medio: 0,
            };
        }
        fornecedores[nome].quantidade_ferramentas++;
        fornecedores[nome].valor_total += f.qtd_atual * (f.custo_unitario || 0);
        fornecedores[nome].estoque_medio += f.qtd_atual;
    });

    return Object.values(fornecedores)
        .map(f => ({
            ...f,
            estoque_medio: f.estoque_medio / f.quantidade_ferramentas,
        }))
        .sort((a, b) => b.valor_total - a.valor_total);
}

/**
 * Hourly distribution of movements (24-hour clock)
 */
function calcularMovimentosPorHora(movimentos) {
    const horas = Array(24).fill(0);

    movimentos.forEach(m => {
        const hora = new Date(m.data_movimento).getHours();
        horas[hora]++;
    });

    return horas;
}

/**
 * Machine utilization: which machines are getting most activity
 */
function calcularUtilizacaoMaquinas(movimentos) {
    const maquinas = Object.create(null);

    movimentos.forEach(m => {
        const maquina = m.maquina_destino || 'Sem máquina';
        if (maquina.trim() === '') return; // Skip empty
        maquinas[maquina] = (maquinas[maquina] || 0) + m.quantidade;
    });

    return Object.entries(maquinas)
        .map(([maquina, quantidade]) => ({
            maquina: maquina.slice(0, 30), // Truncate for display
            quantidade,
        }))
        .sort((a, b) => b.quantidade - a.quantidade)
        .slice(0, 10); // Top 10 machines
}

/**
 * Cost analysis: total spend, avg cost per tool, most expensive
 */
function calcularAnaliseCustos(ferramentas) {
    const totalValor = ferramentas.reduce((sum, f) => 
        sum + (f.qtd_atual * (f.custo_unitario || 0)), 0
    );

    const ferramMaisCaras = [...ferramentas]
        .filter(f => f.custo_unitario > 0)
        .sort((a, b) => (b.custo_unitario || 0) - (a.custo_unitario || 0))
        .slice(0, 5);

    const ferramMaiorEstoque = [...ferramentas]
        .sort((a, b) => (b.qtd_atual * (b.custo_unitario || 0)) - 
                        (a.qtd_atual * (a.custo_unitario || 0)))
        .slice(0, 5);

    return {
        valor_total_estoque: totalValor,
        quantidade_ferramentas: ferramentas.length,
        custo_medio: ferramentas.length > 0 ? totalValor / ferramentas.length : 0,
        ferramentas_mais_caras: ferramMaisCaras.map(f => ({
            nome: f.nome,
            codigo: f.codigo,
            custo_unitario: f.custo_unitario,
        })),
        maior_investimento_estoque: ferramMaiorEstoque.map(f => ({
            nome: f.nome,
            codigo: f.codigo,
            qtd: f.qtd_atual,
            valor: f.qtd_atual * (f.custo_unitario || 0),
        })),
    };
}

/**
 * Helper: Count movements for a specific date
 */
function contarMovimentosPorData(movimentos, data) {
    const dataStr = dataLocalISO(data);
    return movimentos.filter(m => dataLocalISO(new Date(m.data_movimento)) === dataStr).length;
}

const PASTILHA_SEM_OPERADOR = { chave: 'sem-atribuicao', nome: 'Sem atribuição' };
const PASTILHA_OPERADOR_COMPARTILHADO = { chave: 'compartilhado', nome: 'Compartilhado' };

function operadorPastilha(valor) {
    const nome = typeof valor === 'string' ? valor.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
    return nome ? { chave: 'nome:' + nome.toLocaleLowerCase('pt-BR'), nome } : PASTILHA_SEM_OPERADOR;
}

function combinarOperadoresPastilha(anterior, atual) {
    if (!anterior || anterior.chave === atual.chave) return atual;
    if (anterior === PASTILHA_SEM_OPERADOR || atual === PASTILHA_SEM_OPERADOR) return PASTILHA_SEM_OPERADOR;
    return PASTILHA_OPERADOR_COMPARTILHADO;
}

function amostraPastilha(inicioConhecido) {
    return { completa: inicioConhecido, pecas: 0n, operador: null };
}

function acumularPecasPastilha(amostra, pecas, operador) {
    if (!Number.isSafeInteger(pecas) || pecas < 0) {
        amostra.completa = false;
        return;
    }
    amostra.pecas += BigInt(pecas);
    amostra.operador = combinarOperadoresPastilha(amostra.operador, operador);
}

function calcularEventosPastilhas(ferramentas, movimentos) {
    const devolucoes = movimentos.filter(m => m.natureza === 'devolucao'
        && m.controle_pastilha?.unidade === 'un'
        && ['reutilizavel', 'desgaste', 'quebrada'].includes(m.controle_pastilha.condicao));
    if (!devolucoes.length) return [];

    const porId = new Map(movimentos.map(m => [m.id, m]));
    const cadastro = new Map(ferramentas.map(f => [f.id, f]));
    const historico = new Map();
    const reutilizaveis = new Map();
    const eventos = [];

    for (const m of devolucoes.sort((a, b) => a.id - b.id)) {
        const retirada = porId.get(m.saida_id);
        if (!retirada || retirada.id >= m.id || retirada.tipo !== 'saida'
            || retirada.ferramenta_id !== m.ferramenta_id || !Number.isSafeInteger(m.quantidade) || m.quantidade < 1) continue;
        const data = new Date(m.data_movimento);
        if (!Number.isFinite(data.getTime())) continue;
        const { condicao, arestas, operador } = m.controle_pastilha;
        const autor = operadorPastilha(operador);
        historico.set(m.ferramenta_id, `${m.ferramenta_codigo} · ${m.ferramenta_nome}`);
        const base = { data: dataLocalISO(data), ferramentaId: m.ferramenta_id };
        eventos.push({ ...base, metrica: condicao, quantidade: BigInt(m.quantidade), operador: autor });
        if (m.quantidade !== 1) continue;

        const origem = retirada.controle_pastilha;
        const anterior = reutilizaveis.get(origem?.devolucao_anterior_id);
        const nova = origem?.origem === 'nova';
        // Uma retirada em lote inicia uma amostra independente para cada unidade devolvida.
        const cadeia = anterior && origem.origem === 'reuso' && anterior.ferramentaId === m.ferramenta_id
            ? anterior : { ferramentaId: m.ferramenta_id, ponta: amostraPastilha(nova), vida: amostraPastilha(nova) };
        if (cadeia === anterior) reutilizaveis.delete(origem.devolucao_anterior_id);

        if (!Array.isArray(arestas)) {
            cadeia.ponta = amostraPastilha(false);
            cadeia.vida.completa = false;
        } else {
            for (const aresta of arestas) {
                acumularPecasPastilha(cadeia.ponta, aresta?.pecas_usinadas, autor);
                acumularPecasPastilha(cadeia.vida, aresta?.pecas_usinadas, autor);
                if (aresta?.fim === 'desgaste' || aresta?.fim === 'quebra') {
                    if (cadeia.ponta.completa) eventos.push({
                        ...base, metrica: 'ponta', quantidade: cadeia.ponta.pecas,
                        operador: cadeia.ponta.operador ?? PASTILHA_SEM_OPERADOR,
                    });
                    cadeia.ponta = amostraPastilha(aresta.fim === 'desgaste');
                }
            }
        }
        if (condicao === 'reutilizavel') reutilizaveis.set(m.id, cadeia);
        else if (cadeia.vida.completa) eventos.push({
            ...base, metrica: 'pastilha', quantidade: cadeia.vida.pecas,
            operador: cadeia.vida.operador ?? PASTILHA_SEM_OPERADOR,
        });
    }

    for (const evento of eventos) {
        const ferramenta = cadastro.get(evento.ferramentaId);
        evento.modelo = ferramenta ? `${ferramenta.codigo} · ${ferramenta.nome}` : historico.get(evento.ferramentaId);
    }
    return eventos;
}

function agruparEventosPastilhas(eventos, { por = 'modelo', inicio = '', fim = '' } = {}) {
    const porOperador = por === 'operador';
    const grupos = new Map();
    for (const evento of eventos) {
        if ((inicio && evento.data < inicio) || (fim && evento.data > fim)) continue;
        const id = porOperador ? evento.operador.chave : evento.ferramentaId;
        if (!grupos.has(id)) grupos.set(id, {
            nome: porOperador ? evento.operador.nome : evento.modelo,
            ponta: { pecas: 0n, amostras: 0 },
            pastilha: { pecas: 0n, amostras: 0 },
            reutilizavel: 0n, desgaste: 0n, quebrada: 0n,
        });
        const grupo = grupos.get(id);
        if (evento.metrica === 'ponta' || evento.metrica === 'pastilha') {
            grupo[evento.metrica].pecas += evento.quantidade;
            grupo[evento.metrica].amostras++;
        } else grupo[evento.metrica] += evento.quantidade;
    }
    return [...grupos.values()].map(grupo => {
        const descartes = grupo.desgaste + grupo.quebrada;
        for (const metrica of ['ponta', 'pastilha']) {
            const amostra = grupo[metrica];
            amostra.media = amostra.amostras ? Number(amostra.pecas) / amostra.amostras : null;
        }
        return {
            ...grupo, descartes, total: grupo.reutilizavel + descartes,
            taxaQuebra: descartes ? Number(grupo.quebrada) / Number(descartes) : null,
            taxaDesgaste: descartes ? Number(grupo.desgaste) / Number(descartes) : null,
        };
    }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// Export
window.BI = {
    calcularMetricasBI,
    agruparEventosPastilhas,
    calcularTopFerramentas,
    calcularUsoPorCategoria,
    calcularTendencia30Dias,
    calcularQualidadeFornecedor,
};
