/** Controle local do piloto. A autoridade de gravação é conferida na transação do IndexedDB. */
window.Acesso = (() => {
    const CHAVE = 'controleAcesso';
    const DURACAO = 30 * 86_400_000;
    const TOLERANCIA = 5 * 60_000;
    const ITERACOES = 600_000;
    const PAPEIS = ['admin', 'encarregado'];
    let sessao = null;
    let resumo = null;

    function ler() {
        return executarTransacao('configuracoes', 'readonly', (tx, resultado) => {
            const pedido = tx.objectStore('configuracoes').get(CHAVE);
            resultado(() => pedido.result);
        });
    }

    // Web Crypto é assíncrono. Derive/verifique antes de abrir a transação de escrita.
    function alterar(operacao) {
        return executarTransacao('configuracoes', 'readwrite', (tx, resultado, executar) => {
            const store = tx.objectStore('configuracoes');
            const pedido = store.get(CHAVE);
            pedido.onsuccess = () => executar(() => {
                const controle = operacao(pedido.result);
                store.put(controle, CHAVE);
                resultado(() => controle);
            });
        });
    }

    function disponivel() {
        return Boolean(globalThis.crypto?.subtle && globalThis.crypto?.getRandomValues);
    }

    async function derivar(senha, salt, iteracoes) {
        if (!disponivel()) {
            throw new Error('Este navegador não oferece Web Crypto nesta abertura. Use um navegador compatível no mesmo perfil ou restaure seu backup em uma instalação compatível.');
        }
        const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iteracoes }, chave, 256);
        return new Uint8Array(bits);
    }

    function validarSenha(senha) {
        if (typeof senha !== 'string' || senha.length < 12 || senha.length > 128 || !senha.trim()) {
            throw new Error('Use uma senha de 12 a 128 caracteres.');
        }
    }

    async function criarVerificador(segredo) {
        if (!disponivel()) throw new Error('Web Crypto indisponível nesta abertura do painel.');
        const salt = crypto.getRandomValues(new Uint8Array(16));
        return { salt, iteracoes: ITERACOES, hash: await derivar(segredo, salt, ITERACOES) };
    }

    async function conferir(segredo, verificador) {
        if (typeof segredo !== 'string' || segredo.length > 128
            || verificador?.salt?.length !== 16 || verificador?.hash?.length !== 32
            || !Number.isSafeInteger(verificador.iteracoes) || verificador.iteracoes < 600_000
            || verificador.iteracoes > 2_000_000) return false;
        const hash = await derivar(segredo, verificador.salt, verificador.iteracoes);
        let diferenca = 0;
        for (let i = 0; i < hash.length; i++) diferenca |= hash[i] ^ verificador.hash[i];
        return diferenca === 0;
    }

    function novaJanela(agora) {
        return { ativadoEm: agora, expiraEm: agora + DURACAO, bloqueado: false };
    }

    function estado(perfil, ultimoHorarioVisto, agora = Date.now()) {
        if (perfil?.bloqueado === true) return 'bloqueado';
        if (perfil?.ativadoEm === null && perfil.expiraEm === null) return 'aguardando';
        if (!Number.isSafeInteger(perfil?.ativadoEm) || !Number.isSafeInteger(perfil?.expiraEm)
            || perfil.expiraEm - perfil.ativadoEm !== DURACAO || !Number.isFinite(new Date(perfil.expiraEm).getTime())
            || !Number.isSafeInteger(ultimoHorarioVisto)) return 'recuperacao';
        if (agora + TOLERANCIA < ultimoHorarioVisto) return 'relogio';
        return Math.max(agora, ultimoHorarioVisto) >= perfil.expiraEm ? 'expirado' : 'ativo';
    }

    function observar(controle, agora) {
        if (Number.isSafeInteger(controle.ultimoHorarioVisto)) {
            controle.ultimoHorarioVisto = Math.max(agora, controle.ultimoHorarioVisto);
        }
    }

    function perfilDaSessao(controle, atual) {
        if (!atual || atual !== sessao) return null;
        const perfil = controle?.perfis?.[atual.papel];
        return perfil?.versaoCredencial === atual.versaoCredencial ? perfil : null;
    }

    function atualizarResumo(controle, atual) {
        const perfil = perfilDaSessao(controle, atual);
        if (!perfil || atual !== sessao) return null;
        // O administrador consulta o prazo do encarregado, sem uma janela própria.
        const encarregado = controle.perfis.encarregado;
        resumo = {
            papel: atual.papel,
            estado: estado(encarregado, controle.ultimoHorarioVisto),
            expiraEm: encarregado?.expiraEm,
        };
        return resumo;
    }

    async function configurar(senhaAdmin) {
        validarSenha(senhaAdmin);
        const admin = await criarVerificador(senhaAdmin);
        const codigo = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
        const recuperacao = await criarVerificador(codigo);
        await alterar(controle => {
            if (controle !== undefined) throw new Error('A instalação já foi configurada. Entre com sua senha.');
            const agora = Date.now();
            return {
                ultimoHorarioVisto: agora,
                recuperacao,
                perfis: {
                    admin: { verificador: admin, versaoCredencial: 1 },
                    encarregado: { versaoCredencial: 1, ativadoEm: null, expiraEm: null },
                },
            };
        });
        return codigo;
    }

    async function entrar(papel, senha) {
        if (!PAPEIS.includes(papel)) throw new Error('Perfil inválido.');
        const anterior = (await ler())?.perfis?.[papel];
        if (!anterior || (papel === 'admin' && !await conferir(senha, anterior.verificador))) {
            throw new Error('Perfil ou senha inválidos.');
        }
        const controle = await alterar(dados => {
            const perfil = dados?.perfis?.[papel];
            if (perfil?.versaoCredencial !== anterior.versaoCredencial) throw new Error('A senha mudou. Entre novamente.');
            const agora = Date.now();
            // Instalações anteriores podem ter um verificador do encarregado.
            if (papel === 'encarregado') delete perfil.verificador;
            observar(dados, agora);
            if (papel === 'encarregado' && perfil.bloqueado !== true
                && perfil.ativadoEm === null && perfil.expiraEm === null && Number.isSafeInteger(dados.ultimoHorarioVisto)
                && agora + TOLERANCIA >= dados.ultimoHorarioVisto) {
                Object.assign(perfil, novaJanela(Math.max(agora, dados.ultimoHorarioVisto)));
            }
            return dados;
        });
        sessao = Object.freeze({ papel, versaoCredencial: controle.perfis[papel].versaoCredencial });
        return atualizarResumo(controle, sessao);
    }

    async function reavaliar(atual) {
        const controle = await ler();
        if (!perfilDaSessao(controle, atual)) return null;
        // Persiste a observação sem sobrescrever mudanças concorrentes de credenciais ou prazo.
        if (Date.now() > controle.ultimoHorarioVisto) {
            const gravado = await alterar(dados => {
                if (perfilDaSessao(dados, atual)) observar(dados, Date.now());
                return dados;
            });
            return atualizarResumo(gravado, atual);
        }
        return atualizarResumo(controle, atual);
    }

    function erroGravacao(controle, atual) {
        const perfil = perfilDaSessao(controle, atual);
        if (!perfil) return 'A sessão mudou. Entre novamente.';
        if (atual.papel !== 'encarregado') return 'O inventário é operado pelo encarregado.';
        const agora = Date.now();
        observar(controle, agora);
        const situacao = estado(perfil, controle.ultimoHorarioVisto, agora);
        if (situacao === 'relogio') return 'Horário inconsistente. Peça ao administrador para conferir o relógio.';
        if (situacao !== 'ativo') return 'Modo somente leitura. Peça ao administrador para regularizar o período.';
        return null;
    }

    async function administrar(acao, senhaAdmin, novaSenha) {
        const atual = sessao;
        const dados = await ler();
        if (atual?.papel !== 'admin' || !perfilDaSessao(dados, atual)
            || !await conferir(senhaAdmin, dados.perfis.admin.verificador)) {
            throw new Error('Confirme a senha do administrador.');
        }
        if (!['renovar', 'encerrar', 'senha', 'relogio'].includes(acao)) throw new Error('Ação inválida.');
        let verificador;
        if (acao === 'senha') {
            validarSenha(novaSenha);
            verificador = await criarVerificador(novaSenha);
        }
        const controle = await alterar(controle => {
            if (!perfilDaSessao(controle, atual)) throw new Error('A sessão mudou. Entre novamente.');
            const agora = Date.now();
            const perfilAdmin = controle.perfis.admin;
            if (acao === 'renovar') {
                if (!Number.isSafeInteger(controle.ultimoHorarioVisto) || agora + TOLERANCIA < controle.ultimoHorarioVisto) {
                    throw new Error('Confira e confirme o relógio antes de renovar.');
                }
                Object.assign(controle.perfis.encarregado, novaJanela(Math.max(agora, controle.ultimoHorarioVisto)));
            }
            if (acao === 'encerrar') controle.perfis.encarregado.bloqueado = true;
            if (acao === 'senha') Object.assign(perfilAdmin, { verificador, versaoCredencial: perfilAdmin.versaoCredencial + 1 });
            if (acao === 'relogio') controle.ultimoHorarioVisto = agora;
            observar(controle, agora);
            return controle;
        });
        if (sessao === atual && acao === 'senha') {
            sessao = Object.freeze({ papel: 'admin', versaoCredencial: controle.perfis.admin.versaoCredencial });
        }
        atualizarResumo(controle, sessao);
    }

    async function recuperar(codigo, senha) {
        validarSenha(senha);
        const dados = await ler();
        if (!await conferir(codigo.trim().toLowerCase(), dados?.recuperacao)) throw new Error('Código de recuperação inválido.');
        const verificador = await criarVerificador(senha);
        await alterar(controle => {
            if (controle?.perfis?.admin?.versaoCredencial !== dados.perfis.admin.versaoCredencial) {
                throw new Error('As credenciais mudaram em outra aba. Tente novamente.');
            }
            const admin = controle.perfis.admin;
            Object.assign(admin, { verificador, versaoCredencial: admin.versaoCredencial + 1 });
            return controle;
        });
    }

    return {
        CHAVE, disponivel, configurado: async () => (await ler()) !== undefined,
        configurar, entrar, administrar, recuperar, reavaliar, erroGravacao,
        sessao: () => sessao, resumo: () => resumo,
        podeGravar: () => resumo?.papel === 'encarregado' && resumo.estado === 'ativo',
        bloquear() { sessao = null; resumo = null; },
    };
})();

