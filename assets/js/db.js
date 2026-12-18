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
// Impede que uma versão antiga grave entradas sem aplicar as regras de pastilha.
const DB_VERSION = 6;
const CHAVE_REVISAO = 'revisaoInventario';
const CHAVE_BACKUP_VERIFICADO = 'ultimoBackupVerificado';
const CHAVE_BACKUP_AUTOMATICO = 'backupAutomatico';
const CHAVE_COPIA_LOCAL = 'copiaLocalBackup';
const CHAVE_SOLICITACOES = 'solicitacoesCompra';
const VERSAO_BACKUP = '1.1';
const VERSAO_BACKUP_PASTILHA = '1.2';
const VERSAO_BACKUP_SOLICITACOES = '1.3';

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
async function executarTransacao(stores, modo, executar, opcoes) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, modo, opcoes);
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
function gravarInventario(stores, operacao, revisaoEsperada,
    mensagemRevisao = 'O inventário mudou. Baixe e confirme um novo backup antes de restaurar.') {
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
                throw new Error(mensagemRevisao);
            }
            operacao(tx, resultado, executar);
            config.put(atual + 1, CHAVE_REVISAO);
        });
    }, { durability: 'strict' });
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
    validarConfiguracaoPastilha(ferramenta);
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
            if (registro.arestas_por_pastilha === undefined) delete registro.arestas_por_pastilha;
            validarSaldos(registro);
            validarConfiguracaoPastilha(registro);
            const mudouUnidade = registro.unidade !== atual.unidade;
            const registros = historico.result;
            const entrouOuSaiuDoTipoInserto = (registro.tipo === 'inserto') !== (atual.tipo === 'inserto');
            const mudouTipoPastilha = entrouOuSaiuDoTipoInserto && (registro.arestas_por_pastilha !== undefined
                || atual.arestas_por_pastilha !== undefined || registros.some(m => m.controle_pastilha !== undefined));
            const reservadas = reconstituirPastilhas(registros).reutilizaveis.size;
            if (mudouUnidade || mudouTipoPastilha) {
                if (calcularSaidasAbertas(ordenarMovimentos(registros)).length) {
                    throw new Error(`Encerre as retiradas em aberto antes de alterar ${mudouUnidade ? 'a unidade' : 'o tipo de inserto'}.`);
                }
                if (reservadas) throw new Error('Resolva as pastilhas etiquetadas em estoque antes de alterar a unidade ou o tipo.');
            }
            if (registro.qtd_atual < reservadas) throw new Error('O saldo não pode ser inferior às pastilhas etiquetadas em estoque.');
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
            if (reconstituirPastilhas(historico.result).reutilizaveis.size) {
                throw new Error('Resolva as pastilhas etiquetadas em estoque antes de excluir a ferramenta.');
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

function inteiroPositivo(valor) {
    return Number.isSafeInteger(valor) && valor > 0;
}

function validarConfiguracaoPastilha({ tipo, unidade, arestas_por_pastilha }) {
    if (arestas_por_pastilha !== undefined && (
        tipo !== 'inserto' || unidade !== 'un' || !inteiroPositivo(arestas_por_pastilha)
    )) {
        throw new Error('Informe um número inteiro positivo de arestas para um inserto cadastrado em unidades.');
    }
}

function conferirCamposPastilha(registro, campos) {
    if (!registro || typeof registro !== 'object' || Array.isArray(registro)
        || Object.keys(registro).some(campo => !campos.includes(campo))) {
        throw new Error('Campos inválidos no controle de pastilha.');
    }
}

function registrarRetiradaPastilha(estado, movimento) {
    const dados = movimento.controle_pastilha;
    if (dados.origem === 'reuso') {
        conferirCamposPastilha(dados, ['unidade', 'origem', 'devolucao_anterior_id']);
        const id = dados.devolucao_anterior_id;
        const reuso = estado.reutilizaveis.get(id);
        if (!reuso || reuso.ferramenta_id !== movimento.ferramenta_id || movimento.quantidade !== 1 || dados.unidade !== 'un') {
            throw new Error('A etiqueta deve apontar para uma pastilha reutilizável disponível da ferramenta selecionada.');
        }
        estado.reutilizaveis.delete(id);
        estado.retiradas.set(movimento.id, reuso.arestas);
        estado.etiquetasPorRetirada.set(movimento.id, reuso.etiqueta);
        return;
    }

    conferirCamposPastilha(dados, ['unidade', 'origem', 'arestas_total']);
    if (!['nova', 'sem_historico'].includes(dados.origem)
        || (dados.unidade !== 'un' && dados.origem !== 'sem_historico')
        || (dados.arestas_total !== undefined && (dados.unidade !== 'un' || !inteiroPositivo(dados.arestas_total)))) {
        throw new Error('Origem ou número de arestas inválido na retirada de pastilha.');
    }
    estado.retiradas.set(movimento.id, {
        total: dados.arestas_total, encerradas: 0, completo: dados.origem === 'nova',
    });
}

function validarArestasDevolvidas({ arestas, condicao }, anterior) {
    const { total } = anterior;
    if (arestas === undefined) return { ...anterior, completo: false };
    if (!Array.isArray(arestas)) throw new Error('Informe as arestas em uma lista.');
    let encerradas = anterior.encerradas;
    for (const [i, aresta] of arestas.entries()) {
        conferirCamposPastilha(aresta, ['fim', 'pecas_usinadas']);
        const { fim, pecas_usinadas } = aresta;
        if (!['continua', 'desgaste', 'quebra'].includes(fim)
            || (fim !== 'desgaste' && i !== arestas.length - 1)
            || (fim === 'quebra' && condicao !== 'quebrada')) {
            throw new Error('Encerramento de aresta incompatível com a devolução de pastilha.');
        }
        if (pecas_usinadas !== undefined && (!Number.isSafeInteger(pecas_usinadas) || pecas_usinadas < 0)) {
            throw new Error('As peças usinadas devem ser um número inteiro não negativo.');
        }
        if (total !== undefined && encerradas >= total) throw new Error('A devolução excede o número de arestas da pastilha.');
        if (fim !== 'continua') encerradas++;
    }
    if (condicao === 'desgaste' && (arestas.at(-1)?.fim !== 'desgaste'
        || (anterior.completo && total !== undefined && encerradas < total))) {
        throw new Error('O fim de vida por desgaste exige que todas as arestas utilizáveis tenham sido esgotadas.');
    }
    if (condicao === 'reutilizavel' && encerradas === total) {
        throw new Error('Uma pastilha sem arestas utilizáveis não pode voltar ao estoque.');
    }
    return { ...anterior, encerradas };
}

function registrarDevolucaoPastilha(estado, movimento, retirada) {
    const dados = movimento.controle_pastilha;
    conferirCamposPastilha(dados, ['unidade', 'condicao', 'operador', 'arestas']);
    const unidadeRegistrada = retirada?.controle_pastilha?.unidade ?? estado.devolucoesClassificadas.get(movimento.saida_id);
    if (!retirada || retirada.ferramenta_id !== movimento.ferramenta_id || retirada.id >= movimento.id
        || (unidadeRegistrada !== undefined && unidadeRegistrada !== dados.unidade)) {
        throw new Error('A devolução de pastilha deve corresponder à retirada e à unidade registradas.');
    }
    if (!['reutilizavel', 'desgaste', 'quebrada'].includes(dados.condicao)) {
        throw new Error('Informe uma condição válida para a devolução de pastilha.');
    }
    if (!movimento.referencia) throw new Error('Informe uma referência para a devolução de pastilha.');
    if (movimento.observacoes !== undefined && typeof movimento.observacoes !== 'string') {
        throw new Error('Informe a observação da devolução em texto.');
    }
    if (dados.condicao === 'quebrada' && !movimento.observacoes?.trim()) {
        throw new Error('Informe uma observação para a pastilha quebrada ou lascada.');
    }
    if (dados.operador !== undefined && (typeof dados.operador !== 'string' || !dados.operador.trim())) {
        throw new Error('Informe um nome válido para o operador.');
    }
    const etiquetar = dados.unidade === 'un' && dados.condicao === 'reutilizavel';
    if ((etiquetar || dados.arestas !== undefined) && (dados.unidade !== 'un' || movimento.quantidade !== 1)) {
        throw new Error('Registre uma pastilha por vez para informar arestas ou devolver uma unidade reutilizável.');
    }

    const anterior = estado.retiradas.get(retirada.id) ?? { encerradas: 0, completo: false };
    const arestas = validarArestasDevolvidas(dados, anterior);
    estado.devolucoesClassificadas.set(retirada.id, dados.unidade);
    if (etiquetar) {
        const etiqueta = estado.etiquetasPorRetirada.get(retirada.id) ?? movimento.referencia;
        estado.reutilizaveis.set(movimento.id, { ferramenta_id: movimento.ferramenta_id, arestas, etiqueta });
    }
}

function aplicarControlePastilha(estado, movimento, retirada) {
    const dados = movimento.controle_pastilha;
    if (dados === undefined) {
        if (retirada?.controle_pastilha || estado.devolucoesClassificadas.has(movimento.saida_id)) {
            throw new Error('Informe a condição da devolução de pastilha.');
        }
        return;
    }
    if (!dados || !['un', 'litro', 'kg', 'm'].includes(dados.unidade)) {
        throw new Error('Unidade inválida no controle de pastilha.');
    }
    if (movimento.natureza === 'retirada') registrarRetiradaPastilha(estado, movimento);
    else if (movimento.natureza === 'devolucao') registrarDevolucaoPastilha(estado, movimento, retirada);
    else throw new Error('O controle de pastilha é permitido somente em retiradas ou devoluções vinculadas.');
}

function reconstituirPastilhas(movimentos) {
    const estado = {
        retiradas: new Map(), reutilizaveis: new Map(), devolucoesClassificadas: new Map(), etiquetasPorRetirada: new Map(),
    };
    if (!movimentos.some(m => m.controle_pastilha !== undefined)) return estado;

    // O ID preserva a ordem causal mesmo se o relógio do posto retroceder.
    const porId = new Map();
    for (const movimento of [...movimentos].sort((a, b) => a.id - b.id)) {
        aplicarControlePastilha(estado, movimento, porId.get(movimento.saida_id));
        porId.set(movimento.id, movimento);
    }
    return estado;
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

function creditoEntradaMovimento({ controle_pastilha, quantidade }) {
    const condicao = controle_pastilha?.condicao;
    return condicao === undefined || condicao === 'reutilizavel' ? quantidade : 0;
}

function atualizarSaldoMovimento(ferramentas, ferramenta, movimento) {
    const saldo = ferramenta.qtd_atual;
    const novoSaldo = saldo + (movimento.tipo === 'entrada' ? creditoEntradaMovimento(movimento) : -movimento.quantidade);
    if (novoSaldo < 0) throw new Error(`Estoque insuficiente! Disponível: ${saldo} ${ferramenta.unidade}`);
    validarSaldos({ ...ferramenta, qtd_atual: novoSaldo });
    ferramentas.put({ ...ferramenta, qtd_atual: novoSaldo });
}

function registrarMovimentoNosStores(ferramentas, movimentos, ferramenta, movimento) {
    atualizarSaldoMovimento(ferramentas, ferramenta, movimento);
    return movimentos.add({
        ...movimento, ferramenta_nome: ferramenta.nome, ferramenta_codigo: ferramenta.codigo,
    });
}

function referenciaParcelaDevolucao(referencia, parcela) {
    return parcela === 1 ? referencia : `${referencia}-${parcela}`;
}

function gravarLoteDevolucao(ferramentas, movimentos, cadastro, movimento, estado, retirada, resultado, executar) {
    const { arestas, ...controle } = movimento.controle_pastilha;
    const etiquetada = controle.condicao === 'reutilizavel';
    const parcelas = etiquetada ? movimento.quantidade : 2;
    if (!movimento.referencia || referenciaParcelaDevolucao(movimento.referencia, parcelas).length > 80) {
        throw new Error('Informe uma referência válida para a devolução em lote.');
    }
    atualizarSaldoMovimento(ferramentas, cadastro, movimento);
    const gravarParcela = parcela => {
        const dados = {
            ...movimento,
            ferramenta_nome: cadastro.nome,
            ferramenta_codigo: cadastro.codigo,
            referencia: referenciaParcelaDevolucao(movimento.referencia, parcela),
            quantidade: etiquetada || parcela === 1 ? 1 : movimento.quantidade - 1,
            controle_pastilha: parcela === 1 && arestas !== undefined ? { ...controle, arestas } : controle,
        };
        const pedido = movimentos.add(dados);
        if (parcela === 1) resultado(() => pedido.result);
        pedido.onsuccess = () => executar(() => {
            aplicarControlePastilha(estado, { ...dados, id: pedido.result }, retirada);
            if (parcela < parcelas) gravarParcela(parcela + 1);
        });
    };
    gravarParcela(1);
}

/** Registra o movimento e atualiza o estoque na mesma transação. */
function adicionarMovimento(dados, { ferramentaOriginal, ultimoMovimentoId, revisao } = {}) {
    const { referencia, saida_id, ...campos } = dados;
    const natureza = saida_id === undefined ? (dados.tipo === 'saida' ? 'retirada' : 'reposicao') : 'devolucao';
    const movimento = prepararMovimento({ ...campos, natureza });
    const possuiControle = movimento.controle_pastilha !== undefined;
    if (possuiControle && (natureza === 'reposicao' || movimento.id !== undefined)) {
        throw new Error('Registre a pastilha em uma retirada ou devolução com ID atribuído pelo banco.');
    }
    if (possuiControle) {
        if (!inteiroPositivo(dados.quantidade)) throw new Error('Informe uma quantidade inteira positiva para a pastilha.');
        movimento.controle_pastilha = structuredClone(movimento.controle_pastilha);
    }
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
        const gravar = (cadastro, estado, retirada) => {
            const request = registrarMovimentoNosStores(ferramentas, movimentos, cadastro, movimento);
            if (possuiControle) {
                request.onsuccess = () => executar(() => {
                    aplicarControlePastilha(estado, { ...movimento, id: request.result }, retirada);
                });
            }
            resultado(() => request.result);
        };
        const conferirMovimento = () => {
            const cadastro = ferramenta.result;
            verificarIdentidadeFerramenta(cadastro, ferramentaOriginal);
            if (possuiControle && (cadastro.tipo !== 'inserto' || movimento.controle_pastilha?.unidade !== cadastro.unidade)) {
                throw new Error('O controle de pastilha exige um inserto com a mesma unidade do cadastro.');
            }
            if (natureza === 'reposicao' || (natureza === 'retirada' && cadastro.tipo !== 'inserto')) return gravar(cadastro);
            const historico = movimentos.index('ferramenta_id').getAll(movimento.ferramenta_id);
            historico.onsuccess = () => executar(() => {
                const registros = historico.result;
                if (ultimoMovimentoId !== undefined && registros.at(-1)?.id !== ultimoMovimentoId) {
                    throw new Error('Os movimentos desta ferramenta mudaram. Confira o inventário antes de registrar.');
                }
                const estado = reconstituirPastilhas(registros);
                const controleAtivo = cadastro.tipo === 'inserto'
                    && (cadastro.arestas_por_pastilha !== undefined || registros.some(m => m.controle_pastilha !== undefined));
                if (!possuiControle && controleAtivo) {
                    throw new Error('Informe os dados do controle de pastilha para esta operação.');
                }
                if (natureza === 'retirada') {
                    const controle = movimento.controle_pastilha;
                    if (controle?.origem !== 'reuso') {
                        const disponivel = cadastro.qtd_atual - estado.reutilizaveis.size;
                        if (movimento.quantidade > disponivel) {
                            throw new Error(`Estoque insuficiente! Disponível sem etiqueta: ${disponivel} ${cadastro.unidade}`);
                        }
                        if (controle?.arestas_total !== undefined && controle.arestas_total !== cadastro.arestas_por_pastilha) {
                            throw new Error('O número de arestas mudou. Confira o cadastro da pastilha.');
                        }
                        if (controle && cadastro.arestas_por_pastilha !== undefined) {
                            movimento.controle_pastilha = { ...controle, arestas_total: cadastro.arestas_por_pastilha };
                        }
                    }
                    return gravar(cadastro, estado);
                }
                const aberta = calcularSaidasAbertas(ordenarMovimentos(registros)).find(saida => saida.id === saida_id);
                if (!aberta || movimento.quantidade > aberta.quantidade) {
                    throw new Error('A quantidade excede o saldo pendente da retirada selecionada.');
                }
                const controle = movimento.controle_pastilha;
                if (movimento.quantidade > 1 && controle?.unidade === 'un'
                    && (controle.condicao === 'reutilizavel' || controle.arestas !== undefined)) {
                    return gravarLoteDevolucao(ferramentas, movimentos, cadastro, movimento, estado, aberta, resultado, executar);
                }
                if (!possuiControle) aplicarControlePastilha(estado, movimento, aberta);
                gravar(cadastro, estado, aberta);
            });
        };
        if (!movimento.referencia) {
            ferramenta.onsuccess = () => executar(conferirMovimento);
            return;
        }
        const existente = movimentos.index('referencia').get(movimento.referencia);
        existente.onsuccess = () => executar(() => {
            if (existente.result) throw new Error('Esta referência já foi registrada. Confira o movimento no histórico.');
            conferirMovimento();
        });
    }, revisao, 'O inventário mudou. Confira os dados atuais antes de registrar o movimento.');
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

function lerInventario(comRevisao = false, comSolicitacoes = false) {
    const stores = ['ferramentas', 'movimentos'];
    if (comRevisao || comSolicitacoes) stores.push('configuracoes');
    return executarTransacao(stores, 'readonly', (tx, resultado) => {
        const ferramentas = tx.objectStore('ferramentas').getAll();
        const movimentos = tx.objectStore('movimentos').getAll();
        const revisao = comRevisao ? tx.objectStore('configuracoes').get(CHAVE_REVISAO) : null;
        const solicitacoes = comSolicitacoes ? tx.objectStore('configuracoes').get(CHAVE_SOLICITACOES) : null;
        resultado(() => ({
            ...(revisao && { revisao: revisao.result ?? 0 }),
            ...(solicitacoes && { solicitacoes: solicitacoes.result ?? [] }),
            ferramentas: ferramentas.result,
            movimentos: ordenarMovimentos(movimentos.result),
        }));
    });
}

function listarSolicitacoesCompra() {
    return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
        const pedido = tx.objectStore('configuracoes').get(CHAVE_SOLICITACOES);
        resultado(() => pedido.result ?? []);
    });
}

