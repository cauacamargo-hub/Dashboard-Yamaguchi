# Yamaguchi — Dashboard de Controle de Ferramentas

## Visão Geral

Aplicação portátil de inventário para ferramentas de usinagem (tornos convencionais, CNC e centros de usinagem). Pode ser aberta pelo arquivo local, com Chart.js e Inter incluídos na pasta. A instalação como PWA é opcional e requer HTTPS ou localhost.

---

## Como Usar

Entregue a pasta completa com o [guia rápido do piloto](GUIA-DO-PILOTO.txt) e o [parecer de homologação de Pastilhas](PARECER-PILOTO-PASTILHAS.md).

1. **Copie** a pasta `DashboardYamaguchi/` para qualquer local (USB, HD, rede local)
2. **Abra** o arquivo `index.html` em um navegador moderno (Chrome, Edge, Firefox ou Opera One)
3. Na primeira execução, o proprietário escolhe **Configurar instalação** ou **Restaurar backup**, configura a senha de administrador e guarda o código de recuperação fora do posto.
4. Entre como **Encarregado** para operar ou restaurar uma base. Os dados ficam no **IndexedDB** do perfil e da origem usados.
5. Para experimentar com dados fictícios, o encarregado ativo pode escolher **Carregar demonstração** na **Visão Geral** de uma base vazia. Essa opção exige uma base nova e nunca restaurada.

> Os dados ficam vinculados ao perfil e à origem aberta no navegador. Gere um **Backup JSON** antes de trocar de navegador, mudar de origem ou limpar os dados do site. Para restaurar, entre como encarregado com período ativo e use **Relatórios → Selecionar backup JSON**.

---

## Acesso e piloto de 30 dias

- **Encarregado** entra sem senha. Enquanto o prazo estiver ativo, cadastra ferramentas com saldo inicial, ajusta saldos, edita cadastros, registra reposições, saídas e devoluções, exclui cadastros sem saídas em aberto e restaura backups. O ajuste de saldo exige responsável e motivo e aparece no histórico com os valores anterior e novo.
- **Administrador** usa senha para ativar, encerrar ou renovar o prazo do encarregado e para corrigir o relógio ou alterar a senha administrativa. Seu acesso à administração fica disponível após o vencimento do piloto.
- O prazo de **30 dias de 24 horas** inicia no primeiro acesso do encarregado, salvo se o administrador já tiver ativado ou encerrado o período. Vencimento ou encerramento deixa o encarregado em **somente leitura**, com **Exportar CSV** e **Backup JSON** disponíveis. A renovação inicia um novo prazo de 30 dias.
- Se o relógio ficar inconsistente, a gravação fica suspensa. Confira o horário do computador e use **Administrar prazo e senhas → Confirmar que o relógio foi corrigido**. Essa ação preserva as datas do piloto.
- Se perder a senha de administrador, use **Recuperar senha de administrador** com o código guardado na configuração. O código depende da instalação original. Caso o perfil do navegador ou os dados do site sejam apagados, o proprietário precisa configurar a instalação novamente e restaurar um JSON externo. Mantenha as datas comerciais do piloto em um registro próprio.

O piloto é aplicado pelo código local. O acesso ao computador e ao perfil do navegador permite alterar registros, arquivos e relógio. Use proteção de acesso ao posto e aos backups quando os dados exigirem sigilo. A configuração e a verificação da senha administrativa exigem Web Crypto. Se a plataforma indicar que o recurso está indisponível, preserve os arquivos e os dados do perfil e use uma instalação compatível com seus backups.

## Checklist de entrega no posto

