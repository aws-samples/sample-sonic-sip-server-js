'use strict';

const ConfigManager = require('./ConfigManager');

// Create singleton instance
let configManagerInstance = null;

/**
 * Get the singleton ConfigManager instance
 */
function getConfigManager() {
    if (!configManagerInstance) {
        configManagerInstance = new ConfigManager();
    }
    return configManagerInstance;
}

/**
 * Initialize the configuration manager
 */
async function initializeConfigManager() {
    const configManager = getConfigManager();
    await configManager.initialize();
    return configManager;
}

module.exports = {
    getConfigManager,
    initializeConfigManager
};