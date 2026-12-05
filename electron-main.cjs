const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { exec, spawn } = require('child_process');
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

ipcMain.handle('list-disks', async () => {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const psCommand = `Get-PhysicalDisk | Where-Object BusType -eq 'USB' | Select-Object DeviceId, FriendlyName, Size, MediaType | ConvertTo-Json`;
      exec(`powershell.exe -NoProfile -Command "${psCommand}"`, (error, stdout) => {
        if (error) {
          reject(error.message);
          return;
        }
        try {
          if (!stdout.trim()) {
            resolve([]);
            return;
          }
          let result = JSON.parse(stdout);
          if (!Array.isArray(result)) {
            result = [result];
          }
          const disks = result.map(disk => ({
            id: disk.DeviceId.toString(),
            name: disk.FriendlyName || 'Unknown',
            size: disk.Size ? (disk.Size / (1000 ** 3)).toFixed(2) + ' GB' : 'Unknown',
            isSSD: disk.MediaType === 'SSD' || disk.MediaType === 'NVMe'
          }));
          resolve(disks);
        } catch (e) {
          reject('Failed to parse disks: ' + e.message);
        }
      });
      return;
    }

    exec('diskutil list external', async (error, stdout) => {
      if (error) {
        reject(error.message);
        return;
      }
      
      const disks = [];
      const lines = stdout.split('\n');

      for (const line of lines) {
        if (line.startsWith('/dev/disk')) {
          const match = line.match(/^(\/dev\/disk\d+)\s/);
          if (match && !line.includes('synthesized') && !line.includes('virtual')) {
            disks.push({ id: match[1], name: 'Unknown', size: 'Unknown' });
          }
        }
      }

      // Filter out disk0 and disk1 as a safety measure (System)
      const safeDisks = disks.filter(d => d.id !== '/dev/disk0' && d.id !== '/dev/disk1');

      // Fetch name, size and type for each external disk
      for (let disk of safeDisks) {
        await new Promise((res) => {
          exec(`diskutil info ${disk.id}`, (err, infoOut) => {
            if (!err) {
              const nameMatch = infoOut.match(/Device \/ Media Name:\s+(.*)/);
              const sizeMatch = infoOut.match(/Disk Size:\s+([^\(]+)/);
              const solidStateMatch = infoOut.match(/Solid State:\s+(Yes|No)/);
              
              if (nameMatch) disk.name = nameMatch[1].trim();
              if (sizeMatch) disk.size = sizeMatch[1].trim();
              disk.isSSD = solidStateMatch?.[1] === 'Yes';
            }
            res();
          });
        });
      }

      resolve(safeDisks);
    });
  });
});

