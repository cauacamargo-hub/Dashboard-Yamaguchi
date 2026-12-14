/**
 * db.js — Camada de abstração do IndexedDB
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Responsável por toda comunicação com o banco de dados local (IndexedDB).
 * Todas as funções retornam Promises para uso com async/await.
 *
 * Object Stores:
 *  - ferramentas: Cadastro de itens do estoque
 *  - movimentos:  Histórico de entradas e saídas
 */

const DB_NAME = 'YamaguchiDB';
const DB_VERSION = 1;

// ============================================================
// CACHE DA CONEXÃO IDB
// ============================================================

// Mantém uma única instância aberta durante toda a sessão,
// evitando o custo de abrir/fechar a conexão a cada operação.
let _dbInstance = null;

/**
 * Abre (ou cria) o banco IndexedDB.
 * Reutiliza a conexão já aberta via cache de sessão.
 * Define os schemas (object stores e índices) na primeira execução.
 * @returns {Promise<IDBDatabase>}
 */
function abrirBanco() {
    // Retorna a conexão em cache se já estiver aberta
    if (_dbInstance) return Promise.resolve(_dbInstance);

    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        // Disparado na criação do banco ou ao incrementar DB_VERSION
        request.onupgradeneeded = (event) => {
            const db = event.target.result;

            // --- Object Store: ferramentas ---
            if (!db.objectStoreNames.contains('ferramentas')) {
                const store = db.createObjectStore('ferramentas', {
                    keyPath: 'id',
                    autoIncrement: true
                });
                // Índice único por código de ferramenta
                store.createIndex('codigo', 'codigo', { unique: true });
                // Índice para filtrar por categoria de máquina
                store.createIndex('categoria', 'categoria', { unique: false });
            }

            // --- Object Store: movimentos ---
            if (!db.objectStoreNames.contains('movimentos')) {
                const store = db.createObjectStore('movimentos', {
                    keyPath: 'id',
                    autoIncrement: true
                });
                // Índices para consultas e filtros de relatório
                store.createIndex('ferramenta_id', 'ferramenta_id', { unique: false });
                store.createIndex('tipo', 'tipo', { unique: false });
                store.createIndex('data_movimento', 'data_movimento', { unique: false });
            }

            // --- Object Store: bi_cache (BI Dashboard Cache) ---
            if (!db.objectStoreNames.contains('bi_cache')) {
                const store = db.createObjectStore('bi_cache', {
                    keyPath: 'id',
                    autoIncrement: true
                });
                store.createIndex('type', 'type', { unique: false });
                store.createIndex('date', 'date', { unique: false });
                store.createIndex('expires_at', 'expires_at', { unique: false });
            }
        };

        request.onsuccess  = (e) => {
            // Armazena em cache e registra limpeza ao fechar
            _dbInstance = e.target.result;
            _dbInstance.onclose = () => { _dbInstance = null; };
            resolve(_dbInstance);
        };
        request.onerror    = (e) => reject(e.target.error);
    });
}

// ============================================================
// OPERAÇÕES DE FERRAMENTAS (CRUD)
// ============================================================

/** Retorna todas as ferramentas cadastradas. */
async function listarFerramentas() {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('ferramentas', 'readonly');
        const request = tx.objectStore('ferramentas').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror   = () => reject(request.error);
    });
}

/** Retorna uma ferramenta pelo seu ID. */
async function obterFerramenta(id) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('ferramentas', 'readonly');
        const request = tx.objectStore('ferramentas').get(Number(id));
        request.onsuccess = () => resolve(request.result);
        request.onerror   = () => reject(request.error);
    });
}

/**
 * Adiciona uma nova ferramenta ao estoque.
 * @param {Object} ferramenta - Dados da ferramenta (sem id e sem data_cadastro)
 * @returns {Promise<number>} ID gerado
 */
async function adicionarFerramenta(ferramenta) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('ferramentas', 'readwrite');
        // Registra a data de cadastro automaticamente
        ferramenta.data_cadastro = new Date().toISOString();
        const request = tx.objectStore('ferramentas').add(ferramenta);
        request.onsuccess = () => resolve(request.result);
        request.onerror   = () => reject(request.error);
    });
}

/**
 * Atualiza os dados de uma ferramenta existente (requer campo `id`).
 * @param {Object} ferramenta - Dados completos com id
 */
async function atualizarFerramenta(ferramenta) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('ferramentas', 'readwrite');
        const request = tx.objectStore('ferramentas').put(ferramenta);
        request.onsuccess = () => resolve(request.result);
        request.onerror   = () => reject(request.error);
    });
}

/**
 * Remove uma ferramenta pelo ID.
 * @param {number} id
 */
async function excluirFerramenta(id) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('ferramentas', 'readwrite');
        const request = tx.objectStore('ferramentas').delete(Number(id));
        request.onsuccess = () => resolve();
        request.onerror   = () => reject(request.error);
    });
}

// ============================================================
// OPERAÇÕES DE MOVIMENTOS
// ============================================================

/**
 * Retorna todos os movimentos, ordenados do mais recente ao mais antigo.
 */
async function listarMovimentos() {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx      = db.transaction('movimentos', 'readonly');
        const request = tx.objectStore('movimentos').getAll();
        request.onsuccess = () => {
            // Ordena por data decrescente (mais recente primeiro)
            const sorted = request.result.sort(
                (a, b) => new Date(b.data_movimento) - new Date(a.data_movimento)
            );
            resolve(sorted);
        };
        request.onerror = () => reject(request.error);
    });
}

