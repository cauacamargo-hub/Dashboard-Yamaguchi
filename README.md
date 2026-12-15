# Yamaguchi — Dashboard de Controle de Ferramentas

## Visão Geral

Aplicação portátil de inventário para ferramentas de usinagem (tornos convencionais, CNC e centros de usinagem). Pode ser aberta pelo arquivo local, com Chart.js e Inter incluídos na pasta. A instalação como PWA é opcional e requer HTTPS ou localhost.

---

## Como Usar

Para entregar ao cliente, inclua o [guia rápido do piloto](GUIA-DO-PILOTO.txt) junto com a pasta do painel.

1. **Copie** a pasta `DashboardYamaguchi/` para qualquer local (USB, HD, rede local)
2. **Abra** o arquivo `index.html` em um navegador moderno (Chrome, Edge, Firefox ou Opera One)
3. Na primeira execução, o proprietário escolhe **Configurar instalação** ou **Restaurar backup**, configura senhas diferentes para os dois perfis e guarda o código de recuperação fora do posto.
4. Entre como **Administrador** para restaurar uma base ou como **Encarregado** para registrar a operação. Os dados ficam no **IndexedDB** do perfil e da origem usados.
5. Para experimentar com dados fictícios, o administrador pode escolher **Administrar → Carregar demonstração em base nova**. Essa opção exige uma base nova e nunca restaurada.

> Os dados ficam vinculados ao perfil e à origem aberta no navegador. Gere um **Backup JSON** antes de trocar de navegador, mudar de origem ou limpar os dados do site. Para restaurar, entre como administrador com período ativo e use **Relatórios → Importar**.

---

## Acesso e piloto de 30 dias

- **Encarregado** consulta e exporta dados. Durante o período ativo, cadastra ferramentas com saldo zero, edita dados do cadastro e registra entradas, saídas e devoluções. Para lançar o saldo inicial, registre uma entrada.
- **Administrador** também pode ajustar diretamente o saldo, excluir cadastros sem saídas em aberto e restaurar JSON. Alterações diretas de saldo são restritas a esse perfil. Use as movimentações quando precisar de um lançamento no histórico.
- O período do administrador começa na configuração da instalação. O do encarregado começa no primeiro login. Cada janela dura exatamente 30 dias de 24 horas. No vencimento, os dois perfis passam a **somente leitura**, com **Exportar CSV** e **Backup JSON** disponíveis após o login.
- O administrador confirma sua senha em **Administrar** para renovar qualquer perfil, mudar senha ou confirmar a correção do relógio, mesmo com o próprio período vencido. Trocar a senha mantém as datas e invalida as sessões antigas do perfil. Use **Bloquear** ao deixar o posto. Recarregar a página também exige login.
- Se o relógio ficar inconsistente, a gravação fica suspensa. Confira o horário do computador e use **Administrar → Confirmar que o relógio foi corrigido**. Essa ação preserva as datas do piloto.
- Se perder a senha de administrador, use **Recuperar senha de administrador** com o código guardado na configuração. O código depende da instalação original. Caso o perfil do navegador ou os dados do site sejam apagados, o proprietário precisa configurar a instalação novamente e restaurar um JSON externo. Mantenha as datas comerciais do piloto em um registro próprio.

O piloto é aplicado pelo código local. O acesso ao computador e ao perfil do navegador permite alterar registros, arquivos e relógio. Use proteção de acesso ao posto e aos backups quando os dados exigirem sigilo. O login exige Web Crypto. Se a plataforma indicar que o recurso está indisponível, preserve os arquivos e os dados do perfil e use uma instalação compatível com seus backups. Para atualizar a PWA, feche as abas antigas, reabra e confira o acesso e o inventário.

---

## Estrutura de Arquivos

```
DashboardYamaguchi/
├── index.html              ← Abrir no navegador (ponto de entrada)
├── README.md               ← Guia de uso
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
- Lista de alertas: ferramentas com estoque crítico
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
| Qtd Mínima | Nível para disparo de alerta |
| Qtd Atual | Estoque em tempo real |
| Fornecedor | Opcional |
| Observações | Especificações técnicas |

### 🔄 Movimentos
- Formulário lateral rápido para registrar **entrada** ou **saída**
- Mostra estoque disponível ao selecionar a ferramenta
- Campos de máquina destino e previsão de retorno (para saídas)
- Lista dos 15 movimentos mais recentes

### Em Uso e Analytics

- **Em Uso** exibe saídas pendentes, prazos de retorno e devolução rápida. Entradas abatem as saídas mais antigas da mesma ferramenta.
- **Analytics** agrega estoque, movimentações, fornecedores, máquinas e custos.

### 📊 Relatórios
- Tabela paginada (15 por página) de todo o histórico
- Filtros: texto livre, tipo (entrada/saída), data inicial, data final
- **Exportar CSV**: baixa o histórico filtrado em formato compatível com Excel
- **Backup JSON**: exporta ferramentas e movimentos no formato `.json` `1.0`. A cópia não inclui as credenciais nem as datas do piloto.
- **Importar**: disponível para o administrador ativo. O diálogo mostra nome, data do arquivo e contagens das duas bases. Se houver registros no painel, baixe e confirme que salvou o backup atual. Se outra aba alterar o inventário nesse intervalo, gere uma nova cópia. A restauração preserva saldos, histórico e movimentos de ferramentas excluídas.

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
- **Versão**: 1.0
- **Empresa**: Yamaguchi
- **Data**: Junho 2026


### Verificação do piloto

Use perfis descartáveis e dados fictícios. Faça um Backup JSON antes da atualização do posto real.

```powershell
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' --pilot-only
node tests/browser-smoke.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/backup-recovery.mjs 'C:/Program Files/Google/Chrome/Application/chrome.exe' 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
```

- Abra em perfil novo e confira que o estoque fica vazio até uma gravação, restauração ou demonstração explícita.
- Confira login em `file://` sem rede e em localhost/PWA. Use o navegador do posto para verificar Web Crypto, IndexedDB e download real. Repita no Firefox ou Opera quando usados.
- Com `encarregado`, confira cadastro com saldo zero, edição cadastral e movimentos. Com `admin`, teste ajuste de saldo e exclusão após encerrar as saídas.
- No vencimento, confira bloqueio de gravações, consulta e download de CSV e JSON. Simule recuo e avanço do relógio e verifique correção e renovação pelo administrador.
- Em duas abas, altere a senha e verifique a recusa de gravação da sessão antiga. Enquanto o diálogo de restauração estiver aberto, registre um movimento em outra aba e verifique que a restauração pede um novo backup.
- Restaure um JSON `1.0` em outra instalação e confira saldos, IDs e histórico. Confirme que senha, prazo e código de recuperação do destino continuam válidos.