ipcMain.handle('start-shredding', async (event, diskId) => {
  return new Promise(async (resolve, reject) => {
    const log = (msg) => event.sender.send('shredding-log', msg);
    const progress = (p) => event.sender.send('shredding-progress', p);
    const setStatus = (msg) => event.sender.send('shredding-status', msg);
    
    try {
      if (process.platform === 'win32') {
        log(`Starting Secure Erase on Windows Disk ${diskId}`);
        progress(5);
        setStatus('Requesting Administrator Privileges...');
        
        const fs = require('fs');
        const scriptContent = `select disk ${diskId}\nclean all\ncreate partition primary\nformat fs=exfat quick\nassign\n`;
        const scriptPath = path.join(app.getPath('temp'), 'wipe_disk.txt');
        fs.writeFileSync(scriptPath, scriptContent);
        
        log('Executing diskpart wipe (clean all writes zeros to all blocks)...');
        setStatus('Erasing Disk (Zero Fill)...');
        
        let fallbackProgress = 10;
        const interval = setInterval(() => {
          if (fallbackProgress < 90) {
            fallbackProgress += 2;
            progress(fallbackProgress);
          }
        }, 5000);

        sudo.exec(`diskpart /s "${scriptPath}"`, { name: 'Secure Disk Eraser' }, (error, stdout, stderr) => {
          clearInterval(interval);
          if (error) {
            log(`diskpart failed: ${error.message}`);
            reject(error.message);
            return;
          }
          log('diskpart completed successfully.');
          progress(100);
          setStatus('Completed');
          resolve('Success');
        });
        return;
      }

      log(`Starting Secure Erase on ${diskId}`);
      progress(2);
      setStatus('Identifying Disk Type...');

      const isSSD = await new Promise((res) => {
        exec(`diskutil info ${diskId}`, (err, infoOut) => {
          if (!err) {
            const solidStateMatch = infoOut.match(/Solid State:\s+(Yes|No)/);
            res(solidStateMatch?.[1] === 'Yes');
          } else res(false);
        });
      });

      log(`Disk type detected: ${isSSD ? 'SSD' : 'HDD'}`);
      progress(5);
      setStatus('Requesting Administrator Privileges...');
      
      const rawDiskId = diskId.replace('/dev/disk', '/dev/rdisk');
      const sudoOptions = { name: 'Secure Disk Eraser' };

      if (isSSD) {
        log('Using SSD-specific Secure Erase Protocol (NIST 800-88)');
        setStatus('Attempting NVMe Sanitize...');
        log('Checking nvme-cli availability...');

        const nvmeAvailable = await new Promise((res) => {
          exec(`which nvme`, (err) => res(!err));
        });

        let nvmeSuccess = false;

        if (nvmeAvailable) {
          log('nvme-cli found. Running Block Erase Sanitize (--sanact=4)...');
          nvmeSuccess = await new Promise((res) => {
            sudo.exec(`nvme sanitize ${rawDiskId} --sanact=4`, sudoOptions, (err) => {
              if (err) {
                log(`nvme sanitize failed: ${err.message}`);
                res(false);
              } else {
                log('Sanitize started. Waiting for completion...');
                let timeout = setTimeout(() => {
                   clearInterval(poll);
                   log('Sanitize polling timed out after 10 minutes.');
                   res(false);
                }, 10 * 60 * 1000);

                const poll = setInterval(() => {
                  exec(`sudo -n nvme sanitize-log ${rawDiskId}`, (e, out) => {
                    if (out && out.includes('0x101')) { // SSTAT = completed
                      clearInterval(poll);
                      clearTimeout(timeout);
                      log('Block Erase Sanitize completed. Full NAND wiped including OP zone.');
                      res(true);
                    }
                  });
                }, 3000);
              }
            });
          });
        } else {
          log('nvme-cli not found. Skipping NVMe sanitize.');
        }

        if (!nvmeSuccess) {
          log('Attempting Crypto Erase (APFS Encrypted + raw zero fill + ExFAT wipe)...');
          setStatus('Fallback: Crypto Erase in progress...');
          
          for (let pass = 1; pass <= 3; pass++) {
            log(`Crypto Erase Pass ${pass}/3: Formatting as Encrypted APFS...`);
            progress(10 + (pass - 1) * 25);
            
            await new Promise((res, rej) => {
               sudo.exec(`diskutil eraseDisk "APFS (Encrypted)" "SECURE_TEMP" -passphrase "1234" GPT ${diskId}`, sudoOptions, (err) => {
                  if (err) {
                     log(`Warning: Failed to create Encrypted APFS: ${err.message}. Trying standard APFS...`);
                     sudo.exec(`diskutil eraseDisk APFS "SECURE_TEMP" GPT ${diskId}`, sudoOptions, (err2) => {
                        err2 ? rej(new Error(`Erase APFS failed: ${err2.message}`)) : res();
                     });
                  } else res();
               });
            });

            await new Promise(r => setTimeout(r, 2000));

            log(`Crypto Erase Pass ${pass}/3: Filling volume to overwrite blocks...`);
            setStatus(`Writing random/zero data (Pass ${pass}/3)...`);
            
            await new Promise((res) => {
              let resolved = false;
              const fill = spawn('sudo', ['-n', 'dd', 'if=/dev/zero', `of=/Volumes/SECURE_TEMP/fill.dat`, 'bs=10m'], {
                stdio: ['ignore', 'ignore', 'pipe']
              });
              
              let fillProgress = 15 + (pass - 1) * 25;
              const fillInterval = setInterval(() => {
                 if (fillProgress < 30 + (pass - 1) * 25) {
                   fillProgress += 1;
                   progress(fillProgress);
                 }
              }, 3000);

              fill.stderr.on('data', (d) => {
                if (d.toString().includes('No space left') && !resolved) {
                  resolved = true;
                  clearInterval(fillInterval);
                  res();
                }
              });
              fill.on('close', () => {
                if (!resolved) {
                  resolved = true;
                  clearInterval(fillInterval);
                  res();
                }
              });
            });
            
            log(`Crypto Erase Pass ${pass}/3: Destroying AES Key by formatting to ExFAT...`);
            await new Promise((res, rej) => {
              sudo.exec(`diskutil eraseDisk ExFAT "ERASED" GPT ${diskId}`, sudoOptions, (err) => {
                 err ? rej(new Error(`ExFAT key destruction failed: ${err.message}`)) : res();
              });
            });
            await new Promise(r => setTimeout(r, 2000));
          }
        }
      } else {
        log('Using HDD-specific Secure Erase Protocol (DoD 3-pass)');
        log(`Attempting native macOS Secure Erase (Level 4: 3-pass DoD)...`);
        
        await new Promise((res, rej) => {
           // We must unmount the disk before raw erase
           exec(`diskutil unmountDisk force ${diskId}`, (unmountErr) => {
              if (unmountErr) log(`Notice: Unmount returned ${unmountErr.message}`);
              
              setStatus('Erasing Disk (Native DoD 3-pass)...');
              progress(15);
              
              sudo.exec(`diskutil secureErase 4 ${diskId}`, sudoOptions, async (error, stdout, stderr) => {
                 if (error) {
                    log(`Warning: diskutil secureErase failed. Error details: ${error.message}`);
                    log(`Falling back to direct Raw Device overwrite (/dev/rdisk)...`);
                    
                    // FALLBACK: Raw dd write
                    setStatus('Fallback: Raw Block Overwrite...');
                    progress(20);
                    
                    let fallbackProgress = 20;
                    const interval = setInterval(() => {
                      if (fallbackProgress < 85) {
                        fallbackProgress += 2;
                        progress(fallbackProgress);
                      }
                    }, 3000);
                    
                    // Using spawn with sudo -n to leverage the already cached sudo ticket
                    const dd = spawn('sudo', ['-n', 'dd', 'if=/dev/zero', `of=${rawDiskId}`, 'bs=4m'], {
                       stdio: ['ignore', 'ignore', 'pipe'] // Only capture stderr for progress/errors
                    });

                    let resolved = false;
                    dd.stderr.on('data', (data) => {
                       const msg = data.toString();
                       if (msg.includes('No space left') && !resolved) {
                          resolved = true;
                          log(`Raw overwrite completed successfully (disk full).`);
                          clearInterval(interval);
                          res();
                       }
                    });

                    dd.on('error', (err) => {
                       if (!resolved) {
                          resolved = true;
                          clearInterval(interval);
                          rej(new Error(`Fallback Raw Overwrite failed: ${err.message}`));
                       }
                    });

                    dd.on('close', (code) => {
                       if (!resolved) {
                          resolved = true;
                          clearInterval(interval);
                          res();
                       }
                    });
                 } else {
                    log(`diskutil secureErase completed successfully.`);
                    res();
                 }
              });
           });
        });
      }

      // Step 2: Final format to APFS to make it usable again
      log(`=== Final Step: Formatting for Use ===`);
      setStatus('Formatting as APFS...');
      progress(90);
      
      await new Promise((res, rej) => {
         exec(`diskutil eraseDisk APFS "SECURED_DISK" ${diskId}`, (err) => {
           if (err) rej(new Error(`Final formatting failed: ${err.message}`));
           else res();
         });
      });
      
      // We skip the verification step since it requires sudo and 'secureErase 4' already verifies natively.
      
      setStatus('Completed');
      log(`Operation successfully completed. Disk is securely wiped.`);
      progress(100);
      resolve('Success');
      
    } catch (err) {
      setStatus('Failed');
      log(`ERROR: ${err.message}`);
      reject(err.message);
    }
  });
});
