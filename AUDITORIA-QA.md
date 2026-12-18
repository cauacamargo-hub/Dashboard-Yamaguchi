# Auditoria e testes do Yamaguchi Dashboard

## Escopo e compatibilidade

A auditoria de 15 de dezembro de 2026 cobriu estoque, Visão Geral, Movimentos, Relatórios, Em Uso, Analytics e o modo PWA. O painel usa Chart.js 4.4.0 e Inter incluídos na pasta. O banco continua no esquema IndexedDB v2 e o backup no formato JSON 1.0. O teste de migração de v1 para v2 conferiu IDs, saldos e histórico de ferramentas excluídas.

Na primeira execução, o estoque de demonstração usa os saldos declarados como quantidades finais. O histórico é inserido na mesma transação, e os movimentos de exemplo do dia usam um horário até o momento da inicialização. Saldos existentes são preservados. O gráfico principal agrupa por ID da ferramenta, mantém juntos os movimentos de um cadastro renomeado e distingue cadastros com nomes iguais. A Visão Geral também exibe a data e a hora do último movimento.

## Achados por gravidade

| Gravidade | Arquivo | Achado e correção |
| --- | --- | --- |
| Crítica | `assets/js/db.js`, `assets/js/app.js` | A consulta de primeiro uso e as inserções ocorriam separadamente. Duas abas podiam tentar carregar os exemplos, uma interrupção podia deixar a carga parcial e apagar o estoque podia disparar nova carga. Uma única transação verifica as duas coleções, insere os exemplos e marca a inicialização. |
| Alta | `assets/js/db.js`, `assets/js/ferramentas.js` | O painel podia confirmar uma gravação antes de ela ser efetivada. Editar um cadastro podia sobrescrever o saldo alterado por uma movimentação concorrente ou gravar após a exclusão. A confirmação espera a transação terminar. A edição aplica os campos modificados ao registro atual e recusa conflitos nesses campos. A exclusão verifica novamente o cadastro e a necessidade de confirmar a existência de histórico. |
| Alta | `assets/js/db.js`, `assets/js/movimentos.js`, `assets/js/emuso.js` | O banco interpretava tipos desconhecidos como saídas e aceitava quantidades recusadas pelo formulário. Uma entrada podia carregar dados de máquina e previsão preenchidos na saída. Uma devolução rápida podia partir de um saldo desatualizado. O banco valida o movimento e grava saldo e histórico na mesma transação. A entrada descarta os campos exclusivos da saída, e a devolução confere o ID do último movimento da ferramenta. |
| Alta | `assets/js/relatorios.js`, `assets/js/dashboard-bi.js` | A exportação CSV tratava aspas de forma desigual, e conteúdos com prefixo de fórmula podiam ser interpretados pela planilha. As duas exportações tratam aspas e prefixos de fórmula e usam UTF-8 com BOM e quebras de linha CRLF. Relatórios mantém o ponto e vírgula como separador, e Analytics mantém a vírgula. |
| Alta | `assets/js/relatorios.js`, `assets/js/db.js` | A restauração já validava o esquema e gravava os dados de forma atômica. A confirmação agora identifica o arquivo, mostra as contagens, oferece o download de um backup antes da substituição e aceita JSON com BOM. Arquivos inválidos e operações canceladas preservam os dados atuais. |
| Alta | `sw.js` | O service worker podia ativar uma versão com cache incompleto, apagar caches de outros aplicativos da mesma origem e misturar versões de arquivos. A instalação usa um conjunto completo de arquivos. A nova versão aguarda o fechamento das abas da versão anterior e descarta os caches antigos do próprio escopo ao ativar. |
| Média | `assets/js/relatorios.js`, `assets/js/emuso.js`, `assets/js/bi.js` | O filtro baseado em UTC podia excluir registros da data exibida no painel. Uma devolução prevista para hoje podia aparecer atrasada em São Paulo. Relatórios e Analytics usam o dia local, e Em Uso compara datas de calendário. O painel também informa quando a data inicial é posterior à final. |
| Média | `assets/js/dashboard.js`, `assets/js/dashboard-bi.js`, `assets/js/bi.js` | O gráfico principal juntava ferramentas pelo nome. Analytics podia reaproveitar indicadores antigos após uma gravação e tentar desenhar em um canvas já ocupado ao voltar à tela. Os gráficos usam dados confirmados, substituem as instâncias anteriores e oferecem um resumo em texto se o Chart.js estiver indisponível. |
| Média | `index.html`, `assets/css/style.css`, `assets/js/app.js`, `assets/js/ferramentas.js` | A navegação lateral não tinha controles nativos de teclado, o fundo do menu fechado podia interceptar toques e o editor comparava o HTML para detectar alterações. A navegação usa botões e indica a página atual. Os diálogos gerenciam foco, o editor verifica os campos e as tabelas largas rolam dentro dos painéis. |
| Média | `assets/js/app.js`, `assets/js/ferramentas.js`, `assets/js/movimentos.js`, `assets/js/relatorios.js` | Um carregamento atrasado podia renderizar uma tela inativa, perder filtros ou deixar o saldo exibido desatualizado. Cada carregamento verifica se ainda pertence à tela ativa. O painel reaplica os filtros e atualiza a tela e os indicadores após a gravação. Abas com BroadcastChannel disponível recebem a atualização. |
| Baixa | `assets/js/db.js`, `assets/js/bi.js`, `assets/js/emuso.js`, `README.md` | A lista de movimentos recentes lia todo o histórico, o BI fazia buscas repetidas no cadastro e a fila de devoluções revisitava saídas já encerradas. A lista usa o índice de data, o BI busca por ID via `Map` e a fila avança após encerrar uma saída. O README descreve os arquivos locais e o uso pelo arquivo ou pela PWA. |

