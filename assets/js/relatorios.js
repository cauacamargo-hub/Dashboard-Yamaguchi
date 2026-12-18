/**
 * relatorios.js — Módulo: Histórico e Relatórios
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Funcionalidades:
 *  - Tabela paginada de todos os movimentos
 *  - Filtros: busca, período, tipo, natureza e condição da pastilha
 *  - Exportar CSV do histórico filtrado
 *  - Exportar JSON (backup completo do banco)
 *  - Importar JSON (restaurar backup em nova máquina)
 */

// Estado interno de paginação e dados filtrados
const FILTROS_RELATORIO = ['rel-busca', 'rel-tipo', 'rel-natureza', 'rel-condicao', 'rel-data-ini', 'rel-data-fim'];
const _rel = {
    todos:     [],   // Todos os movimentos carregados
    filtrados: [],   // Resultado após os filtros
    retiradas: new Map(),
    pagina:    1,
    porPagina: 15,
    versaoVerificacao: 0,
};

async function lerBackupJSON(arquivo) {
    if (/\.crswap$/i.test(arquivo.name ?? '')) {
        throw new Error('O arquivo .crswap é temporário. Selecione um backup JSON completo.');
    }
    if (arquivo.size === 0) {
        throw new Error('O arquivo JSON está vazio. Selecione um backup completo.');
    }
    let texto;
    try {
        texto = await arquivo.text();
    } catch {
        throw new Error('Não foi possível ler o arquivo de backup.');
    }
    let dados;
    try {
        dados = JSON.parse(texto.replace(/^\uFEFF/, ''));
    } catch {
        throw new Error('O arquivo de backup não contém um JSON válido.');
    }
    DB.validarBackup(dados);
    return dados;
}

function nomeArquivoBackup(prefixo, exportadoEm) {
    const data = new Date(exportadoEm);
    const horario = data.toTimeString().slice(0, 8).replace(/:/g, '-');
    const milissegundos = String(data.getMilliseconds()).padStart(3, '0');
    return `${prefixo}_${dataLocalISO(data)}_${horario}-${milissegundos}.json`;
}

