const { app, BrowserWindow, net, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { SerialPort } = require('serialport');
const log = require('electron-log');
const { openQueue, captureGate } = require('./offline');
const gate = captureGate();
const site = 'https://sd-glb-rho.vercel.app';
let queue, onlineWindow, syncTimer;
let syncStatus = '', diskError = '', syncing = false, savedId;


// Redirigir todos los console.log y console.error a un archivo de registro
console.log = log.log;
console.error = log.error;

let mainWindow;
let port;
let pollingInterval;

function calculateChecksum(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    sum += buffer[i];
  }
  const leastSigByte = sum & 0xFF;
  const hexString = leastSigByte.toString(16).toUpperCase().padStart(2, '0');
  return Buffer.from(hexString, 'ascii');
}

function buildKretzCommand() {
  const STX = 0x02;
  const ETX = 0x04;
  const payload = Buffer.from('C011524', 'ascii');
  const baseBuffer = Buffer.concat([Buffer.from([STX]), payload]);
  const checksumBuffer = calculateChecksum(baseBuffer);
  return Buffer.concat([baseBuffer, checksumBuffer, Buffer.from([ETX])]);
}

function generateEAN13(plu, pesoKilos) {
  const prefix = '2';
  const pluStr = plu.toString().padStart(6, '0');
  // El peso se convierte a gramos (5 dígitos)
  const pesoGramos = Math.round(pesoKilos * 1000);
  const pesoStr = pesoGramos.toString().padStart(5, '0').slice(-5);

  const baseCode = prefix + pluStr + pesoStr; // 12 dígitos

  // Cálculo del dígito verificador EAN-13
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(baseCode[i], 10);
    sum += (i % 2 === 0) ? digit * 1 : digit * 3;
  }

  const checksum = (10 - (sum % 10)) % 10;
  return baseCode + checksum;
}

let isReconnecting = false;
let currentActivePort = 'COM5';
let isPortConnected = false;

function broadcastBalanzaStatus() {}

async function resolveSerialPort(preferredPort) {
  try {
    const ports = await SerialPort.list();
    console.log('Puertos seriales detectados en el sistema:', ports.map(p => `${p.path} (${p.manufacturer || 'Desconocido'})`));
    
    // Si el puerto configurado existe, usarlo
    const match = ports.find(p => p.path.toUpperCase() === preferredPort.toUpperCase());
    if (match) return match.path;

    // Si no está el configurado pero hay un puerto USB serial disponible, usar el primero
    const usbMatch = ports.find(p => 
      (p.manufacturer && !p.manufacturer.toLowerCase().includes('bluetooth')) ||
      (p.pnpId && p.pnpId.toUpperCase().includes('USB')) ||
      p.path.toUpperCase().startsWith('COM')
    );
    if (usbMatch) {
      console.log(`Puerto ${preferredPort} no disponible. Auto-seleccionando puerto: ${usbMatch.path}`);
      return usbMatch.path;
    }
  } catch (err) {
    console.error('Error listando puertos seriales:', err.message);
  }
  return preferredPort;
}