## Parecer para uso diário no chão de fábrica

**Apto para piloto acompanhado em um posto. A adoção como registro oficial do estoque e das devoluções deve aguardar as correções abaixo.** Para o piloto, use uma base inicial conferida, mantenha um controle paralelo das ferramentas em campo e guarde o backup JSON fora do computador do painel. Esta revisão usou dados fictícios em perfis descartáveis.

| Prioridade para liberar o uso oficial | Situação observada | Critério de aceite |
| --- | --- | --- |
| Bloqueante — Separar compra, consumo e devolução | Uma compra de reposição encerrou uma retirada ainda aberta na CNC A. Na devolução iniciada pela linha da CNC B, o saldo voltou ao estoque e a pendência da CNC A foi baixada. A CNC B permaneceu em aberto. A regra atual trata entradas como baixas das saídas mais antigas por código da ferramenta. | Compras e saídas por consumo atualizam o saldo. Empréstimos abrem pendências de devolução. Uma devolução total ou parcial abate a retirada escolhida, inclusive fora da ordem. |
| Alta — Rastrear ajustes e impedir pendências sem cadastro | A edição do saldo de 3 para 5 preservou os mesmos 3 movimentos. A exclusão de um cadastro com retirada pendente manteve a saída na tela Em Uso e desabilitou o botão Devolver. | Cada ajuste deixa registro do responsável, motivo e saldos anterior e posterior. Cadastros com retiradas em aberto ficam disponíveis para devolução até o encerramento das pendências. |
| Alta — Preparar a base e testar recuperação | Um perfil novo recebe ferramentas e movimentos de exemplo. Copiar a pasta transporta a aplicação. Os dados ficam no navegador e podem ser transportados por backup JSON manual. A restauração substitui a base do perfil atual após confirmação. | O posto abre com a base inicial conferida e sem exemplos. A equipe exporta e guarda o JSON fora do equipamento no intervalo de perda aceitável para a operação. Uma restauração em outro perfil ou computador confere códigos, saldos e movimentos. [MDN — Armazenamento e descarte de dados no navegador](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) |
| Condicional — Usar vários computadores no mesmo estoque | A atualização entre abas serve ao mesmo perfil e origem do navegador. Computadores e perfis independentes mantêm bases próprias. | A operação define um único posto de registro, ou implanta uma base compartilhada antes de autorizar lançamentos em vários computadores. |
| Condicional — Controlar volumes fracionários | O estoque e as movimentações aceitam inteiros inclusive para itens cadastrados em litro, kg ou metro. | A fábrica confirma que os itens do piloto são contados em inteiros ou adota uma unidade de controle inteira aprovada. Quando a operação exige frações na unidade de cadastro, os saldos e movimentos precisam representar essa precisão. |

