'use strict';

const { BedrockAgentRuntimeClient, RetrieveCommand } = require('@aws-sdk/client-bedrock-agent-runtime');
const { getLogger } = require('../../utils/logger');

const logger = getLogger('knowledge-base');

class KnowledgeBaseTool {
    constructor(config = null) {
        this.region = config?.region || process.env.AWS_REGION || 'us-east-1';
        this.knowledgeBaseId = config?.id || process.env.KNOWLEDGE_BASE_ID;

        this.client = new BedrockAgentRuntimeClient({
            region: this.region
        });

        if (!this.knowledgeBaseId) {
            logger.warn('Knowledge base ID not provided - tool will not be functional until configured');
        }
    }

    getToolSpec() {
        return {
            toolSpec: {
                name: 'query_knowledge_base',
                description: 'Search the knowledge base for relevant information based on a query',
                inputSchema: {
                    json: JSON.stringify({
                        type: 'object',
                        properties: {
                            query: {
                                type: 'string',
                                description: 'The search query to find relevant information'
                            }
                        },
                        required: ['query']
                    })
                }
            }
        };
    }

    async execute(input) {
        try {
            // Validate configuration before executing
            if (!this.isConfigured()) {
                throw new Error('Knowledge base tool is not properly configured');
            }

            const { query } = input;

            logger.debug('Querying knowledge base', {
                knowledgeBaseId: this.knowledgeBaseId,
                query
            });

            const command = new RetrieveCommand({
                knowledgeBaseId: this.knowledgeBaseId,
                retrievalQuery: {
                    text: query
                },
                retrievalConfiguration: {
                    vectorSearchConfiguration: {
                        numberOfResults: 5
                    }
                }
            });

            const response = await this.client.send(command);

            const results = response.retrievalResults?.map(result => ({
                content: result.content?.text,
                score: result.score,
                source: result.location?.s3Location?.uri || result.location?.webLocation?.url
            })) || [];

            logger.debug('Knowledge base query completed', {
                resultsCount: results.length
            });

            return {
                results,
                query
            };
        } catch (error) {
            logger.error('Knowledge base query failed', {
                error: error.message,
                knowledgeBaseId: this.knowledgeBaseId
            });
            throw error;
        }
    }

    /**
     * Check if the tool is properly configured
     */
    isConfigured() {
        return !!(this.knowledgeBaseId && this.client);
    }

    /**
     * Get current configuration
     */
    getConfiguration() {
        return {
            id: this.knowledgeBaseId,
            region: this.region,
            configured: this.isConfigured()
        };
    }

    /**
     * Update configuration for the knowledge base tool
     */
    async updateConfiguration(config) {
        try {
            logger.debug('Updating knowledge base configuration', { config });

            const previousKnowledgeBaseId = this.knowledgeBaseId;
            const previousRegion = this.region;

            // Update knowledge base ID
            if (config?.id) {
                this.knowledgeBaseId = config.id;
            }

            // Update region and recreate client if changed
            if (config?.region && config.region !== this.region) {
                this.region = config.region;
                this.client = new BedrockAgentRuntimeClient({
                    region: this.region
                });
                logger.debug('Recreated Bedrock client with new region', { region: this.region });
            }

            // Validate configuration
            if (!this.knowledgeBaseId) {
                throw new Error('Knowledge base ID is required');
            }

            logger.info('Knowledge base configuration updated', {
                knowledgeBaseId: this.knowledgeBaseId,
                region: this.region,
                changed: {
                    knowledgeBaseId: previousKnowledgeBaseId !== this.knowledgeBaseId,
                    region: previousRegion !== this.region
                }
            });

            return {
                success: true,
                message: 'Knowledge base configuration updated successfully'
            };
        } catch (error) {
            logger.error('Error updating knowledge base configuration', {
                error: error.message
            });
            throw error;
        }
    }

    /**
     * Test knowledge base connectivity
     */
    async testConnection() {
        try {
            logger.debug('Testing knowledge base connection', {
                knowledgeBaseId: this.knowledgeBaseId,
                region: this.region
            });

            // Check if configuration is valid
            if (!this.knowledgeBaseId) {
                return {
                    success: false,
                    message: 'Knowledge base ID is not configured'
                };
            }

            const startTime = Date.now();

            // Perform a lightweight test query
            const command = new RetrieveCommand({
                knowledgeBaseId: this.knowledgeBaseId,
                retrievalQuery: {
                    text: 'test'
                },
                retrievalConfiguration: {
                    vectorSearchConfiguration: {
                        numberOfResults: 1
                    }
                }
            });

            const response = await this.client.send(command);
            const responseTime = Date.now() - startTime;

            logger.debug('Knowledge base connection test successful', {
                responseTime,
                resultsCount: response.retrievalResults?.length || 0
            });

            return {
                success: true,
                message: 'Knowledge base connection successful',
                details: {
                    knowledgeBaseId: this.knowledgeBaseId,
                    region: this.region,
                    responseTime,
                    resultsCount: response.retrievalResults?.length || 0
                }
            };
        } catch (error) {
            logger.error('Knowledge base connection test failed', {
                error: error.message,
                knowledgeBaseId: this.knowledgeBaseId,
                region: this.region
            });

            // Provide more specific error messages
            let message = error.message;
            if (error.name === 'ResourceNotFoundException') {
                message = `Knowledge base '${this.knowledgeBaseId}' not found in region '${this.region}'`;
            } else if (error.name === 'AccessDeniedException') {
                message = 'Access denied - check AWS credentials and permissions';
            } else if (error.name === 'ValidationException') {
                message = 'Invalid knowledge base ID format';
            }

            return {
                success: false,
                message,
                details: {
                    knowledgeBaseId: this.knowledgeBaseId,
                    region: this.region,
                    errorType: error.name
                }
            };
        }
    }
}

module.exports = KnowledgeBaseTool;
