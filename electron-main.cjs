const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { exec, execFile } = require('child_process');
const fs = require('fs');
const sudo = require('@vscode/sudo-prompt');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 750,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    }
  });

  if (!app.isPackaged) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Exécute une commande sans privilèges et renvoie sa sortie.
function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || error.message));
      else resolve(stdout);
    });
  });
}

// Exécute une commande avec élévation (invite système).
function runAsAdmin(command) {
  return new Promise((resolve) => {
    sudo.exec(command, { name: 'Secure Disk Eraser' }, (error, stdout, stderr) => {
      resolve({ error, output: `${stdout || ''}\n${stderr || ''}\n${error ? error.message : ''}` });
    });
  });
}

async function listWindowsDisks() {
  // Disques USB uniquement, jamais le disque système ni le disque de démarrage.
  const psCommand = "Get-Disk | Where-Object { $_.BusType -eq 'USB' -and -not $_.IsSystem -and -not $_.IsBoot } | Select-Object Number, FriendlyName, Size | ConvertTo-Json";
  const stdout = await run('powershell.exe', ['-NoProfile', '-Command', psCommand]);
  if (!stdout.trim()) return [];
  return [JSON.parse(stdout)].flat().map((disk) => ({
    id: String(disk.Number),
    name: disk.FriendlyName || 'Unknown',
    size: disk.Size ? (disk.Size / 1000 ** 3).toFixed(2) + ' GB' : 'Unknown',
  }));
}

async function listMacDisks() {
  const stdout = await run('diskutil', ['list', 'external', 'physical']);
  const ids = stdout
    .split('\n')
    .map((line) => line.match(/^(\/dev\/disk\d+)\s/)?.[1])
    // disk0 / disk1 exclus par sécurité (système)
    .filter((id) => id && id !== '/dev/disk0' && id !== '/dev/disk1');

  return Promise.all(ids.map(async (id) => {
    const info = await run('diskutil', ['info', id]);
    return {
      id,
      name: info.match(/Device \/ Media Name:\s+(.*)/)?.[1].trim() || 'Unknown',
      size: info.match(/Disk Size:\s+([^(]+)/)?.[1].trim() || 'Unknown',
      isSSD: /Solid State:\s+Yes/.test(info),
    };
  }));
}

function listDisks() {
  if (process.platform === 'win32') return listWindowsDisks();
  if (process.platform === 'darwin') return listMacDisks();
  return Promise.reject(new Error('Unsupported platform (macOS and Windows only).'));
}

ipcMain.handle('list-disks', () => listDisks());

let isBusy = false;

ipcMain.handle('start-shredding', async (event, diskId) => {
  const log = (msg) => event.sender.send('shredding-log', msg);
  const progress = (p) => event.sender.send('shredding-progress', p);
  const setStatus = (msg) => event.sender.send('shredding-status', msg);

  if (isBusy) throw new Error('An erase operation is already running.');
  isBusy = true;
  let timer;

  // Progression indicative : les outils système ne remontent pas d'avancement ici.
  const startProgress = () => {
    let value = 10;
    timer = setInterval(() => {
      if (value < 90) progress((value += 1));
    }, 5000);
  };

  try {
    // Le processus principal ne fait pas confiance à l'identifiant reçu :
    // le disque doit figurer dans la liste des disques externes à cet instant.
    const disk = (await listDisks()).find((d) => d.id === diskId);
    if (!disk) throw new Error(`Disk ${diskId} is not an eligible external drive.`);

    log(`Starting erase of ${disk.id} (${disk.name}, ${disk.size})`);
    progress(5);
    setStatus('Requesting administrator privileges...');

    if (process.platform === 'win32') {
      const scriptPath = path.join(app.getPath('temp'), 'wipe_disk.txt');
      fs.writeFileSync(scriptPath, `select disk ${disk.id}\nclean all\ncreate partition primary\nformat fs=exfat quick\nassign\n`);
      log('Running diskpart "clean all" (writes zeros to every sector)...');
      setStatus('Erasing disk (zero fill)...');
      startProgress();
      const { error, output } = await runAsAdmin(`diskpart /s "${scriptPath}"`);
      if (error) throw new Error(`diskpart failed: ${output.trim()}`);
    } else {
      await run('diskutil', ['unmountDisk', 'force', disk.id]);
      setStatus('Erasing disk...');
      startProgress();

      let erased = false;
      if (!disk.isSSD) {
        log('HDD detected: diskutil secureErase level 4 (3-pass)...');
        const { error } = await runAsAdmin(`diskutil secureErase 4 ${disk.id}`);
        erased = !error;
        if (error) log(`secureErase failed, falling back to raw overwrite: ${error.message}`);
      } else {
        log('SSD detected: single zero pass on the raw device.');
        log('Note: spare/over-provisioned SSD blocks cannot be guaranteed to be overwritten.');
      }

      if (!erased) {
        await run('diskutil', ['unmountDisk', 'force', disk.id]);
        const rawId = disk.id.replace('/dev/disk', '/dev/rdisk');
        const { output } = await runAsAdmin(`dd if=/dev/zero of=${rawId} bs=4m`);
        // dd ne s'arrête "normalement" qu'en atteignant la fin du disque.
        // Toute autre fin (refus, E/S, débranchement) est un échec.
        if (!/end of device|No space left on device/i.test(output)) {
          throw new Error(`Raw overwrite did not reach the end of the disk: ${output.trim()}`);
        }
      }

      clearInterval(timer);
      log('Overwrite finished. Formatting the disk for reuse...');
      setStatus('Formatting...');
      progress(95);
      await run('diskutil', ['eraseDisk', 'ExFAT', 'ERASED', 'GPT', disk.id]);
    }

    progress(100);
    setStatus('Completed');
    log('Erase finished.');
    return 'Success';
  } catch (err) {
    setStatus('Failed');
    log(`ERROR: ${err.message}`);
    throw err;
  } finally {
    clearInterval(timer);
    isBusy = false;
  }
});
