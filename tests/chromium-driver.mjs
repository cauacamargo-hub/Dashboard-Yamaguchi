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
