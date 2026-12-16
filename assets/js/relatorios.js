/**
 * relatorios.js — Módulo: Histórico e Relatórios
 * Dashboard Yamaguchi — Controle de Ferramentas de Usinagem
 *
 * Funcionalidades:
 *  - Tabela paginada de todos os movimentos
 *  - Filtros: período, tipo (entrada/saída), responsável
 *  - Exportar CSV do histórico filtrado
 *  - Exportar JSON (backup completo do banco)
 *  - Importar JSON (restaurar backup em nova máquina)
 */

// Estado interno de paginação e dados filtrados
const _rel = {
    todos:     [],   // Todos os movimentos carregados
    filtrados: [],   // Resultado após os filtros
    pagina:    1,
    porPagina: 15,
};

window.Relatorios = {

    /** Carrega e inicializa a tela de relatórios */
    async carregar() {
        const vigente = iniciarCarregamento('relatorios');
        try {
            const movimentos = await DB.listarMovimentos();
            if (!vigente()) return;
            _rel.todos = movimentos;
            this.filtrar();
            this.registrarEventos();
        } catch (err) {
            if (vigente()) mostrarErroGranular(err, 'relatorios-carregar');
        }
    },

    /** Registra eventos de filtro e exportação (com AbortController para limpeza automática) */
    registrarEventos() {
        const ids = ['rel-busca', 'rel-tipo', 'rel-data-ini', 'rel-data-fim'];
        const listeners = [];

        // Cria listeners para cada campo de filtro
        ids.forEach(id => {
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
        const busca   = document.getElementById('rel-busca').value.trim().toLowerCase();
        const tipo    = document.getElementById('rel-tipo').value;
        const dataIni = document.getElementById('rel-data-ini').value;
        const dataFim = document.getElementById('rel-data-fim').value;

        const periodoInvalido = dataIni && dataFim && dataIni > dataFim;
        _rel.filtrados = periodoInvalido ? [] : _rel.todos.filter(m => {
            if (tipo && m.tipo !== tipo) return false;
            if (dataIni || dataFim) {
                const data = dataLocalISO(new Date(m.data_movimento));
                if ((dataIni && data < dataIni) || (dataFim && data > dataFim)) return false;
            }
            if (busca && !(
                (m.ferramenta_nome || '').toLowerCase().includes(busca) ||
                (m.ferramenta_codigo || '').toLowerCase().includes(busca) ||
                (m.responsavel || '').toLowerCase().includes(busca) ||
                (m.maquina_destino || '').toLowerCase().includes(busca) ||
                (m.referencia || '').toLowerCase().includes(busca)
            )) return false;

            return true;
        });

        _rel.pagina = Math.min(_rel.pagina, Math.ceil(_rel.filtrados.length / _rel.porPagina) || 1);
        this.renderizarTabela();
        if (periodoInvalido) {
            document.getElementById('rel-count').textContent = 'A data inicial deve ser igual ou anterior à data final.';
        }
    },

    /** Limpa todos os filtros e recarrega a lista completa */
    limparFiltros() {
        ['rel-busca', 'rel-tipo', 'rel-data-ini', 'rel-data-fim'].forEach(id => {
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
                maquina.textContent = m.maquina_destino || '—';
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

    /** Descreve os vínculos e a auditoria para a tabela e o CSV. */
    detalhesMovimento(movimento) {
        const partes = [movimento.observacoes];
        const resumoPastilha = resumoDevolucaoPastilha(movimento);
        if (resumoPastilha) {
            partes.push(resumoPastilha);
            if (movimento.controle_pastilha.operador) partes.push('Operador: ' + movimento.controle_pastilha.operador);
        }
        if (movimento.natureza === 'ajuste') partes.push('Saldo: ' + movimento.saldo_anterior + ' → ' + movimento.saldo_novo);
        if (movimento.saida_id) partes.push('Retirada #' + movimento.saida_id);
        if (movimento.referencia) partes.push('Referência: ' + movimento.referencia);
        return partes.filter(Boolean).join(' · ');
    },

    /** Exporta o histórico filtrado como CSV. */
    exportarCSV() {
        if (Acesso.sessao()?.papel !== 'encarregado') return;
        if (_rel.filtrados.length === 0) {
            mostrarToast('Nenhum dado para exportar.', 'warning');
            return;
        }

        const cabecalho = ['Data','Código','Ferramenta','Tipo','Quantidade','Responsável','Máquina','Observações'];
        const linhas = _rel.filtrados.map(m => [
            formatarData(m.data_movimento),
            m.ferramenta_codigo || '',
            m.ferramenta_nome   || '',
            rotuloMovimento(m),
            m.quantidade,
            m.responsavel       || '',
            m.maquina_destino   || '',
            this.detalhesMovimento(m),
        ].map(celulaCSV).join(';'));

        const csv  = '\uFEFF' + [cabecalho.join(';'), ...linhas].join('\r\n'); // BOM para Excel
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        baixarArquivo(blob, `yamaguchi_historico_${this._dataArquivo()}.csv`);
        mostrarToast(`${_rel.filtrados.length} registros exportados em CSV.`, 'success');
    },

    /** Exporta backup completo do banco como JSON */
    async exportarJSON(arquivo = `yamaguchi_backup_${this._dataArquivo()}.json`) {
        const sessao = Acesso.sessao();
        if (sessao?.papel !== 'encarregado') return;
        try {
            const dados = await DB.exportarDados();
            if (sessao !== Acesso.sessao()) return;
            this.baixarJSON(dados, arquivo);
            mostrarToast('Download solicitado. Confira se o Backup JSON foi salvo.', 'info');
        } catch (err) {
            mostrarErroGranular(err, 'relatorios-exportar-json');
        }
    },

    baixarJSON(dados, arquivo) {
        const json = JSON.stringify(dados, null, 2);
        baixarArquivo(new Blob([json], { type: 'application/json' }), arquivo);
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
            const { revisao, backup } = await DB.prepararRestauracao();
            if (App.paginaAtual !== 'relatorios' || sessao !== Acesso.sessao() || !Acesso.podeGravar()) return;
            const existentes = backup.ferramentas.length || backup.movimentos.length;
            const resumo = `${arquivo.name} · exportado em ${formatarData(dados.exportado_em)}.` +
                `\nArquivo: ${dados.ferramentas.length} ferramenta(s) e ${dados.movimentos.length} movimento(s).` +
                `\nInventário atual: ${backup.ferramentas.length} ferramenta(s) e ${backup.movimentos.length} movimento(s).`;
            const ok = await confirmar(
                'Restaurar Backup',
                resumo + '\n\nA restauração substituirá todo o estoque e o histórico atuais.',
                'Restaurar',
                existentes ? {
                    texto: JSON.stringify(backup, null, 2),
                    nome: `yamaguchi_antes_restauracao_${this._dataArquivo()}.json`,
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
