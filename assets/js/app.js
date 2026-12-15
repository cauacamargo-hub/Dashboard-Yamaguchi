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
    alertasBadge: 0,
    pageControllers: {},
    carregamento: 0,     // Armazena AbortControllers por página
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
    if (Acesso.sessao()?.papel !== 'encarregado') return;
    // Limpa listeners da página anterior
    limparListenersDaPagina(App.paginaAtual);

    // Atualiza estado global
    App.paginaAtual = pagina;

    // Remove classe ativa de todos os itens de navegação
    document.querySelectorAll('.nav-item').forEach(el => {
        const ativo = el.dataset.page === pagina;
        el.classList.toggle('active', ativo);
        if (ativo) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
    });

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

    return recarregarPagina();
}

function iniciarCarregamento(pagina) {
    const carregamento = ++App.carregamento;
    const sessao = Acesso.sessao();
    return () => Boolean(sessao && sessao === Acesso.sessao() && App.paginaAtual === pagina && App.carregamento === carregamento);
}

function recarregarPagina() {
    if (Acesso.sessao()?.papel !== 'encarregado') return;
    const loaders = {
        dashboard:   () => Dashboard.carregar(),
        ferramentas: () => Ferramentas.carregar(),
        emuso:       () => EmUso.carregar(),
        movimentos:  () => Movimentos.carregar(),
        bi:          () => DashboardBI.carregar(),
        relatorios:  () => Relatorios.carregar(),
    };
    return loaders[App.paginaAtual]?.();
}

let canalInventario;
try {
    canalInventario = new BroadcastChannel('yamaguchi-inventario');
    canalInventario.onmessage = ({ data }) => {
        if (data?.acesso) return TelaAcesso.reavaliar();
        if (data?.restaurado) TelaAcesso.fecharAcoes();
        return atualizarInventarioVisivel();
    };
} catch {
    // O IndexedDB também funciona em navegadores sem BroadcastChannel.
}

let versaoIndicadores = 0;

async function atualizarInventarioVisivel() {
    const sessao = Acesso.sessao();
    if (sessao?.papel !== 'encarregado') return;
    const versao = ++versaoIndicadores;
    await recarregarPagina();
    if (App.paginaAtual === 'dashboard' || sessao !== Acesso.sessao()) return;
    try {
        const { ferramentas, movimentos } = await DB.lerInventario();
        if (versao !== versaoIndicadores || sessao !== Acesso.sessao()) return;
        atualizarBadgeSidebar(ferramentas);
        EmUso.atualizarBadge(EmUso.calcularEmCampo(movimentos).length);
    } catch (err) {
        mostrarErroGranular(err, 'indicadores-estoque');
    }
}