1. **Antes da troca.** Pause os lançamentos. Confirme a pasta ou o endereço da PWA, o navegador e o perfil em uso. Em **Relatórios → Backup JSON**, salve uma cópia fora do perfil, de preferência fora do posto. Use **Verificar backup JSON** para conferir o arquivo salvo. Registre os saldos dos itens a conferir, as retiradas em aberto, as etiquetas reutilizáveis em estoque e os últimos movimentos.
2. **Atualize o pacote inteiro.** Em modo arquivo, substitua a pasta da aplicação mantendo juntos `index.html`, `assets/`, `manifest.json` e `sw.js`. Confira se o mesmo perfil e caminho reabrem a base esperada. Em modo PWA, publique todos os arquivos no mesmo endereço, abra o painel com o servidor acessível, feche as abas e janelas instaladas do painel e reabra no mesmo perfil. Esta entrega usa cache PWA **1.31** e IndexedDB **v6**. Preserve os dados do site.
3. **Confirme a recarga offline.** Depois de o pacote carregar, desative a rede no posto de teste e reabra o painel. Confira login de **Encarregado**, o fluxo de **Devolver pastilha** e **Analytics → Desempenho de pastilhas**. Compare os saldos, as pendências, os movimentos recentes e as etiquetas reutilizáveis com os registros da etapa 1.
4. **Restaure se precisar recuperar a base.** Entre como **Encarregado** ativo no destino e abra **Relatórios → Selecionar backup JSON**. Confira nome, data e contagens do JSON recebido. Se o destino já tiver dados, use **Baixar backup atual** e depois **Selecionar cópia de segurança** para selecionar a salvaguarda que acabou de baixar. Confirme a substituição, reabra o painel e refaça a conferência. Se o inventário do destino mudar durante o processo, gere e confira outra salvaguarda. O JSON substitui o estoque, o histórico e as solicitações de compra do destino. Senhas, código de recuperação e prazos são da instalação.
5. **Confira o físico com o encarregado.** Conte as pastilhas utilizáveis e confronte com **Ferramentas**. Confira as retiradas em **Em Uso** e faça a correspondência de cada etiqueta física reutilizável com a opção em **Movimentos**. Separe quebradas e esgotadas do estoque utilizável. Se houver divergência, pause os lançamentos da ferramenta até conciliar saldos, pendências e etiquetas. Ao fim do turno, salve outra cópia JSON fora do posto.

Pacotes anteriores ao IndexedDB v6 precisam de outro perfil e do backup anterior à migração para serem usados novamente. Guarde também o JSON atual para recuperar os lançamentos de Pastilhas e de Compras em uma instalação compatível. Bases com solicitações de compra usam JSON 1.3.

---

## Estrutura de Arquivos

```
DashboardYamaguchi/
├── index.html              ← Abrir no navegador (ponto de entrada)
├── README.md               ← Guia de uso
├── GUIA-DO-PILOTO.txt       ← Roteiro para o encarregado
├── PARECER-PILOTO-PASTILHAS.md ← Evidências e limites do aceite
├── AUDITORIA-QA.md          ← Achados, correções e roteiro de testes
├── manifest.json e sw.js    ← Instalação e cache da PWA
└── assets/
    ├── css/                 ← Layout, componentes e fontes locais
    ├── js/                  ← IndexedDB, navegação, telas e Chart.js
    ├── fonts/               ← Inter
    └── img/                 ← Logo e ícones
```

---

## Backup automático no posto