window.Relatorios = {

    /** Carrega e inicializa a tela de relatórios */
    async carregar() {
        BackupAutomatico.agendar();
        const vigente = iniciarCarregamento('relatorios');
        const versaoVerificacao = _rel.versaoVerificacao;
        const exportar = document.getElementById('btn-exportar-csv');
        exportar.disabled = true;
        try {
            const [movimentos, ultimoBackup] = await Promise.all([DB.listarMovimentos(), DB.obterUltimoBackupVerificado()]);
            if (!vigente()) return;
            _rel.todos = movimentos;
            _rel.retiradas = new Map(movimentos.filter(m => m.tipo === 'saida').map(m => [m.id, m]));
            if (versaoVerificacao === _rel.versaoVerificacao) this.renderizarUltimoBackup(ultimoBackup);
            this.filtrar();
            this.registrarEventos();
            exportar.disabled = false;
        } catch (err) {
            if (vigente()) mostrarErroGranular(err, 'relatorios-carregar');
        }
    },

    /** Registra eventos de filtro e exportação (com AbortController para limpeza automática) */
    registrarEventos() {
        const listeners = [];

        // Cria listeners para cada campo de filtro
        FILTROS_RELATORIO.forEach(id => {
            const el = document.getElementById(id);
            const handler = () => {
                _rel.pagina = 1;
                this.filtrar();
            };
            listeners.push({ element: el, event: id === 'rel-busca' ? 'input' : 'change', handler });
        });

        // Botões de exportação
        listeners.push({
            element: document.getElementById('btn-exportar-csv'),
            event: 'click',
            handler: () => this.exportarCSV()
        });
        listeners.push({
            element: document.getElementById('btn-exportar-json'),
            event: 'click',
            handler: () => this.exportarJSON()
        });
        const verificar = document.getElementById('input-verificar-json');
        listeners.push({
            element: document.getElementById('btn-verificar-json'),
            event: 'click',
            handler: () => verificar.click()
        }, {
            element: verificar,
            event: 'change',
            handler: () => {
                const arquivo = verificar.files[0];
                verificar.value = '';
                this.verificarJSON(arquivo);
            }
        });
        listeners.push({
            element: document.getElementById('btn-importar-json'),
            event: 'click',
            handler: () => document.getElementById('input-importar').click()
        });
        listeners.push({
            element: document.getElementById('input-importar'),
            event: 'change',
            handler: (e) => this.importarJSON(e.target.files[0])
        });
        listeners.push({
            element: document.getElementById('btn-limpar-filtros'),
            event: 'click',
            handler: () => this.limparFiltros()
        });

        // Registra todos com gerenciador robusto
        registrarListenersRobustos('relatorios', listeners);
    },

    /** Aplica os filtros e re-renderiza */
    filtrar() {
        const busca   = normalizarBusca(document.getElementById('rel-busca').value);
        const tipo    = document.getElementById('rel-tipo').value;
        const natureza = document.getElementById('rel-natureza').value;
        const condicao = document.getElementById('rel-condicao').value;
        const dataIni = document.getElementById('rel-data-ini').value;
        const dataFim = document.getElementById('rel-data-fim').value;

        const periodoInvalido = dataIni && dataFim && dataIni > dataFim;
        _rel.filtrados = periodoInvalido ? [] : _rel.todos.filter(m => {
            if (tipo && m.tipo !== tipo) return false;
            if (natureza && (m.natureza ?? 'sem_natureza') !== natureza) return false;
            if (condicao && m.controle_pastilha?.condicao !== condicao) return false;
            if (dataIni || dataFim) {
                const data = dataLocalISO(new Date(m.data_movimento));
                if ((dataIni && data < dataIni) || (dataFim && data > dataFim)) return false;
            }
            return !busca || [m.ferramenta_nome, m.ferramenta_codigo, m.responsavel, this.maquinaMovimento(m), m.referencia]
                .some(valor => normalizarBusca(valor ?? '').includes(busca));
        });

        _rel.pagina = Math.min(_rel.pagina, Math.ceil(_rel.filtrados.length / _rel.porPagina) || 1);
        this.renderizarTabela();
        if (periodoInvalido) {
            document.getElementById('rel-count').textContent = 'A data inicial deve ser igual ou anterior à data final.';
        }
    },

    /** Limpa todos os filtros e recarrega a lista completa */
    limparFiltros() {
        FILTROS_RELATORIO.forEach(id => {
            document.getElementById(id).value = '';
        });
        _rel.pagina = 1;
        this.filtrar();
    },

    /** Renderiza a tabela com paginação */
    renderizarTabela() {
        const inicio = (_rel.pagina - 1) * _rel.porPagina;
        const fim    = inicio + _rel.porPagina;
        const pagina = _rel.filtrados.slice(inicio, fim);
        const total  = _rel.filtrados.length;

        const tbody = document.getElementById('rel-tbody');

        // Atualiza contador
        document.getElementById('rel-count').textContent =
            `${total} registro${total !== 1 ? 's' : ''} encontrado${total !== 1 ? 's' : ''}`;

        if (pagina.length === 0) {
            tbody.innerHTML = `
                <tr><td colspan="8">
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                            <line x1="16" y1="13" x2="8" y2="13"/>
                            <line x1="16" y1="17" x2="8" y2="17"/>
                        </svg>
                        <div class="empty-state-title">Nenhum registro encontrado</div>
                        <div class="empty-state-sub">Tente ajustar os filtros de busca.</div>
                    </div>
                </td></tr>`;
        } else {
            const linhas = pagina.map(m => {
                const linha = document.createElement('tr');
                linha.innerHTML = `
                    <td style="white-space:nowrap;font-size:12px;"></td>
                    <td class="font-mono"></td>
                    <td><div style="font-weight:600;"></div></td>
                    <td><span class="badge"><span class="badge-dot"></span></span></td>
                    <td style="font-weight:700;text-align:center;"></td>
                    <td></td>
                    <td></td>
                    <td style="font-size:12px;color:var(--text-muted);max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></td>`;
                const [data, codigo, ferramenta, tipo, quantidade, responsavel, maquina, observacoes] = linha.cells;
                data.textContent = formatarData(m.data_movimento);
                codigo.textContent = m.ferramenta_codigo || '—';
                ferramenta.firstElementChild.textContent = m.ferramenta_nome || '—';
                preencherBadgeMovimento(tipo.firstElementChild, m);
                quantidade.textContent = m.quantidade;
                responsavel.textContent = m.responsavel || '—';
                maquina.textContent = this.maquinaMovimento(m) || '—';
                observacoes.title = this.detalhesMovimento(m);
                observacoes.textContent = observacoes.title || '—';
                return linha;
            });
            tbody.replaceChildren(...linhas);
        }

        // Atualiza paginação
        this.renderizarPaginacao(total);
    },

    /** Renderiza os controles de paginação */
    renderizarPaginacao(total) {
        renderizarPaginacao(document.getElementById('rel-paginacao'), {
            pagina: _rel.pagina,
            porPagina: _rel.porPagina,
            total,
            irPara: pagina => this.irPara(pagina),
        });
    },

    /** Navega para uma página específica */
    irPara(pagina) {
        const max = Math.ceil(_rel.filtrados.length / _rel.porPagina) || 1;
        if (pagina < 1 || pagina > max) return;
        _rel.pagina = pagina;
        this.renderizarTabela();
    },

    maquinaMovimento(movimento) {
        const retirada = _rel.retiradas.get(movimento.saida_id);
        return retirada?.maquina_destino || movimento.maquina_destino || '';
    },

    /** Descreve os vínculos e a auditoria para a tabela e o CSV. */
    detalhesMovimento(movimento, incluirResumo = true) {
        const partes = incluirResumo ? [movimento.observacoes, resumoDevolucaoPastilha(movimento)] : [];
        const operador = movimento.controle_pastilha?.operador;
        if (operador) partes.push('Operador: ' + operador);
        if (movimento.natureza === 'ajuste') partes.push('Saldo: ' + movimento.saldo_anterior + ' → ' + movimento.saldo_novo);
        if (movimento.saida_id) partes.push('Retirada #' + movimento.saida_id);
        if (movimento.referencia) partes.push('Referência: ' + movimento.referencia);
        return partes.filter(Boolean).join(' · ');
    },

    /** Exporta o histórico filtrado como CSV. */
    exportarCSV() {
        if (Acesso.sessao()?.papel !== 'encarregado' || document.getElementById('btn-exportar-csv').disabled) return;
        if (_rel.filtrados.length === 0) {
            mostrarToast('Nenhum dado para exportar.', 'warning');
            return;
        }

        const cabecalho = [
            'Data', 'Código', 'Ferramenta', 'Tipo', 'Quantidade', 'Responsável', 'Máquina', 'Observações',
            'Condição da pastilha', 'Quantidade devolvida', 'Crédito no estoque', 'Motivo da devolução',
        ];
        const linhas = _rel.filtrados.map(m => {
            const devolucao = m.natureza === 'devolucao';
            return [
                formatarData(m.data_movimento),
                m.ferramenta_codigo,
                m.ferramenta_nome,
                rotuloMovimento(m),
                m.quantidade,
                m.responsavel,
                this.maquinaMovimento(m),
                this.detalhesMovimento(m, !devolucao),
                rotuloCondicaoPastilha(m.controle_pastilha?.condicao),
                devolucao ? m.quantidade : '',
                devolucao ? creditoEntradaMovimento(m) : '',
                devolucao ? m.observacoes : '',
            ].map(celulaCSV).join(';');
        });

        const csv  = '\uFEFF' + [cabecalho.join(';'), ...linhas].join('\r\n'); // BOM para Excel
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        baixarArquivo(blob, `yamaguchi_historico_${this._dataArquivo()}.csv`);
        mostrarToast(`${_rel.filtrados.length} registros exportados em CSV.`, 'success');
    },

    /** Exporta backup completo do banco como JSON */
    async exportarJSON(arquivo) {
        const sessao = Acesso.sessao();
        if (sessao?.papel !== 'encarregado') return;
        try {
            const dados = await DB.exportarDados();
            if (sessao !== Acesso.sessao()) return;
            this.baixarJSON(dados, arquivo ?? nomeArquivoBackup('yamaguchi_backup', dados.exportado_em));
            mostrarToast('Download solicitado. Selecione o arquivo salvo em Verificar backup JSON.', 'info');
        } catch (err) {
            mostrarErroGranular(err, 'relatorios-exportar-json');
        }
    },

    baixarJSON(dados, arquivo) {
        const json = JSON.stringify(dados, null, 2);
        baixarArquivo(new Blob([json], { type: 'application/json' }), arquivo);
    },

    renderizarUltimoBackup(registro) {
        const status = document.getElementById('rel-backup-verificado');
        const texto = registro
            ? `Último backup JSON verificado neste perfil em ${formatarData(registro.verificado_em)}. ${registro.nome} · Exportado em ${formatarData(registro.exportado_em)}.`
            : 'Nenhum backup JSON verificado neste perfil.';
        if (status.textContent !== texto) status.textContent = texto;
    },

    async registrarVerificacao(nome, exportadoEm, sessao) {
        if (sessao !== Acesso.sessao()) return false;
        try {
            const registro = await DB.registrarBackupVerificado(nome, exportadoEm);
            if (sessao !== Acesso.sessao()) return false;
            _rel.versaoVerificacao++;
            if (App.paginaAtual === 'relatorios') this.renderizarUltimoBackup(registro);
            return true;
        } catch {
            if (sessao === Acesso.sessao()) mostrarToast('JSON conferido. Não foi possível salvar a data da verificação.', 'warning');
            return false;
        }
    },

    async verificarJSON(arquivo) {
        const sessao = Acesso.sessao();
        const botao = document.getElementById('btn-verificar-json');
        if (!arquivo || sessao?.papel !== 'encarregado' || botao.disabled) return;
        botao.disabled = true;
        try {
            const dados = await lerBackupJSON(arquivo);
            if (await this.registrarVerificacao(arquivo.name, dados.exportado_em, sessao)) {
                mostrarToast('Backup JSON verificado.', 'success');
            }
        } catch (erro) {
            if (sessao === Acesso.sessao()) mostrarToast(erro.message, 'error');
        } finally {
            botao.disabled = false;
        }
    },

    /** Importa backup JSON e restaura os dados */
    async importarJSON(arquivo) {
        const sessao = Acesso.sessao();
        if (!arquivo || !Acesso.podeGravar()) return;
        // Permite escolher novamente o mesmo arquivo, inclusive após cancelar.
        document.getElementById('input-importar').value = '';
        const botao = document.getElementById('btn-importar-json');
        if (botao.disabled) return;
        botao.disabled = true;
        try {
            const dados = await lerBackupJSON(arquivo);
            const { revisao, backup } = await DB.prepararRestauracao();
            if (App.paginaAtual !== 'relatorios' || sessao !== Acesso.sessao() || !Acesso.podeGravar()) return;
            void this.registrarVerificacao(arquivo.name, dados.exportado_em, sessao);
            const pedidosNoArquivo = dados.solicitacoes?.length ?? 0;
            const pedidosAtuais = backup.solicitacoes?.length ?? 0;
            const existentes = backup.ferramentas.length || backup.movimentos.length || pedidosAtuais;
            const resumo = `${arquivo.name} · exportado em ${formatarData(dados.exportado_em)}.` +
                `\nArquivo: ${dados.ferramentas.length} ferramenta(s) e ${dados.movimentos.length} movimento(s).` +
                `\nInventário atual: ${backup.ferramentas.length} ferramenta(s) e ${backup.movimentos.length} movimento(s).` +
                (pedidosNoArquivo || pedidosAtuais ? `\nSolicitações de compra no arquivo: ${pedidosNoArquivo}. No painel atual: ${pedidosAtuais}.` : '');
            const ok = await confirmar(
                'Restaurar Backup',
                resumo + '\n\nA restauração substituirá o estoque, o histórico e as solicitações de compra atuais.',
                'Restaurar',
                existentes ? {
                    texto: JSON.stringify(backup, null, 2),
                    nome: nomeArquivoBackup('yamaguchi_antes_restauracao', backup.exportado_em),
                    aoVerificar: nome => this.registrarVerificacao(nome, backup.exportado_em, sessao),
                } : null
            );
            if (!ok || sessao !== Acesso.sessao()) return;

            const { movimentosSemFerramenta } = await DB.importarDados(dados, { revisao, copiaConfirmada: Boolean(existentes) });
            if (movimentosSemFerramenta) {
                const detalhe = movimentosSemFerramenta === 1
                    ? '1 movimento sem ferramenta cadastrada foi preservado no histórico.'
                    : `${movimentosSemFerramenta} movimentos sem ferramenta cadastrada foram preservados no histórico.`;
                mostrarToast(`Backup restaurado. ${detalhe}`, 'warning', 7000);
            } else {
                mostrarToast('Backup restaurado com sucesso!', 'success');
            }
            await inventarioAlterado(true);
        } catch (err) {
            mostrarToast(err.message || 'Não foi possível restaurar o backup.', 'error');
        } finally {
            botao.disabled = false;
        }
    },

    /** Inclui segundos e milissegundos para distinguir cópias do mesmo minuto. */
    _dataArquivo() {
        const agora = new Date();
        const hora = String(agora.getHours()).padStart(2, '0');
        const minuto = String(agora.getMinutes()).padStart(2, '0');
        const segundo = String(agora.getSeconds()).padStart(2, '0');
        const milissegundo = String(agora.getMilliseconds()).padStart(3, '0');
        return `${dataLocalISO(agora).replace(/-/g, '')}_${hora}${minuto}${segundo}_${milissegundo}`;
    }
};
