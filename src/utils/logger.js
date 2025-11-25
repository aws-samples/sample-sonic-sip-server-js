'use strict';

const log4js = require('log4js');
const path = require('path');
const fs = require('fs');

// Ensure logs directory exists
const logsDir = path.join(process.env.OUTPUT_PATH || 'output', 'logs');

if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
}

// Configure log4js
log4js.configure({
    appenders: {
        // Console appender with color
        console: {
            type: 'console',
            layout: {
                type: 'pattern',
                pattern: '%[[%d{ISO8601}] [%p] %c (%f{1}:%l) -%] %m'
            }
        },

        // Main application log file (includes all levels)
        app: {
            type: 'dateFile',
            filename: path.join(logsDir, 'app.log'),
            pattern: '.yyyy-MM-dd',
            compress: true,
            numBackups: 7,
            keepFileExt: true,
            layout: {
                type: 'pattern',
                pattern: '[%d{ISO8601}] [%p] %c (%f{1}:%l) - %m'
            }
        },

        // SIP protocol specific logs
        sip: {
            type: 'dateFile',
            filename: path.join(logsDir, 'sip.log'),
            pattern: '.yyyy-MM-dd',
            compress: true,
            numBackups: 7,
            keepFileExt: true,
            layout: {
                type: 'pattern',
                pattern: '[%d{ISO8601}] [%p] %c (%f{1}:%l) - %m'
            }
        },

        // Audio processing logs
        audio: {
            type: 'dateFile',
            filename: path.join(logsDir, 'audio.log'),
            pattern: '.yyyy-MM-dd',
            compress: true,
            numBackups: 7,
            keepFileExt: true,
            layout: {
                type: 'pattern',
                pattern: '[%d{ISO8601}] [%p] %c (%f{1}:%l) - %m'
            }
        },

        // RTP processing logs
        rtpSend: {
            type: 'dateFile',
            filename: path.join(logsDir, 'rtp_send.log'),
            pattern: '.yyyy-MM-dd',
            compress: true,
            numBackups: 7,
            keepFileExt: true,
            layout: {
                type: 'pattern',
                pattern: '[%d{ISO8601}] [%p] %c (%f{1}:%l) - %m'
            }
        },
        rtpReceive: {
            type: 'dateFile',
            filename: path.join(logsDir, 'rtp_receive.log'),
            pattern: '.yyyy-MM-dd',
            compress: true,
            numBackups: 7,
            keepFileExt: true,
            layout: {
                type: 'pattern',
                pattern: '[%d{ISO8601}] [%p] %c (%f{1}:%l) - %m'
            }
        }

    },
    categories: {
        // Default category - goes to console and app file
        default: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // Application logs
        app: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // SIP protocol logs
        sip: {
            appenders: ['console', 'app', 'sip'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // Codec negotiation logs
        codec: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'info',
            enableCallStack: true
        },

        // Audio processing logs
        audio: {
            appenders: ['console', 'app', 'audio'],
            level: process.env.LOG_LEVEL || 'info',
            enableCallStack: true
        },

        // RTP packet logs
        rtpSend: {
            appenders: ['console', 'rtpSend'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // RTP packet logs
        rtpReceive: {
            appenders: ['rtpReceive'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // AI provider logs
        ai: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // Session management logs
        session: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // Meeting management logs
        meeting: {
            appenders: ['console', 'app'],
            level: process.env.LOG_LEVEL || 'debug',
            enableCallStack: true
        },

        // Test logs
        test: {
            appenders: ['console'],
            level: 'info'
        }
    }
});

function getLogger(category) {
    return log4js.getLogger(category || 'default');
}

// Export both the getLogger function and log4js for shutdown
module.exports = {
    getLogger,
    shutdown: (cb) => log4js.shutdown(cb)
};