1. Entre como **Encarregado** e abra **Relatórios → Backup automático → Escolher local da pasta**. Selecione uma pasta pai em uma unidade confiável, fora de Downloads, do aplicativo e do perfil do navegador. O painel cria **Yamaguchi Backups** dentro dela. Se possível, use uma unidade diferente da que armazena o perfil.
2. Confira a pasta indicada e o primeiro arquivo confirmado na tela. O nome inclui a data e a hora em UTC, a revisão e um identificador único. Ao reabrir o painel, use **Autorizar pasta novamente** se o navegador pedir. **Desvincular pasta** encerra novas gravações nesse destino e preserva os arquivos existentes.
3. Durante o turno, acompanhe o aviso de falha e a revisão pendente em **Relatórios**. Ao encerrar o turno, use **Salvar na pasta agora** e confira a confirmação. Para conferir um arquivo de forma independente, use **Verificar backup JSON**. Se a gravação direta estiver indisponível, use **Backup JSON**, salve na pasta dedicada e confira o arquivo. **Baixar cópia local** exporta o último ponto guardado no navegador e pode corresponder a uma revisão anterior à base atual.
4. Ao fim do turno, mantenha uma cópia verificada fora do posto. Uma rotina externa que copie a pasta para destino versionado e restrito ajuda a recuperar os dados se o posto ou a unidade falhar. Em um destino removível, reconecte a unidade antes de usar o painel e confira uma gravação após reconectar.
5. Revise a pasta semanalmente. Como política inicial, preserve a última cópia verificada de cada um dos últimos 14 dias com operação, a última de cada um dos últimos três meses e as salvaguardas anteriores a restaurações ou atualizações. Confirme que a cópia externa abre e restaura antes de arquivar ou excluir arquivos mais antigos. O painel não faz exclusão automática.

### Gatilhos e limites de recuperação

| Situação | Cobertura e limite |
| --- | --- |
| Queda de energia ou fechamento abrupto | O registro operacional usa uma transação de durabilidade estrita onde o navegador suporta esse modo. Ao reabrir, confira a referência em Relatórios antes de repetir o movimento. A cópia no perfil é atualizada após o commit, agrupando alterações por cerca de 5 segundos. Uma interrupção antes da cópia na pasta pode deixar o arquivo externo em revisão anterior. |
| Perfil danificado, limpo ou substituído | A base e a cópia local dependem do mesmo IndexedDB. Recupere o último JSON confirmado na pasta ou fora do posto. Configure a instalação no perfil de destino e selecione novamente a pasta. |
| Unidade cheia, desconectada ou sem autorização | O painel mantém a cópia do perfil e informa a pendência ou falha. O último arquivo confirmado permanece como referência. Depois de corrigir o acesso, use **Salvar na pasta agora**. Falhas durante a criação podem deixar arquivos incompletos na pasta. |
| Importação ou operação equivocada | Arquivos datados permitem escolher um ponto anterior já confirmado. A restauração sobre uma base com dados continua a exigir a salvaguarda existente, conferida e vinculada à revisão atual. |

A sessão de Encarregado, inclusive no modo de consulta, tenta atualizar a cópia ao entrar, após alterações, a cada 30 segundos e ao mudar a visibilidade da página. A pasta recebe a primeira cópia assim que estiver disponível. Com alterações, o intervalo normal entre arquivos é de pelo menos 5 minutos. Com a sessão ativa, visível, a unidade acessível e sem erros, o objetivo é gravar a revisão pendente até a próxima conferência de 30 segundos depois desse intervalo. **Salvar na pasta agora** antecipa a gravação de uma revisão pendente. Abas suspensas, navegador fechado e interrupção da energia deixam esses prazos sem garantia.

Após uma interrupção, abra **Relatórios → Backup automático → Possíveis resíduos de gravação** se houver aviso. A conferência identifica por nome os JSONs de zero bytes e os temporários `.crswap` na pasta autorizada, inclusive variantes numeradas. A inspeção é somente leitura. A verificação e a restauração recusam esses arquivos com uma mensagem específica. Para recuperar, escolha um JSON completo e confira o conteúdo em **Verificar backup JSON**.

Em uma abertura compatível, a pasta é escolhida por clique usando File System Access. O painel guarda a autorização como referência de pasta no IndexedDB e verifica se o navegador ainda permite escrever. O navegador controla se a permissão sobrevive ao fechamento das abas. Verifique a disponibilidade no posto, em especial com `file://` e políticas corporativas. Se o modo arquivo não oferecer o recurso, teste localhost ou HTTPS no navegador do posto e migre a base com um JSON conferido, pois a origem de armazenamento muda. Sem suporte, o painel usa o IndexedDB e o fluxo de download assistido. [Seletor de pasta](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) · [Permissões no Chrome](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)

