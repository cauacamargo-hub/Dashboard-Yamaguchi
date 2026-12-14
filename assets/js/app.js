/**
 * app.js — Roteamento SPA e Inicialização
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Responsabilidades:
 *  - Gerenciar navegação entre abas (SPA sem reload de página)
 *  - Inicializar o banco de dados na primeira execução
 *  - Carregar dados de demonstração
 *  - Funções utilitárias globais (toast, modal, formatação)
 */

// ============================================================
// DADOS DE DEMONSTRAÇÃO
// ============================================================

/** Ferramentas fictícias para demonstração inicial */
const DEMO_FERRAMENTAS = [
    { codigo: 'INS-001', nome: 'Inserto WNMG 080408',        categoria: 'torno_cnc',       tipo: 'inserto',     unidade: 'un',    qtd_minima: 10, qtd_atual: 24, fornecedor: 'Sandvik',   custo_unitario: 18.50,  observacoes: 'Metal duro P25' },
    { codigo: 'INS-002', nome: 'Inserto CCMT 060204',        categoria: 'torno_conv',      tipo: 'inserto',     unidade: 'un',    qtd_minima: 8,  qtd_atual: 5,  fornecedor: 'Kennametal',custo_unitario: 14.90,  observacoes: '' },
    { codigo: 'FRE-001', nome: 'Fresa de Topo Ø12mm',        categoria: 'centro_usinagem', tipo: 'fresa',       unidade: 'un',    qtd_minima: 3,  qtd_atual: 2,  fornecedor: 'Iscar',     custo_unitario: 87.00,  observacoes: '4 cortes, revestimento TiAlN' },
    { codigo: 'BRO-001', nome: 'Broca HSS Ø8.5mm',           categoria: 'centro_usinagem', tipo: 'broca',       unidade: 'un',    qtd_minima: 5,  qtd_atual: 12, fornecedor: 'Dormer',    custo_unitario: 22.40,  observacoes: '' },
    { codigo: 'BRO-002', nome: 'Broca Metal Duro Ø6mm',      categoria: 'torno_cnc',       tipo: 'broca',       unidade: 'un',    qtd_minima: 4,  qtd_atual: 7,  fornecedor: 'Gühring',   custo_unitario: 45.00,  observacoes: '' },
    { codigo: 'MAC-001', nome: 'Macho M8x1.25',              categoria: 'centro_usinagem', tipo: 'macho',       unidade: 'un',    qtd_minima: 3,  qtd_atual: 1,  fornecedor: 'OSG',       custo_unitario: 32.00,  observacoes: 'Espiral, M/P' },
    { codigo: 'FLU-001', nome: 'Fluido de Corte Integral',   categoria: 'torno_conv',      tipo: 'fluido',      unidade: 'litro', qtd_minima: 20, qtd_atual: 35, fornecedor: 'Quaker',    custo_unitario: 8.70,   observacoes: 'Concentrado 1:20' },
    { codigo: 'MED-001', nome: 'Micrômetro Externo 0-25mm',  categoria: 'torno_cnc',       tipo: 'instrumento', unidade: 'un',    qtd_minima: 1,  qtd_atual: 2,  fornecedor: 'Mitutoyo',  custo_unitario: 320.00, observacoes: 'Calibrado 03/2026' },
    { codigo: 'MED-002', nome: 'Paquímetro Digital 150mm',   categoria: 'centro_usinagem', tipo: 'instrumento', unidade: 'un',    qtd_minima: 2,  qtd_atual: 3,  fornecedor: 'Digimess',  custo_unitario: 145.00, observacoes: '' },
];


/** Movimentos fictícios para histórico inicial.
 * Referenciados por CÓDIGO da ferramenta (não índice) para ser robusto a reordenações.
 */
