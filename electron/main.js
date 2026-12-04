const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { desktopAction } = require('./desktop');
const path = require('path');
const { existsSync } = require('fs');
const { spawn } = require('child_process');
const { playMusic, playPlaylist } = require('./pear');

// Use ANGLE D3D11 backend - more stable on Windows while keeping WebGL working
// This fixes "GPU state invalid after WaitForGetOffsetInRange" error
app.commandLine.appendSwitch('use-angle', 'd3d11');
app.commandLine.appendSwitch('enable-features', 'Vulkan');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

app.setName('Veronica');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let mainWindow;
let pythonProcess;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1920,
        height: 1080,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false, // For simple IPC/Socket.IO usage
        },
        backgroundColor: '#000000',
        frame: false, // Frameless for custom UI
        titleBarStyle: 'hidden',
        show: false, // Don't show until ready
    });

    // In dev, load Vite server. In prod, load index.html
    const isDev = process.env.NODE_ENV !== 'production';

    const loadFrontend = (retries = 3) => {
        const url = isDev ? 'http://localhost:5173' : null;
        const loadPromise = isDev
            ? mainWindow.loadURL(url)
            : mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));

        loadPromise
            .then(() => {
                console.log('Interface carregada.');
                windowWasShown = true;
                mainWindow.show();
                if (isDev && process.env.VERONICA_DEVTOOLS === "1") {
                    mainWindow.webContents.openDevTools();
                }
            })
            .catch((err) => {
                console.error(`Falha ao carregar a interface: ${err.message}`);
                if (retries > 0) {
                    console.log(`Nova tentativa em 1 segundo… (${retries} tentativas restantes)`);
                    setTimeout(() => loadFrontend(retries - 1), 1000);
                } else {
                    console.error('Falha ao carregar a interface após todas as tentativas. A janela continuará aberta.');
                    windowWasShown = true;
                    mainWindow.show(); // Show anyway so user sees something
                }
            });
    };

    loadFrontend();

    const win = mainWindow;
    let fading = false, fadeComplete = false;
    win.on('close', event => {
        if (process.platform !== 'win32' || !win.isVisible() || fadeComplete) return;
        event.preventDefault();
        if (fading) return;
        fading = true;
        win.setEnabled(false);
        const start = Date.now();
        const timer = setInterval(() => {
            if (win.isDestroyed()) { clearInterval(timer); return; }
            const opacity = Math.max(0, 1 - (Date.now() - start) / 150);
            win.setOpacity(opacity);
            if (!opacity) {
                clearInterval(timer);
                fadeComplete = true;
                win.close();
            }
        }, 16);
    });
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