async function initSerialPort() {
  if (isReconnecting) return;

  // Limpiar cualquier intervalo y puerto previo antes de abrir uno nuevo
  if (pollingInterval) {
    clearInterval(pollingInterval);
    pollingInterval = null;
  }

  if (port) {
    try {
      port.removeAllListeners();
      if (port.isOpen) {
        port.close();
      }
    } catch (e) {
      console.error('Error limpiando puerto previo:', e.message);
    }
    port = null;
  }

  let preferredPort = 'COM5';
  try {
    const configPath = path.join(app.getPath('userData'), 'config.json');
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (config.comPort) {
        preferredPort = config.comPort;
      }
    } else {
      fs.writeFileSync(configPath, JSON.stringify({ comPort: 'COM5' }, null, 2));
      console.log('Archivo de configuración creado en:', configPath);
    }
  } catch (err) {
    console.error('Error al manejar config.json:', err);
  }

  const comPort = await resolveSerialPort(preferredPort);
  currentActivePort = comPort;
  isPortConnected = false;
  broadcastBalanzaStatus({ statusText: 'Conectando...' });

  try {
    port = new SerialPort({
      path: comPort,
      baudRate: 9600,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      autoOpen: false,
    });
  } catch (err) {
    console.error('Error instanciando SerialPort:', err.message);
    scheduleReconnect();
    return;
  }

  let isWaitingForResponse = false;
  let timeoutCount = 0;

  function scheduleReconnect() {
    if (isReconnecting) return;
    isReconnecting = true;
    isPortConnected = false;
    gate.reset();
    broadcastBalanzaStatus({ connected: false, statusText: 'Reconectando...' });
    
    if (pollingInterval) {
      clearInterval(pollingInterval);
      pollingInterval = null;
    }
    
    if (port) {
      try {
        port.removeAllListeners();
        if (port.isOpen) {
          port.close();
        }
      } catch (e) {}
      port = null;
    }
    
    console.log('Intentando reconectar con la balanza en 3 segundos...');
    setTimeout(() => {
      isReconnecting = false;
      initSerialPort();
    }, 3000);
  }

  port.open((err) => {
    if (err) {
      console.error('Error al abrir el puerto serie de la balanza:', err.message);
      scheduleReconnect();
      return;
    }

    isPortConnected = true;
    console.log(`Puerto serie ${comPort} abierto exitosamente. Iniciando polling a la balanza...`);
    broadcastBalanzaStatus({ connected: true, statusText: 'Balanza conectada' });

    // Polling a 450ms: tiempo óptimo para Kretz a 9600 baudios sin saturar el microcontrolador
    pollingInterval = setInterval(() => {
      if (port && port.isOpen) {
        // Backpressure con destrabe rápido si la balanza no contestó
        if (isWaitingForResponse) {
          timeoutCount++;
          if (timeoutCount >= 3) { // ~1.3 segundos sin respuesta -> forzar destrabe
            isWaitingForResponse = false;
            timeoutCount = 0;
          }
          return;
        }

        isWaitingForResponse = true;
        timeoutCount = 0;

        const command = buildKretzCommand();
        port.write(command, (writeErr) => {
          if (writeErr) {
            console.error('Error escribiendo en el puerto serie:', writeErr.message);
            isWaitingForResponse = false;
          }
        });
      }
    }, 450);
  });

  let dataBuffer = Buffer.alloc(0);
  let emptyReadings = 0;
  global.currentReading = undefined;
  global.currentPlu = undefined;
  global.stableCount = 0;
  global.scaleWasEmpty = true; 
  global.lastSentPlu = null;
  global.lastSentWeight = null;

  port.on('data', (data) => {
    dataBuffer = Buffer.concat([dataBuffer, data]);

    while (true) {
      const startIdx = dataBuffer.indexOf(0x07);
      
      if (startIdx === -1) {
        dataBuffer = Buffer.alloc(0);
        break;
      }

      if (startIdx > 0) {
        dataBuffer = dataBuffer.subarray(startIdx);
      }

      // Verificamos si hay un segundo inicio anidado (fragmento corrupto)
      const nextStart = dataBuffer.indexOf(0x07, 1);
      const endIdx = dataBuffer.indexOf(0x04);

      if (endIdx !== -1) {
        if (nextStart !== -1 && nextStart < endIdx) {
          // Tenemos 0x07 ... 0x07 ... 0x04 -> El primer 0x07 es basura huérfana
          dataBuffer = dataBuffer.subarray(nextStart);
          continue;
        }

        // Trama completa recibida
        isWaitingForResponse = false; // Liberamos el polling
        const frame = dataBuffer.subarray(0, endIdx + 1);

        if (frame.length >= 20) {
          const statusCode = frame.subarray(6, 8).toString('ascii');
          const raw = frame.subarray(14, 20).toString('ascii').trim();
          if (/^\d+(\.\d+)?$/.test(raw)) {
            const kg = raw.includes('.') ? Number(raw) : Number(raw) / 1000;
            emptyReadings = kg < 0.2 ? Math.min(2, emptyReadings + 1) : 0;
            if (emptyReadings === 2) gate.empty();
          }
          
          if (statusCode === '01') { 
            // 01 = Peso ESTABLE certificado por la balanza Kretz
            const pluStr = frame.subarray(8, 14).toString('ascii');
            const pesoStr = frame.subarray(14, 20).toString('ascii');
            
            const plu = parseInt(pluStr, 10);
            let pesoKilos;
            
            if (pesoStr.includes('.')) {
              pesoKilos = parseFloat(pesoStr);
            } else {
              pesoKilos = parseInt(pesoStr, 10) / 1000;
            }

            if (isNaN(pesoKilos)) {
              pesoKilos = 0;
            }

            // Detección de balanza vacía o retiro de lata:
            // 1. Si el peso es menor a 200g (plato vacío sin lata)
            if (pesoKilos < 0.200) {
              global.scaleWasEmpty = true;
              global.lastSentPlu = null;
              global.lastSentWeight = null;
            }

            // 2. Si el peso bajó abruptamente respecto a lo último medido o enviado
            if (global.currentReading !== undefined && (global.currentReading - pesoKilos) >= 0.200) {
              global.scaleWasEmpty = true;
            }
            if (global.lastSentWeight !== null && global.lastSentWeight !== undefined && (global.lastSentWeight - pesoKilos) >= 0.200) {
              global.scaleWasEmpty = true;
            }

            // Tolerancia por delta (<= 15 gramos) para absorber ruido de 5g en flotantes:
            const deltaCurrent = global.currentReading !== undefined ? Math.abs(pesoKilos - global.currentReading) : 999;
            const isSameWeight = deltaCurrent <= 0.015;
            const isSamePlu = (plu === global.currentPlu);

            if (isSameWeight && isSamePlu) {
              global.stableCount = (global.stableCount || 0) + 1;
            } else {
              global.currentReading = pesoKilos;
              global.currentPlu = plu;
              global.stableCount = 1;
            }

            // Broadcast de estado a la UI
            broadcastBalanzaStatus();

            if (global.stableCount >= 2 && pesoKilos >= 0.200) {
              const item = gate.stable(plu, pesoKilos, generateEAN13(plu, pesoKilos));
              if (item && savedId !== item.id) {
                try {
                  queue.save(item);
                  savedId = item.id;
                  diskError = '';
                } catch (error) {
                  diskError = 'No se pudo guardar en esta PC. No retires la lata y avisá a oficina.';
                  console.error(error);
                }
              }
            }
          } else {
            // Estado inestable o cero (movimiento de lata sobre el plato)
            if (global.stableCount > 0) {
              global.stableCount = 0;
            }
            // El movimiento físico es señal de que se está manipulando o cambiando la lata
            global.scaleWasEmpty = true;
            broadcastBalanzaStatus({ isStable: false, statusText: 'Estabilizando...' });
          }
        }
        dataBuffer = dataBuffer.subarray(endIdx + 1);
      } else {
        if (nextStart !== -1) {
          dataBuffer = dataBuffer.subarray(nextStart);
          continue;
        }
        break;
      }
    }
  });

  port.on('close', () => {
    console.log('El puerto serie se ha cerrado.');
    scheduleReconnect();
  });

  port.on('error', (err) => {
    console.error('Error de puerto serie:', err.message);
    scheduleReconnect();
  });
}