/** Liga o painel e os diálogos existentes ao estado da sessão. */
const TelaAcesso = (() => {
    const el = id => document.getElementById(id);
    let modo;
    let bloqueioVerificacao = false;
    let restaurarAposLogin = false;
    let inventarioVazio = false;

    function controlarSenha() {
        const exigeSenha = modo !== 'entrar' || el('acesso-perfil').value === 'admin';
        el('acesso-grupo-senha').hidden = !exigeSenha;
        el('acesso-senha').required = exigeSenha;
        el('acesso-senha').disabled = !exigeSenha;
    }

    function mostrarModo(proximo) {
        modo = proximo;
        const configuracao = modo === 'configurar';
        const recuperacao = modo === 'recuperar';
        el('acesso-erro').textContent = '';
        el('acesso-opcoes').hidden = modo !== 'opcoes';
        el('acesso-guardar-codigo').hidden = modo !== 'codigo';
        el('acesso-gestao').hidden = modo !== 'administrar';
        el('acesso-form').hidden = !['entrar', 'configurar', 'recuperar'].includes(modo);
        el('acesso-form').reset();
        el('acesso-grupo-perfil').hidden = modo !== 'entrar';
        controlarSenha();
        el('acesso-grupo-codigo').hidden = !recuperacao;
        el('acesso-codigo').required = recuperacao;
        el('acesso-senha').minLength = modo === 'entrar' ? 0 : 12;
        el('acesso-senha').autocomplete = modo === 'entrar' ? 'current-password' : 'new-password';
        el('acesso-rotulo-senha').textContent = configuracao ? 'Senha do administrador' : recuperacao ? 'Nova senha do administrador' : 'Senha';
        el('acesso-enviar').textContent = configuracao ? 'Configurar instalação' : recuperacao ? 'Redefinir senha' : 'Entrar';
        el('acesso-alternar').textContent = modo === 'entrar' ? 'Recuperar senha de administrador' : 'Voltar';
        if (modo === 'administrar') el('acesso-gerenciar').focus();
        else if (modo === 'codigo') el('acesso-continuar').focus();
        else if (modo === 'entrar') el('acesso-perfil').focus();
        else if (!el('acesso-form').hidden) el(recuperacao ? 'acesso-codigo' : 'acesso-senha').focus();
        else el('acesso-titulo').focus();
    }

    function fecharAcoes() {
        for (const id of ['modal-confirm', 'modal-input-texto', 'overlay-ferramenta', 'modal-pastilha', 'modal-solicitacao-compra',
            'modal-item-faltante', 'modal-vincular-item']) {
            if (el(id).open) el(id).close();
        }
    }

    function bloquear(mensagem = '') {
        Acesso.bloquear();
        App.carregamento++;
        inventarioVazio = false;
        for (const pagina of Object.keys(App.pageControllers)) limparListenersDaPagina(pagina);
        fecharAcoes();
        if (el('acesso-admin').open) el('acesso-admin').close();
        el('acesso-admin-form').reset();
        el('form-movimento').reset();
        el('emuso-busca').value = '';
        el('form-ferramenta').reset();
        el('toast-container').replaceChildren();
        for (const aviso of el('avisos-painel').querySelectorAll('[data-toast-erro], [data-toast-status]')) aviso.textContent = '';
        el('sidebar').classList.remove('open');
        el('sidebar-overlay').classList.remove('open');
        el('btn-hamburger').setAttribute('aria-expanded', 'false');
        document.querySelector('main').inert = false;
        el('skip-content').inert = false;
        document.body.dataset.painelBloqueado = '';
        el('acesso-entrada').hidden = false;
        mostrarModo('entrar');
        el('acesso-erro').textContent = mensagem;
    }

    function exibirDemonstracao(vazio) {
        inventarioVazio = vazio;
        el('btn-demonstracao').hidden = !vazio || !Acesso.podeGravar();
    }

    function aplicarControles(resumo) {
        const data = Number.isSafeInteger(resumo.expiraEm) && Number.isFinite(new Date(resumo.expiraEm).getTime())
            ? formatarData(new Date(resumo.expiraEm).toISOString()) : '';
        const mensagens = {
            ativo: `até ${data}`,
            aguardando: 'aguardando ativação',
            bloqueado: 'acesso encerrado pelo administrador · somente leitura',
            expirado: 'período vencido · somente leitura',
            relogio: 'confira o relógio · somente leitura',
            recuperacao: 'período indisponível · somente leitura',
        };
        const texto = `Encarregado · ${mensagens[resumo.estado]}`;
        const status = el(resumo.papel === 'admin' ? 'acesso-prazo-admin' : 'acesso-status');
        if (status.textContent !== texto) status.textContent = texto;
        if (resumo.papel === 'admin') return;

        const ativo = Acesso.podeGravar();
        el('btn-importar-json').hidden = !ativo;
        el('btn-nova-ferramenta').disabled = !ativo;
        el('btn-solicitar-item').disabled = !ativo;
        el('mov-solicitar-item').disabled = !ativo;
        for (const botao of document.querySelectorAll('[data-grava-solicitacao]')) botao.disabled = !ativo;
        el('form-movimento').inert = !ativo;
        exibirDemonstracao(inventarioVazio);
        for (const botao of document.querySelectorAll('[data-acao-ferramenta]')) botao.disabled = !ativo;
        for (const botao of document.querySelectorAll('[data-saida-id]')) {
            botao.disabled = !ativo || botao.hasAttribute('data-cadastro-excluido');
        }
    }

    async function reavaliar() {
        const sessao = Acesso.sessao();
        if (!sessao || bloqueioVerificacao) return;
        bloqueioVerificacao = true;
        const anterior = Acesso.resumo()?.estado;
        try {
            const resumo = await Acesso.reavaliar(sessao);
            if (Acesso.sessao() !== sessao) return;
            if (!resumo) {
                bloquear('As credenciais mudaram. Entre novamente.');
                return;
            }
            if (anterior === 'ativo' && resumo.estado !== 'ativo') fecharAcoes();
            aplicarControles(resumo);
        } catch (err) {
            if (Acesso.sessao() === sessao) bloquear('Não foi possível verificar a sessão. Entre novamente.');
        } finally {
            bloqueioVerificacao = false;
        }
    }

    async function autenticar(evento) {
        evento.preventDefault();
        const botao = el('acesso-enviar');
        if (botao.disabled) return;
        botao.disabled = true;
        el('acesso-alternar').disabled = true;
        el('acesso-erro').textContent = '';
        const senha = el('acesso-senha').value;
        try {
            if (modo === 'configurar') {
                el('acesso-codigo-gerado').textContent = await Acesso.configurar(senha);
                mostrarModo('codigo');
                return;
            }
            if (modo === 'recuperar') {
                await Acesso.recuperar(el('acesso-codigo').value, senha);
                canalInventario?.postMessage({ acesso: true });
                mostrarModo('entrar');
                el('acesso-perfil').value = 'admin';
                controlarSenha();
                el('acesso-senha').focus();
                return;
            }
            const resumo = await Acesso.entrar(el('acesso-perfil').value, senha);
            if (resumo.papel === 'admin') {
                mostrarModo('administrar');
                aplicarControles(resumo);
                return;
            }
            el('acesso-entrada').hidden = true;
            delete document.body.dataset.painelBloqueado;
            BackupAutomatico.agendar(0);
            aplicarControles(resumo);
            const abrirRestauracao = restaurarAposLogin && Acesso.podeGravar();
            if (abrirRestauracao) restaurarAposLogin = false;
            const pagina = abrirRestauracao ? 'relatorios' : 'dashboard';
            const carregamento = navegarPara(pagina);
            el('topbar-title').focus();
            await carregamento;
        } catch (err) {
            el('acesso-erro').textContent = err.message;
            if (modo === 'configurar' && await Acesso.configurado()) {
                mostrarModo('entrar');
                el('acesso-erro').textContent = 'A instalação já foi configurada. Entre com sua senha.';
            }
        } finally {
            el('acesso-senha').value = '';
            el('acesso-codigo').value = '';
            botao.disabled = false;
            el('acesso-alternar').disabled = false;
        }
    }

    function controlesAdmin() {
        const acao = el('acesso-admin-acao').value;
        el('acesso-admin-grupo-senha').hidden = acao !== 'senha';
        el('acesso-admin-nova-senha').required = acao === 'senha';
    }

    async function administrar(evento) {
        evento.preventDefault();
        const botao = el('acesso-admin-enviar');
        if (botao.disabled) return;
        botao.disabled = true;
        const dialogo = el('acesso-admin');
        el('acesso-admin-fechar').disabled = true;
        const acao = el('acesso-admin-acao').value;
        try {
            await Acesso.administrar(acao, el('acesso-admin-senha').value, el('acesso-admin-nova-senha').value);
            canalInventario?.postMessage({ acesso: true });
            if (Acesso.resumo()) aplicarControles(Acesso.resumo());
            dialogo.close();
        } catch (err) {
            if (dialogo.open) el('acesso-admin-erro').textContent = err.message;
        } finally {
            el('acesso-admin-senha').value = '';
            el('acesso-admin-nova-senha').value = '';
            el('acesso-admin-fechar').disabled = false;
            botao.disabled = false;
        }
    }

    async function iniciar() {
        const configurado = await Acesso.configurado();
        if (!configurado && !Acesso.disponivel()) {
            mostrarModo('indisponivel');
            el('acesso-erro').textContent = 'Web Crypto indisponível nesta abertura. Use uma instalação compatível. Preserve os dados deste navegador e os backups existentes.';
            return;
        }
        el('acesso-configurar').onclick = () => { restaurarAposLogin = false; mostrarModo('configurar'); };
        el('acesso-restaurar').onclick = () => { restaurarAposLogin = true; mostrarModo('configurar'); };
        el('acesso-alternar').onclick = () => {
            if (modo === 'configurar') mostrarModo('opcoes');
            else mostrarModo(modo === 'entrar' ? 'recuperar' : 'entrar');
        };
        el('acesso-continuar').onclick = () => {
            el('acesso-codigo-gerado').textContent = '';
            mostrarModo('entrar');
        };
        el('acesso-perfil').addEventListener('change', controlarSenha);
        el('acesso-form').addEventListener('submit', autenticar);
        el('acesso-bloquear').onclick = () => bloquear();
        el('acesso-sair-admin').onclick = () => bloquear();
        el('acesso-gerenciar').onclick = () => {
            if (Acesso.sessao()?.papel !== 'admin') return;
            el('acesso-admin-form').reset();
            el('acesso-admin-erro').textContent = '';
            controlesAdmin();
            el('acesso-admin').showModal();
        };
        el('acesso-admin-fechar').onclick = () => el('acesso-admin').close();
        el('acesso-admin').addEventListener('close', () => {
            if (!el('acesso-admin').open) el('acesso-admin-form').reset();
        });
        el('acesso-admin').addEventListener('cancel', evento => {
            if (el('acesso-admin-enviar').disabled) evento.preventDefault();
        });
        el('acesso-admin-acao').onchange = controlesAdmin;
        el('acesso-admin-form').addEventListener('submit', administrar);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reavaliar(); });
        setInterval(() => { if (!document.hidden) reavaliar(); }, 15_000);
        mostrarModo(configurado ? 'entrar' : 'opcoes');
    }

    return { iniciar, reavaliar, fecharAcoes, exibirDemonstracao };
})();