function inventarioAlterado(restaurado = false) {
    canalInventario?.postMessage({ restaurado });
    return atualizarInventarioVisivel();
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
    const dialogo = [...document.querySelectorAll('dialog[open]')].at(-1);
    const avisos = dialogo || document.getElementById('avisos-painel');
    const anuncio = avisos.querySelector(tipo === 'error' || tipo === 'warning'
        ? '[data-toast-erro]'
        : '[data-toast-status]');
    if (anuncio.textContent === mensagem) {
        anuncio.textContent = '';
        requestAnimationFrame(() => { anuncio.textContent = mensagem; });
    } else {
        anuncio.textContent = mensagem;
    }

    let container = document.getElementById('toast-container');
    if (dialogo) {
        container = dialogo.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            container.setAttribute('aria-hidden', 'true');
            dialogo.appendChild(container);
        }
    }

    const icones = {
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>`,
        error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
        warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
        info:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    };

    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;
    toast.innerHTML = `<span class="toast-icon">${icones[tipo] || icones.info}</span><span></span>`;
    toast.lastElementChild.textContent = mensagem;
    container.appendChild(toast);

    // Remove o toast após a duração especificada
    setTimeout(() => {
        toast.classList.add('toast-out');
        setTimeout(() => toast.remove(), 320);
    }, duracao);
}

/** Atualiza os controles sem tirar o foco de quem navega entre páginas. */
function renderizarPaginacao(elemento, { pagina, porPagina, total, irPara, mostrarPaginaUnica = true }) {
    const ultima = Math.ceil(total / porPagina);
    const foco = elemento.contains(document.activeElement) ? document.activeElement : null;
    if (!ultima || (ultima === 1 && !mostrarPaginaUnica)) {
        elemento.hidden = true;
        elemento.replaceChildren();
        return;
    }

    const intervalo = document.createElement('span');
    intervalo.textContent = `Exibindo ${(pagina - 1) * porPagina + 1}–${Math.min(pagina * porPagina, total)} de ${total}`;
    const controles = document.createElement('div');
    controles.className = 'pagination-btns';
    const adicionarBotao = (destino, texto, acao = 'pagina') => {
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'page-btn';
        botao.dataset.acao = acao;
        if (acao === 'pagina') {
            botao.dataset.pagina = destino;
            botao.setAttribute('aria-label', `Página ${destino}`);
            if (destino === pagina) {
                botao.classList.add('active');
                botao.setAttribute('aria-current', 'page');
            }
        }
        botao.textContent = texto;
        botao.disabled = destino < 1 || destino > ultima;
        botao.addEventListener('click', () => irPara(destino));
        controles.appendChild(botao);
    };

    adicionarBotao(pagina - 1, '‹ Anterior', 'anterior');
    const numeros = new Set([1]);
    for (let numero = Math.max(1, pagina - 2); numero <= Math.min(ultima, pagina + 2); numero++) {
        numeros.add(numero);
    }
    numeros.add(ultima);
    let anterior = 0;
    for (const numero of numeros) {
        if (numero - anterior > 1) {
            const separador = document.createElement('span');
            separador.textContent = '…';
            separador.setAttribute('aria-hidden', 'true');
            controles.appendChild(separador);
        }
        adicionarBotao(numero, numero);
        anterior = numero;
    }
    adicionarBotao(pagina + 1, 'Próximo ›', 'proximo');
    elemento.hidden = false;
    elemento.replaceChildren(intervalo, controles);

    if (foco) {
        const acao = foco.dataset.acao;
        const equivalente = [...controles.querySelectorAll('button:enabled')].find(botao =>
            botao.dataset.acao === acao && botao.dataset.pagina === foco.dataset.pagina
        );
        (equivalente || controles.querySelector('[aria-current]')).focus();
    }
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
    const overlay = document.getElementById('modal-input-texto');
    const field = document.getElementById('modal-input-field');
    document.getElementById('modal-input-title').textContent = titulo;
    document.getElementById('modal-input-label').textContent = instrucao;
    field.value = '';
    field.placeholder = placeholder;
    return abrirDialogo(overlay, {
        confirmar: document.getElementById('modal-input-ok'),
        cancelar: document.getElementById('modal-input-cancel'),
        campo: field,
    });
}

/** Retorna true ao confirmar, ou false ao cancelar. */
function confirmar(titulo, mensagem, txtConfirmar = 'Confirmar', copia, limiteQuantidade) {
    const overlay = document.getElementById('modal-confirm');
    if (overlay.open) return Promise.resolve(false);
    const botao = document.getElementById('confirm-btn');
    const backup = document.getElementById('confirm-backup');
    document.getElementById('confirm-title').textContent = titulo;
    document.getElementById('confirm-msg').textContent = mensagem;
    botao.textContent = txtConfirmar;
    const verificar = document.getElementById('confirm-verificar');
    const status = document.getElementById('confirm-backup-status');
    backup.hidden = !copia;
    verificar.hidden = !copia;
    status.hidden = !copia;
    status.textContent = '';
    const verificacao = document.getElementById('confirm-backup-verificado');
    verificacao.value = '';
    verificar.onclick = () => verificacao.click();
    const grupoQuantidade = document.getElementById('confirm-quantidade');
    const quantidade = document.getElementById('confirm-quantidade-valor');
    const referencia = document.getElementById('confirm-referencia');
    grupoQuantidade.hidden = limiteQuantidade === undefined;
    quantidade.max = limiteQuantidade ?? '';
    quantidade.value = limiteQuantidade ?? '';
    referencia.value = '';
    const conferirQuantidade = () => {
        botao.disabled = !quantidade.value || !quantidade.validity.valid || !referencia.value.trim();
    };
    quantidade.oninput = referencia.oninput = limiteQuantidade === undefined ? null : conferirQuantidade;
    botao.disabled = Boolean(copia);
    if (limiteQuantidade !== undefined) conferirQuantidade();
    let verificarVersao = 0;
    verificacao.onchange = async () => {
        const versao = ++verificarVersao;
        const arquivo = verificacao.files[0];
        verificacao.value = '';
        botao.disabled = true;
        let igual = false;
        try {
            igual = Boolean(arquivo && copia && await arquivo.text() === copia.texto);
        } catch {
            // Arquivo ilegível não permite sobrescrever o inventário.
        }
        if (versao !== verificarVersao || !overlay.open) return;
        botao.disabled = !igual;
        status.textContent = igual ? 'Cópia do inventário atual conferida.' :
            'O arquivo não corresponde à cópia atual. Baixe e selecione novamente o JSON salvo.';
    };
    backup.onclick = copia ? () => {
        try {
            baixarArquivo(new Blob([copia.texto], { type: 'application/json' }), copia.nome);
            if (botao.disabled) status.textContent = 'Após salvar, selecione o arquivo em Conferir arquivo salvo.';
        } catch (err) {
            mostrarErroGranular(err, 'relatorios-exportar-json');
        }
    } : null;
    return abrirDialogo(overlay, {
        confirmar: botao, cancelar: document.getElementById('confirm-cancel'),
    }).then(ok => ok && limiteQuantidade !== undefined
        ? { quantidade: quantidade.valueAsNumber, referencia: referencia.value }
        : ok).finally(() => {
        verificarVersao++;
        backup.onclick = null;
        verificar.onclick = verificacao.onchange = quantidade.oninput = referencia.oninput = null;
    });
}

function abrirDialogo(dialogo, { confirmar, cancelar, campo }) {
    if (dialogo.open) return Promise.resolve(false);
    dialogo.showModal();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    return new Promise(resolve => {
        let resposta = campo ? null : false;
        const resolver = () => {
            listeners.abort();
            campo?.setCustomValidity('');
            resolve(resposta);
        };
        // O evento close pode aguardar a próxima renderização em uma aba em segundo plano.
        const fechar = () => {
            dialogo.close();
            resolver();
        };
        const concluir = () => {
            if (campo && !campo.value.trim()) {
                campo.setCustomValidity('Informe o nome do responsável.');
                campo.reportValidity();
                return;
            }
            resposta = campo ? campo.value.trim() : true;
            fechar();
        };
        confirmar.addEventListener('click', concluir, options);
        cancelar.addEventListener('click', fechar, options);
        dialogo.addEventListener('click', e => {
            if (e.target === dialogo) fechar();
        }, options);
        dialogo.addEventListener('keydown', e => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                fechar();
            }
        }, options);
        campo?.addEventListener('input', () => campo.setCustomValidity(''), options);
        campo?.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                concluir();
            }
        }, options);
        dialogo.addEventListener('close', () => { if (!dialogo.open) resolver(); }, options);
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
    } else if (erro?.name === 'ConstraintError') {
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
    } else if (erro?.name === 'QuotaExceededError') {
        categorizado = {
            mensagem: 'Espaço de armazenamento cheio. Limpe dados antigos.',
            tipo: 'error',
            detalhes: 'IndexedDB cheio'
        };
    } else if (erro?.name === 'SecurityError' || erro?.name === 'NotAllowedError') {
        categorizado = {
            mensagem: 'Permissão negada. Verifique as configurações.',
            tipo: 'error',
            detalhes: 'Problema de acesso'
        };
    } else if (erro?.name === 'Error' && erro.message) {
        categorizado.mensagem = erro.message;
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
    document.getElementById('btn-theme-toggle')?.setAttribute('aria-pressed', String(tema === 'dark'));
    try {
        localStorage.setItem('yamaguchi-tema', tema);
    } catch {
        // A preferência ainda é aplicada nesta aba.
    }
}

/** Alterna entre modo claro e escuro */
function toggleTema() {
    const atual = document.documentElement.getAttribute('data-theme') || 'light';
    aplicarTema(atual === 'dark' ? 'light' : 'dark');
    if (['dashboard', 'bi'].includes(App.paginaAtual)) recarregarPagina();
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
    return new Date(dataCalendarioISO(iso) ? `${iso}T00:00:00` : iso).toLocaleDateString('pt-BR');
}

/** Data local para comparar com campos de calendário (YYYY-MM-DD). */
function dataLocalISO(date = new Date()) {
    const ano = String(date.getFullYear()).padStart(4, '0');
    const mes = String(date.getMonth() + 1).padStart(2, '0');
    const dia = String(date.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function celulaCSV(valor) {
    let texto = String(valor ?? '');
    if (typeof valor === 'string' && /^(?:[\t\r\n]|[\s\u200B]*[=+@\-＝＋＠－])/.test(texto)) {
        texto = "'" + texto;
    }
    return `"${texto.replace(/"/g, '""')}"`;
}