function validarDadosSolicitacao({ item, quantidade, maquina, prioridade }) {
    if (typeof item !== 'string' || !item.trim() || item.length > 200) throw new Error('Informe a descrição ou o código do item (até 200 caracteres).');
    if (!inteiroPositivo(quantidade) || quantidade > 999999) throw new Error('Informe uma quantidade inteira entre 1 e 999.999.');
    if (typeof maquina !== 'string' || maquina.length > 100 || !['', 'normal', 'urgente'].includes(prioridade)) {
        throw new Error('Confira a máquina e a prioridade da solicitação.');
    }
    if (!maquina.trim() && !prioridade) throw new Error('Informe a máquina ou selecione uma prioridade.');
}

function gravarSolicitacoesCompra(alterar, ferramentaOriginal) {
    return gravarInventario(ferramentaOriginal ? ['ferramentas'] : [], (tx, resultado, executar) => {
        const config = tx.objectStore('configuracoes');
        const ferramenta = ferramentaOriginal && tx.objectStore('ferramentas').get(ferramentaOriginal.id);
        const pedido = config.get(CHAVE_SOLICITACOES);
        pedido.onsuccess = () => executar(() => {
            if (ferramenta) verificarIdentidadeFerramenta(ferramenta.result, ferramentaOriginal);
            const lista = pedido.result ?? [];
            const registro = alterar(lista, ferramenta?.result);
            config.put(lista, CHAVE_SOLICITACOES);
            resultado(() => registro);
        });
    });
}

