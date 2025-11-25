'use strict';

/**
 * CodecManager - Manages codec capabilities, priorities, and negotiation
 * Supports PCMU (G.711 μ-law) and PCMA (G.711 A-law) codecs only
 */

const { AUDIO_CONFIGS } = require('../configs');
const { getLogger } = require('../utils/logger');

const logger = getLogger('codec');


class CodecManager {
    constructor() {
        /*
         * Allow codec preferences to be overridden via environment variable
         * Format: CODEC_PREFERENCE=PCMA,PCMU (only PCMU and PCMA supported)
         */
        const codecPreference = process.env.CODEC_PREFERENCE || 'PCMU,PCMA';
        const preferredCodecs = codecPreference.split(',').map((c) => c.trim().toUpperCase());

        /*
         * Codec definitions with priorities (lower = higher priority)
         * We support PCMU and PCMA only
         */
        this.supportedCodecs = {
            PCMU: {
                payloadType: 0,
                name: 'PCMU',
                clockRate: AUDIO_CONFIGS.PCMU_RATE,
                channels: 1,
                priority: 1, // Default highest priority - most compatible
                ptime: 20,
                maxptime: 60,
                rtpmapName: `PCMU/${AUDIO_CONFIGS.PCMU_RATE}`
            },
            PCMA: {
                payloadType: 8,
                name: 'PCMA',
                clockRate: AUDIO_CONFIGS.PCMU_RATE,
                channels: 1,
                priority: 2, // Second priority
                ptime: 20,
                maxptime: 60,
                rtpmapName: `PCMA/${AUDIO_CONFIGS.PCMA_RATE}`
            }
        };

        // Apply custom priorities based on environment preference
        preferredCodecs.forEach((codecName, index) => {
            if (this.supportedCodecs[codecName]) {
                this.supportedCodecs[codecName].priority = index + 1;
            }
        });

        // Map payload types to codec names for quick lookup
        this.payloadTypeMap = {};
        for (const [codecName, config] of Object.entries(this.supportedCodecs)) {
            this.payloadTypeMap[config.payloadType] = codecName;
        }

        logger.info('CodecManager initialized with preferences:',
            Object.entries(this.supportedCodecs)
                .sort((a, b) => a[1].priority - b[1].priority)
                .map(([name, c]) => `${name}(priority:${c.priority})`)
                .join(', '));
    }

    /**
     * Parse SDP and extract offered codecs with their parameters
     */
    parseOfferedCodecs(sdp) {
        const offeredCodecs = [];

        // Extract media line
        const mediaMatch = sdp.match(/m=audio \d+ RTP\/AVP (.+)/);

        if (!mediaMatch) {
            logger.warn('No audio media line found in SDP');

            return offeredCodecs;
        }

        // Get payload types from media line
        const payloadTypes = mediaMatch[1].split(' ').map((pt) => pt.trim());

        // Parse rtpmap lines to get codec details
        const rtpmapLines = sdp.match(/a=rtpmap:(\d+) ([^/]+)\/(\d+)/g) || [];
        const rtpmapInfo = {};

        for (const line of rtpmapLines) {
            const match = line.match(/a=rtpmap:(\d+) ([^/]+)\/(\d+)/);

            if (match) {
                const pt = match[1];
                const codecName = match[2].toUpperCase();
                const clockRate = parseInt(match[3], 10);

                rtpmapInfo[pt] = { codecName, clockRate };
            }
        }

        // Extract ptime and maxptime (applies to all codecs)
        const ptimeMatch = sdp.match(/a=ptime:(\d+)/);
        const maxptimeMatch = sdp.match(/a=maxptime:(\d+)/);
        const ptime = ptimeMatch ? parseInt(ptimeMatch[1], 10) : 20;
        const maxptime = maxptimeMatch ? parseInt(maxptimeMatch[1], 10) : 60;

        // Build offered codec list - focus on PCMU/PCMA only
        for (const pt of payloadTypes) {
            const ptNum = parseInt(pt, 10);

            // Skip telephone-event and other non-audio codecs
            if (ptNum === 101 || ptNum === 13) { continue; }

            let codecInfo = null;

            // Check static payload types for G.711 codecs
            if (ptNum === 0) {
                // PCMU
                codecInfo = {
                    ...this.supportedCodecs.PCMU,
                    ptime,
                    maxptime
                };
            } else if (ptNum === 8) {
                // PCMA
                codecInfo = {
                    ...this.supportedCodecs.PCMA,
                    ptime,
                    maxptime
                };
            } else if (rtpmapInfo[pt]) {
                // Check if rtpmap specifies PCMU/PCMA with custom payload type
                const { codecName, clockRate } = rtpmapInfo[pt];

                if (codecName === 'PCMU' && clockRate === AUDIO_CONFIGS.PCMU_RATE) {
                    codecInfo = {
                        ...this.supportedCodecs.PCMU,
                        payloadType: ptNum,
                        ptime,
                        maxptime
                    };
                } else if (codecName === 'PCMA' && clockRate === AUDIO_CONFIGS.PCMA_RATE) {
                    codecInfo = {
                        ...this.supportedCodecs.PCMA,
                        payloadType: ptNum,
                        ptime,
                        maxptime
                    };
                }
            }

            if (codecInfo) {
                offeredCodecs.push(codecInfo);
            }
        }

        logger.debug('Parsed offered codecs:', offeredCodecs.map((c) => `${c.name}(pt:${c.payloadType}, rate:${c.clockRate}Hz)`).join(', '));

        return offeredCodecs;
    }

    /**
     * Negotiate best codec based on our capabilities and priorities
     */
    negotiateCodec(offeredCodecs) {
        if (offeredCodecs.length === 0) {
            logger.warn('No supported codecs found in offer');

            return null;
        }

        // Sort by priority (lower number = higher priority)
        offeredCodecs.sort((a, b) => a.priority - b.priority);

        // Return the highest priority codec
        const selected = offeredCodecs[0];

        logger.info(`Negotiated codec: ${selected.name} (priority: ${selected.priority})`);

        return {
            codec: selected.name,
            payloadType: selected.payloadType,
            sampleRate: selected.clockRate,
            ptime: selected.ptime,
            maxptime: selected.maxptime
        };
    }

    /**
     * Check if a codec is supported (PCMU or PCMA only)
     */
    isCodecSupported(codecName) {
        const normalizedName = codecName.toUpperCase();

        return normalizedName === 'PCMU' || normalizedName === 'PCMA';
    }

    /**
     * Get codec configuration by name
     */
    getCodecConfig(codecName) {
        return this.supportedCodecs[codecName.toUpperCase()];
    }
}

module.exports = CodecManager;
