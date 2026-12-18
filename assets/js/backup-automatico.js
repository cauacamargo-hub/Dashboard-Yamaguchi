/** Cópia local por revisão e publicação opcional em uma pasta autorizada. */
window.BackupAutomatico = (() => {
    const PASTA = 'Yamaguchi Backups';
    const TRAVA = 'yamaguchi-pasta-backup';
    const PERMISSAO = { mode: 'readwrite' };
    const INTERVALO = 30_000;
    const ESPERA_LOCAL = 5_000;
    const INTERVALO_ARQUIVO = 5 * 60_000;
    const EXTENSAO_JSON = /\.json$/i;
    const EXTENSAO_TEMPORARIO = /\.crswap$/i;
    const el = id => document.getElementById(`backup-${id}`);
    const sessaoEncarregado = () => Acesso.sessao()?.papel === 'encarregado' ? Acesso.sessao() : null;
    const suportaPasta = () => window.isSecureContext && typeof window.showDirectoryPicker === 'function'
        && typeof navigator.locks?.request === 'function';

    let timer;
    let executando = false;
    let acaoEmCurso = false;
    let forcarArquivo = false;
    let tentarNovamenteEm = 0;
    let pastaExibida;

    /** Agrupa alterações consecutivas sem adiar indefinidamente o primeiro lançamento. */
    function agendar(atraso = ESPERA_LOCAL) {
        if (!sessaoEncarregado()) return;
        if (timer && atraso !== 0) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = undefined;
            atualizar();
        }, atraso);
    }

    async function atualizarCopiaLocal(estado) {
        if (estado.local?.revisao === estado.revisao) return;
        const { revisao, backup } = await DB.prepararRestauracao();
        const texto = JSON.stringify(backup);
        // Valida a representação efetivamente gravada com o mesmo validador da restauração.
        DB.validarBackup(JSON.parse(texto));
        await DB.guardarCopiaLocalBackup({
            revisao,
            exportadoEm: backup.exportado_em,
            temDados: Boolean(backup.ferramentas.length || backup.movimentos.length || backup.solicitacoes?.length),
        }, texto);
    }

    async function gravarArquivo(pasta, nome, texto) {
        const arquivo = await pasta.getFileHandle(nome, { create: true });
        const fluxo = await arquivo.createWritable();
        try {
            await fluxo.write(texto);
            await fluxo.close();
        } catch (erro) {
            await fluxo.abort().catch(() => {});
            throw erro;
        }
        const gravado = await arquivo.getFile();
        if (await gravado.text() !== texto) throw new Error('O conteúdo relido da pasta diverge da cópia local.');
        return gravado.size;
    }

    async function identificarResiduos(pasta) {
        const arquivos = [];
        for await (const entrada of pasta.values()) {
            if (entrada.kind !== 'file') continue;
            if (EXTENSAO_TEMPORARIO.test(entrada.name)) {
                arquivos.push({ nome: entrada.name, tipo: 'Temporário .crswap' });
            } else if (EXTENSAO_JSON.test(entrada.name)) {
                try {
                    const arquivo = await entrada.getFile();
                    if (arquivo.size === 0) arquivos.push({ nome: entrada.name, tipo: 'JSON vazio' });
                } catch (erro) {
                    // A pasta pode mudar no Windows durante a conferência.
                    if (erro.name !== 'NotFoundError') throw erro;
                }
            }
        }
        return arquivos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    }

    async function gravarPendente(sessao, agora, { destino, ultimo, local, revisao }) {
        if (local?.revisao !== revisao) return {};
        if (!agora && performance.now() < tentarNovamenteEm) {
            return { alerta: 'A gravação na pasta falhou. Confira a unidade e aguarde nova tentativa.' };
        }

        const { pasta, id } = destino;
        let arquivoAusente = false;
        if (ultimo) {
            try {
                const arquivo = await (await pasta.getFileHandle(ultimo.nome)).getFile();
                arquivoAusente = arquivo.size !== ultimo.tamanho;
                if (!arquivoAusente && ultimo.revisao === revisao) return {};
            } catch (erro) {
                if (erro.name !== 'NotFoundError') throw erro;
                arquivoAusente = true;
            }
        }

        const idade = ultimo ? Date.now() - Date.parse(ultimo.gravadoEm) : Infinity;
        if (!agora && !arquivoAusente && idade >= 0 && idade < INTERVALO_ARQUIVO) return {};

        const copia = await DB.lerCopiaLocalBackup();
        if (!copia || sessao !== sessaoEncarregado()) return {};
        const carimbo = copia.exportadoEm.replace(/[:.]/g, '-');
        const nome = `yamaguchi_auto_${carimbo}_r${copia.revisao}_${crypto.randomUUID()}.json`;
        const tamanho = await gravarArquivo(pasta, nome, copia.texto);
        await DB.confirmarBackupNaPasta(id, {
            nome, tamanho, revisao: copia.revisao, gravadoEm: new Date().toISOString(),
        });
        return {};
    }

    async function publicar(sessao, agora) {
        // Outra aba pode ter escrito ou trocado a pasta enquanto esta aguardava a trava.
        return navigator.locks.request(TRAVA, { ifAvailable: !agora }, async trava => {
            if (!trava || sessao !== sessaoEncarregado()) return { mensagem: 'Backup da pasta em processamento em outra aba.' };
            const estado = await DB.lerEstadoBackupAutomatico();
            const { destino } = estado;
            if (!destino) return {};
            const { pasta } = destino;
            if (await pasta.queryPermission(PERMISSAO) !== 'granted') {
                return { autorizar: true, alerta: 'Autorize novamente a pasta para retomar a cópia externa.' };
            }

            const resultado = await gravarPendente(sessao, agora, estado).catch(erro => {
                tentarNovamenteEm = performance.now() + INTERVALO;
                console.warn('[Backup] Falha na gravação:', erro);
                return { alerta: 'Não foi possível confirmar o arquivo na pasta. Confira a permissão, a unidade e o espaço livre. Use Backup JSON se a falha persistir.' };
            });
            // Confira depois de gravar, sob a mesma trava, para evitar listar a escrita destas abas como falha.
            try {
                resultado.residuos = await identificarResiduos(pasta);
                resultado.destinoId = destino.id;
            } catch (erro) {
                console.warn('[Backup] Falha na inspeção da pasta:', erro);
                resultado.mensagem = 'Não foi possível inspecionar os arquivos na pasta de backup.';
            }
            return resultado;
        });
    }

    function exibirResiduos(arquivos) {
        const resumo = el('residuos-resumo');
        const lista = el('residuos-lista');
        const linhas = arquivos.map(({ nome, tipo }) => `${tipo} · ${nome}`);
        if (lista.children.length !== linhas.length || linhas.some((linha, i) => lista.children[i].textContent !== linha)) {
            lista.replaceChildren(...linhas.map(linha => {
                const item = document.createElement('li');
                item.textContent = linha;
                return item;
            }));
        }
        const quantidade = linhas.length === 1 ? '1 arquivo' : `${linhas.length} arquivos`;
        const rotulo = `Possíveis resíduos de gravação · ${quantidade}`;
        if (resumo.textContent !== rotulo) resumo.textContent = rotulo;
        el('residuos').hidden = linhas.length === 0;
    }

    function renderizar(estado, externo, falhaLocal) {
        const { revisao, local, destino, ultimo } = estado;
        const suporta = suportaPasta();
        const pasta = destino?.pasta;
        pastaExibida = pasta;
        const nomePasta = [destino?.nomePai, pasta?.name].filter(Boolean).join(' / ');
        const statusPasta = pasta ? `Pasta configurada: ${nomePasta}.` : 'Pasta dedicada ainda não configurada.';
        const statusLocal = local
            ? `Cópia no navegador: ${formatarData(local.exportadoEm)} (revisão ${local.revisao}).`
            : 'Nenhuma cópia local confirmada.';
        const statusExterno = ultimo
            ? `Último arquivo automático confirmado: ${formatarData(ultimo.gravadoEm)} (revisão ${ultimo.revisao}). ${ultimo.nome}`
            : 'Nenhum arquivo automático confirmado na pasta atual.';
        const fallback = suporta ? '' : 'A gravação direta em pasta está indisponível nesta abertura. Use Backup JSON e salve na pasta dedicada.';
        const residuos = externo.destinoId === destino?.id ? (externo.residuos ?? []) : [];
        const alertaResiduos = residuos.length ? 'A pasta contém arquivos de backup incompletos ou temporários. Confira os nomes em Relatórios.' : '';
        const aviso = falhaLocal || externo.alerta || alertaResiduos || ((revisao > 0 || local?.temDados) && (!pasta || !suporta)
            ? 'Proteja o histórico fora do navegador. Configure uma pasta ou salve um Backup JSON.' : '');
        const pendencia = suporta && pasta && ultimo?.revisao !== revisao
            ? 'Backup na pasta pendente para a revisão atual.' : '';
        const texto = [statusPasta, statusLocal, statusExterno, fallback, pendencia, alertaResiduos, externo.mensagem, falhaLocal || externo.alerta]
            .filter(Boolean).join('\n');
        if (el('status').textContent !== texto) el('status').textContent = texto;
        exibirResiduos(residuos);
        el('orientacao').hidden = !suporta;
        el('escolher').hidden = !suporta;
        el('autorizar').hidden = !suporta || !pasta || !externo.autorizar;
        el('agora').hidden = !suporta || !pasta || Boolean(externo.autorizar);
        el('desvincular').hidden = !suporta || !pasta;
        el('baixar-local').hidden = !local;
        el('abrir').hidden = App.paginaAtual === 'relatorios';
        if (el('aviso-texto').textContent !== (aviso || '')) el('aviso-texto').textContent = aviso || '';
        el('aviso').hidden = !aviso;
    }

    async function atualizar() {
        const sessao = sessaoEncarregado();
        if (!sessao) return;
        if (executando || acaoEmCurso) {
            agendar();
            return;
        }
        executando = true;
        const agora = forcarArquivo;
        forcarArquivo = false;
        let estado = {};
        let externo = {};
        let falhaLocal = '';
        try {
            estado = await DB.lerEstadoBackupAutomatico();
            await atualizarCopiaLocal(estado);
            if (estado.destino && suportaPasta() && sessao === sessaoEncarregado()) {
                try {
                    externo = await publicar(sessao, agora);
                } catch (erro) {
                    console.warn('[Backup] Falha na pasta:', erro);
                    externo = { alerta: 'Não foi possível confirmar o arquivo na pasta. Confira a permissão, a unidade e o espaço livre. Use Backup JSON se a falha persistir.' };
                }
            }
            estado = await DB.lerEstadoBackupAutomatico();
        } catch (erro) {
            console.warn('[Backup] Falha na cópia local:', erro);
            falhaLocal = 'Falha na cópia local. Preserve os dados do navegador e tente salvar um Backup JSON.';
        } finally {
            executando = false;
            if (sessao === sessaoEncarregado()) renderizar(estado, externo, falhaLocal);
        }
    }

    async function executarAcao(acao) {
        const sessao = sessaoEncarregado();
        if (!sessao || acaoEmCurso) return;
        acaoEmCurso = true;
        const ids = ['escolher', 'autorizar', 'agora', 'baixar-local', 'desvincular'];
        ids.forEach(id => { el(id).disabled = true; });
        try {
            await acao(sessao);
        } catch (erro) {
            if (sessao === sessaoEncarregado() && erro.name !== 'AbortError') {
                console.warn('[Backup] Falha na ação:', erro);
                mostrarToast('A ação de backup falhou. Confira a permissão e o acesso à pasta.', 'warning');
            }
        } finally {
            ids.forEach(id => { el(id).disabled = false; });
            acaoEmCurso = false;
            agendar(0);
        }
    }

    function iniciar() {
        el('abrir').onclick = () => {
            navegarPara('relatorios');
            el('abrir').hidden = true;
            document.getElementById('topbar-title').focus();
        };
        el('escolher').onclick = () => executarAcao(async sessao => {
            // O seletor deve ser chamado diretamente a partir do clique.
            const pai = await window.showDirectoryPicker({ ...PERMISSAO, id: 'yamaguchi-backups' });
            await navigator.locks.request(TRAVA, async () => {
                if (sessao !== sessaoEncarregado()) return;
                const pasta = await pai.getDirectoryHandle(PASTA, { create: true });
                if (sessao !== sessaoEncarregado()) return;
                await DB.definirPastaBackup(pasta, pai.name);
                forcarArquivo = true;
            });
        });
        el('autorizar').onclick = () => executarAcao(async () => {
            if (await pastaExibida?.requestPermission(PERMISSAO) === 'granted') forcarArquivo = true;
        });
        el('agora').onclick = () => {
            forcarArquivo = true;
            agendar(0);
        };
        el('baixar-local').onclick = () => executarAcao(async sessao => {
            const copia = await DB.lerCopiaLocalBackup();
            if (!copia || sessao !== sessaoEncarregado()) return;
            baixarArquivo(new Blob([copia.texto], { type: 'application/json' }),
                nomeArquivoBackup('yamaguchi_copia_local', copia.exportadoEm));
            mostrarToast('Download solicitado. Confira o arquivo salvo em Verificar backup JSON.', 'info');
        });
        el('desvincular').onclick = () => executarAcao(sessao => navigator.locks.request(TRAVA, () => {
            if (sessao === sessaoEncarregado()) return DB.definirPastaBackup(null);
        }));
        setInterval(() => agendar(0), INTERVALO);
        document.addEventListener('visibilitychange', () => agendar(0));
    }

    return { iniciar, agendar };
})();