function adicionarSolicitacaoCompra({ item, quantidade, maquina, prioridade }) {
    validarDadosSolicitacao({ item, quantidade, maquina, prioridade });
    const registro = { id: crypto.randomUUID(), item: item.trim(), quantidade, maquina: maquina.trim(), prioridade,
        criada_em: new Date().toISOString() };
    return gravarSolicitacoesCompra(lista => {
        lista.unshift(registro);
        return registro;
    });
}

function atualizarSolicitacaoCompra(id, campo, ferramentaOriginal) {
    if (campo !== 'encaminhada' && (campo !== 'vinculo' || !ferramentaOriginal)) {
        throw new Error('Selecione uma ação válida para a solicitação.');
    }
    return gravarSolicitacoesCompra((lista, ferramenta) => {
        const registro = lista.find(s => s.id === id);
        if (!registro) throw new Error('Solicitação não encontrada. Atualize a lista.');
        if (campo === 'encaminhada') registro.encaminhada_em ??= new Date().toISOString();
        if (campo === 'vinculo') {
            if (registro.vinculo) throw new Error('Esta solicitação já tem um cadastro vinculado.');
            registro.vinculo = { id: ferramenta.id, data_cadastro: ferramenta.data_cadastro, codigo: ferramenta.codigo };
        }
        return registro;
    }, ferramentaOriginal);
}

