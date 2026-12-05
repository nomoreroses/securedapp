# Plan: SSD vs HDD Secure Erase Logic

- [x] Modify `ipcMain.handle('list-disks')` in `electron-main.cjs` to detect `Solid State: Yes/No`
- [x] Assign `isSSD` property to the returned disk objects
- [x] Modify `ipcMain.handle('start-shredding')` in `electron-main.cjs` to fork logic based on SSD vs HDD
- [x] Implement SSD Branch: Keep NVMe Sanitize, replace DoD 3-pass fallback with Crypto Erase x3 (APFS Encrypted + `dd` + ExFAT)
- [x] Implement HDD Branch: Keep DoD 3-pass (`diskutil secureErase 4`)
- [x] Run application locally to ensure syntax and structure are valid (Verify)

## Review
Les modifications ont été implémentées selon le plan demandé. La détection SSD fonctionne, et les deux branches de la logique de destruction sécurisée (Crypto Erase pour les SSD, DoD 3-pass pour les HDD) sont maintenant en place.