function send(item) {
  return new Promise((resolve, reject) => {
    const request = net.request({ method: 'POST', url: site + '/api/factory-weighing',
      useSessionCookies: true, redirect: 'error' });
    const timeout = setTimeout(() => { request.abort(); reject(Error('Sin respuesta del servidor.')); }, 12000);
    const fail = error => { clearTimeout(timeout); reject(error); };
    request.on('error', fail);
    request.on('response', response => {
      let body = '';
      response.on('error', fail);
      response.on('data', chunk => { if (body.length < 8192) body += chunk; });
      response.on('end', () => {
        clearTimeout(timeout);
        if (response.statusCode === 401 || response.statusCode === 403)
          return reject(Error('Iniciá sesión en Gestión web con un usuario de fábrica.'));
        if (response.statusCode !== 200)
          return reject(Error('No se pudo sincronizar (HTTP ' + response.statusCode + '). Las latas siguen guardadas.'));
        try { resolve(JSON.parse(body).id); } catch (error) { reject(error); }
      });
    });
    request.setHeader('Content-Type', 'application/json');
    request.end(JSON.stringify(item));
  });
}

async function sync() {
  if (syncing) return;
  syncing = true;
  try { await queue.sync(send); syncStatus = ''; }
  catch (e) { syncStatus = e.message; }
  finally { syncing = false; }
}

function createWindow() {
  mainWindow = new BrowserWindow({ width: 920, height: 750, title: 'Los Bambinos · Pesaje',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
      preload: path.join(__dirname, 'preload.js') } });
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.loadFile('local.html');
  mainWindow.on('closed', () => app.quit());
  initSerialPort();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus(); });
  app.whenReady().then(() => {
    queue = openQueue(path.join(app.getPath('userData'), 'pesajes'));
    const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
      if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame)
        throw Error('Origen inválido.');
      return fn(...args);
    });
    handle('weighing:status', () => {
      const all = queue.list();
      const candidate = gate.current();
      return { connected: isPortConnected,
        current: candidate && { ...candidate, saved: all.some(item => item.id === candidate.id) },
        pending: all.filter(item => !item.synced).length, records: all.slice(-20).reverse(), syncStatus, diskError };
    });
    handle('weighing:online', () => {
      if (onlineWindow && !onlineWindow.isDestroyed()) return onlineWindow.focus();
      onlineWindow = new BrowserWindow({ width: 1150, height: 800,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      onlineWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      onlineWindow.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin !== site) event.preventDefault();
      });
      onlineWindow.loadURL(site + '/login').catch(() => {
        if (onlineWindow && !onlineWindow.isDestroyed()) onlineWindow.close();
        syncStatus = 'No se pudo abrir Gestión web. Revisá internet y volvé a intentar.';
      });
    });
    createWindow();
    syncTimer = setInterval(sync, 12000);
    void sync();
  }).catch(error => { console.error(error); app.quit(); });
}
app.on('before-quit', () => {
  clearInterval(syncTimer);
  clearInterval(pollingInterval);
  if (port?.isOpen) port.close();
});