// ============================================================
// BACKUP E RESTAURAÇÃO
// ============================================================

/**
 * Exporta todos os dados do banco como objeto JSON.
 * Usado para gerar backup portátil (.json) para migração entre máquinas.
 * @returns {Promise<Object>} { ferramentas, movimentos, exportado_em, versao }
 */
function montarBackup({ ferramentas, movimentos, solicitacoes }) {
    const contemPastilhas = ferramentas.some(f => f.arestas_por_pastilha !== undefined)
        || movimentos.some(m => m.controle_pastilha !== undefined);
    const versao = solicitacoes.length ? VERSAO_BACKUP_SOLICITACOES : (contemPastilhas ? VERSAO_BACKUP_PASTILHA : VERSAO_BACKUP);
    return { versao, exportado_em: new Date().toISOString(), ferramentas, movimentos,
        ...(solicitacoes.length && { solicitacoes }) };
}

async function exportarDados() {
    return montarBackup(await lerInventario(false, true));
}

function obterUltimoBackupVerificado() {
    return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
        const pedido = tx.objectStore('configuracoes').get(CHAVE_BACKUP_VERIFICADO);
        resultado(() => pedido.result);
    });
}

function registrarBackupVerificado(nome, exportadoEm) {
    return executarTransacao('configuracoes', 'readwrite', (tx, resultado) => {
        const registro = { nome, exportado_em: exportadoEm, verificado_em: new Date().toISOString() };
        tx.objectStore('configuracoes').put(registro, CHAVE_BACKUP_VERIFICADO);
        resultado(() => registro);
    });
}

