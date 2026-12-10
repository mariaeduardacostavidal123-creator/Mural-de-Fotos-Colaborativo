# 📸 Mural de Fotos Colaborativo — Galeria Interativa do Evento

Um mural de fotos colaborativo **100% frontend** (sem servidor próprio e sem custo de hospedagem), pronto para publicar no **GitHub Pages**. Os convidados tiram ou escolhem fotos no celular, escrevem uma dedicatória e publicam diretamente na pasta `uploads/` deste repositório — aparecendo instantaneamente para todos na galeria e no **Modo Telão ao vivo**!

---

## ✨ Recursos Incluídos

- **Layout Editorial Personalizado**: design elegante em tons quentes, dourado e tipografia editorial (*Cormorant Garamond* + *Plus Jakarta Sans*), com 4 paletas selecionáveis (**Champagne & Ouro**, **Olivo & Marfim**, **Rosé Romântico** e **Noite Dourada**).
- **100% Frontend salvo no GitHub**:
  - Cada foto enviada é otimizada automaticamente no navegador (redimensionada para até `1600px` em JPEG leve) e salva como arquivo individual (`uploads/<id>.jpg` + `uploads/<id>.json`), evitando conflitos mesmo com vários convidados enviando ao mesmo tempo.
  - Leitura otimizada via `raw.githubusercontent.com` para não estourar limites da API do GitHub no Wi-Fi da festa.
- **QR Code Mágico & PIN Criptografado (Segurança sem bloqueio do GitHub)**:
  - O GitHub revoga automaticamente tokens salvos em texto puro no repositório.
  - Por isso, o mural oferece **QR Code Mágico** (token apenas no fragmento `#convite=` do QR Code, nunca enviado a servidores nem salvo no Git) e **PIN do Evento** (token criptografado com **AES-GCM 256-bit + PBKDF2** salvo com segurança no `config.js`).
  - Inclui gerador embutido de **Cartão de Mesa imprimível (PNG em alta resolução)** com o QR Code do evento.
- **Modo Telão / Slideshow ao Vivo**: projeção em tela cheia para TV ou telão da festa com fundo ambiente desfocado, dedicatória em destaque, atualização automática em tempo real (fotos recém-enviadas entram na frente da fila!) e QR Code no canto da tela.
- **Painel do Organizador**: edite título, data, mensagem de boas-vindas, categorias, paleta de cores, gere o QR Code e modere/remova fotos diretamente pelo navegador.

---

## 🚀 Passo a Passo para Publicar e Configurar

### 1. Enviar os arquivos para o repositório GitHub

No terminal dentro desta pasta:

```bash
git init
git branch -M main
git add .
git commit -m "feat: cria mural de fotos colaborativo personalizado"
git remote add origin https://github.com/mariaeduardacostavidal123-creator/Mural-de-Fotos-Colaborativo.git
git push -u origin main
```

### 2. Ativar o GitHub Pages (Hospedagem Gratuita)

1. Acesse o repositório no GitHub: `https://github.com/mariaeduardacostavidal123-creator/Mural-de-Fotos-Colaborativo`
2. Vá em **Settings → Pages**.
3. Em **Build and deployment → Source**, selecione **Deploy from a branch**.
4. Escolha a branch **`main`** e a pasta **`/ (root)`**, depois clique em **Save**.
5. Em cerca de 1 minuto, seu mural estará no ar em:
   `https://mariaeduardacostavidal123-creator.github.io/Mural-de-Fotos-Colaborativo/`

### 3. Criar o Token Restrito do GitHub (Fine-Grained PAT)

Para que o frontend possa salvar as fotos dos convidados na pasta `uploads/`:

1. No GitHub, acesse **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Dê um nome (ex.: `Mural Evento`) e defina a expiração (ex.: alguns dias após o evento).
3. Em **Repository access**, escolha **Only select repositories** e selecione **apenas** `Mural-de-Fotos-Colaborativo`.
4. Em **Permissions → Repository permissions**, marque:
   - **Contents**: `Read and write`
   - *(Deixe todas as outras permissões sem acesso!)*
5. Clique em **Generate token** e copie o código (`github_pat_...`).

### 4. Configurar no Painel do Organizador

1. Abra o site do seu mural e clique no botão **Organizador** (⚙️) no canto superior direito.
2. Na aba **1. GitHub**: cole seu Token e clique em **Salvar & Testar Conexão**.
3. Na aba **3. Personalizar**: ajuste o título do evento, data, local, mensagem de boas-vindas, categorias e tema — clique em **Salvar Personalização no GitHub**.
4. Na aba **2. QR Code & PIN**:
   - **Opção mais prática para os convidados (QR Code Mágico):** deixe selecionado *QR Code Mágico* e clique em **Baixar Cartão de Mesa (PNG)**. Imprima e coloque nas mesas! Quem escanear já pode tirar foto e publicar sem digitar nada.
   - **Opção com senha curta (QR Code + PIN):** digite um PIN (ex.: `2026` ou `AMOR`), clique em **Criptografar & Salvar no GitHub** e baixe o Cartão de Mesa.
5. **No dia da festa:** abra o mural no notebook ligado ao telão/TV e clique em **Modo Telão ao Vivo** (atalho `F` para tela cheia, `Q` para mostrar/ocultar o QR Code no canto).

---

## 🔒 Dica de Segurança Pós-Evento

Quando o evento terminar e você não quiser mais receber novas fotos, basta revogar/apagar o *Fine-Grained Token* nas configurações do GitHub. Todas as fotos continuarão salvas permanentemente na pasta `uploads/` e a galeria continuará visível para todos os convidados!

---

## 📁 Estrutura do Projeto

```text
├── index.html               # Estrutura principal da galeria, modais e Modo Telão
├── config.js                # Configuração do repositório, evento, tema e PIN criptografado
├── css/
│   └── styles.css           # Design system editorial e 4 temas visuais
├── js/
│   ├── app.js               # Orquestração da galeria, lightbox, telão e painel do organizador
│   ├── github-api.js        # Integração REST com o GitHub (envio sem conflitos e leitura rápida)
│   ├── crypto-auth.js       # Criptografia AES-GCM (PIN) e leitura de Link Mágico (#convite=)
│   ├── image-processor.js   # Compressão e redimensionamento automático via Canvas
│   └── qrcode-gen.js        # Gerador de QR Code offline + Cartão de Mesa imprimível
└── uploads/                 # Pasta onde ficam as fotos (.jpg) e dedicatórias (.json)
```