const DEMO_MOVIMENTOS_OFFSET = [
    { ferramenta_cod: 'INS-001', tipo: 'entrada', quantidade: 30, responsavel: 'João Silva',   maquina_destino: '',             observacoes: 'Compra inicial',              dias: -10 },
    { ferramenta_cod: 'INS-001', tipo: 'saida',   quantidade: 6,  responsavel: 'Carlos Mota',  maquina_destino: 'Torno CNC #2', observacoes: '',                            dias: -8  },
    { ferramenta_cod: 'INS-002', tipo: 'entrada', quantidade: 20, responsavel: 'João Silva',   maquina_destino: '',             observacoes: 'Compra',                      dias: -7  },
    { ferramenta_cod: 'INS-002', tipo: 'saida',   quantidade: 15, responsavel: 'Ana Souza',    maquina_destino: 'Torno Conv #1',observacoes: '',                            dias: -4  },
    { ferramenta_cod: 'FRE-001', tipo: 'entrada', quantidade: 5,  responsavel: 'João Silva',   maquina_destino: '',             observacoes: 'Reposição',                   dias: -6  },
    { ferramenta_cod: 'FRE-001', tipo: 'saida',   quantidade: 3,  responsavel: 'Marcos Lima',  maquina_destino: 'Centro #1',    observacoes: 'Retorno previsto 5 dias',     dias: -2  },
    { ferramenta_cod: 'MAC-001', tipo: 'entrada', quantidade: 6,  responsavel: 'João Silva',   maquina_destino: '',             observacoes: '',                            dias: -5  },
    { ferramenta_cod: 'MAC-001', tipo: 'saida',   quantidade: 5,  responsavel: 'Ana Souza',    maquina_destino: 'Centro #2',    observacoes: '',                            dias: -1  },
    { ferramenta_cod: 'BRO-001', tipo: 'entrada', quantidade: 12, responsavel: 'Carlos Mota',  maquina_destino: '',             observacoes: '',                            dias: -3  },
    { ferramenta_cod: 'FLU-001', tipo: 'saida',   quantidade: 5,  responsavel: 'Marcos Lima',  maquina_destino: 'Torno Conv #1',observacoes: 'Reabastecimento',             dias:  0  },
];

// ============================================================
// ESTADO GLOBAL DA APLICAÇÃO
// ============================================================
window.App = {
    paginaAtual: 'dashboard',
    ferramentasCache: [],    // Cache local para evitar queries repetidas
    alertasBadge: 0,
    pageControllers: {},     // Armazena AbortControllers por página
};

// ============================================================
// GERENCIADOR ROBUSTO DE EVENT LISTENERS
// ============================================================

/**
 * Registra event listeners de forma robusta com AbortController.
 * Limpa listeners automáticamente ao navegar para outra página.
 * Evita duplicação de listeners mesmo se chamado múltiplas vezes.
 * @param {string} pageId - ID da página (ex: 'ferramentas', 'movimentos')
 * @param {Array} listeners - Array de { element, event, handler }
 */
function registrarListenersRobustos(pageId, listeners) {
    // Limpa listeners anteriores desta página se existirem
    if (App.pageControllers[pageId]) {
        App.pageControllers[pageId].abort();
    }

    // Cria novo AbortController para esta página
    const controller = new AbortController();
    App.pageControllers[pageId] = controller;

    // Registra todos os listeners com signal do AbortController
    listeners.forEach(({ element, event, handler }) => {
        if (element) {
            element.addEventListener(event, handler, { signal: controller.signal });
        }
    });
}

/**
 * Limpa todos os listeners de uma página ao navegar para outra.
 * Chamado automaticamente por navegarPara().
 * @param {string} pageId - ID da página a limpar
 */
function limparListenersDaPagina(pageId) {
    if (App.pageControllers[pageId]) {
        App.pageControllers[pageId].abort();
        delete App.pageControllers[pageId];
    }
}

// ============================================================
// NAVEGAÇÃO SPA
// ============================================================

/**
 * Navega para uma aba/módulo específico da aplicação.
 * @param {string} pagina - ID da página: 'dashboard' | 'ferramentas' | 'movimentos' | 'relatorios'
 */