function lerEstadoBackupAutomatico() {
    return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
        const config = tx.objectStore('configuracoes');
        const revisao = config.get(CHAVE_REVISAO);
        const estado = config.get(CHAVE_BACKUP_AUTOMATICO);
        resultado(() => ({ ...estado.result, revisao: revisao.result ?? 0 }));
    });
}

function atualizarBackupAutomatico(alterar) {
    return executarTransacao('configuracoes', 'readwrite', (tx, resultado, executar) => {
        const config = tx.objectStore('configuracoes');
        const pedido = config.get(CHAVE_BACKUP_AUTOMATICO);
        pedido.onsuccess = () => executar(() => {
            const estado = pedido.result ?? {};
            if (alterar(estado, config)) config.put(estado, CHAVE_BACKUP_AUTOMATICO);
        });
    }, { durability: 'strict' });
}

function guardarCopiaLocalBackup(copia, texto) {
    return atualizarBackupAutomatico((estado, config) => {
        // Uma leitura anterior de outra aba nunca substitui uma cópia mais nova.
        if (estado.local && estado.local.revisao >= copia.revisao) return false;
        config.put({ ...copia, texto }, CHAVE_COPIA_LOCAL);
        estado.local = copia;
        return true;
    });
}

function lerCopiaLocalBackup() {
    return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
        const pedido = tx.objectStore('configuracoes').get(CHAVE_COPIA_LOCAL);
        resultado(() => pedido.result);
    });
}