function baixarArquivo(blob, nome) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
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

function rotuloMovimento({ tipo, natureza }) {
    return { reposicao: 'Reposição', devolucao: 'Devolução', ajuste: 'Ajuste' }[natureza]
        || (tipo === 'entrada' ? 'Entrada' : 'Saída');
}

function preencherBadgeMovimento(badge, movimento) {
    const entrada = movimento.tipo === 'entrada';
    badge.classList.add(entrada ? 'badge-entrada' : 'badge-saida');
    badge.append(rotuloMovimento(movimento));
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
    badge.closest('button').setAttribute('aria-label', criticos
        ? `Visão Geral, ${criticos} ${criticos === 1 ? 'alerta de estoque' : 'alertas de estoque'}`
        : 'Visão Geral');
    App.alertasBadge = criticos;
}

// ============================================================
// INICIALIZAÇÃO E DADOS DE DEMONSTRAÇÃO
// ============================================================

/** Popula o banco com dados fictícios para demonstração */
function inicializarDados() {
    const agora = new Date();
    const movimentos = DEMO_MOVIMENTOS_OFFSET.map(({ dias, ...movimento }) => {
        const data = new Date(agora);
        data.setDate(data.getDate() + dias);
        data.setHours(6 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 60), 0, 0);
        if (data > agora) data.setTime(agora.getTime());
        const retorno = new Date(data);
        retorno.setDate(retorno.getDate() + 5);
        return {
            ...movimento,
            data_movimento: data.toISOString(),
            previsao_retorno: movimento.tipo === 'saida' ? dataLocalISO(retorno) : '',
        };
    });
    return DB.inicializarInventario(DEMO_FERRAMENTAS, movimentos);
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
    document.querySelectorAll('.marca-yamaguchi img').forEach(imagem => {
        const ocultarImagem = () => { imagem.hidden = true; };
        imagem.addEventListener('error', ocultarImagem, { once: true });
        if (imagem.complete && imagem.naturalWidth === 0) ocultarImagem();
    });

    // Atualiza a data no topbar
    atualizarDataTopbar();

    let temaSalvo;
    try {
        temaSalvo = localStorage.getItem('yamaguchi-tema');
    } catch {
        // A preferência do sistema funciona sem armazenamento local.
    }
    const temaInicial = temaSalvo || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    aplicarTema(temaInicial);

    // Conecta o botão de toggle do tema
    const btnToggleTema = document.getElementById('btn-theme-toggle');
    if (btnToggleTema) btnToggleTema.addEventListener('click', toggleTema);

    // ---- Lógica do menu mobile (hambúrguer) ----
    const sidebar        = document.getElementById('sidebar');
    const btnHamburger   = document.getElementById('btn-hamburger');
    const sidebarOverlay = document.getElementById('sidebar-overlay');
    const main = document.querySelector('main');
    const atalho = document.getElementById('skip-content');
    const mobile = window.matchMedia('(max-width: 680px)');

    function definirMenuAberto(aberto) {
        sidebar.classList.toggle('open', aberto);
        sidebarOverlay.classList.toggle('open', aberto);
        btnHamburger.setAttribute('aria-expanded', String(aberto));
        main.inert = aberto;
        atalho.inert = aberto;
    }

    btnHamburger.addEventListener('click', () => {
        if (mobile.matches) definirMenuAberto(!sidebar.classList.contains('open'));
    });
    sidebarOverlay.addEventListener('click', () => {
        definirMenuAberto(false);
        btnHamburger.focus();
    });
    mobile.addEventListener('change', () => definirMenuAberto(false));
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && sidebar.classList.contains('open') && !document.querySelector('dialog[open]')) {
            definirMenuAberto(false);
            btnHamburger.focus();
        }
    });

    document.querySelectorAll('.nav-item[data-page]').forEach(item => {
        item.addEventListener('click', () => {
            definirMenuAberto(false);
            navegarPara(item.dataset.page);
            const titulo = document.getElementById('topbar-title');
            titulo.focus();
            if (document.activeElement !== titulo) {
                requestAnimationFrame(() => {
                    if (Acesso.sessao() && !main.inert && App.paginaAtual === item.dataset.page) titulo.focus();
                });
            }
        });
    });
    const demonstracao = document.getElementById('btn-demonstracao');
    demonstracao.addEventListener('click', async () => {
        if (!Acesso.podeGravar() || demonstracao.disabled) return;
        const sessao = Acesso.sessao();
        demonstracao.disabled = true;
        try {
            const carregou = await inicializarDados();
            if (sessao !== Acesso.sessao()) return;
            mostrarToast(carregou ? 'Dados de demonstração carregados.' : 'Use uma base nova para carregar a demonstração.', carregou ? 'success' : 'warning');
            if (carregou) await inventarioAlterado();
        } catch (err) {
            if (sessao === Acesso.sessao()) mostrarToast(err.message, 'error');
        } finally {
            demonstracao.disabled = false;
        }
    });
    await TelaAcesso.iniciar();
}

// Inicializa quando o DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
    inicializar().catch(err => {
        document.getElementById('acesso-erro').textContent = err.message || 'Não foi possível inicializar o painel.';
    });
});

// ============================================================
// REGISTRO DO SERVICE WORKER (PWA)
// ============================================================
if ('serviceWorker' in navigator && ['http:', 'https:'].includes(location.protocol)) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then(reg => console.log('[PWA] Service Worker registrado:', reg.scope))
            .catch(err => console.warn('[PWA] Falha ao registrar SW:', err));
    });
}
