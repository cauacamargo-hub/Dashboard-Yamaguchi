# Reteste do Yamaguchi Dashboard

**15 de dezembro de 2026 · Windows · branch codex/aceite-industrial**

O reteste usou inventários fictícios e perfis descartáveis. [Laudo de referência](AUDITORIA-ACEITE-INDUSTRIAL.md)

| Cenário | Evidência do reteste dedicado |
|---|---|
| Compra, devolução parcial, devolução fora de ordem e relógio recuado | Saídas de 3 para A e 2 para B permaneceram abertas após compra de 2. Devolver 3 para B foi recusado. Uma devolução de 1 carimbada antes da retirada baixou B para 1. A segunda unidade devolvida pela interface encerrou B e manteve A com 3 em aberto. |
| Ajuste e proteção da pendência | O formulário exigiu responsável e motivo. O registro de ajuste conservou saldo anterior, saldo novo 40 e autoria informada. A saída A permaneceu aberta. Alteração de unidade e exclusão foram recusadas enquanto havia saldo pendente. |
| Reenvio em duas abas | Duas saídas de 1 com a mesma referência, variando caixa e espaços, produziram uma gravação e um débito. O saldo ficou em 39. A outra aba recebeu aviso de referência já registrada. |
| Envio durante reabertura de Movimentos | O envio antes de a tela terminar de carregar exibiu aviso, conservou o formulário e manteve a página e o saldo. |
| Backup bloqueado, arquivo incorreto e cópia verificada | O bloqueio de downloads manteve a restauração indisponível. Selecionar o JSON errado manteve o bloqueio e saldo 39. Selecionar a salvaguarda realmente baixada permitiu restaurar um backup vazio 1.0. |

O navegador gera backups 1.1 e lê 1.0 e 1.1. A migração do IndexedDB mantém dados existentes. Para interpretar movimentos históricos sem vínculo, a aplicação conserva a regra de fila legada. Os novos registros de reposição e ajuste preservam as pendências, e as novas devoluções apontam para a retirada correspondente.

As regressões em Chrome 159.0.8154.59 e Edge 159.0.4402.55 verificaram estoque, concorrência, CSV, migração, 5.000 linhas de relatório, funcionamento offline e atualização da PWA. O Chrome também passou na bateria de acesso, expiração, renovação e revisão concorrente de restauração. O Firefox 162.0 passou na regressão por arquivo local e no fluxo do piloto offline com download, restauração e recarga.

A transferência offline de 3 ferramentas e 5.001 movimentos passou nos dois sentidos entre Chrome e Edge. O teste apagou o perfil de origem, confirmou a reversão integral de uma falha injetada durante a restauração e comparou IDs, campos e saldos após reabrir o destino. Na primeira tentativa Chrome → Edge, o Edge excedeu o tempo de reabertura do perfil temporário. A repetição isolada passou.

### Reproduzir

~~~powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --industrial-only
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pilot-only
node tests/backup-recovery.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node tests/backup-recovery.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/firefox-smoke.mjs '<pasta do Playwright com Firefox instalado>'
node tests/piloto-offline.mjs '<pasta do Playwright com Firefox instalado>'
~~~

O identificador precisa ser reutilizado para a mesma operação física. Como o banco é local, a proteção contra repetição é compartilhada entre abas do mesmo perfil e origem. A instalação continua dependendo de cópias externas para recuperação após perda do posto. Queda física de energia ou disco, migração para outro computador e homologação com as políticas do comprador permanecem pendentes.