function startPythonBackend() {
    const scriptPath = path.join(__dirname, '../backend/server.py');
    console.log(`Iniciando servidor Python: ${scriptPath}`);

    const interpreter = path.join(__dirname, '..', '.venv',
        process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    pythonProcess = spawn(existsSync(interpreter) ? interpreter : 'python', [scriptPath], {
        cwd: path.join(__dirname, '../backend'),
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    pythonProcess.once('exit', () => { pythonProcess = null; });
    pythonProcess.on('error', error => console.error('Servidor Python indisponível:', error.message));
    pythonProcess.stdout.on('data', (data) => {
        console.log(`[Python]: ${data}`);
    });

    pythonProcess.stderr.on('data', (data) => {
        console.error(`[Erro do Python]: ${data}`);
    });
}

app.whenReady().then(() => {
    require('./google-calendar').registerCalendar(require('electron'), () => mainWindow);
    ipcMain.handle('panorama-acesso-offline', async () => {
        try {
            const data = await require('node:fs/promises').readFile(path.join(__dirname,'../backend/settings.json'),'utf8');
            return JSON.parse(data).face_auth_enabled === false;
        } catch { return false; }
    });
    ipcMain.handle('acao-windows', async (event, args) => {
        const owner = mainWindow;
        if (!owner || event.sender !== owner.webContents || event.senderFrame !== owner.webContents.mainFrame)
            return {error:'A ação precisa partir da janela principal da Veronica.'};
        return desktopAction(args, {app, shell}, async (label, details) => {
            if (owner.isDestroyed()) return false;
            const controller = new AbortController();
            const abort = () => controller.abort();
            owner.once('closed', abort);
            owner.webContents.once('did-start-navigation', abort);
            const timer = setTimeout(abort, 120000);
            try {
                const answer = await dialog.showMessageBox(owner, {
                    type:'question', title:'Permissão da Veronica', message:label, detail:details,
                    buttons:['Cancelar','Autorizar'], defaultId:0, cancelId:0, noLink:true, signal:controller.signal,
                });
                return !controller.signal.aborted && answer.response === 1;
            } finally {
                clearTimeout(timer);
                owner.removeListener('closed', abort);
                if (!owner.isDestroyed()) owner.webContents.removeListener('did-start-navigation', abort);
            }
        });
    });
    const documentTypes=['pdf','txt','docx','xlsx','pptx','md','png','jpg','jpeg'];
    ipcMain.handle('escolher-documentos-modo',async()=>{
        const result=await dialog.showOpenDialog(mainWindow,{properties:['openFile','multiSelections'],filters:[{name:'Documentos',extensions:documentTypes}]});
        return result.filePaths;
    });
    ipcMain.handle('abrir-documento-modo',async(_event,file)=>{
        if(typeof file!=='string'||!path.isAbsolute(file)||!documentTypes.includes(path.extname(file).slice(1).toLowerCase()))return {error:'Documento inválido.'};
        const error=await shell.openPath(file);
        return error?{error}:{mensagem:'Documento aberto: '+path.basename(file)};
    });
    ipcMain.handle('abrir-player',async()=>{
        try{await require('./pear').openPlayer();return {mensagem:'YouTube Music aberto.'};}
        catch(err){return {error:err.message};}
    });
    ipcMain.handle('tocar-musica', (_event, args) => playMusic(args));
    ipcMain.handle('tocar-playlist', (_event, args) => playPlaylist(args));
    ipcMain.handle('noticias-hoje', async () => {
        const response = await fetch('https://news.google.com/rss?hl=pt-BR&gl=BR&ceid=BR:pt-419', {signal: AbortSignal.timeout(12000)});
        if (!response.ok) throw Error('Falha ao atualizar o feed.');
        return response.text();
    });
    ipcMain.on('abrir-noticia', (_event, link) => {
        if (typeof link === 'string' && link.startsWith('https://news.google.com/')) require('electron').shell.openExternal(link);
    });
    ipcMain.on('notificar-lembrete', (_event, titulo) => {
        const { Notification } = require('electron');
        if (Notification.isSupported()) new Notification({title:'Lembrete de Veronica',body:String(titulo)}).show();
    });
    ipcMain.on('window-minimize', () => {
        if (mainWindow) mainWindow.minimize();
    });
    ipcMain.handle('panorama-noticias', async (_event, category) => {
        const feeds = {
            tecnologia:['https://canaltech.com.br/rss/', 'tecnologia'],
            ia:['https://olhardigital.com.br/editorias/inteligencia-artificial/feed/', '"inteligência artificial"'],
            politica:['https://agenciabrasil.ebc.com.br/rss/politica/feed.xml', 'política Brasil'],
        };
        if (!Object.hasOwn(feeds, category)) throw Error('Categoria desconhecida.');
        const [feed, query] = feeds[category];
        const fallback = 'https://news.google.com/rss/search?' + new URLSearchParams({q:query+' when:3d',hl:'pt-BR',gl:'BR',ceid:'BR:pt-419'});
        for (const url of [feed, fallback]) {
            try {
                const res = await fetch(url, {signal:AbortSignal.timeout(6500)});
                if (res.ok) {
                    const xml = await res.text();
                    if (/<item[\s>]/i.test(xml)) return xml;
                }
            } catch {}
        }
        throw Error('A fonte de notícias não respondeu.');
    });

    ipcMain.on('window-maximize', () => {
        if (mainWindow) {
            if (mainWindow.isMaximized()) {
                mainWindow.unmaximize();
            } else {
                mainWindow.maximize();
            }
        }
    });

    ipcMain.on('window-close', () => {
        if (mainWindow) mainWindow.close();
    });

    checkBackendPort(8000).then((isTaken) => {
        if (!isTaken) startPythonBackend();
        createWindow();
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

function checkBackendPort(port) {
    return new Promise((resolve) => {
        const net = require('net');
        const server = net.createServer();
        server.once('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                resolve(true);
            } else {
                resolve(false);
            }
        });
        server.once('listening', () => {
            server.close();
            resolve(false);
        });
        server.listen(port);
    });
}

let windowWasShown = false;

app.on('window-all-closed', () => {
    // Only quit if the window was actually shown at least once
    // This prevents quitting during startup if window creation fails
    if (process.platform !== 'darwin' && windowWasShown) {
        app.quit();
    } else if (!windowWasShown) {
        console.log('Aguardando a abertura da janela.');
    }
});

app.on('will-quit', () => {
    console.log('Encerrando o aplicativo e o servidor Python.');
    if (pythonProcess) {
        if (process.platform === 'win32') {
            // Windows: Force kill the process tree synchronously
            try {
                const { execSync } = require('child_process');
                execSync(`taskkill /pid ${pythonProcess.pid} /f /t`);
            } catch (e) {
                console.error('Falha ao encerrar o processo Python:', e.message);
            }
        } else {
            // Unix: SIGKILL
            pythonProcess.kill('SIGKILL');
        }
        pythonProcess = null;
    }
});