function navegarPara(pagina) {
    // Limpa listeners da página anterior
    limparListenersDaPagina(App.paginaAtual);

    // Atualiza estado global
    App.paginaAtual = pagina;

    // Remove classe ativa de todos os itens de navegação
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    // Ativa o item correto
    const navEl = document.querySelector(`[data-page="${pagina}"]`);
    if (navEl) navEl.classList.add('active');

    // Esconde todas as páginas e mostra a selecionada
    document.querySelectorAll('.page').forEach(el => el.classList.remove('active'));
    const pageEl = document.getElementById(`page-${pagina}`);
    if (pageEl) pageEl.classList.add('active');

    // Atualiza o título do topbar
    const titulos = {
        dashboard:   { titulo: 'Visão Geral',       sub: 'Resumo do estoque e alertas' },
        ferramentas: { titulo: 'Ferramentas',        sub: 'Cadastro e gestão do inventário' },
        emuso:       { titulo: 'Em Uso',             sub: 'Ferramentas em campo e saídas pendentes' },
        movimentos:  { titulo: 'Movimentos',         sub: 'Registro de entradas e saídas' },
        bi:          { titulo: 'Analytics',          sub: 'Inteligência operacional e análise de dados' },
        relatorios:  { titulo: 'Relatórios',        sub: 'Histórico completo de movimentações' },
    };
    const t = titulos[pagina] || {};
    document.getElementById('topbar-title').textContent    = t.titulo || '';
    document.getElementById('topbar-subtitle').textContent = t.sub || '';

    // Carrega o módulo correspondente
    const loaders = {
        dashboard:   () => Dashboard.carregar(),
        ferramentas: () => Ferramentas.carregar(),
        emuso:       () => EmUso.carregar(),
        movimentos:  () => Movimentos.carregar(),
        bi:          () => DashboardBI.carregar(),
        relatorios:  () => Relatorios.carregar(),
    };
    if (loaders[pagina]) loaders[pagina]();
}

// ============================================================
// SISTEMA DE TOAST (NOTIFICAÇÕES)
// ============================================================

/**
 * Exibe uma notificação toast na tela.
 * @param {string} mensagem - Texto da notificação
 * @param {'success'|'error'|'warning'|'info'} tipo - Tipo de notificação
 * @param {number} duracao - Duração em ms (padrão: 3500)
 */