/**
 * Registra um novo movimento (entrada ou saída) e atualiza o estoque.
 * Opera em uma única transação para garantir consistência dos dados.
 *
 * @param {Object} movimento - { ferramenta_id, tipo, quantidade, responsavel, maquina_destino, observacoes, previsao_retorno }
 * @returns {Promise<number>} ID do movimento gerado
 * @throws {Error} Se estoque insuficiente ou ferramenta não encontrada
 */
async function adicionarMovimento(movimento) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        // Abre transação cobrindo os dois stores para operação atômica
        const tx = db.transaction(['movimentos', 'ferramentas'], 'readwrite');
        const ferramentasStore = tx.objectStore('ferramentas');
        const movimentosStore  = tx.objectStore('movimentos');

        // Busca a ferramenta para verificar e atualizar o estoque
        const getReq = ferramentasStore.get(Number(movimento.ferramenta_id));

        getReq.onsuccess = () => {
            const ferramenta = getReq.result;

            if (!ferramenta) {
                tx.abort();
                reject(new Error('Ferramenta não encontrada no banco de dados.'));
                return;
            }

            // Valida e ajusta o estoque conforme o tipo de movimento
            if (movimento.tipo === 'entrada') {
                ferramenta.qtd_atual += Number(movimento.quantidade);
            } else {
                // Bloqueia saída se não há quantidade suficiente
                if (ferramenta.qtd_atual < Number(movimento.quantidade)) {
                    tx.abort();
                    reject(new Error(`Estoque insuficiente! Disponível: ${ferramenta.qtd_atual} ${ferramenta.unidade}`));
                    return;
                }
                ferramenta.qtd_atual -= Number(movimento.quantidade);
            }

            // Desnormaliza dados da ferramenta para preservar histórico imutável
            movimento.ferramenta_nome   = ferramenta.nome;
            movimento.ferramenta_codigo = ferramenta.codigo;
            // Usa data fornecida pelo chamador (para dados de demo) ou a data atual
            movimento.data_movimento    = movimento.data_movimento || new Date().toISOString();
            movimento.quantidade        = Number(movimento.quantidade);

            // Persiste a ferramenta com estoque atualizado
            ferramentasStore.put(ferramenta);

            // Persiste o registro do movimento
            const addReq = movimentosStore.add(movimento);
            addReq.onsuccess = () => resolve(addReq.result);
        };

        getReq.onerror = () => reject(getReq.error);
        tx.onerror     = () => reject(tx.error);
    });
}

// ============================================================
// VERIFICAÇÃO DE INTEGRIDADE REFERENCIAL
// ============================================================

/**
 * Conta quantos movimentos estão associados a uma ferramenta.
 * Usado para verificar se é seguro deletar a ferramenta.
 * @param {number} ferramenta_id
 * @returns {Promise<number>} Quantidade de movimentos associados
 */
async function contarMovimentosPorFerramenta(ferramenta_id) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('movimentos', 'readonly');
        const store = tx.objectStore('movimentos');
        const index = store.index('ferramenta_id');
        const request = index.count(Number(ferramenta_id));
        request.onsuccess = () => resolve(request.result);
        request.onerror   = () => reject(request.error);
    });
}

// ============================================================
// BACKUP E RESTAURAÇÃO
// ============================================================

/**
 * Exporta todos os dados do banco como objeto JSON.
 * Usado para gerar backup portátil (.json) para migração entre máquinas.
 * @returns {Promise<Object>} { ferramentas, movimentos, exportado_em, versao }
 */
async function exportarDados() {
    const ferramentas = await listarFerramentas();
    const movimentos  = await listarMovimentos();
    return {
        versao:       '1.0',
        exportado_em: new Date().toISOString(),
        ferramentas,
        movimentos
    };
}

/**
 * Importa dados de um backup JSON, substituindo os dados atuais.
 * ATENÇÃO: Esta operação sobrescreve todos os dados existentes!
 * @param {Object} dados - Objeto gerado por exportarDados()
 */
async function importarDados(dados) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['ferramentas', 'movimentos'], 'readwrite');

        // Limpa os stores antes de importar
        tx.objectStore('ferramentas').clear();
        tx.objectStore('movimentos').clear();

        // Importa cada ferramenta preservando os IDs originais
        (dados.ferramentas || []).forEach(f => tx.objectStore('ferramentas').put(f));

        // Importa cada movimento preservando os IDs originais
        (dados.movimentos || []).forEach(m => tx.objectStore('movimentos').put(m));

        tx.oncomplete = () => resolve();
        tx.onerror    = () => reject(tx.error);
    });
}

/**
 * Verifica se o banco está vazio (primeiro uso da aplicação).
 * @returns {Promise<boolean>} true se não há ferramentas cadastradas
 */
async function verificarPrimeiroUso() {
    const ferramentas = await listarFerramentas();
    return ferramentas.length === 0;
}

// Exporta as funções para uso nos módulos da aplicação
window.DB = {
    listarFerramentas,
    obterFerramenta,
    adicionarFerramenta,
    atualizarFerramenta,
    excluirFerramenta,
    listarMovimentos,
    adicionarMovimento,
    contarMovimentosPorFerramenta,
    exportarDados,
    importarDados,
    verificarPrimeiroUso
};
