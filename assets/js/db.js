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
// Faz as versões anteriores fecharem a conexão antes de aplicar as regras do piloto.
const DB_VERSION = 5;
const CHAVE_REVISAO = 'revisaoInventario';
const VERSAO_BACKUP = '1.1';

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

            if (!db.objectStoreNames.contains('configuracoes')) {
                db.createObjectStore('configuracoes');
            }
            if (event.oldVersion < 5) {
                event.target.transaction.objectStore('movimentos').createIndex('referencia', 'referencia', { unique: true });
            }
        };

        request.onsuccess  = (e) => {
            // Armazena em cache e registra limpeza ao fechar
            _dbInstance = e.target.result;
            const instancia = _dbInstance;
            instancia.onclose = () => { _dbInstance = null; };
            instancia.onversionchange = () => {
                instancia.close();
                _dbInstance = null;
            };
            resolve(_dbInstance);
        };
        request.onerror    = (e) => reject(e.target.error);
        request.onblocked  = () => reject(new Error('Feche as outras abas do painel e recarregue para atualizar o banco.'));
    });
}

// ============================================================
// OPERAÇÕES DE FERRAMENTAS (CRUD)
// ============================================================

/** Resolve após o commit e propaga a causa de um aborto. */
async function executarTransacao(stores, modo, executar) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, modo);
        let obterResultado;
        let falha;
        tx.oncomplete = () => {
            try {
                resolve(obterResultado?.());
            } catch (err) {
                reject(err);
            }
        };
        tx.onabort = () => reject(falha || tx.error || new Error('Operação interrompida no banco de dados.'));
        const executarComSeguranca = operacao => {
            try {
                operacao();
            } catch (err) {
                falha = err;
                tx.abort();
            }
        };
        executarComSeguranca(() => executar(tx, resultado => { obterResultado = resultado; }, executarComSeguranca));
    });
}

/** Serializa autorização, revisão e alteração do inventário na mesma transação. */
function gravarInventario(stores, operacao, revisaoEsperada) {
    const sessao = Acesso.sessao();
    return executarTransacao([...stores, 'configuracoes'], 'readwrite', (tx, resultado, executar) => {
        const config = tx.objectStore('configuracoes');
        const acesso = config.get(Acesso.CHAVE);
        const revisao = config.get(CHAVE_REVISAO);
        revisao.onsuccess = () => executar(() => {
            const controle = acesso.result;
            const horarioAnterior = controle?.ultimoHorarioVisto;
            const erro = Acesso.erroGravacao(controle, sessao);
            if (controle?.ultimoHorarioVisto !== horarioAnterior) config.put(controle, Acesso.CHAVE);
            if (erro) {
                // Mantém a observação do relógio mesmo quando a operação é recusada.
                resultado(() => { throw new Error(erro); });
                return;
            }
            const atual = revisao.result ?? 0;
            if (revisaoEsperada !== undefined && revisaoEsperada !== atual) {
                throw new Error('O inventário mudou. Baixe e confirme um novo backup antes de restaurar.');
            }
            operacao(tx, resultado, executar);
            config.put(atual + 1, CHAVE_REVISAO);
        });
    });
}

/** Retorna todas as ferramentas cadastradas. */
function listarFerramentas() {
    return executarTransacao('ferramentas', 'readonly', (tx, resultado) => {
        const request = tx.objectStore('ferramentas').getAll();
        resultado(() => request.result);
    });
}

/** Retorna uma ferramenta pelo seu ID. */
function obterFerramenta(id) {
    return executarTransacao('ferramentas', 'readonly', (tx, resultado) => {
        const request = tx.objectStore('ferramentas').get(Number(id));
        resultado(() => request.result);
    });
}

function adicionarFerramenta(ferramenta) {
    validarSaldos(ferramenta);
    return gravarInventario(['ferramentas'], (tx, resultado) => {
        const request = tx.objectStore('ferramentas').add({
            ...ferramenta, data_cadastro: new Date().toISOString(),
        });
        resultado(() => request.result);
    });
}

function validarSaldos({ qtd_atual, qtd_minima }) {
    if (![qtd_atual, qtd_minima].every(valor => Number.isSafeInteger(valor) && valor >= 0)) {
        throw new Error('As quantidades de estoque devem ser inteiros não negativos.');
    }
}

