# Yamaguchi — Dashboard de Controle de Ferramentas

## Visão Geral

Aplicação portátil de inventário para ferramentas de usinagem (tornos convencionais, CNC e centros de usinagem). Pode ser aberta pelo arquivo local, com Chart.js e Inter incluídos na pasta. A instalação como PWA é opcional e requer HTTPS ou localhost.

---

## Como Usar

1. **Copie** a pasta `DashboardYamaguchi/` para qualquer local (USB, HD, rede local)
2. **Abra** o arquivo `index.html` em um navegador moderno (Chrome, Edge, Firefox)
3. Na **primeira execução**, dados de demonstração são carregados automaticamente
4. Todos os dados ficam salvos no **IndexedDB** do navegador local

> Os dados ficam vinculados ao perfil e à origem aberta no navegador. Gere um **Backup JSON** antes de trocar de navegador, mudar de origem ou limpar os dados do site. Para restaurar, use **Relatórios → Importar**.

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
- **Backup JSON**: exporta todo o banco de dados para arquivo `.json`
- **Importar**: valida o arquivo `.json`, mostra a contagem de itens e oferece **Baixar backup atual** antes de substituir estoque e histórico. A restauração preserva o histórico de ferramentas excluídas.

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

Use versões atuais de Chrome, Edge ou Firefox, com IndexedDB e diálogos nativos habilitados. O modo privado pode limitar a persistência dos dados. Para validar uma instalação, consulte a matriz e o comando em [Auditoria e QA](AUDITORIA-QA.md).

---

## Autor e Versão

- **Desenvolvimento**: Cauã Victor Camargo · Quadscore
- **Versão**: 1.0
- **Empresa**: Yamaguchi
- **Data**: Junho 2026
