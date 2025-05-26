// background.js

// TextEncoder/TextDecoder for string to ArrayBuffer and back
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

// --- RESP Protocol Helpers ---
function encodeRespCommand(commandParts) {
  let respString = `*${commandParts.length}\r\n`;
  for (const part of commandParts) {
    const partStr = String(part);
    respString += `$${encoder.encode(partStr).byteLength}\r\n${partStr}\r\n`;
  }
  return encoder.encode(respString).buffer; // ArrayBuffer
}

// --- Socket Communication State and Helpers (for Redis) ---
let currentRedisSocketId = null;
let redisReceiveBuffer = '';
let redisOnReceiveCallback = null;

chrome.sockets.tcp.onReceive.addListener((info) => {
  if (info.socketId !== currentRedisSocketId || !info.data) {
    return;
  }
  redisReceiveBuffer += decoder.decode(info.data);
  processRedisReceiveBuffer();
});

chrome.sockets.tcp.onReceiveError.addListener((info) => {
  if (info.socketId !== currentRedisSocketId) {
    return;
  }
  console.error(`Redis Socket receive error: ${info.resultCode}`, info);
  if (redisOnReceiveCallback) {
    redisOnReceiveCallback(new Error(`Socket receive error: ${info.resultCode}`), null);
    redisOnReceiveCallback = null;
  }
  disconnectRedisSocket(info.socketId);
});

function processRedisReceiveBuffer() {
  if (!redisOnReceiveCallback) return;

  const crlfIndex = redisReceiveBuffer.indexOf('\r\n');
  if (crlfIndex === -1) return;

  const line = redisReceiveBuffer.substring(0, crlfIndex);
  const restOfBuffer = redisReceiveBuffer.substring(crlfIndex + 2);
  let response = null;
  let error = null;

  const type = line.charAt(0);
  const content = line.substring(1);

  switch (type) {
    case '+':
      response = content;
      redisReceiveBuffer = restOfBuffer;
      break;
    case '-':
      error = new Error(content);
      redisReceiveBuffer = restOfBuffer;
      break;
    default:
      console.warn(`Received unhandled RESP type for Redis: ${type}${content}`);
      response = line;
      redisReceiveBuffer = restOfBuffer;
      break;
  }
  
  if (response !== null || error !== null) {
    if (redisOnReceiveCallback) {
      redisOnReceiveCallback(error, response);
      redisOnReceiveCallback = null;
    }
  }
}

async function createRedisSocket() {
  return new Promise((resolve, reject) => {
    chrome.sockets.tcp.create({}, (createInfo) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        currentRedisSocketId = createInfo.socketId;
        resolve(createInfo.socketId);
      }
    });
  });
}

async function connectRedisSocket(socketId, host, port) {
  return new Promise((resolve, reject) => {
    chrome.sockets.tcp.connect(socketId, host, port, (result) => {
      if (result < 0) {
        const errorMessage = `Failed to connect to Redis ${host}:${port}. Error code: ${result}.`;
        console.error(errorMessage, chrome.runtime.lastError ? chrome.runtime.lastError.message : '');
        chrome.sockets.tcp.close(socketId, () => { if(socketId === currentRedisSocketId) currentRedisSocketId = null; });
        reject(new Error(errorMessage));
      } else {
        resolve();
      }
    });
  });
}

async function sendRedisSocketData(socketId, arrayBufferData) {
  return new Promise((resolve, reject) => {
    chrome.sockets.tcp.send(socketId, arrayBufferData, (sendInfo) => {
      if (sendInfo.resultCode < 0) {
        const errorMessage = `Failed to send Redis data. Error code: ${sendInfo.resultCode}.`;
        reject(new Error(errorMessage));
      } else if (sendInfo.bytesSent !== arrayBufferData.byteLength) {
        const errorMessage = `Redis data not fully sent. Expected ${arrayBufferData.byteLength}, sent ${sendInfo.bytesSent}.`;
        reject(new Error(errorMessage));
      } else {
        resolve();
      }
    });
  });
}

