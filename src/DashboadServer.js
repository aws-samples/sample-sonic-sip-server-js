'use strict';

const path = require('path');
const { readdir, readFile, stat } = require('fs/promises');
const express = require('express');
const { getLogger } = require('./utils/logger');
const BedrockCallAnalyzer = require('./analyzer/BedrockCallAnalyzer');
const { FILE_PATTERNS, TRANSCRIPT_PARSING } = require('./configs');

class DashboardServer {
    constructor() {
        this.artifactsPath = path.resolve('./output');
        this.logger = getLogger('DashboardServer');
        this.app = express();
        this.analyzer = new BedrockCallAnalyzer();
        this.setupMiddleware();
        this.setupRoutes();
    }

    setupMiddleware() {
        this.logger.info('Setting up middleware');
        this.app.use(express.json());
        this.app.use(express.static(path.join(__dirname, '../dashboard/dist')));
        this.app.use('/output', express.static(this.artifactsPath));
    }

    setupRoutes() {
        this.logger.info('Setting up routes');

        this.app.get('/api/meetings', async (req, res) => {
            this.logger.info('Received request for /api/meetings');
            try {
                this.logger.debug(`Scanning output path: ${this.artifactsPath}`);
                this.logger.debug(`Path exists: ${require('fs').existsSync(this.artifactsPath)}`);

                const entries = await readdir(this.artifactsPath, { withFileTypes: true });
                this.logger.debug(`Found ${entries.length} entries: ${entries.map(e => e.name).join(', ')}`);
                const meetings = [];

                for (const entry of entries) {
                    this.logger.debug(`Processing entry: ${entry.name}, isDirectory: ${entry.isDirectory()}`);
                    if (entry.isDirectory()) {
                        const meetingPath = path.join(this.artifactsPath, entry.name);
                        this.logger.debug(`Checking meeting directory: ${meetingPath}`);

                        try {
                            const files = await readdir(meetingPath);
                            this.logger.debug(`Files in ${entry.name}: ${files.join(', ')}`);

                            const hasMetadata = files.some((f) => f.endsWith(FILE_PATTERNS.METADATA_SUFFIX));
                            const hasTranscripts = files.includes(FILE_PATTERNS.TRANSCRIPTS_FILENAME);
                            const hasAudio = files.some((f) => f.endsWith(FILE_PATTERNS.RECORDING_SUFFIX));

                            this.logger.debug(`${entry.name} - hasMetadata: ${hasMetadata}, hasTranscripts: ${hasTranscripts}, hasAudio: ${hasAudio}`);

                            if (hasMetadata && hasTranscripts && hasAudio) {
                                this.logger.debug(`Processing meeting directory: ${entry.name}`);

                                const metadataFile = files.find((f) => f.endsWith(FILE_PATTERNS.METADATA_SUFFIX));
                                this.logger.debug(`Found metadata file: ${metadataFile}`);

                                const metadataPath = path.join(meetingPath, metadataFile);
                                const metadataContent = await readFile(metadataPath, 'utf-8');
                                const metadata = JSON.parse(metadataContent);

                                const transcriptsPath = path.join(meetingPath, FILE_PATTERNS.TRANSCRIPTS_FILENAME);
                                const transcriptsContent = await readFile(transcriptsPath, 'utf-8');
                                const { transcripts, meetingStartTime } = this.parseTranscripts(transcriptsContent);

                                const audioFile = files.find((f) => f.endsWith(FILE_PATTERNS.RECORDING_SUFFIX));

                                meetings.push({
                                    id: entry.name,
                                    path: `/output/${entry.name}`,
                                    metadata: {
                                        ...metadata,
                                        meetingStartTime
                                    },
                                    transcripts,
                                    audioFile: `/output/${entry.name}/${audioFile}`
                                });

                                this.logger.debug(`Successfully processed meeting: ${entry.name}`);
                            } else {
                                this.logger.debug(`Skipping ${entry.name} - missing required files`);
                            }
                        } catch (error) {
                            this.logger.warn(`Failed to process meeting directory ${entry.name}:`, error.message);
                            this.logger.debug(`Full error for ${entry.name}:`, error);
                        }
                    }
                }

                this.logger.info(`Found ${meetings.length} meetings`);
                res.json(meetings);
            } catch (error) {
                this.logger.error('Error scanning meetings:', error);
                res.status(500).json({ error: 'Failed to scan meetings' });
            }
        });


        // API endpoint to analyze call with Bedrock
        this.app.post('/api/analyze-call', async (req, res) => {
            try {
                const { meetingId, analysisType = 'summary' } = req.body;

                if (!meetingId) {
                    return res.status(400).json({ error: 'Meeting ID is required' });
                }

                // Find the meeting data
                const meetingPath = path.join(this.artifactsPath, meetingId);

                try {
                    // Check if meeting directory exists
                    await stat(meetingPath);

                    // Load meeting files
                    const files = await readdir(meetingPath);
                    const metadataFile = files.find(f => f.endsWith(FILE_PATTERNS.METADATA_SUFFIX));
                    const hasTranscripts = files.includes(FILE_PATTERNS.TRANSCRIPTS_FILENAME);

                    if (!metadataFile || !hasTranscripts) {
                        this.logger.warn(`Meeting files missing for ${meetingId}: metadata=${!!metadataFile}, transcripts=${hasTranscripts}`, {
                            meetingId,
                            availableFiles: files,
                            missingMetadata: !metadataFile,
                            missingTranscripts: !hasTranscripts
                        });
                        return res.status(404).json({ error: 'Meeting files not found' });
                    }

                    // Load metadata
                    const metadataPath = path.join(meetingPath, metadataFile);
                    const metadataContent = await readFile(metadataPath, 'utf-8');
                    const metadata = JSON.parse(metadataContent);

                    // Load transcripts
                    const transcriptsPath = path.join(meetingPath, FILE_PATTERNS.TRANSCRIPTS_FILENAME);
                    const transcriptsContent = await readFile(transcriptsPath, 'utf-8');
                    const { transcripts } = this.parseTranscripts(transcriptsContent);

                    // Convert transcript timestamps back to objects for analysis
                    const transcriptsForAnalysis = transcripts.map(t => ({
                        ...t,
                        timestamp: new Date(t.timestamp)
                    }));

                    // Analyze with Bedrock
                    this.logger.info(`Analyzing call ${meetingId} with type: ${analysisType}`);
                    const analysisResults = await this.analyzer.analyzeCall(transcriptsForAnalysis, metadata, analysisType);

                    res.json({
                        meetingId,
                        analysisType,
                        results: analysisResults,
                        analyzedAt: new Date().toISOString()
                    });

                } catch (fileError) {
                    this.logger.error('File access error:', fileError);
                    return res.status(404).json({ error: 'Meeting not found' });
                }

            } catch (error) {
                this.logger.error('Analysis error:', error);
                res.status(500).json({
                    error: 'Failed to analyze call',
                    details: error.message
                });
            }
        });

        // Configuration API endpoints
        this.app.get('/api/config', async (req, res) => {
            try {
                const ConfigManager = require('./core/ConfigManager');
                const configManager = new ConfigManager();
                const config = await configManager.loadConfiguration();
                res.json(config);
            } catch (error) {
                this.logger.error('Error retrieving configuration:', error);
                res.status(500).json({
                    error: 'Failed to retrieve configuration',
                    details: error.message
                });
            }
        });

        this.app.post('/api/config', async (req, res) => {
            try {
                const updates = req.body;
                if (!updates || typeof updates !== 'object') {
                    return res.status(400).json({ error: 'Configuration updates must be an object' });
                }

                const ConfigManager = require('./core/ConfigManager');
                const configManager = new ConfigManager();
                await configManager.loadConfiguration();
                const updatedConfig = await configManager.updateConfiguration(updates);

                res.json({
                    success: true,
                    message: 'Configuration updated successfully',
                    config: updatedConfig
                });
            } catch (error) {
                this.logger.error('Error updating configuration:', error);
                res.status(500).json({
                    error: 'Failed to update configuration',
                    details: error.message
                });
            }
        });

        this.app.post('/api/config/test', async (req, res) => {
            try {
                const testConfig = req.body;
                const ConfigManager = require('./core/ConfigManager');
                const configManager = new ConfigManager();

                let configToTest;
                if (testConfig && Object.keys(testConfig).length > 0) {
                    configToTest = testConfig;
                } else {
                    configToTest = await configManager.loadConfiguration();
                }

                const testResults = await configManager.testConfiguration(configToTest);
                res.json(testResults);
            } catch (error) {
                this.logger.error('Error testing configuration:', error);
                res.status(500).json({
                    error: 'Failed to test configuration',
                    details: error.message
                });
            }
        });
    }

