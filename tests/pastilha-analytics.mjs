import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const janela = {};
const diaLocal = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});
runInNewContext(readFileSync(new URL('../assets/js/bi.js', import.meta.url), 'utf8'), {
    window: janela, dataLocalISO: data => diaLocal.format(data),
});
const { calcularMetricasBI, agruparEventosPastilhas } = janela.BI;

const base = { ferramenta_id: 7, ferramenta_codigo: 'WNMG', ferramenta_nome: 'Modelo arquivado', quantidade: 1 };
const retirada = (id, origem, devolucao_anterior_id) => ({
    ...base, id, tipo: 'saida', natureza: 'retirada', data_movimento: '2026-12-04T18:00:00.000Z',
    controle_pastilha: { unidade: 'un', origem, devolucao_anterior_id },
});
const devolucao = (id, saida_id, condicao, operador, arestas, data_movimento = '2026-12-06T02:00:00.000Z') => ({
    ...base, id, tipo: 'entrada', natureza: 'devolucao', saida_id, data_movimento,
    controle_pastilha: { unidade: 'un', condicao, operador, arestas },
});
const aresta = (fim, pecas_usinadas) => ({ fim, pecas_usinadas });
const eventos = movimentos => calcularMetricasBI([], movimentos).eventos_pastilhas;

test('reuso acumula segmentos antes do filtro e considera a data local de encerramento', () => {
    const registros = [
        retirada(1, 'nova'),
        devolucao(2, 1, 'reutilizavel', ' Ana   Silva ', [aresta('desgaste', 50), aresta('continua', 20)], '2026-12-05T02:00:00.000Z'),
        retirada(3, 'reuso', 2),
        devolucao(4, 3, 'quebrada', 'Bruno', [aresta('desgaste', 30), aresta('quebra', 10)]),
    ].reverse();
    const lista = eventos(registros);
    const [modelo] = agruparEventosPastilhas(lista);
    assert.equal(modelo.nome, 'WNMG · Modelo arquivado');
    assert.equal(modelo.ponta.amostras, 3);
    assert.equal(modelo.ponta.pecas, 110n);
    assert.equal(modelo.ponta.media, 110 / 3);
    assert.equal(modelo.pastilha.amostras, 1);
    assert.equal(modelo.pastilha.media, 110);
    assert.equal(modelo.taxaQuebra, 1);
    assert.equal(modelo.taxaDesgaste, 0);
    assert.equal(modelo.total, 2n);

    const [dia] = agruparEventosPastilhas(lista, { inicio: '2026-12-05', fim: '2026-12-05' });
    assert.equal(dia.ponta.amostras, 2);
    assert.equal(dia.ponta.media, 30);
    assert.equal(dia.pastilha.media, 110);
    assert.equal(dia.reutilizavel, 0n);
    const operadores = new Map(agruparEventosPastilhas(lista, { por: 'operador' }).map(g => [g.nome, g]));
    assert.equal(operadores.get('Ana Silva').ponta.media, 50);
    assert.equal(operadores.get('Ana Silva').taxaQuebra, null);
    assert.equal(operadores.get('Bruno').ponta.media, 10);
    assert.equal(operadores.get('Bruno').taxaQuebra, 1);
    assert.equal(operadores.get('Compartilhado').ponta.media, 50);
    assert.equal(operadores.get('Compartilhado').pastilha.media, 110);
});

test('histórico desconhecido, branco e zero produzem amostras distintas', () => {
    const [modelo] = agruparEventosPastilhas(eventos([
        retirada(1, 'sem_historico'),
        devolucao(2, 1, 'desgaste', undefined, [aresta('desgaste', 99), aresta('desgaste', 0)]),
        retirada(3, 'nova'),
        devolucao(4, 3, 'desgaste', 'Ana', [aresta('desgaste'), aresta('desgaste', 20)]),
        retirada(5, 'nova'),
        devolucao(6, 5, 'reutilizavel', 'ANA', undefined),
        retirada(7, 'reuso', 6),
        devolucao(8, 7, 'quebrada', 'Ana', [aresta('quebra', 10)]),
    ]));
    assert.equal(modelo.ponta.amostras, 2);
    assert.equal(modelo.ponta.pecas, 20n);
    assert.equal(modelo.ponta.media, 10);
    assert.equal(modelo.pastilha.media, null);
    assert.equal(modelo.descartes, 3n);
    assert.equal(modelo.taxaQuebra, 1 / 3);
    assert.equal(modelo.taxaDesgaste, 2 / 3);
});

test('normaliza operadores e conserva a atribuição desconhecida separada de nomes', () => {
    const grupos = agruparEventosPastilhas(eventos([
        retirada(1, 'nova'),
        devolucao(2, 1, 'reutilizavel', '  ANA   Sá ', [aresta('continua', 2)]),
        retirada(3, 'reuso', 2),
        devolucao(4, 3, 'desgaste', 'ana Sa\u0301', [aresta('desgaste', 2)]),
        retirada(5, 'nova'),
        devolucao(6, 5, 'quebrada', undefined, [aresta('quebra', 0)]),
        retirada(7, 'nova'),
        devolucao(8, 7, 'quebrada', 'Sem atribuição', [aresta('quebra', 3)]),
    ]), { por: 'operador' });
    assert.equal(grupos.length, 3);
    const ana = grupos.find(g => /ana sá/i.test(g.nome));
    assert.equal(ana.pastilha.media, 4);
    assert.equal(ana.total, 2n);
    const semNome = grupos.filter(g => g.nome === 'Sem atribuição').map(g => g.ponta.media);
    assert.ok(semNome.includes(0) && semNome.includes(3));
});

test('5.000 movimentos legados e devoluções em unidade diferente não viram amostras', () => {
    const legados = Array.from({ length: 5000 }, (_, i) => ({
        ...base, id: i + 1, tipo: 'entrada', data_movimento: '2026-12-04T00:00:00.000Z',
    }));
    const kg = devolucao(5002, 5001, 'reutilizavel', 'Ana');
    kg.controle_pastilha.unidade = 'kg';
    assert.equal(eventos([...legados, retirada(5001, 'sem_historico'), kg]).length, 0);
});