function waitForRedisResponse() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      redisOnReceiveCallback = null;
      reject(new Error('Redis command timed out. No response received in 5s.'));
    }, 5000);

    redisOnReceiveCallback = (err, response) => {
      clearTimeout(timeout);
      if (err) {
        reject(err);
      } else {
        resolve(response);
      }
    };
    processRedisReceiveBuffer();
  });
}

async function disconnectRedisSocket(socketIdToDisconnect) {
    if (socketIdToDisconnect === null) return;
    return new Promise((resolve) => {
        chrome.sockets.tcp.disconnect(socketIdToDisconnect, () => {
            chrome.sockets.tcp.close(socketIdToDisconnect, () => {
                if (socketIdToDisconnect === currentRedisSocketId) {
                    currentRedisSocketId = null;
                    redisReceiveBuffer = '';
                    redisOnReceiveCallback = null;
                }
                resolve();
            });
        });
    });
}

// --- Global Message Listener ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'EXPORT_COOKIES_TO_REDIS') {
    console.log('Background.js: Received EXPORT_COOKIES_TO_REDIS message', message);
    const { redisConfig, cookies, storageKey } = message.payload;

    if (!redisConfig || !redisConfig.host || !redisConfig.port || !storageKey) {
      sendResponse({ success: false, error: 'Invalid Redis configuration or storage key.' });
      return true;
    }

    (async () => {
      let localSocketId;
      try {
        localSocketId = await createRedisSocket();
        await connectRedisSocket(localSocketId, redisConfig.host, parseInt(redisConfig.port, 10));
        
        if (redisConfig.password) {
          const authCommand = encodeRespCommand(['AUTH', redisConfig.password]);
          await sendRedisSocketData(localSocketId, authCommand);
          const authResponse = await waitForRedisResponse();
          if (authResponse !== 'OK') throw new Error(`AUTH failed: ${authResponse}`);
        }

        const cookiesJson = JSON.stringify(cookies);
        const setCommand = encodeRespCommand(['SET', storageKey, cookiesJson]);
        await sendRedisSocketData(localSocketId, setCommand);
        const setResponse = await waitForRedisResponse();
        if (setResponse !== 'OK') throw new Error(`SET command failed. Expected '+OK', got '${setResponse}'`);
        
        sendResponse({ success: true, message: 'Cookies exported successfully to Redis via TCP.' });
      } catch (err) {
        sendResponse({ success: false, error: `Failed to export cookies to Redis: ${err.message}` });
      } finally {
        if (localSocketId) await disconnectRedisSocket(localSocketId);
      }
    })();
    return true;

  } else if (message.type === 'EXECUTE_ORACLE_QUERY') {
    console.log('Background.js: Received EXECUTE_ORACLE_QUERY message', message);
    const { backendUrl, sqlQuery } = message.payload;

    if (!backendUrl || !sqlQuery) {
      sendResponse({ success: false, error: 'Backend URL or SQL query is missing.' });
      return true; 
    }

    (async () => {
      try {
        const response = await fetch(backendUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ sql: sqlQuery }),
        });

        if (response.ok) {
          const responseData = await response.json();
          sendResponse({ success: true, data: responseData });
        } else {
          let errorDetails = `Status: ${response.status} - ${response.statusText}`;
          try {
            const errorData = await response.json(); // Try to parse error body
            errorDetails += ` | Backend Message: ${JSON.stringify(errorData)}`;
          } catch (e) {
            // Could not parse error body as JSON, or no body
            try {
                const textError = await response.text();
                errorDetails += ` | Backend Response (Text): ${textError}`;
            } catch (e_text) {
                 errorDetails += " | No additional error details from backend response body.";
            }
          }
          sendResponse({ 
            success: false, 
            error: 'Backend request failed.',
            details: errorDetails
          });
        }
      } catch (error) {
        // This catches network errors, or errors during fetch/JSON parsing itself
        console.error('Background.js: Error during Oracle backend fetch:', error);
        sendResponse({ 
          success: false, 
          error: `Network or fetch error: ${error.message}` 
        });
      }
    })();
    
    return true; // Indicates that the response will be sent asynchronously
  }
});

console.log('Background.js loaded. Ready for Redis (TCP) and Oracle (HTTP fetch) messages.');