    parseTranscripts(transcriptText) {
        const entries = [];
        const lines = transcriptText.split('\n');
        let meetingStartTime = null;

        for (const line of lines) {
            if (line.startsWith(TRANSCRIPT_PARSING.STARTED_AT_PREFIX)) {
                const startTimeMatch = line.match(TRANSCRIPT_PARSING.STARTED_AT_PATTERN);

                if (startTimeMatch) {
                    meetingStartTime = new Date(startTimeMatch[1]).toISOString();
                }
                continue;
            }

            const match = line.match(TRANSCRIPT_PARSING.TRANSCRIPT_LINE_PATTERN);

            if (match) {
                const [, timestampStr, username, text] = match;

                try {
                    const timestamp = new Date(timestampStr);
                    const interrupted = text.includes(TRANSCRIPT_PARSING.INTERRUPTED_MARKER);

                    entries.push({
                        timestamp,
                        username,
                        text: interrupted ? TRANSCRIPT_PARSING.INTERRUPTED_TEXT : text,
                        interrupted
                    });
                } catch {
                    this.logger.debug(`Failed to parse transcript line: ${line}`);
                }
            }
        }

        return { transcripts: entries, meetingStartTime };
    }

    async start() {
        return new Promise((resolve) => {
            const port = process.env.HTTP_PORT;
            const host = process.env.SIP_IP;

            this.server = this.app.listen(port, () => {
                this.logger.info(`Dashboard server running on http://${host}:${port}`);
                this.logger.info(`Serving static files from: ${path.join(__dirname, '../dist')}`);
                this.logger.info(`Serving output files from: ${this.artifactsPath}`);
                resolve();
            });
        });
    }

    async close() {
        return new Promise((resolve) => {
            if (this.server) {
                this.logger.info('Shutting down dashboard server');
                this.server.close(() => {
                    this.logger.info('Dashboard server closed');
                    resolve();
                });
            } else {
                resolve();
            }
        });
    }
}

module.exports = DashboardServer;