function definirPastaBackup(pasta, nomePai) {
    return atualizarBackupAutomatico(estado => {
        estado.destino = pasta ? { pasta, nomePai, id: crypto.randomUUID() } : null;
        delete estado.ultimo;
        return true;
    });
}

function confirmarBackupNaPasta(destinoId, ultimo) {
    return atualizarBackupAutomatico(estado => {
        if (estado.destino?.id !== destinoId || estado.ultimo?.revisao > ultimo.revisao) return false;
        estado.ultimo = ultimo;
        return true;
    });
}

async function prepararRestauracao() {
    const inventario = await lerInventario(true, true);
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
    const dataOpcional = valor => valor === undefined || valor === '' || dataCalendarioISO(valor);

    validarCamposBackup(dados, 'backup', {
        versao: valor => ['1.0', VERSAO_BACKUP, VERSAO_BACKUP_PASTILHA, VERSAO_BACKUP_SOLICITACOES].includes(valor),
        exportado_em: dataHoraISO,
        ferramentas: Array.isArray,
        movimentos: Array.isArray,
        solicitacoes: valor => dados.versao === VERSAO_BACKUP_SOLICITACOES ? Array.isArray(valor) : valor === undefined,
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

    const ferramentasPorId = new Map();
    const aceitaPastilhas = [VERSAO_BACKUP_PASTILHA, VERSAO_BACKUP_SOLICITACOES].includes(dados.versao);
    const codigos = new Set();
    let maiorIdFerramenta = 0;
    dados.ferramentas.forEach((ferramenta, i) => {
        const caminho = `ferramentas[${i}]`;
        validarCamposBackup(ferramenta, caminho, camposFerramenta);
        if (!aceitaPastilhas && ferramenta.arestas_por_pastilha !== undefined) {
            throw new Error(`Backup inválido em ${caminho}. O controle de pastilha exige a versão 1.2 ou superior.`);
        }
        validarConfiguracaoPastilha(ferramenta);
        if (ferramentasPorId.has(ferramenta.id)) throw new Error(`Backup inválido em ${caminho}.id. ID repetido.`);
        if (codigos.has(ferramenta.codigo)) throw new Error(`Backup inválido em ${caminho}.codigo. Código repetido.`);
        ferramentasPorId.set(ferramenta.id, ferramenta);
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
        if (!aceitaPastilhas && movimento.controle_pastilha !== undefined) {
            throw new Error(`Backup inválido em ${caminho}. O controle de pastilha exige a versão 1.2 ou superior.`);
        }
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
        if (!ferramentasPorId.has(movimento.ferramenta_id)) {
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
    if (aceitaPastilhas) {
        const estado = reconstituirPastilhas(dados.movimentos);
        const reservadas = new Map();
        for (const { ferramenta_id } of estado.reutilizaveis.values()) {
            const ferramenta = ferramentasPorId.get(ferramenta_id);
            const total = (reservadas.get(ferramenta_id) ?? 0) + 1;
            if (ferramenta?.tipo !== 'inserto' || ferramenta.unidade !== 'un' || total > ferramenta.qtd_atual) {
                throw new Error('O backup tem pastilhas etiquetadas sem estoque disponível no cadastro correspondente.');
            }
            reservadas.set(ferramenta_id, total);
        }
        for (const [id, pendente] of abertas) {
            const saida = registrosPorId.get(id);
            const unidade = saida.controle_pastilha?.unidade ?? estado.devolucoesClassificadas.get(id);
            const cadastro = ferramentasPorId.get(saida.ferramenta_id);
            if (unidade !== undefined && pendente > (devolvidoPorSaida.get(id) ?? 0)
                && (cadastro?.tipo !== 'inserto' || cadastro.unidade !== unidade)) {
                throw new Error('O backup tem uma retirada de pastilha em aberto incompatível com o cadastro.');
            }
        }
    }

    const idsSolicitacoes = new Set();
    for (const [i, solicitacao] of (dados.solicitacoes ?? []).entries()) {
        const caminho = `solicitacoes[${i}]`;
        validarCamposBackup(solicitacao, caminho, {
            id: valor => typeof valor === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(valor),
            criada_em: dataHoraISO,
            encaminhada_em: valor => valor === undefined || dataHoraISO(valor),
        });
        validarDadosSolicitacao(solicitacao);
        if (idsSolicitacoes.has(solicitacao.id)) throw new Error(`Backup inválido em ${caminho}.id. ID repetido.`);
        idsSolicitacoes.add(solicitacao.id);
        if (solicitacao.vinculo !== undefined) {
            validarCamposBackup(solicitacao.vinculo, `${caminho}.vinculo`, {
                id: inteiroPositivo, data_cadastro: dataHoraISO, codigo: texto,
            });
            maiorIdHistorico = Math.max(maiorIdHistorico, solicitacao.vinculo.id);
        }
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
    const copia = structuredClone(dados);
    const { idParaReservar, movimentosSemFerramenta } = validarBackup(copia);
    if (!Number.isSafeInteger(revisao) || revisao < 0) throw new Error('Confira a revisão atual antes de restaurar.');
    return gravarInventario(['ferramentas', 'movimentos', 'bi_cache'], (tx, resultado, executar) => {
        const ferramentas = tx.objectStore('ferramentas');
        const movimentos = tx.objectStore('movimentos');
        const config = tx.objectStore('configuracoes');
        const totalFerramentas = ferramentas.count();
        const totalMovimentos = movimentos.count();
        const solicitacoes = config.get(CHAVE_SOLICITACOES);
        solicitacoes.onsuccess = () => executar(() => {
            if ((totalFerramentas.result || totalMovimentos.result || solicitacoes.result?.length) && !copiaConfirmada) {
                throw new Error('Salve e confirme o backup do inventário atual antes de restaurar.');
            }
            ferramentas.clear();
            movimentos.clear();
            copia.ferramentas.forEach(ferramenta => ferramentas.add(ferramenta));
            copia.movimentos.forEach(movimento => movimentos.add(movimento));
            if (idParaReservar) {
                // Avança o próximo ID sem recriar a ferramenta excluída.
                ferramentas.add({ id: idParaReservar });
                ferramentas.delete(idParaReservar);
            }
            tx.objectStore('bi_cache').clear();
            config.put(copia.solicitacoes ?? [], CHAVE_SOLICITACOES);
            config.put(true, 'backupRestaurado');
            resultado(() => ({ movimentosSemFerramenta }));
        });
    }, revisao);
}

function consultarEstadoDemonstracao(configuracoes) {
    const restaurado = configuracoes.get('backupRestaurado');
    const revisao = configuracoes.get(CHAVE_REVISAO);
    const inicializado = configuracoes.get('inventarioInicializado');
    return { inicializado, baseNova: () => !inicializado.result && !restaurado.result && !revisao.result };
}

function consultarBaseNova() {
    return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
        resultado(consultarEstadoDemonstracao(tx.objectStore('configuracoes')).baseNova);
    });
}

/** Semeia somente um inventário novo, em uma transação compartilhada entre abas. */
function inicializarInventario(demoFerramentas) {
    return gravarInventario(['ferramentas', 'movimentos'], (tx, resultado, executar) => {
        const ferramentas = tx.objectStore('ferramentas');
        const movimentos = tx.objectStore('movimentos');
        const configuracoes = tx.objectStore('configuracoes');
        const totalFerramentas = ferramentas.count();
        const totalMovimentos = movimentos.count();
        const { inicializado, baseNova } = consultarEstadoDemonstracao(configuracoes);
        inicializado.onsuccess = () => executar(() => {
            const semear = baseNova() && !totalFerramentas.result && !totalMovimentos.result;
            resultado(() => semear);
            if (inicializado.result) return;

            configuracoes.put(true, 'inventarioInicializado');
            if (!semear) return;

            const data_cadastro = new Date().toISOString();
            for (const ferramenta of demoFerramentas) {
                validarSaldos(ferramenta);
                validarConfiguracaoPastilha(ferramenta);
                ferramentas.add({ ...ferramenta, data_cadastro });
            }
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
    listarSolicitacoesCompra,
    adicionarSolicitacaoCompra,
    atualizarSolicitacaoCompra,
    adicionarMovimento,
    contarMovimentosPorFerramenta,
    exportarDados,
    obterUltimoBackupVerificado,
    registrarBackupVerificado,
    lerEstadoBackupAutomatico,
    guardarCopiaLocalBackup,
    lerCopiaLocalBackup,
    definirPastaBackup,
    confirmarBackupNaPasta,
    validarBackup,
    prepararRestauracao,
    importarDados,
    lerInventario,
    consultarBaseNova,
    inicializarInventario
};