/** Aplica os campos editados à versão atual do registro. */
function atualizarFerramenta(original, alteracoes, ajuste) {
    return gravarInventario(['ferramentas', 'movimentos'], (tx, resultado, executar) => {
        const store = tx.objectStore('ferramentas');
        const request = store.get(original.id);
        const movimentos = tx.objectStore('movimentos');
        const historico = movimentos.index('ferramenta_id').getAll(original.id);
        historico.onsuccess = () => executar(() => {
            const atual = request.result;
            verificarIdentidadeFerramenta(atual, original);
            if (Object.keys(alteracoes).some(campo => atual[campo] !== original[campo])) {
                throw new Error('A ferramenta foi alterada em outra tela. Reabra o cadastro para editar os dados atuais.');
            }
            const registro = { ...atual, ...alteracoes };
            validarSaldos(registro);
            if (registro.unidade !== atual.unidade && calcularSaidasAbertas(ordenarMovimentos(historico.result)).length) {
                throw new Error('Encerre as retiradas em aberto antes de alterar a unidade.');
            }
            const delta = registro.qtd_atual - atual.qtd_atual;
            if (delta) {
                if (!ajuste?.responsavel?.trim() || !ajuste?.motivo?.trim()) {
                    throw new Error('Informe o responsável e o motivo do ajuste.');
                }
                movimentos.add({
                    ferramenta_id: atual.id, ferramenta_codigo: registro.codigo, ferramenta_nome: registro.nome,
                    natureza: 'ajuste', tipo: delta > 0 ? 'entrada' : 'saida', quantidade: Math.abs(delta),
                    saldo_anterior: atual.qtd_atual, saldo_novo: registro.qtd_atual,
                    responsavel: ajuste.responsavel.trim(), observacoes: ajuste.motivo.trim(),
                    data_movimento: new Date().toISOString(),
                });
            }
            const gravacao = store.put(registro);
            resultado(() => gravacao.result);
        });
    });
}

function verificarIdentidadeFerramenta(atual, original) {
    if (!atual || (original && atual.data_cadastro !== original.data_cadastro)) {
        throw new Error('Ferramenta não encontrada no banco de dados.');
    }
}

function excluirFerramenta(original, historicoConfirmado) {
    return gravarInventario(['ferramentas', 'movimentos'], (tx, resultado, executar) => {
        const store = tx.objectStore('ferramentas');
        const ferramenta = store.get(original.id);
        const historico = tx.objectStore('movimentos').index('ferramenta_id').getAll(original.id);
        historico.onsuccess = () => executar(() => {
            verificarIdentidadeFerramenta(ferramenta.result, original);
            if (calcularSaidasAbertas(ordenarMovimentos(historico.result)).length) {
                throw new Error('Encerre as saídas em aberto em Em Uso antes de excluir a ferramenta.');
            }
            if (historico.result.length && !historicoConfirmado) {
                throw new Error('Foram registrados movimentos para esta ferramenta. Confirme a exclusão novamente.');
            }
            store.delete(original.id);
        });
    });
}

function listarMovimentos(limite) {
    if (limite === undefined) {
        return executarTransacao('movimentos', 'readonly', (tx, resultado) => {
            const request = tx.objectStore('movimentos').getAll();
            resultado(() => ordenarMovimentos(request.result));
        });
    }
    return executarTransacao('movimentos', 'readonly', (tx, resultado) => {
        const movimentos = [];
        const request = tx.objectStore('movimentos').index('data_movimento').openCursor(null, 'prev');
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || movimentos.length >= limite) return;
            movimentos.push(cursor.value);
            if (movimentos.length < limite) cursor.continue();
        };
        resultado(() => movimentos);
    });
}

function ordenarMovimentos(movimentos) {
    // Os timestamps gravados pelo painel são ISO em UTC.
    return movimentos.sort((a, b) => {
        if (a.data_movimento === b.data_movimento) return b.id - a.id;
        return a.data_movimento > b.data_movimento ? -1 : 1;
    });
}