Consulte o [roteiro de validação do backup automático](AUDITORIA-QA.md#backup-automático-e-pasta-dedicada).

---

## Funcionalidades por Tela

### 🏠 Visão Geral (Dashboard)
- KPIs: total de ferramentas, itens com estoque abaixo do mínimo, movimentos do dia, última movimentação
- Gráfico de barras: Top 6 ferramentas mais movimentadas
- Em **Alertas de Estoque Baixo**, escolha **Gerar solicitação** quando o saldo estiver no mínimo ou abaixo. Confira Código e Nome, informe a **Quantidade solicitada** se desejar e use **Copiar texto** ou **Imprimir** para encaminhar ao setor de compras para aprovação.
- Tabela com as últimas 8 movimentações

### 🔧 Ferramentas
- Tabela com todas as ferramentas cadastradas
- Busca por nome, código ou fornecedor
- Filtro por categoria (Torno Conv. / Torno CNC / Centro de Usinagem)
- **Adicionar** nova ferramenta via modal
- **Editar** ferramenta existente
- **Excluir** com confirmação
- **Solicitar item faltante** registra descrição ou código, quantidade e máquina ou prioridade. O atalho também aparece quando a busca em **Movimentos** não encontra o item.
- Em **Solicitações de compra**, use **Abrir para Compras** para copiar ou imprimir o pedido. Depois de repassá-lo, use **Marcar como encaminhada**. Quando a ferramenta existir no catálogo, escolha **Vincular ferramenta** na mesma solicitação. Essas ações preservam os saldos e o histórico de movimentos.

#### Campos da Ferramenta:
| Campo | Descrição |
|---|---|
| Código | Identificador único (ex: INS-001) |
| Nome | Descrição completa da ferramenta |
| Categoria | Tipo de máquina que usa a ferramenta |
| Tipo | Inserto / Broca / Fresa / Macho / Fluido / Instrumento |
| Unidade | un / litro / kg / m |
| Pontas/arestas utilizáveis | Obrigatório no cadastro novo de inserto em unidades. Cadastros antigos podem ficar sem o valor até a conferência. Alterações valem para retiradas iniciais futuras. |
| Qtd Mínima | Nível para disparo de alerta |
| Qtd Atual | Estoque em tempo real |
| Fornecedor | Opcional |
| Observações | Especificações técnicas |

### 🔄 Movimentos
- Formulário lateral rápido para registrar **entrada** ou **saída**
- Busca da ferramenta por código ou nome e atalho **Localizar retirada para devolver**
- Mostra estoque disponível ao selecionar a ferramenta
- Campos de máquina destino e previsão de retorno (para saídas)
- Lista dos 15 movimentos mais recentes

### Em Uso e controle de Pastilhas

**Em Uso** exibe saídas pendentes e prazos de retorno. Busque por ferramenta, máquina, responsável, número da retirada ou etiqueta e use **Devolver** na linha correspondente. **Reposição**, em **Movimentos**, registra compras ou outra entrada de estoque. Entradas legadas sem vínculo continuam sendo interpretadas por ordem cronológica.

1. Em **Ferramentas**, cadastre a pastilha como **Inserto**, em **Unidade (un)**, e informe quantas pontas podem ser usadas.
2. Em **Movimentos → Saída**, selecione a origem. Use **Nova, confirmada sem uso** para pastilhas verificadas, **Sem histórico** quando a origem for desconhecida e **Reutilização com etiqueta** para retirar uma unidade identificada. Confira a etiqueta antes de registrar a saída.
3. Em **Em Uso → Devolver**, escolha a condição e informe o responsável. Para condições diferentes da mesma retirada, registre devoluções parciais separadas.

   | Condição | Estoque utilizável | Conferência no posto |
   |---|---|---|
   | Reutilizável, com aresta utilizável | Credita a devolução | Após gravar, identifique a pastilha ou seu porta-pastilha com a etiqueta gerada pelo painel. Mantenha a etiqueta nos próximos reusos. |
   | Desgaste normal, fim de vida | Sem crédito | Separe para descarte quando acabarem as arestas utilizáveis. |
   | Quebrada ou lascada | Sem crédito | Selecione **Lascou** ou **Quebrou**, ou descreva o motivo na observação. Separe a pastilha para descarte. |

4. A quantidade continua editável ao trocar a condição ou o apontamento e aceita até o total em aberto. Em um lote, as reutilizáveis em unidades recebem etiquetas individuais. O apontamento de peças e arestas vale para a primeira unidade, e as demais ficam sem apontamento. Registre zero só quando ele foi apurado. Deixe a contagem desconhecida em branco.
5. Confira **Volta ao estoque** e **Restam em aberto** antes de gravar. Se a pendência mudar com o formulário aberto, revise a quantidade atualizada. O painel conserva os campos preenchidos e reconhece uma gravação anterior ao repetir a tentativa no mesmo formulário. Se já tiver fechado o formulário, consulte **Relatórios** antes de iniciar outra devolução.

### Analytics

**Desempenho de pastilhas** mostra peças por ponta e por pastilha, quebra e desgaste, com período e agrupamento por modelo ou operador. As taxas usam os descartes, e as médias usam as amostras com contagem completa. O histórico legado sem classificação continua disponível em **Relatórios**.

### 📊 Relatórios
- Tabela paginada (15 por página) de todo o histórico
- Filtros combináveis por texto, tipo (entrada ou saída), natureza do movimento, condição da pastilha e período. A opção **Sem natureza registrada** encontra movimentos antigos sem classificação. Nas devoluções, a tabela e a busca usam a máquina da retirada vinculada quando preenchida.
- **Exportar CSV** baixa todo o histórico filtrado em formato compatível com Excel. O arquivo inclui **Condição da pastilha**, **Quantidade devolvida**, **Crédito no estoque** e **Motivo da devolução** em colunas próprias. O motivo inclui a observação registrada. Reposições, retiradas e ajustes ficam com os campos da devolução vazios.
- **Backup JSON** exporta ferramentas e movimentos em `1.1` para bases sem dados de Pastilhas e em `1.2` se houver configuração ou movimentos do controle de Pastilhas. Quando existem solicitações de compra, o formato `1.3` inclui os pedidos, seus encaminhamentos e os vínculos ao catálogo. O nome usa a data e a hora locais da exportação, com segundos e milissegundos.
- **Verificar backup JSON** valida o arquivo escolhido sem modificar os saldos ou o histórico. **Relatórios** exibe o nome, a data de exportação e o horário da última verificação naquele perfil. Guarde uma cópia fora do posto e teste a recuperação sem rede em outro perfil. Após restaurar, confira saldos em **Ferramentas**, pendências em **Em Uso** e etiquetas reutilizáveis em **Movimentos**.
- **Selecionar backup JSON** aceita os formatos `1.0`, `1.1`, `1.2` e `1.3` para o encarregado ativo. A restauração repõe as solicitações da cópia escolhida. Siga a conferência e a salvaguarda do checklist do posto. A restauração também preserva movimentos de ferramentas excluídas.

---

## Tecnologias

| Tecnologia | Versão | Uso |
|---|---|---|
| HTML5 | — | Estrutura da aplicação |
| CSS3 | — | Design system com variáveis CSS |
| JavaScript ES6+ | — | Lógica dos módulos |
| IndexedDB | API nativa | Banco de dados local offline |
| Chart.js | 4.4.0 | Gráficos com script local |
| Inter (WOFF2 local) | — | Tipografia |

> **Modo offline**. Ao abrir pelo arquivo, mantenha a pasta `assets/` junto do `index.html`. No modo PWA, abra o painel uma vez com o servidor acessível para concluir o cache local. Quando houver uma atualização da PWA, feche as abas do painel e abra novamente.

---

## Como Adicionar uma Nova Tela (para futuros desenvolvedores)

1. Adicione um `<button type="button" class="nav-item" data-page="NOME_PAGINA">` no sidebar em `index.html`
2. Adicione um `<div class="page" id="page-NOME_PAGINA">` no conteúdo de `index.html`
3. Crie o arquivo `assets/js/NOME_PAGINA.js` com o objeto `window.NomePagina = { carregar() {...} }`
4. Registre o loader no objeto `loaders` dentro da função `recarregarPagina()` em `app.js`
5. Inclua o `<script src="assets/js/NOME_PAGINA.js">` no final do `index.html`

---

## Paleta de Cores

| Variável CSS | Valor | Uso |
|---|---|---|
| `--primary` | `#004080` | Elementos principais, sidebar ativa |
| `--primary-dark` | `#1A365D` | Sidebar background, headings |
| `--surface` | `#FFFFFF` | Cards e painéis |
| `--bg` | `#F0F4F9` | Background geral |
| `--text` | `#121212` | Texto principal |
| `--danger` | `#C0392B` | Alertas, saídas, exclusão |
| `--success` | `#1E7E34` | Confirmações, entradas |
| `--warning` | `#D97706` | Estoque baixo |

---

## Compatibilidade

Use versões atuais de Chrome, Edge ou Firefox, com IndexedDB, Web Crypto e diálogos nativos habilitados. O modo privado pode limitar a persistência dos dados. Para validar uma instalação, consulte a matriz e o comando em [Auditoria e QA](AUDITORIA-QA.md).

---

## Autor e Versão

- **Desenvolvimento**: Cauã Victor Camargo · Quadscore
- **Cache PWA desta entrega** · 1.31
- **Empresa**: Yamaguchi
- **Data**: Junho 2026


### Verificação do piloto

Use perfis descartáveis e dados fictícios. Faça um Backup JSON antes da atualização do posto real.

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pilot-only
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pastilha-pwa-offline-only
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' --pastilha-only
node --test tests/pastilha-analytics.mjs
node tests/backup-recovery.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' 1.3
```

- Abra em perfil novo e confira que o estoque fica vazio até uma gravação, restauração ou demonstração explícita.
- Confira login em `file://` sem rede e em localhost/PWA. Use o navegador do posto para verificar Web Crypto, IndexedDB e download real. Repita no Firefox ou Opera quando usados.
- Com `encarregado` ativo, confira cadastro com saldo inicial, ajuste de saldo, movimentos, restauração e exclusão após encerrar as saídas. Com `admin`, confirme que apenas a gestão do prazo e da senha está disponível.
- No vencimento, confira bloqueio de gravações, consulta e download de CSV e JSON. Simule recuo e avanço do relógio e verifique correção e renovação pelo administrador.
- Em duas abas, encerre o prazo pelo administrador e verifique a recusa de gravação do encarregado. Enquanto o diálogo de restauração estiver aberto, registre um movimento em outra aba e verifique que a restauração pede um novo backup.
- Use os roteiros do [parecer de homologação](PARECER-PILOTO-PASTILHAS.md#roteiros-executados) para restaurar JSON `1.0`, `1.1` e `1.2` em outra instalação. Confira saldos, IDs, histórico e, para 1.2, etiquetas e pendências. Confirme que senha, prazo e código de recuperação do destino continuam válidos.
- Rode a bateria dedicada a devolução parcial, ajustes, concorrência por referência e salvaguarda de restauração com `node tests/browser-smoke.mjs '<executável do Chrome ou Edge>' --industrial-only`.
- O roteiro de recuperação `1.3` executa um turno offline no mesmo perfil, exporta o CSV e o JSON, verifica o backup salvo e restaura em outro perfil também offline. Depois de reabrir o destino, confere saldos, pendências, etiquetas, CSV e solicitações vinculadas.
