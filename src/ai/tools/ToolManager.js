'use strict';

const KnowledgeBaseTool = require('./KnowledgeBaseTool');
const { getLogger } = require('../../utils/logger');

const logger = getLogger('tool-manager');

class ToolManager {
    constructor(featureFlags = {}) {
        this.tools = new Map();
        this.currentConfig = null;
        this.featureFlags = featureFlags;
        this.loadTools();
    }

    loadTools(featureFlags = null) {
        try {
            const flags = featureFlags || this.featureFlags;

            // Load knowledge base tool if feature is enabled and configured
            const knowledgeBaseEnabled = flags?.knowledgeBase !== false; // Default to true for backward compatibility
            if (knowledgeBaseEnabled && process.env.KNOWLEDGE_BASE_ID) {
                const kbTool = new KnowledgeBaseTool();
                this.tools.set('query_knowledge_base', kbTool);
                logger.info('Loaded knowledge base tool');
            } else if (!knowledgeBaseEnabled) {
                logger.info('Knowledge base tool disabled by feature flag');
            }

        } catch (error) {
            logger.error('Error loading tools', { error: error.message });
        }
    }

    getToolSpecs() {
        const specs = [];

        // Knowledge base tool
        if (this.tools.has('query_knowledge_base')) {
            specs.push(this.tools.get('query_knowledge_base').getToolSpec());
        }

        return specs;
    }

    async executeTool(toolName, input) {
        let tool = this.tools.get(toolName);

        if (!tool) {
            throw new Error(`Tool '${toolName}' not found`);
        }

        // Handle different tool methods
        switch (toolName) {
            case 'query_knowledge_base':
                return await tool.execute(input);
            default:
                throw new Error(`Unknown tool method for '${toolName}'`);
        }
    }

    hasTool(toolName) {
        return this.tools.has(toolName);
    }

    getAvailableTools() {
        const tools = [];
        if (this.tools.has('query_knowledge_base')) tools.push('query_knowledge_base');
        return tools;
    }

    /**
     * Reinitialize tools with new configuration
     * Performs selective reinitialization based on configuration changes
     */
    async reinitialize(config) {
        try {
            logger.info('Reinitializing tools with new configuration');

            const previousConfig = this.currentConfig || {};
            this.currentConfig = config;

            // Determine which tools need reinitialization
            const needsKnowledgeBaseUpdate = this._configChanged(
                previousConfig.knowledgeBase,
                config?.knowledgeBase
            ) || this._featureFlagChanged(
                previousConfig.features?.knowledgeBase?.enabled,
                config?.features?.knowledgeBase?.enabled
            );

            // Selectively reinitialize tools
            if (needsKnowledgeBaseUpdate) {
                await this._reinitializeKnowledgeBaseTool(config);
            }

            logger.info('Tools reinitialized successfully', {
                toolCount: this.tools.size,
                availableTools: this.getAvailableTools(),
                knowledgeBaseUpdated: needsKnowledgeBaseUpdate
            });
        } catch (error) {
            logger.error('Error reinitializing tools', { error: error.message });
            throw error;
        }
    }

    /**
     * Load tools with specific configuration
     */
    loadToolsWithConfig(config) {
        try {
            // Check if knowledge base feature is enabled
            const knowledgeBaseEnabled = config?.features?.knowledgeBase?.enabled !== false;

            // Load knowledge base tool if feature is enabled and configured
            if (knowledgeBaseEnabled && config?.knowledgeBase?.id) {
                const kbTool = new KnowledgeBaseTool();
                if (typeof kbTool.updateConfiguration === 'function') {
                    kbTool.updateConfiguration(config.knowledgeBase);
                }
                this.tools.set('query_knowledge_base', kbTool);
                logger.info('Loaded knowledge base tool with configuration');
            } else if (!knowledgeBaseEnabled) {
                logger.info('Knowledge base tool disabled by feature flag');
                // Remove tool if it was previously loaded
                if (this.tools.has('query_knowledge_base')) {
                    this.tools.delete('query_knowledge_base');
                    logger.info('Removed knowledge base tool due to feature flag');
                }
            }

        } catch (error) {
            logger.error('Error loading tools with configuration', { error: error.message });
            throw error;
        }
    }