// A fila antiga interpreta registros legados. Devoluções novas têm vínculo explícito.
function calcularSaidasAbertas(movimentos) {
    const filas = new Map();
    const retiradas = new Map();
    for (let i = movimentos.length - 1; i >= 0; i--) {
        const movimento = movimentos[i];
        if (movimento.natureza && movimento.natureza !== 'retirada') continue;
        const id = movimento.ferramenta_id;
        if (!filas.has(id)) filas.set(id, { saidas: [], primeiraAberta: 0 });
        const fila = filas.get(id);

        if (movimento.tipo === 'saida') {
            const saida = { ...movimento };
            retiradas.set(saida.id, saida);
            if (!saida.natureza) fila.saidas.push(saida);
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

    // Devoluções explícitas são causais, mesmo quando o relógio retrocede.
    for (const movimento of movimentos) {
        if (movimento.natureza !== 'devolucao') continue;
        const saida = retiradas.get(movimento.saida_id);
        if (saida?.ferramenta_id === movimento.ferramenta_id) saida.quantidade -= movimento.quantidade;
    }
    return ordenarMovimentos([...retiradas.values()].filter(saida => saida.quantidade > 0)).reverse();
}

function prepararMovimento(movimento) {
    const quantidade = Number(movimento.quantidade);
    const ferramenta_id = Number(movimento.ferramenta_id);
    const data_movimento = movimento.data_movimento ?? new Date().toISOString();
    if (!Number.isSafeInteger(ferramenta_id) || ferramenta_id < 1) throw new Error('Selecione uma ferramenta.');
    if (!Number.isSafeInteger(quantidade) || quantidade < 1) throw new Error('Informe uma quantidade inteira positiva.');
    if (!['entrada', 'saida'].includes(movimento.tipo)) throw new Error('Tipo de movimento inválido.');
    if (typeof movimento.responsavel !== 'string' || !movimento.responsavel.trim()) {
        throw new Error('Informe o nome do responsável.');
    }
    if (!dataHoraISO(data_movimento)) throw new Error('Data do movimento inválida.');
    const previsao = movimento.previsao_retorno;
    if (previsao !== undefined && previsao !== '' && !dataCalendarioISO(previsao)) {
        throw new Error('Previsão de retorno inválida.');
    }
    return { ...movimento, ferramenta_id, quantidade, data_movimento };
}

function registrarMovimentoNosStores(ferramentas, movimentos, ferramenta, movimento) {
    const saldo = ferramenta.qtd_atual;
    const novoSaldo = saldo + (movimento.tipo === 'entrada' ? movimento.quantidade : -movimento.quantidade);
    if (novoSaldo < 0) throw new Error(`Estoque insuficiente! Disponível: ${saldo} ${ferramenta.unidade}`);
    validarSaldos({ ...ferramenta, qtd_atual: novoSaldo });
    ferramentas.put({ ...ferramenta, qtd_atual: novoSaldo });
    return movimentos.add({
        ...movimento, ferramenta_nome: ferramenta.nome, ferramenta_codigo: ferramenta.codigo,
    });
}

/** Registra o movimento e atualiza o estoque na mesma transação. */
function adicionarMovimento(dados, { ferramentaOriginal, ultimoMovimentoId } = {}) {
    const { referencia, saida_id, ...campos } = dados;
    const natureza = saida_id === undefined ? (dados.tipo === 'saida' ? 'retirada' : 'reposicao') : 'devolucao';
    const movimento = prepararMovimento({ ...campos, natureza });
    if (referencia !== undefined) {
        movimento.referencia = normalizarReferencia(referencia);
        if (!movimento.referencia || movimento.referencia.length > 80) throw new Error('Informe uma referência de até 80 caracteres.');
    }
    if (natureza === 'devolucao') {
        if (movimento.tipo !== 'entrada' || !Number.isSafeInteger(saida_id) || saida_id < 1) {
            throw new Error('Selecione uma retirada válida para devolver.');
        }
        movimento.saida_id = saida_id;
    }
    return gravarInventario(['movimentos', 'ferramentas'], (tx, resultado, executar) => {
        const ferramentas = tx.objectStore('ferramentas');
        const movimentos = tx.objectStore('movimentos');
        const ferramenta = ferramentas.get(movimento.ferramenta_id);
        const gravar = () => {
            verificarIdentidadeFerramenta(ferramenta.result, ferramentaOriginal);
            const request = registrarMovimentoNosStores(ferramentas, movimentos, ferramenta.result, movimento);
            resultado(() => request.result);
        };
        const conferirRetirada = () => {
            if (natureza !== 'devolucao') return gravar();
            const historico = movimentos.index('ferramenta_id').getAll(movimento.ferramenta_id);
            historico.onsuccess = () => executar(() => {
                const registros = historico.result;
                if (ultimoMovimentoId !== undefined && registros.at(-1)?.id !== ultimoMovimentoId) {
                    throw new Error('Os movimentos desta ferramenta mudaram. Confira as saídas em aberto antes de devolver.');
                }
                const aberta = calcularSaidasAbertas(ordenarMovimentos(registros)).find(saida => saida.id === saida_id);
                if (!aberta || movimento.quantidade > aberta.quantidade) {
                    throw new Error('A quantidade excede o saldo pendente da retirada selecionada.');
                }
                gravar();
            });
        };
        if (!movimento.referencia) {
            ferramenta.onsuccess = () => executar(conferirRetirada);
            return;
        }
        const existente = movimentos.index('referencia').get(movimento.referencia);
        existente.onsuccess = () => executar(() => {
            if (existente.result) throw new Error('Esta referência já foi registrada. Confira o movimento no histórico.');
            conferirRetirada();
        });
    });
}

function normalizarReferencia(referencia) {
    return typeof referencia === 'string' ? referencia.trim().normalize('NFKC').toUpperCase() : '';
}

function contarMovimentosPorFerramenta(id) {
    return executarTransacao('movimentos', 'readonly', (tx, resultado) => {
        const request = tx.objectStore('movimentos').index('ferramenta_id').count(Number(id));
        resultado(() => request.result);
    });
}

function lerInventario(comRevisao = false) {
    const stores = comRevisao ? ['ferramentas', 'movimentos', 'configuracoes'] : ['ferramentas', 'movimentos'];
    return executarTransacao(stores, 'readonly', (tx, resultado) => {
        const ferramentas = tx.objectStore('ferramentas').getAll();
        const movimentos = tx.objectStore('movimentos').getAll();
        const revisao = comRevisao ? tx.objectStore('configuracoes').get(CHAVE_REVISAO) : null;
        resultado(() => ({
            ...(revisao && { revisao: revisao.result ?? 0 }),
            ferramentas: ferramentas.result,
            movimentos: ordenarMovimentos(movimentos.result),
        }));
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
function montarBackup({ ferramentas, movimentos }) {
    return { versao: VERSAO_BACKUP, exportado_em: new Date().toISOString(), ferramentas, movimentos };
}

async function exportarDados() {
    return montarBackup(await lerInventario());
}

async function prepararRestauracao() {
    const inventario = await lerInventario(true);
    return { revisao: inventario.revisao, backup: montarBackup(inventario) };
}

function dataHoraISO(valor) {
    return typeof valor === 'string' && Number.isFinite(Date.parse(valor))
        && new Date(valor).toISOString() === valor;
}

function dataCalendarioISO(valor) {
    return typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)
        && !valor.startsWith('0000') && dataHoraISO(`${valor}T00:00:00.000Z`);
}

function validarCamposBackup(registro, caminho, campos) {
    if (!registro || typeof registro !== 'object' || Array.isArray(registro)) {
        throw new Error(`Backup inválido em ${caminho}. Era esperado um objeto.`);
    }
    for (const [campo, validar] of Object.entries(campos)) {
        if (!validar(registro[campo])) {
            throw new Error(`Backup inválido em ${caminho}.${campo}. Confira o valor desse campo.`);
        }
    }
}

function validarBackup(dados) {
    const texto = valor => typeof valor === 'string' && valor.trim() !== '';
    const textoOpcional = valor => valor === undefined || typeof valor === 'string';
    const saldo = valor => Number.isSafeInteger(valor) && valor >= 0;
    const inteiroPositivo = valor => Number.isSafeInteger(valor) && valor > 0;
    const dataOpcional = valor => valor === undefined || valor === '' || dataCalendarioISO(valor);

    validarCamposBackup(dados, 'backup', {
        versao: valor => [VERSAO_BACKUP, '1.0'].includes(valor),
        exportado_em: dataHoraISO,
        ferramentas: Array.isArray,
        movimentos: Array.isArray,
    });

    const camposFerramenta = {
        id: inteiroPositivo,
        codigo: texto,
        nome: texto,
        categoria: valor => typeof valor === 'string' && Object.prototype.hasOwnProperty.call(CATEGORIAS, valor),
        tipo: valor => typeof valor === 'string' && Object.prototype.hasOwnProperty.call(TIPOS, valor),
        unidade: valor => ['un', 'litro', 'kg', 'm'].includes(valor),
        qtd_minima: saldo,
        qtd_atual: saldo,
        data_cadastro: dataHoraISO,
        fornecedor: textoOpcional,
        observacoes: textoOpcional,
        custo_unitario: valor => valor === undefined || valor === null || (Number.isFinite(valor) && valor >= 0),
    };
    const camposMovimento = {
        id: inteiroPositivo,
        ferramenta_id: inteiroPositivo,
        ferramenta_nome: texto,
        ferramenta_codigo: texto,
        tipo: valor => valor === 'entrada' || valor === 'saida',
        quantidade: inteiroPositivo,
        responsavel: texto,
        data_movimento: dataHoraISO,
        maquina_destino: textoOpcional,
        observacoes: textoOpcional,
        previsao_retorno: dataOpcional,
    };

    const idsFerramentas = new Set();
    const codigos = new Set();
    let maiorIdFerramenta = 0;
    dados.ferramentas.forEach((ferramenta, i) => {
        const caminho = `ferramentas[${i}]`;
        validarCamposBackup(ferramenta, caminho, camposFerramenta);
        if (idsFerramentas.has(ferramenta.id)) throw new Error(`Backup inválido em ${caminho}.id. ID repetido.`);
        if (codigos.has(ferramenta.codigo)) throw new Error(`Backup inválido em ${caminho}.codigo. Código repetido.`);
        idsFerramentas.add(ferramenta.id);
        codigos.add(ferramenta.codigo);
        maiorIdFerramenta = Math.max(maiorIdFerramenta, ferramenta.id);
    });

    const idsMovimentos = new Set();
    const referencias = new Set();
    const registrosPorId = new Map();
    const devolvidoPorSaida = new Map();
    let maiorIdHistorico = 0;
    let movimentosSemFerramenta = 0;
    dados.movimentos.forEach((movimento, i) => {
        const caminho = `movimentos[${i}]`;
        validarCamposBackup(movimento, caminho, camposMovimento);
        const { natureza, referencia, saida_id, saldo_anterior, saldo_novo } = movimento;
        const tipoValido = natureza === undefined || natureza === 'ajuste'
            || natureza === (movimento.tipo === 'saida' ? 'retirada' : 'reposicao')
            || (natureza === 'devolucao' && movimento.tipo === 'entrada' && inteiroPositivo(saida_id));
        if (!tipoValido || (natureza !== 'devolucao' && saida_id !== undefined)) {
            throw new Error('Natureza ou vínculo de movimento inválido no backup.');
        }
        if (natureza === 'ajuste' && (!saldo(saldo_anterior) || !saldo(saldo_novo)
            || !texto(movimento.observacoes) || saldo_novo - saldo_anterior !==
            (movimento.tipo === 'entrada' ? movimento.quantidade : -movimento.quantidade))) {
            throw new Error('Ajuste inconsistente no backup.');
        }
        if (referencia !== undefined) {
            if (!texto(referencia) || referencia.length > 80 || referencia !== normalizarReferencia(referencia)
                || referencias.has(referencia)) throw new Error('Referência inválida ou repetida no backup.');
            referencias.add(referencia);
        }
        if (idsMovimentos.has(movimento.id)) throw new Error(`Backup inválido em ${caminho}.id. ID repetido.`);
        idsMovimentos.add(movimento.id);
        registrosPorId.set(movimento.id, movimento);
        if (!idsFerramentas.has(movimento.ferramenta_id)) {
            movimentosSemFerramenta++;
            maiorIdHistorico = Math.max(maiorIdHistorico, movimento.ferramenta_id);
        }
    });
    const baseSemDevolucoes = ordenarMovimentos(dados.movimentos.filter(m => m.natureza !== 'devolucao'));
    const abertas = new Map(calcularSaidasAbertas(baseSemDevolucoes).map(m => [m.id, m.quantidade]));
    for (const movimento of dados.movimentos) {
        if (movimento.natureza !== 'devolucao') continue;
        const saida = registrosPorId.get(movimento.saida_id);
        const total = (devolvidoPorSaida.get(saida?.id) || 0) + movimento.quantidade;
        if (!saida || saida.ferramenta_id !== movimento.ferramenta_id || saida.id >= movimento.id
            || total > (abertas.get(saida.id) ?? 0)) throw new Error('Devolução sem retirada válida ou acima do saldo pendente no backup.');
        devolvidoPorSaida.set(saida.id, total);
    }

    const idParaReservar = maiorIdHistorico > maiorIdFerramenta ? maiorIdHistorico : 0;
    return { idParaReservar, movimentosSemFerramenta };
}

/**
 * Importa dados de um backup JSON, substituindo os dados atuais.
 * ATENÇÃO: Esta operação sobrescreve todos os dados existentes!
 * @param {Object} dados - Objeto gerado por exportarDados()
 */
async function importarDados(dados, { revisao, copiaConfirmada = false } = {}) {
    const { idParaReservar, movimentosSemFerramenta } = validarBackup(dados);
    if (!Number.isSafeInteger(revisao) || revisao < 0) throw new Error('Confira a revisão atual antes de restaurar.');
    return gravarInventario(['ferramentas', 'movimentos', 'bi_cache'], (tx, resultado, executar) => {
        const ferramentas = tx.objectStore('ferramentas');
        const movimentos = tx.objectStore('movimentos');
        const totalFerramentas = ferramentas.count();
        const totalMovimentos = movimentos.count();
        totalMovimentos.onsuccess = () => executar(() => {
            if ((totalFerramentas.result || totalMovimentos.result) && !copiaConfirmada) {
                throw new Error('Salve e confirme o backup do inventário atual antes de restaurar.');
            }
            ferramentas.clear();
            movimentos.clear();
            dados.ferramentas.forEach(ferramenta => ferramentas.add(ferramenta));
            dados.movimentos.forEach(movimento => movimentos.add(movimento));
            if (idParaReservar) {
                // Avança o próximo ID sem recriar a ferramenta excluída.
                ferramentas.add({ id: idParaReservar });
                ferramentas.delete(idParaReservar);
            }
            tx.objectStore('bi_cache').clear();
            tx.objectStore('configuracoes').put(true, 'backupRestaurado');
            resultado(() => ({ movimentosSemFerramenta }));
        });
    }, revisao);
}

/** Semeia somente um inventário novo, em uma transação compartilhada entre abas. */
function inicializarInventario(demoFerramentas, demoMovimentos) {
    return gravarInventario(['ferramentas', 'movimentos'], (tx, resultado, executar) => {
        const ferramentas = tx.objectStore('ferramentas');
        const movimentos = tx.objectStore('movimentos');
        const configuracoes = tx.objectStore('configuracoes');
        const totalFerramentas = ferramentas.count();
        const totalMovimentos = movimentos.count();
        const restaurado = configuracoes.get('backupRestaurado');
        const revisaoAnterior = configuracoes.get(CHAVE_REVISAO);
        const inicializado = configuracoes.get('inventarioInicializado');
        inicializado.onsuccess = () => executar(() => {
            const semear = !inicializado.result && !restaurado.result && !revisaoAnterior.result
                && !totalFerramentas.result && !totalMovimentos.result;
            resultado(() => semear);
            if (inicializado.result) return;

            configuracoes.put(true, 'inventarioInicializado');
            if (!semear) return;

            const cadastros = new Map();
            const data_cadastro = new Date().toISOString();
            for (const ferramenta of demoFerramentas) {
                validarSaldos(ferramenta);
                const registro = { ...ferramenta, data_cadastro };
                cadastros.set(ferramenta.codigo, { registro, request: ferramentas.add(registro) });
            }

            // Esta contagem é executada depois de todos os cadastros da demonstração.
            const cadastrosConcluidos = ferramentas.count();
            cadastrosConcluidos.onsuccess = () => executar(() => {
                for (const { ferramenta_cod, ...dados } of demoMovimentos) {
                    const { registro, request } = cadastros.get(ferramenta_cod);
                    const movimento = prepararMovimento({ ...dados, ferramenta_id: request.result });
                    movimentos.add({
                        ...movimento, ferramenta_nome: registro.nome, ferramenta_codigo: registro.codigo,
                    });
                }
            });
        });
    });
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
    validarBackup,
    prepararRestauracao,
    importarDados,
    lerInventario,
    inicializarInventario
};