function mostrarToast(mensagem, tipo = 'success', duracao = 3500) {
    const container = document.getElementById('toast-container');

    const icones = {
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>`,
        error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
        warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
        info:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    };

    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;
    toast.innerHTML = `<span class="toast-icon">${icones[tipo] || icones.info}</span><span>${mensagem}</span>`;
    container.appendChild(toast);

    // Remove o toast após a duração especificada
    setTimeout(() => {
        toast.classList.add('toast-out');
        setTimeout(() => toast.remove(), 320);
    }, duracao);
}

// ============================================================
// MODAL GENÉRICO DE CONFIRMAÇÃO
// ============================================================

/**
 * Exibe um modal de input de texto e retorna o valor digitado (ou null se cancelar).
 * Substitui o prompt() nativo — funciona corretamente em PWA standalone.
 * @param {string} titulo - Título do modal
 * @param {string} instrucao - Instrução exibida acima do campo
 * @param {string} placeholder - Placeholder do input
 * @returns {Promise<string|null>} Texto digitado ou null se cancelou
 */
function solicitarTexto(titulo, instrucao = '', placeholder = '') {
    return new Promise((resolve) => {
        const overlay    = document.getElementById('modal-input-texto');
        const titleEl   = document.getElementById('modal-input-title');
        const labelEl   = document.getElementById('modal-input-label');
        const fieldEl   = document.getElementById('modal-input-field');
        const btnOk     = document.getElementById('modal-input-ok');
        const btnCancel = document.getElementById('modal-input-cancel');

        titleEl.textContent       = titulo;
        labelEl.textContent       = instrucao;
        fieldEl.value             = '';
        fieldEl.placeholder       = placeholder;
        overlay.classList.add('open');

        // Foca no campo após animação de abertura
        setTimeout(() => fieldEl.focus(), 80);

        const cleanup = () => {
            overlay.classList.remove('open');
            btnOk.removeEventListener('click', onOk);
            btnCancel.removeEventListener('click', onCancel);
            fieldEl.removeEventListener('keydown', onKeydown);
        };
        const onOk = () => { cleanup(); resolve(fieldEl.value.trim() || null); };
        const onCancel = () => { cleanup(); resolve(null); };
        // Enter confirma, Esc cancela
        const onKeydown = (e) => {
            if (e.key === 'Enter')  { e.preventDefault(); onOk(); }
            if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
        };

        btnOk.addEventListener('click', onOk);
        btnCancel.addEventListener('click', onCancel);
        fieldEl.addEventListener('keydown', onKeydown);
    });
}

/**
 * Exibe um modal de confirmação e retorna a resposta do usuário.
 * @param {string} titulo
 * @param {string} mensagem
 * @param {string} txtConfirmar - Label do botão de confirmação
 * @returns {Promise<boolean>}
 */
function confirmar(titulo, mensagem, txtConfirmar = 'Confirmar') {
    return new Promise((resolve) => {
        document.getElementById('confirm-title').textContent   = titulo;
        document.getElementById('confirm-msg').textContent     = mensagem;
        document.getElementById('confirm-btn').textContent     = txtConfirmar;

        const overlay = document.getElementById('modal-confirm');
        overlay.classList.add('open');

        // Handlers de resposta
        const onOk = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        function cleanup() {
            overlay.classList.remove('open');
            document.getElementById('confirm-btn').removeEventListener('click', onOk);
            document.getElementById('confirm-cancel').removeEventListener('click', onCancel);
        }

        document.getElementById('confirm-btn').addEventListener('click', onOk);
        document.getElementById('confirm-cancel').addEventListener('click', onCancel);
    });
}

// ============================================================
// TRATAMENTO DE ERRO GRANULAR
// ============================================================

/**
 * Traduz erros técnicos em mensagens amigáveis ao usuário com logging detalhado.
 * Categoriza erros por tipo e fornece contexto específico do negócio.
 * @param {Error} erro - Objeto de erro capturado
 * @param {string} contexto - Contexto da operação (ex: 'carregar-ferramentas', 'registrar-movimento')
 * @returns {Object} { mensagem, tipo, detalhes }
 */
function tratarErroGranular(erro, contexto = 'operação') {
    const msg = (erro?.message || String(erro)).toLowerCase();
    let categorizado = {
        mensagem: 'Erro ao processar. Tente novamente.',
        tipo: 'error',
        detalhes: msg
    };

    // Mapeamento de erros específicos do domínio de estoque
    if (msg.includes('estoque insuficiente')) {
        categorizado = {
            mensagem: erro.message,
            tipo: 'warning',
            detalhes: 'Validação de quantidade'
        };
    } else if (msg.includes('unique') || msg.includes('código')) {
        categorizado = {
            mensagem: 'Código já existe! Use um identificador único.',
            tipo: 'warning',
            detalhes: 'Validação de unicidade'
        };
    } else if (msg.includes('not found') || msg.includes('não encontrad')) {
        categorizado = {
            mensagem: 'Item não encontrado. Pode ter sido removido.',
            tipo: 'info',
            detalhes: 'Recurso ausente'
        };
    } else if (msg.includes('network') || msg.includes('connection')) {
        categorizado = {
            mensagem: 'Erro de conexão. Verifique sua internet.',
            tipo: 'warning',
            detalhes: 'Problema de rede'
        };
    } else if (msg.includes('quota exceeded')) {
        categorizado = {
            mensagem: 'Espaço de armazenamento cheio. Limpe dados antigos.',
            tipo: 'error',
            detalhes: 'IndexedDB cheio'
        };
    } else if (msg.includes('permission') || msg.includes('denied')) {
        categorizado = {
            mensagem: 'Permissão negada. Verifique as configurações.',
            tipo: 'error',
            detalhes: 'Problema de acesso'
        };
    }

    // Loga erro com contexto para debugging
    console.error(`[${contexto}]`, {
        mensagem: categorizado.mensagem,
        tipo: categorizado.tipo,
        erro_original: erro,
        detalhes: categorizado.detalhes,
        timestamp: new Date().toISOString()
    });

    return categorizado;
}

/**
 * Wrapper para mostrarToast com tratamento granular de erros.
 * @param {Error} erro - Erro capturado
 * @param {string} contexto - Contexto da operação
 */
function mostrarErroGranular(erro, contexto = 'operação') {
    const { mensagem, tipo } = tratarErroGranular(erro, contexto);
    mostrarToast(mensagem, tipo);
}

// ============================================================
// MODO ESCURO
// ============================================================

/**
 * Aplica o tema (light/dark) ao documento e ajusta os ícones.
 * @param {'light'|'dark'} tema
 */
function aplicarTema(tema) {
    document.documentElement.setAttribute('data-theme', tema);
    const moonIcon = document.getElementById('icon-moon');
    const sunIcon  = document.getElementById('icon-sun');
    if (moonIcon && sunIcon) {
        moonIcon.style.display = tema === 'dark' ? 'none' : 'block';
        sunIcon.style.display  = tema === 'dark' ? 'block' : 'none';
    }
    localStorage.setItem('yamaguchi-tema', tema);
}

/** Alterna entre modo claro e escuro */
function toggleTema() {
    const atual = document.documentElement.getAttribute('data-theme') || 'light';
    aplicarTema(atual === 'dark' ? 'light' : 'dark');
}

// ============================================================
// FUNÇÕES UTILITÁRIAS GLOBAIS
// ============================================================

/** Formata uma data ISO para exibição em pt-BR */
function formatarData(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
}

/** Formata apenas a data (sem hora) */
function formatarDataCurta(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('pt-BR');
}

/** Mapa de categorias para exibição amigável */
const CATEGORIAS = {
    torno_conv:        'Torno Convencional',
    torno_cnc:         'Torno CNC',
    centro_usinagem:   'Centro de Usinagem',
};

/** Mapa de tipos de ferramenta */
const TIPOS = {
    inserto:     'Inserto',
    broca:       'Broca',
    fresa:       'Fresa',
    macho:       'Macho/Tap',
    fluido:      'Fluido',
    instrumento: 'Instrumento',
    outro:       'Outro',
};

/**
 * Retorna o badge HTML de status de estoque de uma ferramenta.
 * @param {Object} f - Ferramenta com qtd_atual e qtd_minima
 */
function badgeEstoque(f) {
    if (f.qtd_atual === 0)            return `<span class="badge badge-danger"><span class="badge-dot"></span>Sem estoque</span>`;
    if (f.qtd_atual <= f.qtd_minima)  return `<span class="badge badge-low"><span class="badge-dot"></span>Estoque baixo</span>`;
    return `<span class="badge badge-ok"><span class="badge-dot"></span>Normal</span>`;
}

/** Atualiza o badge de alerta na sidebar */
function atualizarBadgeSidebar(ferramentas) {
    const criticos = ferramentas.filter(f => f.qtd_atual <= f.qtd_minima).length;
    const badge = document.getElementById('badge-alertas');
    if (criticos > 0) {
        badge.textContent = criticos;
        badge.classList.add('show');
    } else {
        badge.classList.remove('show');
    }
    App.alertasBadge = criticos;
}

// ============================================================
// INICIALIZAÇÃO E DADOS DE DEMONSTRAÇÃO
// ============================================================

/** Popula o banco com dados fictícios para demonstração */
async function carregarDadosDemo() {
    // Insere ferramentas e guarda mapa código → id gerado
    const mapaIds = {};
    for (const f of DEMO_FERRAMENTAS) {
        const id = await DB.adicionarFerramenta({ ...f });
        mapaIds[f.codigo] = id;
    }

    // Insere movimentos com datas reais no passado (offset em dias)
    for (const m of DEMO_MOVIMENTOS_OFFSET) {
        // Calcula a data do movimento com o offset correto
        const dataMovimento = new Date();
        dataMovimento.setDate(dataMovimento.getDate() + m.dias);
        // Hora aleatória para variar entre movimentos do mesmo dia
        dataMovimento.setHours(6 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 60));

        // Calcula a previsão de retorno como 5 dias após a saída
        const retorno = new Date(dataMovimento);
        retorno.setDate(retorno.getDate() + 5);

        await DB.adicionarMovimento({
            ferramenta_id:    mapaIds[m.ferramenta_cod],
            tipo:             m.tipo,
            quantidade:       m.quantidade,
            responsavel:      m.responsavel,
            maquina_destino:  m.maquina_destino,
            observacoes:      m.observacoes,
            previsao_retorno: m.tipo === 'saida' ? retorno.toISOString().split('T')[0] : '',
            // Passa a data de demo diretamente para db.js respeitar
            data_movimento:   dataMovimento.toISOString(),
        });
    }
}

/** Atualiza a data exibida no topbar */
function atualizarDataTopbar() {
    const el = document.getElementById('topbar-date');
    if (!el) return;
    el.textContent = new Date().toLocaleDateString('pt-BR', {
        weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
    });
}

/** Ponto de entrada principal da aplicação */
async function inicializar() {
    // Atualiza a data no topbar
    atualizarDataTopbar();

    // Verifica se é o primeiro uso e popula dados de demonstração
    const primeiroUso = await DB.verificarPrimeiroUso();
    if (primeiroUso) {
        await carregarDadosDemo();
        mostrarToast('Dados de demonstração carregados com sucesso!', 'info', 4000);
    }

    // Aplica tema salvo (ou respeita preferência do sistema)
    const temaSalvo = localStorage.getItem('yamaguchi-tema');
    const temaInicial = temaSalvo || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    aplicarTema(temaInicial);

    // Conecta o botão de toggle do tema
    const btnToggleTema = document.getElementById('btn-theme-toggle');
    if (btnToggleTema) btnToggleTema.addEventListener('click', toggleTema);

    // Registra os eventos de navegação da sidebar
    document.querySelectorAll('.nav-item[data-page]').forEach(item => {
        item.addEventListener('click', () => navegarPara(item.dataset.page));
    });

    // Fecha modal de confirmação ao clicar fora
    document.getElementById('modal-confirm').addEventListener('click', (e) => {
        if (e.target.id === 'modal-confirm') {
            e.target.classList.remove('open');
        }
    });

    // Tecla Esc fecha qualquer modal aberto
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('.modal-overlay.open').forEach(overlay => {
            overlay.classList.remove('open');
        });
    });

    // ---- Lógica do menu mobile (hambúrguer) ----
    const sidebar        = document.getElementById('sidebar');
    const btnHamburger   = document.getElementById('btn-hamburger');
    const sidebarOverlay = document.getElementById('sidebar-overlay');

    /** Abre a sidebar e mostra o overlay */
    function abrirSidebar() {
        sidebar.classList.add('open');
        sidebarOverlay.classList.add('open');
        btnHamburger.setAttribute('aria-expanded', 'true');
    }
    /** Fecha a sidebar e esconde o overlay */
    function fecharSidebar() {
        sidebar.classList.remove('open');
        sidebarOverlay.classList.remove('open');
        btnHamburger.setAttribute('aria-expanded', 'false');
    }

    btnHamburger.addEventListener('click', () => {
        sidebar.classList.contains('open') ? fecharSidebar() : abrirSidebar();
    });
    // Fecha ao clicar no overlay (fora da sidebar)
    sidebarOverlay.addEventListener('click', fecharSidebar);
    // Fecha ao navegar para uma página (evita sidebar aberta após navegar)
    document.querySelectorAll('.nav-item[data-page]').forEach(item => {
        item.addEventListener('click', fecharSidebar);
    });

    // Carrega a página inicial
    navegarPara('dashboard');
}

// Inicializa quando o DOM estiver pronto
document.addEventListener('DOMContentLoaded', inicializar);

// ============================================================
// REGISTRO DO SERVICE WORKER (PWA)
// ============================================================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then(reg => console.log('[PWA] Service Worker registrado:', reg.scope))
            .catch(err => console.warn('[PWA] Falha ao registrar SW:', err));
    });
}
