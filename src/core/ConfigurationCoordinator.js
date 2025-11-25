'use strict';

const { getLogger } = require('../utils/logger');
const { getConfigManager } = require('./configManagerSingleton');

const logger = getLogger('config-coordinator');

class ConfigurationCoordinator {
    constructor() {
        this.configManager = getConfigManager();
        this.aiProviders = new Set();
        this.toolManagers = new Set();
        this.isInitialized = false;
    }

    /**
     * Initialize the configuration coordinator
     */
    async initialize() {
        try {
            logger.debug('Initializing configuration coordinator');

            // Initialize config manager
            await this.configManager.initialize();

            // Listen for configuration changes
            this.configManager.addListener(this.handleConfigurationChange.bind(this));

            this.isInitialized = true;
            logger.info('Configuration coordinator initialized successfully');
        } catch (error) {
            logger.error('Configuration coordinator initialization failed', {
                error: error.message
            });
            throw error;
        }
    }

    /**
     * Register an AI provider for configuration updates
     */
    async registerAIProvider(provider) {
        if (!provider) {
            throw new Error('AI provider is required');
        }

        this.aiProviders.add(provider);

        // Apply current configuration to the newly registered provider
        try {
            const currentConfig = this.getConfiguration();
            if (currentConfig) {
                await this.updateAIProvider(provider, currentConfig, null);
                logger.debug('Applied current configuration to newly registered AI provider');
            }
        } catch (error) {
            logger.warn('Failed to apply current configuration to AI provider', {
                error: error.message
            });
        }

        logger.debug('AI provider registered for configuration updates');
    }

    /**
     * Unregister an AI provider
     */
    unregisterAIProvider(provider) {
        this.aiProviders.delete(provider);
        logger.debug('AI provider unregistered from configuration updates');
    }

    /**
     * Register a tool manager for configuration updates
     */
    registerToolManager(toolManager) {
        if (!toolManager) {
            throw new Error('Tool manager is required');
        }

        this.toolManagers.add(toolManager);
        logger.debug('Tool manager registered for configuration updates');
    }

    /**
     * Unregister a tool manager
     */
    unregisterToolManager(toolManager) {
        this.toolManagers.delete(toolManager);
        logger.debug('Tool manager unregistered from configuration updates');
    }

    /**
     * Handle configuration changes and update all registered components
     */
    async handleConfigurationChange(newConfig, oldConfig) {
        try {
            logger.info('Handling configuration change', {
                timestamp: newConfig.lastUpdated
            });

            const updatePromises = [];

            // Update AI providers
            for (const provider of this.aiProviders) {
                updatePromises.push(this.updateAIProvider(provider, newConfig, oldConfig));
            }

            // Update tool managers
            for (const toolManager of this.toolManagers) {
                updatePromises.push(this.updateToolManager(toolManager, newConfig, oldConfig));
            }

            // Wait for all updates to complete
            await Promise.all(updatePromises);

            logger.info('Configuration change handled successfully', {
                providersUpdated: this.aiProviders.size,
                toolManagersUpdated: this.toolManagers.size
            });
        } catch (error) {
            logger.error('Error handling configuration change', {
                error: error.message
            });
            throw error;
        }
    }

    /**
     * Update an AI provider with new configuration
     */
    async updateAIProvider(provider, newConfig, oldConfig) {
        try {
            // Update system prompt if it changed
            if (newConfig.systemPrompt !== oldConfig?.systemPrompt) {
                if (typeof provider.updateSystemPrompt === 'function') {
                    provider.updateSystemPrompt(newConfig.systemPrompt);
                    logger.debug('Updated AI provider system prompt');
                }
            }

            // Update tool manager if provider has one
            if (provider.toolManager && typeof provider.updateToolManager === 'function') {
                await provider.updateToolManager(newConfig);
                logger.debug('Updated AI provider tool manager');
            }
        } catch (error) {
            logger.error('Error updating AI provider', { error: error.message });
            throw error;
        }
    }

    /**
     * Update a tool manager with new configuration
     */
    async updateToolManager(toolManager, newConfig, oldConfig) {
        try {
            if (typeof toolManager.updateConfiguration === 'function') {
                await toolManager.updateConfiguration(newConfig);
                logger.debug('Updated tool manager configuration');
            }
        } catch (error) {
            logger.error('Error updating tool manager', { error: error.message });
            throw error;
        }
    }

    /**
     * Get current configuration
     */
    getConfiguration() {
        return this.configManager.getConfiguration();
    }

    /**
     * Get public configuration (with sensitive data masked)
     */
    getPublicConfiguration() {
        return this.configManager.getPublicConfiguration();
    }

    /**
     * Update configuration
     */
    async updateConfiguration(updates) {
        return await this.configManager.updateConfiguration(updates);
    }

    /**
     * Test configuration
     */
    async testConfiguration(config = null) {
        return await this.configManager.testConfiguration(config);
    }

    /**
     * Apply configuration to environment variables for compatibility
     */
    applyConfigurationToEnvironment(config) {
        try {
            logger.debug('Applying configuration to environment variables');

            // Update feature flag environment variables
            if (config.features?.knowledgeBase?.enabled !== undefined) {
                process.env.ENABLE_KNOWLEDGE_BASE = config.features.knowledgeBase.enabled.toString();
            }

            // Update knowledge base environment variables from feature flags (preferred)
            if (config.features?.knowledgeBase) {
                if (config.features.knowledgeBase.id) {
                    process.env.KNOWLEDGE_BASE_ID = config.features.knowledgeBase.id;
                } else {
                    delete process.env.KNOWLEDGE_BASE_ID;
                }

                if (config.features.knowledgeBase.region) {
                    process.env.AWS_REGION = config.features.knowledgeBase.region;
                }
            } else if (config.knowledgeBase) {
                // Fallback to legacy knowledge base configuration
                if (config.knowledgeBase.id) {
                    process.env.KNOWLEDGE_BASE_ID = config.knowledgeBase.id;
                } else {
                    delete process.env.KNOWLEDGE_BASE_ID;
                }

                if (config.knowledgeBase.region) {
                    process.env.AWS_REGION = config.knowledgeBase.region;
                }
            }

            logger.debug('Configuration applied to environment variables successfully');
        } catch (error) {
            logger.error('Error applying configuration to environment', {
                error: error.message
            });
            throw error;
        }
    }

    /**
     * Initialize configuration from current state
     */
    async initializeFromCurrentConfig() {
        try {
            const config = this.getConfiguration();
            if (config) {
                this.applyConfigurationToEnvironment(config);
                logger.info('Configuration initialized from current state');
            }
        } catch (error) {
            logger.error('Error initializing from current config', {
                error: error.message
            });
            throw error;
        }
    }
}

// Create singleton instance
let coordinatorInstance = null;

/**
 * Get the singleton ConfigurationCoordinator instance
 */
function getConfigurationCoordinator() {
    if (!coordinatorInstance) {
        coordinatorInstance = new ConfigurationCoordinator();
    }
    return coordinatorInstance;
}

/**
 * Initialize the configuration coordinator
 */
async function initializeConfigurationCoordinator() {
    const coordinator = getConfigurationCoordinator();
    await coordinator.initialize();
    return coordinator;
}

module.exports = {
    ConfigurationCoordinator,
    getConfigurationCoordinator,
    initializeConfigurationCoordinator
};