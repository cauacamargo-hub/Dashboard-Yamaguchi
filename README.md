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

> Os dados ficam vinculados ao perfil e à origem aberta no navegador. Gere um **Backup JSON** antes de trocar de navegador, mudar de origem ou limpar os dados do site. Para restaurar, entre como encarregado com período ativo e use **Relatórios → Importar**.

---

## Acesso e piloto de 30 dias

- **Encarregado** entra sem senha. Enquanto o prazo estiver ativo, cadastra ferramentas com saldo inicial, ajusta saldos, edita cadastros, registra reposições, saídas e devoluções, exclui cadastros sem saídas em aberto e restaura backups. O ajuste de saldo exige responsável e motivo e aparece no histórico com os valores anterior e novo.
- **Administrador** usa senha para ativar, encerrar ou renovar o prazo do encarregado e para corrigir o relógio ou alterar a senha administrativa. Seu acesso à administração fica disponível após o vencimento do piloto.
- O prazo de **30 dias de 24 horas** inicia no primeiro acesso do encarregado, salvo se o administrador já tiver ativado ou encerrado o período. Vencimento ou encerramento deixa o encarregado em **somente leitura**, com **Exportar CSV** e **Backup JSON** disponíveis. A renovação inicia um novo prazo de 30 dias.
- Se o relógio ficar inconsistente, a gravação fica suspensa. Confira o horário do computador e use **Administrar prazo e senhas → Confirmar que o relógio foi corrigido**. Essa ação preserva as datas do piloto.
- Se perder a senha de administrador, use **Recuperar senha de administrador** com o código guardado na configuração. O código depende da instalação original. Caso o perfil do navegador ou os dados do site sejam apagados, o proprietário precisa configurar a instalação novamente e restaurar um JSON externo. Mantenha as datas comerciais do piloto em um registro próprio.

O piloto é aplicado pelo código local. O acesso ao computador e ao perfil do navegador permite alterar registros, arquivos e relógio. Use proteção de acesso ao posto e aos backups quando os dados exigirem sigilo. A configuração e a verificação da senha administrativa exigem Web Crypto. Se a plataforma indicar que o recurso está indisponível, preserve os arquivos e os dados do perfil e use uma instalação compatível com seus backups.

## Checklist de entrega no posto

1. **Antes da troca.** Pause os lançamentos. Confirme a pasta ou o endereço da PWA, o navegador e o perfil em uso. Em **Relatórios → Backup JSON**, salve uma cópia datada fora do perfil, de preferência fora do posto. Confirme que o arquivo abre como JSON. Registre os saldos dos itens a conferir, as retiradas em aberto, as etiquetas reutilizáveis em estoque e os últimos movimentos.
2. **Atualize o pacote inteiro.** Em modo arquivo, substitua a pasta da aplicação mantendo juntos `index.html`, `assets/`, `manifest.json` e `sw.js`. Confira se o mesmo perfil e caminho reabrem a base esperada. Em modo PWA, publique todos os arquivos no mesmo endereço, abra o painel com o servidor acessível, feche as abas e janelas instaladas do painel e reabra no mesmo perfil. Esta entrega usa cache PWA **1.21** e IndexedDB **v6**. Preserve os dados do site.
3. **Confirme a recarga offline.** Depois de o pacote carregar, desative a rede no posto de teste e reabra o painel. Confira login de **Encarregado**, o fluxo de **Devolver pastilha** e **Analytics → Desempenho de pastilhas**. Compare os saldos, as pendências, os movimentos recentes e as etiquetas reutilizáveis com os registros da etapa 1.
4. **Restaure se precisar recuperar a base.** Entre como **Encarregado** ativo no destino e abra **Relatórios → Importar**. Confira nome, data e contagens do JSON recebido. Se o destino já tiver dados, use **Baixar backup atual** e depois **Conferir arquivo salvo** para selecionar a salvaguarda que acabou de baixar. Confirme a substituição, reabra o painel e refaça a conferência. Se o inventário do destino mudar durante o processo, gere e confira outra salvaguarda. O JSON substitui o estoque e o histórico do destino. Senhas, código de recuperação e prazos são da instalação.
5. **Confira o físico com o encarregado.** Conte as pastilhas utilizáveis e confronte com **Ferramentas**. Confira as retiradas em **Em Uso** e faça a correspondência de cada etiqueta física reutilizável com a opção em **Movimentos**. Separe quebradas e esgotadas do estoque utilizável. Se houver divergência, pause os lançamentos da ferramenta até conciliar saldos, pendências e etiquetas. Ao fim do turno, salve outra cópia JSON fora do posto.

O pacote anterior não abre o banco após a migração para v6. Se precisar voltar à versão anterior, use outro perfil com o backup anterior à troca. Guarde também o JSON 1.2 da versão atual para recuperar os lançamentos de Pastilhas em uma instalação compatível.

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
- Mostra estoque disponível ao selecionar a ferramenta
- Campos de máquina destino e previsão de retorno (para saídas)
- Lista dos 15 movimentos mais recentes

