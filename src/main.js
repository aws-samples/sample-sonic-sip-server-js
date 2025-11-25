'use strict';

const SIPServer = require('./sip/SIPServer');
const DashboardServer = require('./DashboadServer');
const { getLogger, shutdown } = require('./utils/logger');
const { initializeConfigurationCoordinator } = require('./core/ConfigurationCoordinator');

require('dotenv').config({
    path: '.env'
});

const logger = getLogger('app');

const sipServer = new SIPServer();
const dashboardServer = new DashboardServer();

(async () => {
    try {
        // Initialize configuration management first
        logger.info('Initializing configuration management...');
        const configCoordinator = await initializeConfigurationCoordinator();

        // Apply configuration to environment variables for compatibility
        await configCoordinator.initializeFromCurrentConfig();

        logger.info('Configuration management initialized successfully');

        // Start servers with configuration loaded
        await sipServer.start();
        await dashboardServer.start();
    } catch (error) {
        logger.error('Failed to start servers:', error);
        process.exit(1);
    }
})();

process.on('SIGINT', async () => {
    logger.info('\nShutting down...');
    await sipServer.close();
    await dashboardServer.close();

    shutdown(() => {
        process.exit(0);
    });
});
