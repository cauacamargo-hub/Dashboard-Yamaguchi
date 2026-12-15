# Linha de base da Fase 1

Validação em 14 de dezembro de 2026 na branch `codex/fase-1-confiabilidade-local`, com o `index.html` aberto como arquivo local no Chrome 158.0.8127.109. A origem e o destino usaram perfis temporários separados, com os exemplos do painel e registros de teste fictícios.

| Cenário | Resultado observado |
| --- | --- |
| Cadastro e edição | A ferramenta `QA-F1 & 01` foi cadastrada com saldo de 8 unidades e teve seu nome editado. As tabelas, as mensagens e o BI exibiram os caracteres especiais como texto. O crédito da Quadscore estava visível. |
| Retirada acima do saldo | A tentativa de retirar 9 unidades foi recusada. O saldo de 8 e todo o histórico permaneceram iguais aos registrados antes da tentativa. |
| Retirada e devolução | A retirada de 3 unidades reduziu o saldo de 8 para 5. A devolução pela tela Em Uso voltou o saldo para 8. O histórico continha uma saída e uma entrada de 3 unidades para a ferramenta. |
| Exportação e restauração | O botão Backup JSON baixou um arquivo na versão 1.0. A importação pelo painel em outro perfil restaurou as 10 ferramentas e os 12 movimentos do arquivo. A comparação confirmou os mesmos registros, IDs, saldos e histórico. |
| Arquivos inválidos | Foram recusados 13 arquivos com erros de sintaxe JSON, versão, formato de lista, campo obrigatório, saldo, ID repetido, código repetido, unidade, tipo de movimento, quantidade, data, tipo do ID de referência e histórico incompleto. O estoque e o histórico foram comparados após cada tentativa e permaneceram iguais. |
| Cancelamento da restauração | Fechar a confirmação com `Esc` cancelou a operação e permitiu escolher outro arquivo. A comparação confirmou que o estoque e o histórico permaneceram iguais. |
| Histórico de ferramenta excluída | A restauração preservou um movimento completo que referenciava o ID 999 sem cadastro correspondente e exibiu um aviso. O próximo cadastro recebeu o ID 1000. |
| Backup vazio | Depois da restauração de um backup com as duas listas vazias, o estoque e o histórico continuaram vazios ao recarregar o painel. |
| Atualização do banco local | Um perfil com estoque e histórico fictícios no IndexedDB v1 foi reaberto com o código novo. A atualização para v2 preservou todos os registros. |

Para comparar com a futura versão no servidor, repita o ciclo de retirada recusada, retirada válida, devolução, exportação e restauração. Compare os registros com o JSON produzido naquela execução, incluindo IDs, saldos, datas e movimentos. Os horários do conjunto de demonstração variam entre execuções.