### Em Uso e controle de Pastilhas

**Em Uso** exibe saídas pendentes e prazos de retorno. Use **Devolver** na linha da retirada para registrar a quantidade total ou parcial. **Reposição**, em **Movimentos**, registra compras ou outra entrada de estoque. Entradas legadas sem vínculo continuam sendo interpretadas por ordem cronológica.

1. Em **Ferramentas**, cadastre a pastilha como **Inserto**, em **Unidade (un)**, e informe quantas pontas podem ser usadas.
2. Em **Movimentos → Saída**, selecione a origem. Use **Nova, confirmada sem uso** para pastilhas verificadas, **Sem histórico** quando a origem for desconhecida e **Reutilização com etiqueta** para retirar uma unidade identificada. Confira a etiqueta antes de registrar a saída.
3. Em **Em Uso → Devolver**, escolha a condição e informe o responsável. Para condições diferentes da mesma retirada, registre devoluções parciais separadas.

   | Condição | Estoque utilizável | Conferência no posto |
   |---|---|---|
   | Reutilizável, com aresta utilizável | Credita a devolução | Após gravar, identifique a pastilha ou seu porta-pastilha com a etiqueta gerada pelo painel. Mantenha a etiqueta nos próximos reusos. |
   | Desgaste normal, fim de vida | Sem crédito | Separe para descarte quando acabarem as arestas utilizáveis. |
   | Quebrada ou lascada | Sem crédito | Informe a observação e separe a pastilha para descarte. |

4. Para medir a usinagem, registre uma pastilha por vez e informe as peças feitas desde o último apontamento e o estado de cada aresta. Preencha o operador que usinou quando conhecido. Registre zero só quando ele foi apurado. Deixe o campo em branco quando a contagem for desconhecida.
5. Confira **Volta ao estoque** e **Restam em aberto** antes de gravar. Após uma interrupção, confira em **Relatórios** se o movimento foi registrado antes de tentar lançá-lo novamente.

### Analytics

**Desempenho de pastilhas** mostra peças por ponta e por pastilha, quebra e desgaste, com período e agrupamento por modelo ou operador. As taxas usam os descartes, e as médias usam as amostras com contagem completa. O histórico legado sem classificação continua disponível em **Relatórios**.

### 📊 Relatórios
- Tabela paginada (15 por página) de todo o histórico
- Filtros: texto livre, tipo (entrada/saída), data inicial, data final
- **Exportar CSV**: baixa o histórico filtrado em formato compatível com Excel
- **Backup JSON** exporta ferramentas e movimentos em `1.1` para bases sem dados de Pastilhas e em `1.2` se houver configuração ou movimentos do controle de Pastilhas. Confira o download e guarde a cópia fora do perfil.
- **Importar** aceita JSON `1.0`, `1.1` e `1.2` para o encarregado ativo. Siga a conferência e a salvaguarda do checklist do posto. A restauração também preserva movimentos de ferramentas excluídas.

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
- **Cache PWA desta entrega** · 1.21
- **Empresa**: Yamaguchi
- **Data**: Junho 2026


### Verificação do piloto

Use perfis descartáveis e dados fictícios. Faça um Backup JSON antes da atualização do posto real.

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pilot-only
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pastilha-pwa-offline-only
node tests/browser-smoke.mjs 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' --pastilha-only
node --test tests/pastilha-analytics.mjs
```

- Abra em perfil novo e confira que o estoque fica vazio até uma gravação, restauração ou demonstração explícita.
- Confira login em `file://` sem rede e em localhost/PWA. Use o navegador do posto para verificar Web Crypto, IndexedDB e download real. Repita no Firefox ou Opera quando usados.
- Com `encarregado` ativo, confira cadastro com saldo inicial, ajuste de saldo, movimentos, restauração e exclusão após encerrar as saídas. Com `admin`, confirme que apenas a gestão do prazo e da senha está disponível.
- No vencimento, confira bloqueio de gravações, consulta e download de CSV e JSON. Simule recuo e avanço do relógio e verifique correção e renovação pelo administrador.
- Em duas abas, encerre o prazo pelo administrador e verifique a recusa de gravação do encarregado. Enquanto o diálogo de restauração estiver aberto, registre um movimento em outra aba e verifique que a restauração pede um novo backup.
- Use os roteiros do [parecer de homologação](PARECER-PILOTO-PASTILHAS.md#roteiros-executados) para restaurar JSON `1.0`, `1.1` e `1.2` em outra instalação. Confira saldos, IDs, histórico e, para 1.2, etiquetas e pendências. Confirme que senha, prazo e código de recuperação do destino continuam válidos.
- Rode a bateria dedicada a devolução parcial, ajustes, concorrência por referência e salvaguarda de restauração com `node tests/browser-smoke.mjs '<executável do Chrome ou Edge>' --industrial-only`.
