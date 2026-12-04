# Veronica

Assistente pessoal desktop para Windows, em português, baseada em Electron, React e Python. O aplicativo inclui conversa por voz, painel personalizável, agenda, panorama pessoal, automações locais com confirmação, webcam e hologramas por gestos, CAD, impressão 3D, dispositivos Kasa e reprodução de música pelo Pear Desktop personalizado.

## Instalar no Windows

### Requisitos

- Windows 10 ou 11 de 64 bits
- Git for Windows
- Node.js LTS (20 ou mais recente), com npm
- Python 3.11 de 64 bits, com o Python Launcher (`py.exe`)
- Internet para instalar dependências e usar os serviços online

### Baixar e preparar

Abra o PowerShell e rode:

```powershell
git clone https://github.com/PDRBEZERRA/veronica-assistant.git
cd veronica
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm install
Copy-Item .env.example .env
notepad .env
```

No `.env`, coloque sua própria chave em `GEMINI_API_KEY`. Não compartilhe nem envie esse arquivo ao GitHub. Se usar leitura de e-mail por IMAP, preencha também as variáveis `VERONICA_IMAP_*`.

### Abrir

```powershell
npm.cmd run dev
```

Esse comando inicia o backend local e abre a janela Electron. O botão de reconhecimento facial exige uma foto de referência cadastrada localmente. O calendário do Google e a reprodução pelo Pear Desktop também precisam da configuração própria descrita abaixo.

## Integrações que precisam de configuração após reinstalar

- **Gemini Live:** gerar uma chave no Google AI Studio e colocá-la no `.env`.
- **Google Agenda:** repetir a configuração OAuth no Google Cloud e autorizar a conta; credenciais e tokens não são incluídos no repositório.
- **Reconhecimento facial:** cadastrar novamente a foto de referência no PC novo. A imagem biométrica não é incluída.
- **Impressoras e casa conectada:** cadastrar impressoras, endereços locais e dispositivos nas configurações da Veronica.
- **YouTube Music:** instalar à parte o Pear Desktop personalizado. A pasta de build local é grande (mais de 2 GB) e fica fora deste repositório.
- **Web agent:** depois de instalar as dependências Python, rode ` .\.venv\Scripts\python.exe -m playwright install chromium` se o Chromium do Playwright ainda não estiver instalado.

## Dados locais que não vão para o GitHub

O `.gitignore` exclui chaves e senhas (`.env`), configurações e endereços da rede (`backend/settings.json`), a foto facial (`backend/reference.jpg`), conversas e perfil locais, projetos, ambientes virtuais, dependências instaladas, builds e caches. Antes de formatar, faça um backup **privado e seguro** dos dados que quiser manter. Não coloque chaves, tokens, fotos biométricas ou dados pessoais em um repositório, mesmo que privado.

Depois de instalar no computador novo, recupere apenas os dados necessários do seu backup seguro e configure-os na Veronica. A foto facial deve ser cadastrada novamente se preferir não transportar biometria.

## Estrutura

- `src/`: interface React, conversa, telas, panorama, hologramas e dados pessoais locais.
- `electron/`: janela desktop, permissões e integrações do Windows.
- `backend/`: servidor Python, Gemini, calendário, e-mail, impressão, CAD e dispositivos locais.
- `public/`: modelos e recursos usados pelo frontend, incluindo modelos locais para hologramas.
- `tests/`: testes Python e JavaScript.

## Testes e build

```powershell
node --test tests\*.test.cjs
pytest
npm.cmd run build
```

Algumas funções precisam de chaves, serviços externos, hardware ou configuração local para teste completo.

