const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const net = require('net');
const fs = require('fs');

let backendProcess = null;
let mainWindow = null;
let splashWindow = null;
let logDir = '';
let logFile = '';

function getAppRoot() {
  if (app.isPackaged) return app.getAppPath();
  return path.join(__dirname, '..');
}

function nowIso() {
  return new Date().toISOString();
}

function ensureLogs() {
  logDir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  logFile = path.join(logDir, `gasparzinho-backend-${nowIso().slice(0, 10)}.log`);
}

function appendLog(line) {
  try {
    const entry = `[${nowIso()}] ${line}\n`;
    fs.appendFileSync(logFile, entry, 'utf8');
  } catch (_e) {
    // Sem throw: log nunca deve derrubar o app.
  }
}

function buildMenu() {
  const template = [
    {
      label: 'Gasparzinho',
      submenu: [
        { role: 'quit', label: 'Sair' }
      ]
    },
    {
      label: 'Ajuda',
      submenu: [
        {
          label: 'Abrir pasta de logs',
          click: () => {
            if (logDir) shell.openPath(logDir);
          }
        },
        {
          label: 'Abrir log atual',
          click: () => {
            if (logFile) shell.openPath(logFile);
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function waitForPort(port, host = '127.0.0.1', timeoutMs = 180000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      if (backendProcess && backendProcess.exitCode !== null) {
        reject(
          new Error(`Backend encerrou antes de abrir a porta ${port}. Verifique os logs em: ${logFile}`)
        );
        return;
      }
      const socket = net.createConnection({ port, host }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error(`Timeout esperando backend na porta ${port}`));
          return;
        }
        setTimeout(probe, 300);
      });
    };
    probe();
  });
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 240,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    show: true,
    backgroundColor: '#0f1419'
  });

  const splashHtml = `
    <html>
      <body style="margin:0;background:#0f1419;color:#e8edf4;font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center">
        <div style="text-align:center">
          <div style="font-size:24px;font-weight:700">Gasparzinho</div>
          <div style="margin-top:10px;opacity:.85">Iniciando aplicativo...</div>
          <div style="margin:18px auto 0;width:34px;height:34px;border:3px solid rgba(255,255,255,.25);border-top-color:#25d366;border-radius:50%;animation:spin .8s linear infinite"></div>
        </div>
        <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
      </body>
    </html>
  `;
  splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      contextIsolation: true
    }
  });

  const indexHtml = path.join(getAppRoot(), 'frontend', 'dist', 'index.html');
  mainWindow.loadFile(indexHtml);

  mainWindow.webContents.on('did-fail-load', async (_event, code, description) => {
    console.error('Falha ao carregar a UI:', code, description);
    await dialog.showMessageBox({
      type: 'error',
      title: 'Gasparzinho',
      message: 'Nao foi possivel abrir a interface do aplicativo.',
      detail: `Erro de carregamento: ${description} (${code})`
    });
  });

  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startBackend() {
  const appRoot = getAppRoot();
  const backendScript = path.join(appRoot, 'backend', 'src', 'server.js');
  const runtimeBinary = process.execPath;
  let backendCwd = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
  if (!fs.existsSync(backendCwd)) {
    backendCwd = path.dirname(runtimeBinary);
  }

  const extraEnv = {
    NODE_ENV: 'production',
    GASPARZINHO_ELECTRON: '1',
    PORT: String(process.env.PORT || 3001),
    ELECTRON_RUN_AS_NODE: '1'
  };
  if (app.isPackaged) {
    extraEnv.GASPARZINHO_USER_DATA = app.getPath('userData');
  }

  backendProcess = spawn(runtimeBinary, [backendScript], {
    cwd: backendCwd,
    shell: false,
    env: { ...process.env, ...extraEnv }
  });

  appendLog(`Iniciando backend: ${runtimeBinary} ${backendScript}`);
  appendLog(`Backend cwd: ${backendCwd}`);
  backendProcess.stdout?.on('data', (data) => {
    const msg = String(data || '').trim();
    if (!msg) return;
    console.log(`Backend: ${msg}`);
    appendLog(`STDOUT ${msg}`);
  });
  backendProcess.stderr?.on('data', (data) => {
    const msg = String(data || '').trim();
    if (!msg) return;
    console.error(`Backend err: ${msg}`);
    appendLog(`STDERR ${msg}`);
  });
  backendProcess.on('error', (err) => {
    console.error('Falha ao iniciar backend no runtime do Electron:', err);
    appendLog(`ERRO AO INICIAR ${err.message}`);
  });
  backendProcess.on('exit', (code, signal) => {
    const codeLabel = code === null ? 'null' : String(code);
    appendLog(`EXIT code=${codeLabel} signal=${signal || 'none'}`);
    if (code !== 0) console.error(`Backend finalizou com erro. code=${codeLabel} signal=${signal || 'none'}`);
  });
}

function killBackend() {
  if (!backendProcess || backendProcess.killed) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(backendProcess.pid), '/f', '/t'], {
        shell: true,
        stdio: 'ignore'
      });
    } else {
      backendProcess.kill('SIGTERM');
    }
  } catch (_err) {
    backendProcess.kill();
  } finally {
    backendProcess = null;
  }
}

app.whenReady().then(async () => {
  ensureLogs();
  buildMenu();
  appendLog('Aplicativo iniciado');
  createSplash();
  startBackend();
  try {
    await waitForPort(Number(process.env.PORT || 3001));
    appendLog(`Backend pronto na porta ${process.env.PORT || 3001}`);
  } catch (err) {
    console.error(err.message);
    appendLog(`Falha de readiness: ${err.message}`);
    const result = await dialog.showMessageBox({
      type: 'warning',
      title: 'Gasparzinho',
      message: 'Backend nao iniciou corretamente.',
      detail: `${err.message}\n\nLog: ${logFile}`,
      buttons: ['Abrir pasta de logs', 'Continuar mesmo assim'],
      defaultId: 0,
      cancelId: 1
    });
    if (result.response === 0) shell.openPath(logDir);
  }
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    killBackend();
    app.quit();
  }
});

app.on('before-quit', () => {
  killBackend();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
