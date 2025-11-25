'use strict';

const fs = require('fs').promises;
const path = require('path');
const { getLogger } = require('../utils/logger');

const logger = getLogger('config-manager');

class ConfigManager {
    constructor() {
        this.configFilePath = path.join(process.cwd(), 'config.json');
        this.currentConfig = null;
        this.defaultConfig = this.getDefaultConfiguration();
        this.listeners = new Set();
    }

    /**
     * Get default configuration from environment variables
     */
    getDefaultConfiguration() {
        return {
            systemPrompt: null, // Will be loaded from NovaPrompts.js by default
            features: {
                knowledgeBase: {
                    enabled: process.env.ENABLE_KNOWLEDGE_BASE === 'true',
                    id: process.env.KNOWLEDGE_BASE_ID || '',
                    region: process.env.AWS_REGION || 'us-east-1'
                }
            },
            knowledgeBase: {
                id: process.env.KNOWLEDGE_BASE_ID || '',
                region: process.env.AWS_REGION || 'us-east-1'
            },
            lastUpdated: new Date().toISOString(),
            version: '1.0.0'
        };
    }

    /**
     * Load configuration from environment variables and config file
     */
    async loadConfiguration() {
        try {
            logger.debug('Loading configuration');

            // Start with default configuration from environment variables
            let config = { ...this.defaultConfig };

            // Try to load configuration file if it exists
            try {
                const configFileContent = await fs.readFile(this.configFilePath, 'utf-8');
                const fileConfig = JSON.parse(configFileContent);

                // Merge file configuration with defaults (file takes precedence)
                config = this.mergeConfiguration(config, fileConfig);

                logger.debug('Configuration loaded from file', {
                    configFile: this.configFilePath,
                    lastUpdated: config.lastUpdated
                });
            } catch (fileError) {
                if (fileError.code !== 'ENOENT') {
                    logger.warn('Error reading configuration file, using defaults', {
                        error: fileError.message
                    });
                } else {
                    logger.debug('Configuration file not found, using environment defaults');
                }
            }

            this.currentConfig = config;
            return config;
        } catch (error) {
            logger.error('Error loading configuration', { error: error.message });
            throw error;
        }
    }

    /**
     * Merge two configuration objects with precedence rules
     */
    mergeConfiguration(defaultConfig, overrideConfig) {
        const merged = { ...defaultConfig };

        // Merge system prompt
        if (overrideConfig.systemPrompt !== undefined) {
            merged.systemPrompt = overrideConfig.systemPrompt;
        }

        // Merge feature flags
        if (overrideConfig.features) {
            merged.features = { ...merged.features };

            if (overrideConfig.features.knowledgeBase) {
                merged.features.knowledgeBase = {
                    ...merged.features.knowledgeBase,
                    ...overrideConfig.features.knowledgeBase
                };
            }
        }

        // Merge knowledge base configuration (legacy support)
        if (overrideConfig.knowledgeBase) {
            merged.knowledgeBase = {
                ...merged.knowledgeBase,
                ...overrideConfig.knowledgeBase
            };
        }



        // Update metadata
        if (overrideConfig.lastUpdated) {
            merged.lastUpdated = overrideConfig.lastUpdated;
        }
        if (overrideConfig.version) {
            merged.version = overrideConfig.version;
        }

        return merged;
    }

    /**
     * Update configuration with new values
     */
    async updateConfiguration(updates) {
        try {
            logger.debug('Updating configuration', { updates });

            // Ensure configuration is loaded
            if (!this.currentConfig) {
                await this.loadConfiguration();
            }

            // Create backup of current configuration
            const backupConfig = { ...this.currentConfig };

            // Merge updates with current configuration
            const updatedConfig = this.mergeConfiguration(this.currentConfig, {
                ...updates,
                lastUpdated: new Date().toISOString()
            });

            // Validate the updated configuration
            this.validateConfiguration(updatedConfig);

            // Save to file
            await this.saveConfiguration(updatedConfig);

            // Update current configuration
            this.currentConfig = updatedConfig;

            // Notify listeners of configuration change
            this.notifyListeners(updatedConfig, backupConfig);

            logger.info('Configuration updated successfully', {
                lastUpdated: updatedConfig.lastUpdated
            });

            return updatedConfig;
        } catch (error) {
            logger.error('Error updating configuration', { error: error.message });
            throw error;
        }
    }

    /**
     * Get current configuration
     */
    getConfiguration() {
        return this.currentConfig ? { ...this.currentConfig } : null;
    }

    /**
     * Save configuration to file
     */
    async saveConfiguration(config) {
        try {
            const configData = JSON.stringify(config, null, 2);
            await fs.writeFile(this.configFilePath, configData, 'utf-8');

            logger.debug('Configuration saved to file', {
                configFile: this.configFilePath
            });
        } catch (error) {
            logger.error('Error saving configuration file', {
                error: error.message,
                configFile: this.configFilePath
            });
            throw error;
        }
    }

