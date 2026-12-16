# Parecer de homologação do piloto de Pastilhas

16 de dezembro de 2026 · Windows · Chrome 159.0.8154.107 · Edge 159.0.4402.55

**Apto para piloto supervisionado**, com conferência do estoque e do manuseio de etiquetas no posto antes da primeira utilização.

O ensaio usou estoque fictício, perfis descartáveis e rede desativada no navegador. A atualização foi servida em localhost. A versão anterior veio do commit `26857bd` e a candidata usa o cache PWA 1.17 e o IndexedDB v6.

## Evidências

| Cenário | Resultado observado |
|---|---|
| Fluxo completo em `file://` | Chrome e Edge executaram, offline, cadastro com três arestas, retirada parcial, quebra com observação, devolução reutilizável, reemissão da mesma etiqueta e desgaste final. A quebra encerrou a unidade sem crédito. A devolução reutilizável creditou uma unidade. O desgaste encerrou a última retirada sem crédito. A base ficou igual após recarregar. |
| Analytics | O histórico lançado pela interface produziu **20 peças por ponta**, **60 peças por pastilha**, **50% de quebra** e **50% de desgaste** para o modelo de teste. Os testes de cálculo também conferiram data local, contagem zero, contagem ausente, atribuição compartilhada e exclusão de 5.000 movimentos legados das amostras. |
| Atualização real da PWA | No Chrome, o pacote 1.14 recebeu o 1.17. O novo service worker aguardou a aba antiga sair do escopo, ativou e substituiu o cache anterior. A primeira abertura da candidata foi offline. O banco migrou de v5 para v6 e preservou estoque, IDs e histórico antes de executar o fluxo completo de Pastilhas offline. Uma segunda recarga preservou os novos lançamentos. |
| Atualização incompleta | No Edge, a ausência simulada de `db.js` fez a instalação falhar e manteve o pacote anterior utilizável. A revisão completa ativou após a saída da aba antiga. A abertura offline preservou estoque, movimentos, pendência, etiqueta e indicador de peças por ponta. A limpeza preservou um cache de outro escopo preparado no ensaio. |
| JSON 1.0 | Edge → Chrome. O arquivo de teste, com esquema legado sem `natureza`, trouxe **3 cadastros e 5.001 movimentos**. A recuperação offline preservou IDs, saldos e histórico após descartar o perfil de origem e reabrir o destino. O arquivo 1.0 foi montado para o ensaio a partir das linhas legadas verificadas. O exportador atual produziu 1.1 para essa base. |
| JSON 1.1 | Chrome → Edge. O arquivo baixado pelo painel trouxe **3 cadastros e 5.001 movimentos**. A recuperação offline preservou IDs, saldos e histórico após descartar o perfil de origem e reabrir o destino. |
| JSON 1.2 | Edge → Chrome e Chrome → Edge. O arquivo baixado pelo painel trouxe **4 cadastros e 5.004 movimentos**. A recuperação offline preservou IDs, campos e saldos após descartar o perfil de origem e reabrir o destino. A pastilha de teste voltou com saldo **2**, pendência **1**, etiqueta `REC-ETIQUETA`, **9 peças por ponta** e **6 por pastilha**. A reemissão da etiqueta baixou o saldo para **1**. A salvaguarda do destino também foi restaurada e permitiu repetir a recuperação. |
| Salvaguarda de restauração | Os três ensaios completos recusaram JSON truncado, CSV e código duplicado. Cancelar, ou abortar após limpar os stores e iniciar as inserções, preservou a base anterior. |
| Integridade transacional | A regressão recusou referências repetidas, devolução acima da pendência e reuso simultâneo da mesma etiqueta. A falha injetada reverteu estoque, movimento e revisão. O ensaio também recusou gravações em sessão bloqueada ou expirada. |

## Verificação no posto

- Antes de iniciar o piloto, salvar a cópia JSON da base atual fora do perfil, confirmar a pasta e a origem do navegador e conferir os saldos e as retiradas em aberto após a atualização.
- Com o encarregado, testar se cada pastilha reutilizável volta ao porta-pastilha certo e se a etiqueta reaparece na nova retirada. Conferir a segregação física de devoluções quebradas e esgotadas.
- Durante o piloto, manter a conferência física dos saldos e pendências e guardar as cópias JSON fora do perfil. Se houver divergência, interromper os lançamentos dessa ferramenta até reconciliar estoque, retirada e referência.

A perda física do equipamento, a queda de energia durante gravação, as políticas de navegador do posto e a operação com equipe e estoque reais ficam para a verificação local. A troca entre Chrome e Edge foi feita no mesmo computador. Para retorno à versão anterior, o ponto de recuperação é o backup anterior à atualização em outro perfil. Preserve também o backup 1.2 para retomar os lançamentos de Pastilhas no aplicativo compatível.

No ensaio 1.2 Chrome → Edge, a primeira tentativa parou na conferência da segunda salvaguarda e outra tentativa excedeu o tempo de reabertura do navegador. O roteiro passou a aguardar o JSON completo e recebeu mais tempo para abrir o perfil. A repetição isolada concluiu o ciclo completo, incluindo a restauração da salvaguarda e a reemissão da etiqueta.

## Roteiros executados

```powershell
$chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node tests/browser-smoke.mjs $chrome --pastilha-offline-only
node tests/browser-smoke.mjs $edge --pastilha-offline-only
node tests/browser-smoke.mjs $chrome --pastilha-pwa-offline-only
node tests/browser-smoke.mjs $edge --operational-only
node tests/browser-smoke.mjs $chrome --pastilha-only
node tests/backup-recovery.mjs $edge $chrome 1.0
node tests/backup-recovery.mjs $chrome $edge 1.1
node tests/backup-recovery.mjs $edge $chrome 1.2
node tests/backup-recovery.mjs $chrome $edge 1.2
node --test tests/pastilha-analytics.mjs
```

O roteiro de atualização real lê o pacote anterior no Git e precisa ter acesso ao commit `26857bd`.
