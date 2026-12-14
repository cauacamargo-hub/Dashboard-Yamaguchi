# Yamaguchi — Dashboard de Controle de Ferramentas

## Visão Geral

Aplicação portátil de inventário para ferramentas de usinagem (tornos convencionais, CNC e centros de usinagem). Roda **100% offline** no navegador — sem instalação de servidor ou dependências externas.

---

## Como Usar

1. **Copie** a pasta `DashboardYamaguchi/` para qualquer local (USB, HD, rede local)
2. **Abra** o arquivo `index.html` em um navegador moderno (Chrome, Edge, Firefox)
3. Na **primeira execução**, dados de demonstração são carregados automaticamente
4. Todos os dados ficam salvos no **IndexedDB** do navegador local

> ⚠️ Os dados ficam vinculados ao perfil do navegador naquela máquina.  
> Para migrar entre computadores, use **Relatórios → Backup JSON** e **Importar**.

---

## Estrutura de Arquivos

```
DashboardYamaguchi/
├── index.html              ← Abrir no navegador (ponto de entrada)
├── README.md               ← Este arquivo
└── assets/
    ├── css/
    │   └── style.css       ← Design system (variáveis, layout, componentes)
    ├── js/
    │   ├── db.js           ← Banco de dados (IndexedDB) — toda a lógica de dados
    │   ├── app.js          ← Roteamento SPA, inicialização, utilitários globais
    │   ├── dashboard.js    ← Módulo: Visão Geral (KPIs + gráfico + alertas)
    │   ├── ferramentas.js  ← Módulo: Cadastro de ferramentas (CRUD)
    │   ├── movimentos.js   ← Módulo: Entrada/Saída de ferramentas
    │   └── relatorios.js   ← Módulo: Histórico + exportação CSV/JSON
    └── img/
        └── logo.svg        ← Logo vetorial Yamaguchi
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

### 📊 Relatórios
- Tabela paginada (15 por página) de todo o histórico
- Filtros: texto livre, tipo (entrada/saída), data inicial, data final
- **Exportar CSV**: baixa o histórico filtrado em formato compatível com Excel
- **Backup JSON**: exporta todo o banco de dados para arquivo `.json`
- **Importar**: restaura um backup `.json` (substitui todos os dados)

---

## Tecnologias

| Tecnologia | Versão | Uso |
|---|---|---|
| HTML5 | — | Estrutura da aplicação |
| CSS3 | — | Design system com variáveis CSS |
| JavaScript ES6+ | — | Lógica dos módulos |
| IndexedDB | API nativa | Banco de dados local offline |
| Chart.js | 4.4.0 | Gráficos (via CDN) |
| Inter (Google Fonts) | — | Tipografia |

> **Modo offline completo**: Se não houver internet, o Chart.js não carregará mas tudo mais funcionará normalmente. Para uso garantidamente offline, baixe o `chart.umd.min.js` e ajuste o `<script src>` no `index.html`.

---

## Como Adicionar uma Nova Tela (para futuros desenvolvedores)

1. Adicione um `<div class="nav-item" data-page="NOME_PAGINA">` no sidebar em `index.html`
2. Adicione um `<div class="page" id="page-NOME_PAGINA">` no conteúdo de `index.html`
3. Crie o arquivo `assets/js/NOME_PAGINA.js` com o objeto `window.NomePagina = { carregar() {...} }`
4. Registre o loader no objeto `loaders` dentro da função `navegarPara()` em `app.js`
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

| Navegador | Suporte |
|---|---|
| Chrome 90+ | ✅ Completo |
| Edge 90+ | ✅ Completo |
| Firefox 88+ | ✅ Completo |
| Opera 76+ | ✅ Completo |
| Safari (modo privado) | ⚠️ IndexedDB não persiste |

---

## Autor e Versão

- **Versão**: 1.0
- **Empresa**: Yamaguchi
- **Data**: Junho 2026