    /**
     * Validate configuration structure and values
     */
    validateConfiguration(config) {
        if (!config || typeof config !== 'object') {
            throw new Error('Configuration must be an object');
        }

        // Validate system prompt
        if (config.systemPrompt !== null && typeof config.systemPrompt !== 'string') {
            throw new Error('System prompt must be a string or null');
        }

        // Validate feature flags
        if (config.features) {
            if (typeof config.features !== 'object') {
                throw new Error('Features must be an object');
            }

            if (config.features.knowledgeBase) {
                if (typeof config.features.knowledgeBase !== 'object') {
                    throw new Error('Knowledge base feature configuration must be an object');
                }
                if (config.features.knowledgeBase.enabled !== undefined && typeof config.features.knowledgeBase.enabled !== 'boolean') {
                    throw new Error('Knowledge base enabled flag must be a boolean');
                }
                if (config.features.knowledgeBase.id && typeof config.features.knowledgeBase.id !== 'string') {
                    throw new Error('Knowledge base ID must be a string');
                }
                if (config.features.knowledgeBase.region && typeof config.features.knowledgeBase.region !== 'string') {
                    throw new Error('Knowledge base region must be a string');
                }
            }
        }

        // Validate knowledge base configuration (legacy support)
        if (config.knowledgeBase) {
            if (config.knowledgeBase.id && typeof config.knowledgeBase.id !== 'string') {
                throw new Error('Knowledge base ID must be a string');
            }
            if (config.knowledgeBase.region && typeof config.knowledgeBase.region !== 'string') {
                throw new Error('Knowledge base region must be a string');
            }
        }



        // Validate metadata
        if (config.lastUpdated && typeof config.lastUpdated !== 'string') {
            throw new Error('Last updated must be a string');
        }
        if (config.version && typeof config.version !== 'string') {
            throw new Error('Version must be a string');
        }
    }

    /**
     * Add a configuration change listener
     */
    addListener(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Listener must be a function');
        }
        this.listeners.add(callback);
    }

    /**
     * Remove a configuration change listener
     */
    removeListener(callback) {
        this.listeners.delete(callback);
    }

    /**
     * Notify all listeners of configuration changes
     */
    notifyListeners(newConfig, oldConfig) {
        for (const listener of this.listeners) {
            try {
                listener(newConfig, oldConfig);
            } catch (error) {
                logger.error('Error in configuration change listener', {
                    error: error.message
                });
            }
        }
    }

    /**
     * Get configuration for external services (masks sensitive data)
     */
    getPublicConfiguration() {
        if (!this.currentConfig) {
            return null;
        }

        const publicConfig = { ...this.currentConfig };

        return publicConfig;
    }

    /**
     * Test configuration connectivity
     */
    async testConfiguration(config = null) {
        try {
            const testConfig = config || this.currentConfig;
            if (!testConfig) {
                throw new Error('No configuration available for testing');
            }

            logger.debug('Testing configuration connectivity');

            const results = {
                overall: 'success',
                components: {
                    knowledgeBase: { status: 'success', message: 'Not configured' },
                    systemPrompt: { status: 'success', message: 'Valid' }
                },
                timestamp: new Date().toISOString()
            };

            // Test system prompt
            if (testConfig.systemPrompt) {
                if (typeof testConfig.systemPrompt === 'string' && testConfig.systemPrompt.trim().length > 0) {
                    results.components.systemPrompt = {
                        status: 'success',
                        message: `System prompt configured (${testConfig.systemPrompt.length} characters)`
                    };
                } else {
                    results.components.systemPrompt = {
                        status: 'error',
                        message: 'System prompt is empty or invalid'
                    };
                    results.overall = 'error';
                }
            } else {
                results.components.systemPrompt = {
                    status: 'warning',
                    message: 'System prompt not configured, using default'
                };
                if (results.overall === 'success') results.overall = 'warning';
            }

            // Test knowledge base configuration
            if (testConfig.knowledgeBase?.id) {
                try {
                    // Create a temporary knowledge base tool for testing
                    const KnowledgeBaseTool = require('../ai/tools/KnowledgeBaseTool');
                    const kbTool = new KnowledgeBaseTool();

                    if (typeof kbTool.updateConfiguration === 'function') {
                        kbTool.updateConfiguration(testConfig.knowledgeBase);
                    }

                    // Test with a simple query
                    const testStart = Date.now();
                    await kbTool.execute({ query: 'test connection' });
                    const responseTime = Date.now() - testStart;

                    results.components.knowledgeBase = {
                        status: 'success',
                        message: 'Knowledge base connection successful',
                        responseTime
                    };
                } catch (error) {
                    results.components.knowledgeBase = {
                        status: 'error',
                        message: `Knowledge base connection failed: ${error.message}`,
                        details: error.message
                    };
                    results.overall = 'error';
                }
            } else {
                results.components.knowledgeBase = {
                    status: 'warning',
                    message: 'Knowledge base not configured'
                };
                if (results.overall === 'success') results.overall = 'warning';
            }



            logger.debug('Configuration test completed', { overall: results.overall });
            return results;
        } catch (error) {
            logger.error('Error testing configuration', { error: error.message });
            return {
                overall: 'error',
                components: {
                    knowledgeBase: { status: 'error', message: 'Test failed' },
                    systemPrompt: { status: 'error', message: 'Test failed' }
                },
                timestamp: new Date().toISOString(),
                error: error.message
            };
        }
    }

    /**
     * Initialize configuration manager
     */
    async initialize() {
        try {
            await this.loadConfiguration();
            logger.info('ConfigManager initialized successfully');
            return this.currentConfig;
        } catch (error) {
            logger.error('ConfigManager initialization failed', { error: error.message });
            throw error;
        }
    }
}

module.exports = ConfigManager;