    /**
     * Update configuration for existing tools
     */
    async updateConfiguration(config) {
        try {
            logger.debug('Updating tool configuration');

            this.currentConfig = config;

            // Check if knowledge base feature is enabled
            const knowledgeBaseEnabled = config?.features?.knowledgeBase?.enabled !== false;

            if (knowledgeBaseEnabled) {
                // Update knowledge base tool if it exists and configuration changed
                if (this.tools.has('query_knowledge_base')) {
                    const kbTool = this.tools.get('query_knowledge_base');
                    if (typeof kbTool.updateConfiguration === 'function') {
                        await kbTool.updateConfiguration(config.knowledgeBase);
                    }
                } else if (config?.knowledgeBase?.id) {
                    // Add knowledge base tool if configuration is now available
                    const kbTool = new KnowledgeBaseTool();
                    if (typeof kbTool.updateConfiguration === 'function') {
                        await kbTool.updateConfiguration(config.knowledgeBase);
                    }
                    this.tools.set('query_knowledge_base', kbTool);
                    logger.info('Added knowledge base tool');
                }

                // Remove tools if configuration is no longer available
                if (!config?.knowledgeBase?.id && this.tools.has('query_knowledge_base')) {
                    this.tools.delete('query_knowledge_base');
                    logger.info('Removed knowledge base tool - no configuration');
                }
            } else {
                // Remove knowledge base tool if feature is disabled
                if (this.tools.has('query_knowledge_base')) {
                    this.tools.delete('query_knowledge_base');
                    logger.info('Removed knowledge base tool - feature disabled');
                }
            }

            logger.debug('Tool configuration updated successfully', {
                availableTools: this.getAvailableTools(),
                knowledgeBaseEnabled
            });
        } catch (error) {
            logger.error('Error updating tool configuration', { error: error.message });
            throw error;
        }
    }

    /**
     * Check if configuration has changed between two config objects
     */
    _configChanged(oldConfig, newConfig) {
        if (!oldConfig && !newConfig) return false;
        if (!oldConfig || !newConfig) return true;

        return JSON.stringify(oldConfig) !== JSON.stringify(newConfig);
    }

    /**
     * Check if feature flag has changed between two values
     */
    _featureFlagChanged(oldFlag, newFlag) {
        // Normalize undefined/null to false for comparison
        const oldValue = oldFlag !== false; // Default to true for backward compatibility
        const newValue = newFlag !== false; // Default to true for backward compatibility

        return oldValue !== newValue;
    }

    /**
     * Reinitialize knowledge base tool with new configuration
     */
    async _reinitializeKnowledgeBaseTool(config) {
        try {
            // Remove existing knowledge base tool
            if (this.tools.has('query_knowledge_base')) {
                this.tools.delete('query_knowledge_base');
                logger.debug('Removed existing knowledge base tool');
            }

            // Check if knowledge base feature is enabled
            const knowledgeBaseEnabled = config?.features?.knowledgeBase?.enabled !== false;

            // Add new knowledge base tool if feature is enabled and configured
            if (knowledgeBaseEnabled && config?.knowledgeBase?.id) {
                const kbTool = new KnowledgeBaseTool();
                if (typeof kbTool.updateConfiguration === 'function') {
                    await kbTool.updateConfiguration(config.knowledgeBase);
                }
                this.tools.set('query_knowledge_base', kbTool);
                logger.info('Reinitialized knowledge base tool');
            } else if (!knowledgeBaseEnabled) {
                logger.info('Knowledge base tool not reinitialized - feature disabled');
            } else {
                logger.info('Knowledge base tool not reinitialized - no configuration');
            }
        } catch (error) {
            logger.error('Error reinitializing knowledge base tool', { error: error.message });
            throw error;
        }
    }


}

module.exports = ToolManager;
