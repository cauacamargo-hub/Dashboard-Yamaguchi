import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

export async function until(check, description, timeout = 20_000) {
    const expires = Date.now() + timeout;
    while (Date.now() < expires) {
        const value = await check();
        if (value) return value;
        await delay(50);
    }
    assert.fail(`Timed out waiting for ${description}`);
}

export async function connect(target) {
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open');
    let sequence = 0;
    const requests = new Map();
    const exceptions = [];
    socket.addEventListener('close', () => {
        for (const pending of requests.values()) {
            clearTimeout(pending.timeout);
            pending.reject(new Error('A conexão com o navegador foi encerrada.'));
        }
        requests.clear();
    });
    socket.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails);
        const pending = requests.get(message.id);
        if (!pending) return;
        requests.delete(message.id);
        clearTimeout(pending.timeout);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result);
    });
    const call = (method, params) => new Promise((resolve, reject) => {
        const id = ++sequence;
        const timeout = setTimeout(() => {
            requests.delete(id);
            reject(new Error(`CDP command timed out: ${method}`));
        }, 8000);
        requests.set(id, { resolve, reject, timeout, method });
        socket.send(JSON.stringify({ id, method, params }));
    });
    async function evaluate(expression) {
        const data = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (data.exceptionDetails) throw new Error(data.exceptionDetails.exception?.description || data.exceptionDetails.text);
        return data.result.value;
    }
    await call('Runtime.enable');
    return { call, evaluate, exceptions, close: () => socket.close() };
}

// Instalação e login pelas telas de produção, em perfis descartáveis de teste.
export async function entrarComoEncarregado(avaliar, { demo = false } = {}) {
    let codigoRecuperacao;
    await until(() => avaliar(`Boolean(document.querySelector('#acesso-opcoes:not([hidden]), #acesso-form:not([hidden])'))`).catch(() => false), 'tela de acesso');
    if (await avaliar('!document.getElementById("acesso-opcoes").hidden')) {
        await avaliar(`(() => {
            document.getElementById('acesso-configurar').click();
            document.getElementById('acesso-senha').value = 'Administrador QA 2026';
            document.getElementById('acesso-form').requestSubmit();
        })()`);
        await until(() => avaliar('!document.getElementById("acesso-guardar-codigo").hidden'), 'código de recuperação');
        codigoRecuperacao = await avaliar('document.getElementById("acesso-codigo-gerado").textContent');
        await avaliar('document.getElementById("acesso-continuar").click()');
    }
    await entrarPerfil(avaliar, 'encarregado');
    if (demo && await avaliar('DB.lerInventario().then(d => !d.ferramentas.length && !d.movimentos.length)')) {
        await until(() => avaliar('!document.getElementById("btn-demonstracao").hidden'), 'botão de demonstração');
        await avaliar('document.getElementById("btn-demonstracao").click()');
        await until(() => avaliar('DB.listarFerramentas().then(ferramentas => ferramentas.length === 9)'), 'carga explícita de demonstração');
    }
    return codigoRecuperacao;
}

export async function entrarPerfil(avaliar, papel, senha = '') {
    await until(() => avaliar('document.getElementById("acesso-form")?.hidden === false').catch(() => false), 'tela de login');
    await avaliar(`(() => {
        const perfil = document.getElementById('acesso-perfil');
        perfil.value = ${JSON.stringify(papel)};
        perfil.dispatchEvent(new Event('change'));
        document.getElementById('acesso-senha').value = ${JSON.stringify(senha)};
        document.getElementById('acesso-form').requestSubmit();
    })()`);
    const destino = papel === 'admin' ? 'acesso-gestao' : 'acesso-entrada';
    const oculto = papel !== 'admin';
    await until(() => avaliar(`document.getElementById('${destino}').hidden === ${oculto}`), `login de ${papel}`);
}
