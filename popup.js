document.addEventListener('DOMContentLoaded', () => {
  // --- Existing Redis Elements ---
  const redisHostInput = document.getElementById('redis-host');
  const redisPortInput = document.getElementById('redis-port');
  const redisPasswordInput = document.getElementById('redis-password');
  const redisKeyInput = document.getElementById('redis-key');
  const saveRedisConfigButton = document.getElementById('save-redis-config');
  const exportCookiesRedisButton = document.getElementById('export-cookies-redis');
  const redisStatusDiv = document.getElementById('redis-status');

  // --- New Oracle DB Elements ---
  const oracleBackendUrlInput = document.getElementById('oracle-backend-url');
  const saveOracleConfigButton = document.getElementById('save-oracle-config');
  const sqlQueryInput = document.getElementById('sql-query-input');
  const executeSqlQueryButton = document.getElementById('execute-sql-query');
  const sqlQueryResultsPre = document.getElementById('sql-query-results');
  const oracleStatusDiv = document.getElementById('oracle-status');

  // --- New UI Elements ---
  const redisDbSelect = document.getElementById('redis-db');
  const testRedisConnectionButton = document.getElementById('test-redis-connection');
  const testOracleConnectionButton = document.getElementById('test-oracle-connection');

  // --- Status Update Helper ---
  function updateStatus(element, message, type = 'info') { // type can be 'info', 'success', 'error'
    element.textContent = message;
    element.className = `status ${type}`;
  }

  // --- Load Saved Configurations ---
  function loadRedisConfig() {
    updateStatus(redisStatusDiv, 'Loading Redis configuration...', 'info');
    chrome.storage.local.get(['redisConfig'], (result) => {
      if (result.redisConfig) {
        redisHostInput.value = result.redisConfig.host || '';
        redisPortInput.value = result.redisConfig.port || '';
        redisPasswordInput.value = result.redisConfig.password || '';
        redisKeyInput.value = result.redisConfig.key || '';
        redisDbSelect.value = result.redisConfig.db || '0'; // Default to '0' if not set
        updateStatus(redisStatusDiv, 'Loaded saved Redis configuration.', 'success');
      } else {
        updateStatus(redisStatusDiv, 'No saved Redis configuration found. Please enter and save.', 'info');
      }
    });
  }

  function loadOracleConfig() {
    updateStatus(oracleStatusDiv, 'Loading Oracle configuration...', 'info');
    chrome.storage.local.get(['oracleConfig'], (result) => {
      if (result.oracleConfig) {
        oracleBackendUrlInput.value = result.oracleConfig.backendUrl || '';
        updateStatus(oracleStatusDiv, 'Loaded saved Oracle Backend API URL.', 'success');
      } else {
        updateStatus(oracleStatusDiv, 'No saved Oracle Backend API URL found. Please enter and save.', 'info');
      }
      // Clear query results on load
      sqlQueryResultsPre.textContent = '';
    });
  }

  // Load all configs when popup opens
  loadRedisConfig();
  loadOracleConfig();

  // --- Event Listeners for Redis ---
  saveRedisConfigButton.addEventListener('click', () => {
    updateStatus(redisStatusDiv, 'Saving Redis configuration...', 'info');
    saveRedisConfigButton.disabled = true;
    const redisConfig = {
      host: redisHostInput.value,
      port: redisPortInput.value,
      password: redisPasswordInput.value,
      key: redisKeyInput.value,
      db: redisDbSelect.value // Add this line
    };
    chrome.storage.local.set({ redisConfig }, () => {
      updateStatus(redisStatusDiv, 'Redis configuration saved successfully!', 'success');
      console.log('Redis configuration saved:', redisConfig);
      saveRedisConfigButton.disabled = false;
    });
  });

  exportCookiesRedisButton.addEventListener('click', () => {
    updateStatus(redisStatusDiv, 'Preparing to export cookies to Redis...', 'info');
    exportCookiesRedisButton.disabled = true;
    saveRedisConfigButton.disabled = true; // Also disable save during export

    chrome.storage.local.get(['redisConfig'], (result) => {
      if (!result.redisConfig || !result.redisConfig.host || !result.redisConfig.port || !result.redisConfig.key) {
        updateStatus(redisStatusDiv, 'Error: Redis configuration or Storage Key is incomplete. Please save it first.', 'error');
        exportCookiesRedisButton.disabled = false;
        saveRedisConfigButton.disabled = false;
        return;
      }
      const currentRedisConfig = result.redisConfig;
      const storageKey = currentRedisConfig.key;

      updateStatus(redisStatusDiv, 'Getting active tab information...', 'info');
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs.length === 0 || !tabs[0].url) {
          updateStatus(redisStatusDiv, 'Error: Cannot get URL of active tab. Required for cookie retrieval.', 'error');
          exportCookiesRedisButton.disabled = false;
          saveRedisConfigButton.disabled = false;
          return;
        }
        const activeTab = tabs[0];
        updateStatus(redisStatusDiv, 'Fetching cookies for the current tab...', 'info');
        chrome.cookies.getAll({ url: activeTab.url }, (cookies) => {
          if (chrome.runtime.lastError) {
            updateStatus(redisStatusDiv, `Error fetching cookies: ${chrome.runtime.lastError.message}`, 'error');
            exportCookiesRedisButton.disabled = false;
            saveRedisConfigButton.disabled = false;
            return;
          }
          if (!cookies || cookies.length === 0) {
            updateStatus(redisStatusDiv, 'Info: No cookies found for the current tab/URL.', 'info');
            exportCookiesRedisButton.disabled = false;
            saveRedisConfigButton.disabled = false;
            return;
          }
          
          updateStatus(redisStatusDiv, `Found ${cookies.length} cookies. Sending to background for Redis export...`, 'info');
          chrome.runtime.sendMessage(
            {
              type: 'EXPORT_COOKIES_TO_REDIS',
              payload: {
                redisConfig: {
                  host: currentRedisConfig.host,
                  port: currentRedisConfig.port,
                  password: currentRedisConfig.password,
                },
                cookies: cookies,
                storageKey: storageKey
              }
            },
            (response) => {
              if (chrome.runtime.lastError) {
                updateStatus(redisStatusDiv, `Error: Could not communicate with background script: ${chrome.runtime.lastError.message}`, 'error');
              } else if (response) {
                if (response.success) {
                  updateStatus(redisStatusDiv, `Success: ${response.message}`, 'success');
                } else {
                  updateStatus(redisStatusDiv, `Error: ${response.error}`, 'error');
                }
              } else {
                updateStatus(redisStatusDiv, 'Error: No response from background script for Redis export.', 'error');
              }
              exportCookiesRedisButton.disabled = false;
              saveRedisConfigButton.disabled = false;
            }
          );
        });
      });
    });
  });

  // --- Event Listeners for Oracle DB ---
  saveOracleConfigButton.addEventListener('click', () => {
    updateStatus(oracleStatusDiv, 'Saving Oracle API URL...', 'info');
    saveOracleConfigButton.disabled = true;

    const oracleConfig = {
      backendUrl: oracleBackendUrlInput.value,
    };
    if (!oracleConfig.backendUrl || !oracleConfig.backendUrl.trim().toLowerCase().startsWith('http')) {
        updateStatus(oracleStatusDiv, 'Error: Oracle Backend API URL must be a valid HTTP/HTTPS URL.', 'error');
        saveOracleConfigButton.disabled = false;
        return;
    }
    chrome.storage.local.set({ oracleConfig }, () => {
      updateStatus(oracleStatusDiv, 'Oracle Backend API URL saved successfully!', 'success');
      console.log('Oracle configuration saved:', oracleConfig);
      saveOracleConfigButton.disabled = false;
    });
  });

  executeSqlQueryButton.addEventListener('click', () => {
    updateStatus(oracleStatusDiv, 'Preparing to execute SQL query...', 'info');
    sqlQueryResultsPre.textContent = ''; // Clear previous results
    executeSqlQueryButton.disabled = true;
    saveOracleConfigButton.disabled = true; // Also disable save during execution

    chrome.storage.local.get(['oracleConfig'], (result) => {
      if (!result.oracleConfig || !result.oracleConfig.backendUrl) {
        updateStatus(oracleStatusDiv, 'Error: Oracle Backend API URL not configured. Please save it first.', 'error');
        executeSqlQueryButton.disabled = false;
        saveOracleConfigButton.disabled = false;
        return;
      }
      const backendUrl = result.oracleConfig.backendUrl;
      const sqlQuery = sqlQueryInput.value;

      if (!sqlQuery.trim()) {
        updateStatus(oracleStatusDiv, 'Error: SQL query cannot be empty.', 'error');
        executeSqlQueryButton.disabled = false;
        saveOracleConfigButton.disabled = false;
        return;
      }

      updateStatus(oracleStatusDiv, 'Executing SQL query via backend...', 'info');
      chrome.runtime.sendMessage(
        {
          type: 'EXECUTE_ORACLE_QUERY',
          payload: {
            backendUrl: backendUrl,
            sqlQuery: sqlQuery,
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            updateStatus(oracleStatusDiv, `Error: Could not communicate with background script: ${chrome.runtime.lastError.message}`, 'error');
            sqlQueryResultsPre.textContent = 'Error communicating with background script.';
          } else if (response) {
            if (response.success) {
              updateStatus(oracleStatusDiv, 'SQL query executed successfully.', 'success');
              sqlQueryResultsPre.textContent = JSON.stringify(response.data, null, 2);
            } else {
              let errMessage = `Error from backend: ${response.error || 'Unknown error'}`;
              if (response.details) {
                // Display details in the <pre> tag, formatted as JSON if it's an object/array
                try {
                  const formattedDetails = typeof response.details === 'string' ? response.details : JSON.stringify(response.details, null, 2);
                  sqlQueryResultsPre.textContent = 'Error Details:\n' + formattedDetails;
                } catch (e) { // Fallback if JSON.stringify fails or details is not suitable
                  sqlQueryResultsPre.textContent = 'Error Details:\n' + String(response.details);
                }
                errMessage += ' (See details in results area)';
              } else {
                sqlQueryResultsPre.textContent = 'No error details provided by the backend.';
              }
              updateStatus(oracleStatusDiv, errMessage, 'error');
            }
          } else {
            updateStatus(oracleStatusDiv, 'Error: No response from background script for SQL query.', 'error');
            sqlQueryResultsPre.textContent = 'No response received from background script.';
          }
          executeSqlQueryButton.disabled = false;
          saveOracleConfigButton.disabled = false;
        }
      );
    });
  });

  // --- Event Listener for Test Redis Connection ---
  testRedisConnectionButton.addEventListener('click', () => {
    updateStatus(redisStatusDiv, 'Testing Redis connection...', 'info');
    testRedisConnectionButton.disabled = true;
    saveRedisConfigButton.disabled = true; // Optional: disable save during test
    exportCookiesRedisButton.disabled = true; // Optional: disable export during test

    chrome.storage.local.get(['redisConfig'], (result) => {
      if (!result.redisConfig || !result.redisConfig.host || !result.redisConfig.port) {
        updateStatus(redisStatusDiv, 'Error: Redis host or port is not configured. Please save it first.', 'error');
        testRedisConnectionButton.disabled = false;
        saveRedisConfigButton.disabled = false;
        exportCookiesRedisButton.disabled = false;
        return;
      }
      const config = result.redisConfig;
      chrome.runtime.sendMessage(
        {
          type: 'TEST_REDIS_CONNECTION',
          payload: {
            host: config.host,
            port: config.port,
            password: config.password,
            db: config.db || '0' // Send selected DB, default to '0'
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            updateStatus(redisStatusDiv, `Error: Could not communicate with background script: ${chrome.runtime.lastError.message}`, 'error');
          } else if (response) {
            if (response.success) {
              updateStatus(redisStatusDiv, `Success: ${response.message}`, 'success');
            } else {
              updateStatus(redisStatusDiv, `Error: ${response.error}`, 'error');
            }
          } else {
            updateStatus(redisStatusDiv, 'Error: No response from background script for Redis test.', 'error');
          }
          testRedisConnectionButton.disabled = false;
          saveRedisConfigButton.disabled = false;
          exportCookiesRedisButton.disabled = false;
        }
      );
    });
  });

  // --- Event Listener for Test Oracle Connection ---
  testOracleConnectionButton.addEventListener('click', () => {
    updateStatus(oracleStatusDiv, 'Testing Oracle backend connection...', 'info');
    testOracleConnectionButton.disabled = true;
    saveOracleConfigButton.disabled = true; // Optional: disable save during test
    executeSqlQueryButton.disabled = true; // Optional: disable execute during test

    chrome.storage.local.get(['oracleConfig'], (result) => {
      if (!result.oracleConfig || !result.oracleConfig.backendUrl) {
        updateStatus(oracleStatusDiv, 'Error: Oracle Backend API URL not configured. Please save it first.', 'error');
        testOracleConnectionButton.disabled = false;
        saveOracleConfigButton.disabled = false;
        executeSqlQueryButton.disabled = false;
        return;
      }
      const backendUrl = result.oracleConfig.backendUrl;
      chrome.runtime.sendMessage(
        {
          type: 'TEST_ORACLE_CONNECTION',
          payload: {
            backendUrl: backendUrl
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            updateStatus(oracleStatusDiv, `Error: Could not communicate with background script: ${chrome.runtime.lastError.message}`, 'error');
          } else if (response) {
            if (response.success) {
              updateStatus(oracleStatusDiv, `Success: ${response.message}`, 'success');
            } else {
              updateStatus(oracleStatusDiv, `Error: ${response.error}`, 'error');
            }
          } else {
            updateStatus(oracleStatusDiv, 'Error: No response from background script for Oracle test.', 'error');
          }
          testOracleConnectionButton.disabled = false;
          saveOracleConfigButton.disabled = false;
          executeSqlQueryButton.disabled = false;
        }
      );
    });
  });
});