A regressão operacional atual em Chrome e Edge passou nos fluxos de cadastro, estoque zero, retirada concorrente, histórico com 5.000 movimentos, recuperação de backup e recarga offline, executados separadamente da suíte de acessibilidade. Os quatro comportamentos de compra, devolução fora de ordem, ajuste direto e exclusão foram reproduzidos nos dois navegadores com dados fictícios. A devolução fora de ordem foi validada pela função usada no botão Devolver com confirmação e responsável simulados. Um teste separado completou a devolução pela interface do Chrome a 320 px. A transferência de foco ao trocar de tela a 200% continua pendente no teste automatizado.

Para encerrar o piloto, acompanhe no posto real um ciclo que inclua compra, retirada, devolução em ordem diferente, ajuste após contagem física e recuperação de backup. Compare o saldo com a contagem e confira a máquina e a retirada que permaneceram em aberto. Inclua o equipamento, o perfil do navegador e os meios de entrada que os operadores usarão no turno.

## Trechos exatos da implementação

### Confirmação da gravação em `assets/js/db.js`

A função captura falhas síncronas da operação, propaga abortos e só entrega o resultado após o IndexedDB concluir a transação.

```js
async function executarTransacao(stores, modo, executar) {
    const db = await abrirBanco();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, modo);
        let obterResultado;
        let falha;
        tx.oncomplete = () => {
            try {
                resolve(obterResultado?.());
            } catch (err) {
                reject(err);
            }
        };
        tx.onabort = () => reject(falha || tx.error || new Error('Operação interrompida no banco de dados.'));
        const executarComSeguranca = operacao => {
            try {
                operacao();
            } catch (err) {
                falha = err;
                tx.abort();
            }
        };
        executarComSeguranca(() => executar(tx, resultado => { obterResultado = resultado; }, executarComSeguranca));
    });
}
```

### Serialização do CSV em `assets/js/app.js`

Relatórios e Analytics usam a mesma função para tratar aspas e prefixos de fórmula em campos de texto.

