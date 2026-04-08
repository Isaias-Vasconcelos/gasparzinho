<div align="center">

# **Gasparzinho**

### *Seu painel de WhatsApp com IA*

WhatsApp · envio manual e automático · respostas com inteligência artificial · tudo salvo em SQLite

[![Node.js LTS](https://img.shields.io/badge/Node.js-LTS-43853d?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-18-61dafb?style=for-the-badge&logo=react&logoColor=222)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-5-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev)
[![License](https://img.shields.io/badge/Uso-responsável-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](#sec-7)

<br/>

> *« O agente escravo de isaias »*  
> *— assim aparece na interface; use com bom senso e respeito às pessoas.*

<br/>

[**Baixar instalador**](#sec-1) · [**Como usar**](#sec-2) · [**Chaves de IA**](#sec-4) · [**Preços em R$**](#sec-3) · [**Desenvolvimento**](#sec-dev)

</div>

---

<br/>

## Índice

| # | Seção |
|---|--------|
| **1** | [Instalação Windows *(baixar o `.exe`)*](#sec-1) |
| **2** | [Como usar o sistema](#sec-2) |
| **3** | [Modelos de IA e custo em reais](#sec-3) |
| **4** | [Obter Secret Keys](#sec-4) |
| **5** | [Onde colar as keys no Gasparzinho](#sec-5) |
| **6** | [Problemas comuns](#sec-6) |
| **7** | [Aviso de uso](#sec-7) |
| **Dev** | [Desenvolvimento e contribuição *(Node, clone, `npm run build`)*](#sec-dev) |

---

<br/>

<a id="sec-1"></a>
<a id="app-windows-electron"></a>

## 1 · Instalação Windows *(usuário final)*

Use o **Gasparzinho** como programa no PC *(ícone na área de trabalho / menu Iniciar)* — não precisa clonar o repositório nem usar a pasta **`release`**.

### Baixar o instalador

Abra o link abaixo e baixe o arquivo **`Gasparzinho Bot Setup 1.0.0.exe`** *(o número da versão no nome pode mudar em atualizações futuras)*:

**[⬇ Baixar Gasparzinho Bot Setup 1.0.0.exe](https://sms-content-file.sfo3.cdn.digitaloceanspaces.com/GASPARZINHO/Gasparzinho%20Bot%20Setup%201.0.0.exe)**

Depois execute o instalador e abra o **Gasparzinho Bot**.

### O que você ainda precisa no computador

- **Google Chrome** instalado e atualizado — o app usa tecnologia baseada no WhatsApp Web.

**Não é necessário** instalar Node.js nem rodar comandos `npm` para usar só o `.exe`.

**Antes de instalar ou atualizar por cima:** feche o **Gasparzinho Bot** por completo. Se o assistente disser que não consegue fechar o app, abra o **Gerenciador de Tarefas**, finalize **Gasparzinho Bot** e clique em **Repetir** no instalador.

> Quem for **desenvolver** ou **contribuir** com o código *(rodar local, gerar instalador)* — veja a seção [**Desenvolvimento e contribuição**](#sec-dev).

---

<br/>

<a id="sec-2"></a>

## 2 · Como usar o sistema

1. Abra o **Gasparzinho** *(se instalou pelo [link da seção 1](#sec-1), a janela do app já abre o painel; em modo desenvolvimento com navegador, use **`http://localhost:5173`** — veja [Desenvolvimento](#sec-dev))*.
2. Clique em **Iniciar sessão**
3. Leia o **QR Code** com o WhatsApp no celular
4. Escolha chats, tipo de mensagem e envie **manual** ou **automático**
5. *(Opcional)* Ative a **resposta automática com IA** na seção correspondente

---

<br/>

<a id="sec-3"></a>

## 3 · Principais modelos de “agente” e custo aproximado *(reais)*

Aqui, **“agente”** é só o **modelo de IA** que gera o texto da resposta. O provedor cobra por **tokens** (pedaços de texto): conversas longas custam mais.

### Como ler a tabela

| Coluna | Significado |
|--------|-------------|
| **Entrada / 1M** | Preço por **1 milhão de tokens** que você **manda** para o modelo |
| **Saída / 1M** | Preço por **1 milhão de tokens** que o modelo **escreve** na resposta |
| **R$** | Valor **aproximado** usando **1 USD ≈ 5,80 BRL** *(câmbio muda todo dia)* |

> Sempre confira o preço **oficial em dólar** no site do provedor antes de decidir orçamento.

### Modelos padrão do **Gasparzinho** *(no código)*

| Provedor | Modelo padrão |
|----------|----------------|
| OpenAI | `gpt-4o-mini` |
| Claude | `claude-3-5-haiku-latest` |
| Gemini | `gemini-1.5-flash` |
| Grok | `grok-2-latest` |
| DeepSeek | `deepseek-chat` |

### Tabela de referência *(valores aproximados)*

| Provedor | Modelo *(exemplo)* | Papel | USD in / 1M | USD out / 1M | R$ in / 1M* | R$ out / 1M* |
|----------|-------------------|-------|-------------|--------------|-------------|--------------|
| OpenAI | **gpt-4o-mini** | Econômico e rápido | ~0,15 | ~0,60 | ~0,87 | ~3,48 |
| OpenAI | **gpt-4o** | Mais capaz no geral | ~2,50 | ~10,00 | ~14,50 | ~58,00 |
| Anthropic | **Claude 3.5 Haiku** | Equilíbrio custo/velocidade | ~0,80 | ~4,00 | ~4,64 | ~23,20 |
| Anthropic | **Claude 3.5 Sonnet** | Mais capacidade | ~3,00 | ~15,00 | ~17,40 | ~87,00 |
| Google | **Gemini 1.5 Flash** | Rápido *(Google altera preços)* | ~0,35 | ~1,05 | ~2,03 | ~6,09 |
| Google | **Gemini 1.5 Pro** | Mais capacidade | ~1,25 | ~5,00 | ~7,25 | ~29,00 |
| xAI | **Grok 2** | Forte; confira nome na console | ~2,00 | ~10,00 | ~11,60 | ~58,00 |
| DeepSeek | **deepseek-chat** | Muito barato para texto | ~0,14 | ~0,28 | ~0,81 | ~1,62 |

\* Multiplicação aproximada **USD × 5,80**.

### Exemplo do dia a dia

Uma resposta curta no WhatsApp pode usar na faixa de **~500 tokens de entrada** e **~300 tokens de saída** *(varia)*.

- Com **gpt-4o-mini**, isso costuma ficar na ordem de **centavos ou frações de centavo** por resposta.
- Modelos premium sobem o custo por mensagem, mas ainda costumam ser baratos se o volume não for enorme.

### Links oficiais de preço

- [OpenAI](https://openai.com/api/pricing) · [Anthropic](https://docs.anthropic.com/en/docs/about-claude/pricing) · [Google Gemini](https://ai.google.dev/pricing) · [xAI](https://docs.x.ai/docs/models) · [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing)

---

<br/>

<a id="sec-4"></a>

## 4 · Como conseguir Secret Key *(API Key)* de IA

> **Atenção:** uso de API costuma ser **pago por consumo**.  
> **Nunca** compartilhe sua chave em prints, grupos ou repositórios públicos.

**Onde pegar o programa:** use o instalador direto pelo link da [seção 1](#sec-1). Depois disso, use os provedores abaixo para criar as keys.

### OpenAI

- **Site:** [platform.openai.com](https://platform.openai.com)
- **Passos:** conta → **API keys** → **Create new secret key** → copiar  
- **Formato comum:** `sk-...`

### Gemini *(Google AI Studio)*

- **Site:** [aistudio.google.com](https://aistudio.google.com)
- **Passos:** login Google → **Get API key** / **API keys** → criar → copiar  
- **Formato comum:** `AIza...`

### Claude *(Anthropic)*

- **Site:** [console.anthropic.com](https://console.anthropic.com)
- **Passos:** **API Keys** → criar → copiar  
- **Formato comum:** `sk-ant-...`

### Grok *(xAI)*

- **Site:** [console.x.ai](https://console.x.ai)
- **Passos:** área de **API Keys** → gerar → copiar

### DeepSeek

- **Site:** [platform.deepseek.com](https://platform.deepseek.com)
- **Passos:** **API Keys** → criar → copiar  
- **Formato comum:** `sk-...`

---

<br/>

<a id="sec-5"></a>

## 5 · Onde colocar as keys no **Gasparzinho**

1. Abra o **Gasparzinho** *(app instalado pelo [link da seção 1](#sec-1), ou **`http://localhost:5173`** se estiver rodando o projeto localmente — veja [Desenvolvimento](#sec-dev))*.
2. Role até a seção de **IA**
3. Escolha o **provedor**
4. Cole a **Secret key**
5. Ajuste o **modelo** se quiser
6. Clique em **Salvar**

As configurações ficam no banco **SQLite**: em desenvolvimento costuma ser `backend/data/app.db`. **No app instalado (Electron)** o arquivo fica na pasta de dados do usuário, por exemplo `%APPDATA%\Gasparzinho Bot\gasparzinho\data\app.db`.

---

<br/>

<a id="sec-6"></a>

## 6 · Problemas comuns

| Sintoma | O que fazer |
|---------|-------------|
| **Instalador: “não é possível fechar o Gasparzinho”** | Feche o app no Gerenciador de Tarefas e clique em **Repetir** |
| **App `.exe` abre sem conteúdo (tela branca)** | Baixe de novo o instalador pelo [link da seção 1](#sec-1) *(build mais recente)* |
| **WhatsApp não conecta** | Internet estável → tente **Sair** e **Iniciar sessão** de novo → feche e abra o app |
| **`npm` não é reconhecido / `localhost:5173`** | Isso vale só para **modo desenvolvimento** — veja [Desenvolvimento e contribuição](#sec-dev) |

---

<br/>

<a id="sec-7"></a>

## 7 · Aviso de uso

- Use o **Gasparzinho** com **responsabilidade**
- Evite **spam** e envio abusivo
- Respeite as regras do **WhatsApp** e dos **provedores de IA**

---

<br/>

<a id="sec-dev"></a>

## Desenvolvimento e contribuição

Use esta parte se você for **rodar o projeto no seu computador**, **gerar o instalador** ou **contribuir** com código — não é necessário para quem só instala o `.exe` pela [seção 1](#sec-1).

### Pré-requisitos

- **Node.js LTS** — [nodejs.org](https://nodejs.org)
- **Git** — [git-scm.com/downloads](https://git-scm.com/downloads) *(para clonar)*
- **Google Chrome** *(WhatsApp Web / WPPConnect)*

### Clonar o repositório

```bash
cd C:\Users\SeuUsuario\Documents
git clone https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
cd SEU-REPOSITORIO
```

### Instalar dependências

Na **raiz** do projeto:

```bash
npm run install:all
```

Isso instala dependências da raiz *(Electron)*, do **`backend`** e do **`frontend`**.  
Alternativa: rode `npm install` em cada uma dessas pastas.

### Rodar localmente *(interface no navegador)*

Na raiz existe o arquivo **`iniciar-tudo.cmd`**: dê **duplo clique** para subir backend e frontend.

1. Aguarde alguns segundos  
2. Abra **[http://localhost:5173](http://localhost:5173)**

| Serviço | Endereço típico |
|---------|-----------------|
| **Tela do Gasparzinho** | `http://localhost:5173` |
| **API (backend)** | `http://localhost:3001` |

> Se o Windows avisar sobre scripts, confirme se você confia no arquivo.

### Rodar com Electron *(janela desktop em dev)*

Na raiz:

```bash
npm run dev
```

### Gerar o instalador Windows (`npm run build`)

Na raiz:

```bash
npm run build
```

O script **`prebuild`** reinstala dependências de `backend` e `frontend` antes do empacotamento. A saída fica na pasta **`release\`**:

- **`Gasparzinho Bot Setup 1.0.0.exe`** *(nome pode seguir o `version` do `package.json`)*
- **`win-unpacked\`** — app descompactado para testes

O ícone do instalador vem de **`build/icon.png`**.

### Contribuir

Faça **fork** do repositório, crie uma **branch** para sua alteração e abra um **pull request** com uma descrição clara do que mudou.

---

<div align="center">

**Gasparzinho** · painel web para WhatsApp + IA

*Feito para quem quer resultado na prática, sem precisar ser programador.*

</div>
