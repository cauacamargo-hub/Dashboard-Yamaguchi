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
        try {
            _rel.todos     = await DB.listarMovimentos();
            _rel.filtrados = [..._rel.todos];
            _rel.pagina    = 1;

            this.renderizarTabela();
            this.registrarEventos();
        } catch (err) {
            mostrarErroGranular(err, 'relatorios-carregar');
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
            listeners.push({ element: el, event: 'input', handler });
            listeners.push({ element: el, event: 'change', handler });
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
        const busca   = document.getElementById('rel-busca').value.toLowerCase();
        const tipo    = document.getElementById('rel-tipo').value;
        const dataIni = document.getElementById('rel-data-ini').value;
        const dataFim = document.getElementById('rel-data-fim').value;

        _rel.filtrados = _rel.todos.filter(m => {
            const data = m.data_movimento ? m.data_movimento.split('T')[0] : '';

            if (tipo && m.tipo !== tipo)   return false;
            if (dataIni && data < dataIni) return false;
            if (dataFim && data > dataFim) return false;
            if (busca && !(
                (m.ferramenta_nome || '').toLowerCase().includes(busca) ||
                (m.ferramenta_codigo || '').toLowerCase().includes(busca) ||
                (m.responsavel || '').toLowerCase().includes(busca) ||
                (m.maquina_destino || '').toLowerCase().includes(busca)
            )) return false;

            return true;
        });

        this.renderizarTabela();
    },

    /** Limpa todos os filtros e recarrega a lista completa */
    limparFiltros() {
        ['rel-busca', 'rel-tipo', 'rel-data-ini', 'rel-data-fim'].forEach(id => {
            document.getElementById(id).value = '';
        });
        _rel.filtrados = [..._rel.todos];
        _rel.pagina    = 1;
        this.renderizarTabela();
    },

    /** Renderiza a tabela com paginação */
    renderizarTabela() {
        const inicio = (_rel.pagina - 1) * _rel.porPagina;
        const fim    = inicio + _rel.porPagina;
        const pagina = _rel.filtrados.slice(inicio, fim);
        const total  = _rel.filtrados.length;
        const totalPaginas = Math.ceil(total / _rel.porPagina) || 1;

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
            tbody.innerHTML = pagina.map(m => `
                <tr>
                    <td style="white-space:nowrap;font-size:12px;">${formatarData(m.data_movimento)}</td>
                    <td class="font-mono">${m.ferramenta_codigo || '—'}</td>
                    <td>
                        <div style="font-weight:600;">${m.ferramenta_nome || '—'}</div>
                    </td>
                    <td>
                        <span class="badge badge-${m.tipo}">
                            <span class="badge-dot"></span>
                            ${m.tipo === 'entrada' ? 'Entrada' : 'Saída'}
                        </span>
                    </td>
                    <td style="font-weight:700;text-align:center;">${m.quantidade}</td>
                    <td>${m.responsavel || '—'}</td>
                    <td>${m.maquina_destino || '—'}</td>
                    <td style="font-size:12px;color:var(--text-muted);max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${m.observacoes || ''}">
                        ${m.observacoes || '—'}
                    </td>
                </tr>
            `).join('');
        }

        // Atualiza paginação
        this.renderizarPaginacao(total, totalPaginas);
    },

    /** Renderiza os controles de paginação */
    renderizarPaginacao(total, totalPaginas) {
        const el = document.getElementById('rel-paginacao');
        if (total === 0) { el.innerHTML = ''; return; }

        const inicio = Math.min((_rel.pagina - 1) * _rel.porPagina + 1, total);
        const fim    = Math.min(_rel.pagina * _rel.porPagina, total);

        // Gera botões de páginas (máx 5 visíveis)
        let pagBtns = '';
        const range = 2;
        for (let i = 1; i <= totalPaginas; i++) {
            if (i === 1 || i === totalPaginas || (i >= _rel.pagina - range && i <= _rel.pagina + range)) {
                pagBtns += `<button class="page-btn ${i === _rel.pagina ? 'active' : ''}" onclick="Relatorios.irPara(${i})">${i}</button>`;
            } else if (i === _rel.pagina - range - 1 || i === _rel.pagina + range + 1) {
                pagBtns += `<span style="padding:5px 4px;color:var(--text-muted);">…</span>`;
            }
        }

        el.innerHTML = `
            <span>Exibindo ${inicio}–${fim} de ${total}</span>
            <div class="pagination-btns">
                <button class="page-btn" onclick="Relatorios.irPara(${_rel.pagina - 1})" ${_rel.pagina === 1 ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''}>‹ Anterior</button>
                ${pagBtns}
                <button class="page-btn" onclick="Relatorios.irPara(${_rel.pagina + 1})" ${_rel.pagina === totalPaginas ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''}>Próximo ›</button>
            </div>`;
    },

    /** Navega para uma página específica */
    irPara(pagina) {
        const max = Math.ceil(_rel.filtrados.length / _rel.porPagina) || 1;
        if (pagina < 1 || pagina > max) return;
        _rel.pagina = pagina;
        this.renderizarTabela();
    },

    /** Exporta o histórico filtrado como CSV */
    exportarCSV() {
        if (_rel.filtrados.length === 0) {
            mostrarToast('Nenhum dado para exportar.', 'warning');
            return;
        }

        const cabecalho = ['Data','Código','Ferramenta','Tipo','Quantidade','Responsável','Máquina','Observações'];
        const linhas = _rel.filtrados.map(m => [
            formatarData(m.data_movimento),
            m.ferramenta_codigo || '',
            m.ferramenta_nome   || '',
            m.tipo === 'entrada' ? 'Entrada' : 'Saída',
            m.quantidade,
            m.responsavel       || '',
            m.maquina_destino   || '',
            (m.observacoes      || '').replace(/"/g, '""'),
        ].map(v => `"${v}"`).join(';'));

        const csv  = '\uFEFF' + [cabecalho.join(';'), ...linhas].join('\r\n'); // BOM para Excel
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        this._download(blob, `yamaguchi_historico_${this._dataArquivo()}.csv`);
        mostrarToast(`${_rel.filtrados.length} registros exportados em CSV.`, 'success');
    },

    /** Exporta backup completo do banco como JSON */
    async exportarJSON() {
        try {
            const dados = await DB.exportarDados();
            const json  = JSON.stringify(dados, null, 2);
            const blob  = new Blob([json], { type: 'application/json' });
            this._download(blob, `yamaguchi_backup_${this._dataArquivo()}.json`);
            mostrarToast('Backup completo exportado com sucesso!', 'success');
        } catch (err) {
            mostrarErroGranular(err, 'relatorios-exportar-json');
        }
    },

    /** Importa backup JSON e restaura os dados */
    async importarJSON(arquivo) {
        if (!arquivo) return;

        const ok = await confirmar(
            'Restaurar Backup',
            'ATENÇÃO: Esta ação substituirá TODOS os dados atuais pelos dados do arquivo. Deseja continuar?',
            'Restaurar'
        );
        if (!ok) return;

        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const dados = JSON.parse(e.target.result);
                if (!dados.ferramentas || !dados.movimentos) throw new Error('Formato inválido');

                await DB.importarDados(dados);
                mostrarToast('Backup restaurado com sucesso!', 'success');
                await this.carregar();
            } catch (err) {
                mostrarErroGranular(err, 'relatorios-importar-json');
            }
        };
        reader.readAsText(arquivo);

        // Reseta o input para permitir reimportar o mesmo arquivo
        document.getElementById('input-importar').value = '';
    },

    /** Dispara download de um Blob */
    _download(blob, nome) {
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href = url; a.download = nome;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    /** Formata a data atual para nome de arquivo: YYYYMMDD_HHMM */
    _dataArquivo() {
        // Remove hífens e ':' e substitui o 'T' separador por '_'
        return new Date().toISOString().slice(0, 16)
            .replace(/-|:/g, '')
            .replace('T', '_');
    }
};