```js
function celulaCSV(valor) {
    let texto = String(valor ?? '');
    if (typeof valor === 'string' && /^(?:[\t\r\n]|[\s\u200B]*[=+@\-＝＋＠－])/.test(texto)) {
        texto = "'" + texto;
    }
    return `"${texto.replace(/"/g, '""')}"`;
}
```

### Data local em `assets/js/app.js`

O dia usado na comparação é o mesmo do calendário no navegador, inclusive perto da meia-noite.

```js
function dataLocalISO(date = new Date()) {
    const ano = String(date.getFullYear()).padStart(4, '0');
    const mes = String(date.getMonth() + 1).padStart(2, '0');
    const dia = String(date.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}
```

## Resultados e roteiro de testes

A suíte de regressão foi executada no Windows com Chrome **158.0.8127.109** e Edge **159.0.4402.55** em perfis descartáveis. Os cenários cobrem `file://` e localhost. Os testes de data usam o fuso `America/Sao_Paulo`.

No Excel **16.0**, build **20326**, a abertura direta do CSV exportado em um Windows com região pt-BR produziu oito colunas. A ferramenta `Fresa "Ø" edição`, a quantidade, as aspas e a quebra de linha nas observações foram preservadas. O campo de máquina com prefixo de fórmula permaneceu como texto.

No Firefox **162.0** distribuído pelo Playwright, o painel abriu pelo arquivo local com a rede desativada. O teste conferiu rolagem a 320 px, cadastro, fechamento de diálogos por teclado, retirada até saldo zero, download do CSV e restauração vazia persistente após recarregar. [Navegadores do Playwright](https://playwright.dev/docs/browsers#firefox)

| Cenário | Procedimento e resultado esperado | Cobertura |
| --- | --- | --- |
| Primeiro uso e recarga | Abra o arquivo em um perfil novo e confira 9 ferramentas e 10 movimentos de exemplo. Abra duas abas em um localhost novo e recarregue. Ambas devem mostrar uma única carga de demonstração. | Automatizado em Chrome e Edge. |
| Cadastro, edição e exclusão | Cadastre uma ferramenta com aspas e acentos no nome e custo zero. Busque pelo código, abra a edição e confira o custo. Tente repetir o código. Exclua uma ferramenta com movimentos após confirmar e recarregue para verificar o histórico. | Automatizado em Chrome e Edge. Confira manualmente a mensagem de código duplicado e o filtro por categoria. |
| Edição concorrente | Altere um campo e pressione Escape duas vezes. A primeira tecla abre a confirmação de descarte, e a segunda mantém o editor aberto. Registre uma saída enquanto os dados da ferramenta são editados. O saldo novo deve sobreviver ao salvar o cadastro. Uma edição explícita do saldo em conflito deve ser recusada. | Automatizado em Chrome e Edge com transações concorrentes e atualização do painel entre abas. Confira manualmente o editor aberto em outra aba. |
| Limites e falhas de gravação | Tente retirar zero, um valor negativo, uma quantidade fracionária ou mais que o saldo. Retire exatamente o estoque disponível e confira o saldo zero e o alerta. Verifique o alerta no mínimo e uma unidade acima. Após provocar um conflito na chave do movimento, compare saldo e histórico com o estado anterior. | A suíte de Chrome e Edge cobre estoque insuficiente, saldo zero, valor negativo, duas saídas concorrentes e reversão em caso de erro. Confira as mensagens dos demais limites pelo formulário. |
| Devoluções e datas | Registre uma saída com previsão de retorno para hoje e confira que ela não entra em atraso. Teste devolução parcial com mais de uma saída, cancelamento e responsável em branco. Informe uma data impossível e filtre registros perto da meia-noite. | Chrome e Edge cobrem vencimento no dia, devolução rápida, data impossível na camada de dados e filtro no dia local. Confira devolução parcial, cancelamento e responsável em branco manualmente. |
| Histórico e CSV | Restaure 5.000 movimentos. Confira 15 linhas nas páginas completas e 5 na página 334. Verifique se os filtros continuam correspondendo aos resultados após mudar de tela. Exporte nomes com acentos, aspas, ponto e vírgula, quebras de linha e campos com prefixo de fórmula. | Chrome e Edge cobrem paginação, filtros, desempate por ID e conteúdo exportado. Excel pt-BR confirmou as oito colunas, acentos, aspas, quebra de linha e o valor com prefixo de fórmula como texto. |
| Backup e migração | Exporte um backup. Cancele a restauração com Escape, selecione novamente o arquivo e baixe uma cópia antes de confirmar. Teste JSON malformado, códigos repetidos e datas inválidas. Restaure um arquivo sem ferramentas e com histórico, confira o próximo ID e depois restaure um arquivo completamente vazio. Confira o banco após recarregar. | Chrome e Edge cobrem o fluxo e a migração de v1 para v2. Teste uma data impossível no arquivo JSON e um backup de uso real em um perfil separado. |
| Atualização da PWA e uso offline | Abra a versão atual em localhost. Publique no servidor de teste uma versão com um arquivo obrigatório ausente, depois uma versão completa. Confirme que o painel antigo continua disponível até fechar suas abas. Reabra offline, confira a versão nova e teste o resumo sem Chart.js. | Chrome e Edge aprovaram a rejeição da versão incompleta, a espera pela ativação da versão completa, a limpeza de caches do próprio escopo e a recarga offline. O estoque e o histórico foram comparados antes e depois da troca. A validação ocorreu em localhost. Use o mesmo roteiro no ambiente publicado. |
| Teclado, toque e janela estreita | Percorra a navegação e os diálogos com Tab. Confira foco inicial, fechamento com Escape e retorno do foco. Teste janela de 390 × 640, largura de 320 px, zoom de 200%, temas claro e escuro, toque físico e leitor de tela. | Chrome e Edge cobrem 390 × 640 e a rolagem da tabela e do editor a 320 px. O Firefox também confirmou a rolagem a 320 px. Veja abaixo os resultados de zoom, teclado e NVDA. O toque em aparelho físico segue no roteiro manual. |

Execute a suíte de Chrome e Edge com Node.js 24 a partir da raiz do projeto.

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
```

Para reproduzir a verificação no Firefox com uma cópia do Playwright e seus binários.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = 'C:/caminho/para/browsers'
node tests/firefox-smoke.mjs 'C:/caminho/para/node_modules/playwright'
```


## Ensaio de recuperação do Backup JSON

O teste de recuperação baixou o arquivo pelo botão **Backup JSON**, com a rede desativada, em um perfil descartável. O arquivo ficou em uma pasta separada dos perfis. Depois do download, o teste registrou mais um movimento na origem, apagou o perfil descartável inteiro e abriu o painel em um perfil novo de outro navegador.

Os dois percursos passaram no Windows com os dados fictícios do ensaio, do Chrome **158.0.8127.109** para o Edge **159.0.4402.55** e do Edge para o Chrome.

| Cenário | Resultado verificado |
| --- | --- |
| Conteúdo do arquivo | O JSON baixado continha 3 ferramentas e 5.001 movimentos. A comparação conferiu todos os campos dos registros, incluindo IDs, saldos, datas, custo, observações e o histórico de uma ferramenta excluída. |
| Perda da origem | O perfil que gerou a cópia foi apagado. O arquivo permaneceu disponível fora do perfil e manteve o mesmo hash durante o ensaio. |
| Arquivo inválido | O painel recusou um JSON truncado, um CSV e um JSON com código de ferramenta duplicado. A base de destino foi comparada após cada tentativa e permaneceu íntegra. |
| Cancelamento e salvaguarda | O botão **Baixar backup atual** gerou uma cópia idêntica à base de destino. Cancelar a restauração preservou a mesma base. Depois, o teste restaurou essa salvaguarda para conferir que ela também permitia voltar ao estado anterior à troca. |
| Falha durante a substituição | O teste abortou a transação do IndexedDB depois da limpeza das duas coleções e do início das gravações. O painel informou a interrupção. A base anterior inteira permaneceu disponível, inclusive após a recarga. |
| Restauração e reabertura | O arquivo foi importado pela tela de Relatórios. As ferramentas e os movimentos recuperados eram idênticos aos exportados e permaneceram assim após fechar e reabrir o navegador. O cadastro feito após a restauração recebeu um ID acima do ID reservado para o histórico da ferramenta excluída. |
| Momento da cópia | O movimento gravado depois do download permaneceu somente na base de origem. A cópia recuperou o estado registrado no momento da exportação. |

Execute o ensaio com Node.js 24 a partir da raiz do projeto. Os dois argumentos são os executáveis dos navegadores de origem e destino. O roteiro cria e apaga apenas os perfis de teste.

```powershell
node tests/backup-recovery.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node tests/backup-recovery.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' 'C:/Program Files/Google/Chrome/Application/chrome.exe'
```

Na operação, mantenha cópias com data em locais independentes, com pelo menos uma fora do computador do painel. Defina a frequência pelo volume de lançamentos que a equipe consegue reconstruir. Antes de implantar, restaure um backup real em um perfil separado e compare os totais, alguns saldos e o último movimento. O navegador pode perder a base local por limpeza do perfil ou pressão de espaço. [MDN — Armazenamento e descarte de dados](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

## Verificação de acessibilidade

O roteiro usa o zoom nativo do navegador a 200%, em um perfil temporário com janela configurada para 1.280 × 900. A suíte confere o fator de escala, a largura real do conteúdo, o foco por teclado e a árvore de acessibilidade do Chromium. Tabelas largas podem rolar dentro de seus painéis. A data continua visível quando a barra superior quebra em duas linhas. [W3C — Redimensionamento de texto](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) · [W3C — Refluxo do conteúdo](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

**Resultado a 200%.** Chrome e Edge confirmaram o fator de zoom, a Visão Geral sem rolagem horizontal na página e a entrada por Tab no menu. A última execução parou na transferência do foco do menu para o título da tela selecionada. Ajustei a ordem para focar o título antes de ocultar o menu. O reteste dessa transição e das etapas seguintes a 200% ficou pendente.

**Leitor de tela.** No Edge com NVDA portátil 2026.3.2 em pt-BR, o registro de fala confirmou os anúncios de “Ir para o conteúdo principal” como link, “Navegação principal” como marco, “Ferramentas” como página atual e os nomes dos botões com as contagens de estoque e de saídas abertas. O aviso inicial do Narrador do Windows impediu o teste com esse leitor. A interrupção do controle interativo encerrou a passagem com o NVDA antes dos testes falados do editor, da paginação e dos avisos. [NV Access — NVDA 2026.3.2](https://www.nvaccess.org/post/nvda-2026-3-2/)

| Achado | Correção |
| --- | --- |
| A página ativa e as seções internas eram difíceis de localizar pelo leitor. Várias tabelas usavam o mesmo nome. | Adicionei o link de salto para o conteúdo, títulos de seção, nomes próprios para as tabelas, cabeçalhos de coluna e um rótulo para o grupo de tipo de movimento. |
| A paginação reconstruía seus botões e podia perder o foco. O menu aberto em tela estreita deixava o conteúdo atrás do fundo ao alcance do teclado. | A paginação indica a página atual e recoloca o foco no controle equivalente ou na nova página. No menu, Tab entra na navegação a partir do botão que abriu o painel. Escape volta ao botão do menu. |
| Avisos criados no momento da exibição nem sempre ofereciam uma região de anúncio previamente disponível. O mapa por hora dependia de passar o mouse. | Diálogos e conteúdo principal têm regiões de anúncio permanentes. O mapa exibe a quantidade por hora e fornece a mesma informação em texto ao leitor. |
| Textos secundários, títulos no tema escuro e indicadores de foco tinham contraste insuficiente em alguns controles. | Ajustei as cores de primeiro plano e de ação nos dois temas. O contorno de foco tem uma cor própria para se destacar também em botões de fundo sólido. |
| Áreas fixas e avisos podiam reduzir a área útil ou criar deslocamento horizontal em janelas estreitas. | A barra superior e o formulário de movimentos deixam de ficar fixos quando o espaço é reduzido. A paginação pode quebrar linhas, e os avisos entram sem projetar conteúdo para fora da largura da tela. |

Execute somente a parte automatizada de acessibilidade com `--accessibility-only`.

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --accessibility-only
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' --accessibility-only
```

## Próximas melhorias

### Melhorias de curto prazo

- Buscar ferramentas por código, nome ou leitor de código de barras no formulário de movimentação. Preservar a máquina e o último responsável durante registros sucessivos na mesma estação.
- Ordenar os alertas por falta de estoque e distância do mínimo. Dar acesso ao cadastro filtrado e a uma lista de reposição para impressão.
- Criar uma versão compacta do histórico para impressão e etiquetas com código da ferramenta. Conferir o tamanho da etiqueta na impressora da oficina.
- Mostrar a data do último backup, oferecer lembrete local e comparar o total atual com o total do arquivo na prévia da restauração.

### Próxima versão

- Distinguir compras e ajustes de estoque de devoluções. Vincular novas devoluções a uma retirada específica e manter a interpretação FIFO dos registros existentes.
- Filtrar históricos grandes via índices e cursores do IndexedDB e calcular resumos em um worker quando o volume justificar. Relatórios e Analytics hoje carregam todo o histórico em memória. Medir no computador mais antigo usado na oficina antes de definir uma meta de volume.
- Definir quais métricas podem somar movimentações e apresentar totais separados quando houver unidades incompatíveis, como peças, litros e quilos.
- Automatizar a conferência dos arquivos do service worker a cada versão. Documentar a recuperação da PWA hospedada quando uma atualização precisar ser revertida.

## Piloto offline no Firefox e no Opera One

Os resultados abaixo registram a primeira versão, que aplicava prazo aos dois perfis. A regra atual aplica o prazo apenas ao encarregado e concentra a senha no administrador. O roteiro atualizado verifica encerramento, renovação e restauração pelo encarregado.

Em 15/12/2026, o roteiro automatizado passou no Firefox **162.0** do Playwright e no Opera One **142.0.6098.32** (Chromium **159.0.8154.59**). O teste abriu `index.html` via `file://` em perfis descartáveis, com a conexão do contexto desativada antes da abertura. A página fez zero requisições HTTP(S).

- O teste confirmou gravação ativa um milissegundo antes do limite e bloqueio no vencimento simulado. Os dois perfis consultaram o histórico e baixaram CSV e JSON `1.0` após vencer. A importação ficou oculta para ambos e a tentativa de restauração do administrador vencido foi recusada também pela camada de dados.
- Após renovar apenas o administrador, o teste alterou o saldo de 3 para 8, baixou e confirmou a salvaguarda e restaurou o JSON baixado durante o vencimento. Após recarregar offline, a base tinha saldo 3, os mesmos IDs e dois movimentos. As credenciais e as datas permaneceram válidas, com o encarregado ainda vencido.
- No Firefox, a suíte de regressão a 320 px também passou com edição de ferramenta, saída até saldo zero, CSV e cancelamento e restauração vazia persistente após recarga.

Para repetir, use uma instalação de teste do Playwright com Firefox disponível e, para o Opera, passe o caminho do executável do Opera One como segundo argumento:

```powershell
node tests/piloto-offline.mjs 'C:/caminho/para/node_modules/playwright-core'
node tests/piloto-offline.mjs 'C:/caminho/para/node_modules/playwright-core' 'C:/caminho/para/Opera/opera.exe'
```

## Backup automático e pasta dedicada

### Pontos da implementação

| Arquivo | Ponto de revisão |
| --- | --- |
| `assets/js/db.js` | `gravarInventario` mantém autorização e revisão no commit da operação e solicita durabilidade estrita. Depois de `registrarBackupVerificado`, as funções novas usam o store `configuracoes` do IndexedDB v6 para guardar o JSON local, seu estado e a referência à pasta. Metadados e JSON da cópia local são confirmados juntos. A revisão só avança no backup se o snapshot for mais recente. |
| `assets/js/backup-automatico.js` | O agendador lê a revisão atual e obtém o snapshot consistente por `DB.prepararRestauracao`. Valida o JSON com o validador existente antes de substituir a cópia local. No destino autorizado, Web Locks serializa a configuração e as gravações entre abas da origem. Cada arquivo ganha nome próprio. O painel confirma a revisão após fechar o fluxo e reler o conteúdo integral. Depois confere a pasta em modo somente leitura e lista JSONs de zero bytes e temporários `.crswap`. A escrita externa ocorre fora da transação IndexedDB do inventário. |
| `assets/js/acesso.js`, `app.js`, `relatorios.js` | Disparam conferência na entrada, após atualização do inventário e ao abrir Relatórios. A verificação e a restauração recusam JSONs vazios e temporários `.crswap` com mensagens específicas. |
| `index.html`, `assets/css/style.css` | Aviso no início do conteúdo do painel. Seção Backup automático no início de Relatórios, com pasta, revisões local e externa, pendência e ações. |
| `sw.js` | Inclui a inspeção de resíduos no cache offline 1.31 e usa a atualização por fechamento das abas da versão anterior. |
| `tests/browser-smoke.mjs` | Cenário dedicado ao backup automático e verificação da cópia local da base migrada na PWA offline. |

O JSON automático usa o mesmo construtor do JSON manual. A restauração continua a aceitar as versões 1.0 a 1.3. Senha, código de recuperação, prazo, caches e autorização da pasta são dados da instalação e ficam fora do JSON. A durabilidade estrita é uma indicação ao navegador sobre o commit. O código de visibilidade apenas adianta uma tentativa. [Durabilidade IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/durability) · [Mudança de visibilidade](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event)

### Ensaios em perfil e pasta descartáveis

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --backup-automatico-only
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' --pastilha-pwa-offline-only
node tests/backup-recovery.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' 1.3
node tests/backup-native.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' '<pasta pai para os artefatos descartáveis>'
node tests/backup-native.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --interromper
```

O teste de backup automático substitui a caixa de diálogo nativa por um diretório privado de teste do navegador. Usa IndexedDB, handles e gravação de arquivos reais no perfil descartável e injeta falhas de permissão e de fechamento do fluxo. A qualificação abaixo usa uma pasta externa real no equipamento do posto.

Nesta entrega, o teste de backup automático passou no Chrome 159 e no Edge 159, incluindo o fechamento da última aba e a restauração offline, pela interface, do JSON automático. O Edge também passou na migração e recarga da PWA 1.30 e na regressão industrial da salvaguarda e das operações concorrentes. O ensaio em perfis separados passou com Chrome como origem e Edge como destino, preservando o CSV, as solicitações, as etiquetas e as pendências.

O roteiro `backup-native.mjs` cria dois perfis descartáveis e indica a pasta de seleção no terminal. Após a seleção humana, confere o JSON no sistema de arquivos real, pausa a segunda escrita antes do fechamento do fluxo e encerra somente o processo de origem criado pelo ensaio. Após reabrir o perfil, confere que o painel identifica os resíduos pelo nome e preserva os dois JSONs válidos e os resíduos. Depois restaura a cópia confirmada pela interface, em um perfil vazio com rede desativada. Use `--restaurar` após o caminho de um JSON fictício para executar apenas a última etapa.

Em 17/12/2026, o Chrome 159.0.8154.107 produziu um JSON 1.3 por seleção nativa de uma pasta real em perfil descartável. A primeira seleção apontou para uma pasta existente na Área de Trabalho. Apenas o JSON fictício recém-gerado foi movido para a área de ensaio. O novo perfil restaurou esse arquivo offline pela interface e confirmou, após recarga, as mesmas 9 ferramentas, 1 movimentação e 1 solicitação. Um ensaio com `--interromper` encerrou o processo antes de fechar o fluxo no diretório privado do navegador. Após reabrir, a revisão 2 estava idêntica e a revisão 3 seguia no inventário e na cópia local.

**Interrupção na pasta externa aprovada em 17/12/2026.** Em outro perfil descartável do Chrome 159.0.8154.107, o seletor nativo autorizou a pasta de ensaio na Área de Trabalho, fora do perfil e da aplicação. A revisão 3 foi gravada e relida na pasta real. O processo de teste foi encerrado durante a gravação da revisão 4, após a escrita e antes de fechar o fluxo. O JSON da revisão 3 permaneceu idêntico byte a byte. A revisão 4 deixou um JSON de 0 bytes e um temporário `.crswap` de 3.164 bytes na pasta de ensaio. Em um segundo perfil descartável com a rede desativada, a interface restaurou o JSON da revisão 3 e confirmou após recarga as mesmas 9 ferramentas, 1 movimentação e 1 solicitação. SHA-256 do JSON confirmado `38451b378cb0dd9a1e402186566a397ba9fa42203f9d281375fb5933283c6121`. A queda de energia e o desempenho com a base do posto permanecem no roteiro de qualificação.

**Detecção de resíduos no cache 1.31.** O teste em um perfil descartável do Chrome encerrou o processo entre a escrita e o fechamento do fluxo no diretório privado do navegador. Após reabrir, a interface identificou o JSON vazio e o `.crswap` gerados pela interrupção. A revisão 2 permaneceu idêntica e a revisão 3 continuou no inventário e na cópia local. A regressão também conferiu uma variante numerada do temporário, preservou duas cópias válidas, recusou os dois tipos de resíduos como fonte de restauração e restaurou o backup válido sem rede. A atualização da PWA para 1.31 e a recarga offline passaram no Edge.

| Cenário | Procedimento e critério de aceite |
| --- | --- |
| Operação normal e janela de cópia | Em perfil descartável, crie a pasta selecionando o local pai pela interface. Registre retirada, devolução parcial, reposição, ajuste e pedido de compra. Com a aba visível, confira as revisões local e externa e a pendência durante o intervalo. Use Salvar na pasta agora. Verifique o arquivo pela interface e compare IDs, referências, saldo, histórico, solicitações, etiquetas e pendências com a base. |
| Fechamento abrupto e energia | Em máquina de teste ou VM, marque referências fictícias e interrompa o processo do navegador durante um lançamento, logo após a confirmação e durante a escrita do JSON externo, em execuções separadas. Para simular queda de energia, desligue a VM sem encerrar o sistema convidado. Após reabrir, uma operação deve estar completa ou ausente, com saldo e histórico coerentes. Procure a referência antes de repetir. Uma revisão confirmada no inventário mas ausente no arquivo deve ser detectada como pendente e publicada após a retomada. Verifique também que o arquivo externo anterior continua restaurável. |
| Permissão, pasta e falha da unidade | Cancele o seletor, reabra após fechar todas as abas, revogue acesso nas configurações do navegador e teste a reautorização. Teste destino removível desconectado, pasta renomeada e destino de teste sem espaço. A cópia local deve continuar ou apresentar falha explícita. Uma escrita abortada não deve atualizar o último arquivo confirmado. Confira o fluxo assistido sem seletor em `file://` no navegador usado pelo posto. |
| Duas abas e restauração concorrente | Faça lançamentos em duas abas do mesmo perfil e origem. Acione gravação imediata nas duas e verifique que só uma confirma a mesma revisão. Troque ou desvincule a pasta e confirme que arquivos antigos permanecem intactos. Deixe aberta a restauração em uma aba, altere o inventário em outra e confirme que o diálogo exige uma salvaguarda da nova revisão. |
| Perda do perfil e erro operacional | Em outro perfil offline, restaure o JSON automático mais recente e repita com um arquivo anterior a uma operação propositalmente equivocada. Compare as contagens e dados com os pontos de referência. Valide também a importação legada 1.0 a 1.2, CSV e JSON manual. Entre como Administrador e como Encarregado vencido para verificar as restrições existentes e o acesso aos relatórios no modo de consulta. |
| Desempenho e recarga offline | Use uma cópia representativa do maior inventário do posto. Registre uma série de operações, navegue entre as telas durante o backup e capture tarefas longas com o painel Performance nas ferramentas do navegador. A leitura do banco e a E/S em pasta são assíncronas. A serialização e a validação do JSON completo usam a thread da página e o espaço de armazenamento cresce com o histórico. Registre o tempo medido, a presença de travamentos e o espaço livre antes de liberar o posto. Teste também o pacote PWA 1.31 sem rede. |
