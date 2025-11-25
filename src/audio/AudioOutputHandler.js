'use strict';

const crypto = require('crypto');
const { getLogger } = require('../utils/logger');
const { convertFromPCM, analyzePCMUData } = require('../utils/audioTools');
const { AUDIO_CONFIGS, RTP_CONSTANTS, CODEC_SILENCE_VALUES } = require('../configs');
const { buildRtpPacket } = require('../utils/rtpUtils');

const logger = getLogger('audio');
const rtpLogger = getLogger('rtpSend');

class AudioOutputHandler {
    constructor(username, meetingId, rtpSocket, codecConfig, remoteRtpHost, remoteRtpPort) {
        this.rtpSocket = rtpSocket;
        this.codecConfig = codecConfig;
        this.remoteRtpHost = remoteRtpHost;
        this.remoteRtpPort = remoteRtpPort;
        this.username = username;
        this.meetingId = meetingId;

        // Create contextual prefix for all log messages
        this.logPrefix = `[${this.meetingId}|${this.username}|${this.remoteRtpHost}:${this.remoteRtpPort}]`;

        this.sequenceNumber = Math.floor(Math.random() * RTP_CONSTANTS.MAX_SEQUENCE_NUMBER);
        this.timestamp = Math.floor(Math.random() * RTP_CONSTANTS.MAX_TIMESTAMP);
        this.ssrc = crypto.randomBytes(4).readUInt32BE(0);
        this.lastSendTime = null;

        this.timestampIncrement = (this.codecConfig.sampleRate * this.codecConfig.ptime) / 1000;

        /*
         * Calculate the correct packet size based on codec and ptime
         * For PCMU/PCMA at 8000Hz: 8000 samples/sec * 0.020 sec = 160 bytes per packet
         */
        this.bytesPerPacket = Math.floor((this.codecConfig.sampleRate * this.codecConfig.ptime) / 1000);

        // Audio buffer to accumulate data
        this.audioBuffer = Buffer.alloc(0);

        // Packet sending state
        this.isSending = false;
        this.sendTimer = null;
        this.waitTimer = null; // For 500ms wait logic

        // RTP keepalive to prevent 30s timeout
        this.keepaliveTimer = null;
        this.lastActivityTime = Date.now();

        // Statistics for monitoring
        this.stats = {
            packetsSent: 0,
            bytesReceived: 0,
            bytesSent: 0,
            firstPacketTime: null,
            lastPacketTime: null
        };

        // Add enhanced metrics
        this.metrics = {
            jitterHistory: [],
            maxJitterWindowSize: 100,
            burstSizes: [],
            timingDeltas: []
        };

        logger.info(`${this.logPrefix} AudioHandler initialized with codec: ${this.codecConfig.codec}, PT: ${this.codecConfig.payloadType}, `
            + `Rate: ${this.codecConfig.sampleRate}Hz, ptime: ${this.codecConfig.ptime}ms, maxptime: ${this.codecConfig.maxptime}ms, `
            + `bytesPerPacket: ${this.bytesPerPacket}`);
    }

    start() {
        logger.info(`${this.logPrefix} AudioHandler started (will send RTP packets when audio buffer is ready)`);
        this.startKeepalive();
    }

    startKeepalive() {
        // Start keepalive timer to send silence packets every 15 seconds
        this.keepaliveTimer = setInterval(() => {
            const now = Date.now();
            const timeSinceLastActivity = now - this.lastActivityTime;

            // Only send keepalive if we haven't sent real audio recently
            if (timeSinceLastActivity >= RTP_CONSTANTS.KEEPALIVE_INTERVAL) {
                this.sendKeepalivePackets();
            }
        }, RTP_CONSTANTS.KEEPALIVE_INTERVAL);

        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
        // logger.debug(`${this.logPrefix} RTP keepalive started (${RTP_CONSTANTS.KEEPALIVE_INTERVAL}ms interval)`);
    }

    sendKeepalivePackets() {
        // Send 2 silence packets to keep RTP connection alive
        const silenceData = this.generateSilencePacket();

        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
        // logger.debug(`${this.logPrefix} Sending RTP keepalive packets (silence)`);

        // Send first silence packet
        const firstResult = this.sendRtpPacket(silenceData, true, 'keepalive');

        if (firstResult) {
            // Send second silence packet after 20ms, only if first succeeded
            setTimeout(() => {
                this.sendRtpPacket(silenceData, true, 'keepalive');
            }, RTP_CONSTANTS.KEEPALIVE_PACKET_DELAY);
        } else {
            logger.warn(`${this.logPrefix} Failed to send first keepalive packet, skipping second`);
        }
    }

    generateSilencePacket() {
        // Generate silence data based on codec
        if (this.codecConfig.codec === 'PCMU') {
            return Buffer.alloc(this.bytesPerPacket, CODEC_SILENCE_VALUES.PCMU);
        } if (this.codecConfig.codec === 'PCMA') {
            return Buffer.alloc(this.bytesPerPacket, CODEC_SILENCE_VALUES.PCMA);
        }


        // Default to PCMU silence
        return Buffer.alloc(this.bytesPerPacket, CODEC_SILENCE_VALUES.PCMU);
    }

    sendRtpPacket(packetData, isKeepalive = false, packetType = 'audio') {
        // Validate RTP socket is available and active
        if (!this.rtpSocket) {
            logger.warn(`${this.logPrefix} Cannot send RTP packet: socket is null`);

            return false;
        }

        /*
         * Check if socket is closed or in an invalid state
         * Use readyState if available (Node.js 16+), fallback to checking _handle
         */
        const isClosed = this.rtpSocket.readyState === 'closed'
            || this.rtpSocket.readyState === 'closing'
            || (this.rtpSocket._handle === null);

        if (isClosed) {
            logger.warn(`${this.logPrefix} Cannot send RTP packet: socket is closed or closing`);

            // Clear keepalive timer since socket is no longer usable
            if (this.keepaliveTimer) {
                clearInterval(this.keepaliveTimer);
                this.keepaliveTimer = null;
                // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
                // logger.debug(`${this.logPrefix} RTP keepalive cleared due to closed socket`);
            }

            return false;
        }

        // Check if we have valid destination
        if (!this.remoteRtpHost || !this.remoteRtpPort) {
            logger.warn(`${this.logPrefix} Cannot send RTP packet: invalid destination ${this.remoteRtpHost}:${this.remoteRtpPort}`);

            return false;
        }

        const now = Date.now();

        // Calculate timing information
        let timingInfo = '';

        if (this.lastSendTime && !isKeepalive) {
            const delta = now - this.lastSendTime;
            this.metrics.timingDeltas.push(delta);

            // Calculate jitter
            if (this.metrics.timingDeltas.length > 1) {
                const expectedDelta = this.codecConfig.ptime;
                const jitter = Math.abs(delta - expectedDelta);

                this.metrics.jitterHistory.push(jitter);
                if (this.metrics.jitterHistory.length > this.metrics.maxJitterWindowSize) {
                    this.metrics.jitterHistory.shift();
                }

                // Alert on high jitter
                if (jitter > 100) {
                    logger.warn(`${this.logPrefix} HIGH JITTER DETECTED: ${jitter}ms (delta: ${delta}ms)`);
                }
            }

            const drift = delta - this.codecConfig.ptime;
            timingInfo = `interval: ${delta}ms (drift: ${drift > 0 ? '+' : ''}${drift}ms)`;
        } else if (!this.lastSendTime) {
            timingInfo = 'first packet';
            if (!isKeepalive) {
                this.stats.firstPacketTime = now;
            }
        }

        // Create RTP packet using utility function
        const marker = false; // Could set to true for first packet of talk spurt
        const rtpPacket = buildRtpPacket({
            payloadType: this.codecConfig.payloadType,
            sequenceNumber: this.sequenceNumber,
            timestamp: this.timestamp,
            ssrc: this.ssrc,
            payload: packetData,
            marker
        });

        try {
            this.rtpSocket.send(rtpPacket, 0, rtpPacket.length, this.remoteRtpPort, this.remoteRtpHost, (err) => {
                if (err) {
                    logger.error(`${this.logPrefix} ERROR: Failed to send ${packetType} RTP packet:`, {
                        error: err.message,
                        code: err.code,
                        destination: `${this.remoteRtpHost}:${this.remoteRtpPort}`,
                        packetSize: rtpPacket.length,
                        isKeepalive
                    });
                }
            });
        } catch (syncError) {
            logger.error(`${this.logPrefix} ERROR: Synchronous error sending ${packetType} RTP packet:`, {
                error: syncError.message,
                destination: `${this.remoteRtpHost}:${this.remoteRtpPort}`,
                packetSize: rtpPacket.length,
                isKeepalive
            });

            return false;
        }

        // Update RTP parameters
        this.sequenceNumber = (this.sequenceNumber + 1) & (RTP_CONSTANTS.MAX_SEQUENCE_NUMBER - 1);
        this.timestamp = (this.timestamp + this.timestampIncrement) >>> 0;
        this.lastSendTime = now;

        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
        // rtpLogger.debug(this.logPrefix, {
        //     direction: 'outgoing',
        //     packetType,
        //     destination: {
        //         host: this.remoteRtpHost,
        //         port: this.remoteRtpPort
        //     },
        //     rtpHeader: {
        //         version: RTP_CONSTANTS.RTP_VERSION,
        //         padding: false,
        //         extension: false,
        //         csrcCount: 0,
        //         marker,
        //         payloadType: this.codecConfig.payloadType,
        //         sequenceNumber: this.sequenceNumber - 1, // Log the sent sequence number
        //         timestamp: this.timestamp - this.timestampIncrement, // Log the sent timestamp
        //         ssrc: this.ssrc.toString(16),
        //         headerSize: RTP_CONSTANTS.RTP_HEADER_SIZE,
        //         payloadSize: packetData.length,
        //         totalSize: rtpPacket.length
        //     },
        //     payload: {
        //         size: packetData.length,
        //         analysis: isKeepalive ? { type: 'silence', codec: this.codecConfig.codec } : analyzePCMUData(packetData)
        //     },
        //     codec: {
        //         type: this.codecConfig.codec,
        //         sampleRate: this.codecConfig.sampleRate,
        //         ptime: this.codecConfig.ptime,
        //         maxptime: this.codecConfig.maxptime
        //     },
        //     timing: {
        //         timingInfo,
        //         timestampIncrement: this.timestampIncrement,
        //         packetNumber: isKeepalive ? 'keepalive' : this.stats.packetsSent + 1
        //     },
        //     buffer: isKeepalive
        //         ? { type: 'keepalive' }
        //         : {
        //             remainingBytes: this.audioBuffer.length,
        //             receivedBytes: this.stats.bytesReceived,
        //             sentBytes: this.stats.bytesSent + packetData.length
        //         }
        // });

        return true; // Successfully sent (or queued to send)
    }

    addAudioPacket(pcmuData, callState) {
        if (!pcmuData || callState !== 'established') {
            return false;
        }

        // Update last activity time for keepalive
        this.lastActivityTime = Date.now();

        this.stats.bytesReceived += pcmuData.length;

        // DIAGNOSTIC: Track chunk sizes from Nova
        const chunkSizeMs = (pcmuData.length / this.bytesPerPacket) * this.codecConfig.ptime;
        if (!this.metrics.chunkSizes) {
            this.metrics.chunkSizes = [];
        }
        this.metrics.chunkSizes.push(pcmuData.length);

        // Log unusual chunk sizes (160 bytes = 20ms and 320 bytes = 40ms are both normal)
        if (pcmuData.length !== this.bytesPerPacket && pcmuData.length !== 320) {
            logger.info(`${this.logPrefix} 🔍 UNUSUAL CHUNK SIZE: ${pcmuData.length} bytes (${chunkSizeMs.toFixed(1)}ms) - expected ${this.bytesPerPacket} or 320 bytes (20ms or 40ms)`);
        }

        // Add all audio directly to buffer - no complex logic
        this.audioBuffer = Buffer.concat([this.audioBuffer, pcmuData]);

        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED BUFFER DEBUGGING
        // logger.debug(`${this.logPrefix} Audio received: +${pcmuData.length} bytes, buffer now: ${this.audioBuffer.length} bytes`);

        // Simple logic: start sending if we have a complete packet and not already sending
        this.checkAndStartSending();

        return true;
    }

    checkAndStartSending() {
        // Simple 3-rule logic:
        // 1. Do we have enough data to complete a packet? Send it
        // 2. Do we have too much data? Break it down and send
        // 3. Do we have too little data? Wait 500ms and send whatever we have

        if (!this.isSending) {
            if (this.audioBuffer.length >= this.bytesPerPacket) {
                // Rule 1 & 2: We have enough (or too much) data - start sending immediately
                const numPackets = Math.floor(this.audioBuffer.length / this.bytesPerPacket);
                // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED BUFFER DEBUGGING
                // logger.debug(`${this.logPrefix} Starting transmission - have ${numPackets} packets ready`);
                this.startSending();
            } else if (this.audioBuffer.length > 0) {
                // Rule 3: We have some data but not enough - wait 500ms then send whatever we have
                if (!this.waitTimer) {
                    const silencePaddingNeeded = this.bytesPerPacket - this.audioBuffer.length;
                    logger.warn(`${this.logPrefix} ⚠️ PARTIAL PACKET DETECTED: ${this.audioBuffer.length}/${this.bytesPerPacket} bytes, will pad with ${silencePaddingNeeded} bytes silence after 500ms wait`);

                    // Track partial packet events
                    if (!this.metrics.partialPackets) {
                        this.metrics.partialPackets = 0;
                    }
                    this.metrics.partialPackets++;

                    this.waitTimer = setTimeout(() => {
                        this.waitTimer = null;
                        if (this.audioBuffer.length > 0) {
                            logger.warn(`${this.logPrefix} ⚠️ SENDING PARTIAL PACKET: ${this.audioBuffer.length} bytes + ${this.bytesPerPacket - this.audioBuffer.length} bytes silence padding`);
                            this.startSending();
                        }
                    }, 500); // 500ms wait as specified
                }
            }
        }
    }

    startSending() {
        if (this.isSending) {
            return;
        }

        // Clear any pending wait timer since we're starting now
        if (this.waitTimer) {
            clearTimeout(this.waitTimer);
            this.waitTimer = null;
        }

        this.isSending = true;
        logger.debug(`${this.logPrefix} Starting packet transmission with ${this.audioBuffer.length} bytes buffered`);

        // Send first packet immediately
        this.sendNextPacket();
    }

    sendNextPacket() {
        // If no data at all, stop sending and wait for more audio
        if (this.audioBuffer.length === 0) {
            this.isSending = false;
            // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED BUFFER DEBUGGING
            // logger.debug(`${this.logPrefix} No audio data available - stopping transmission`);
            return;
        }

        const now = Date.now();
        if (!this.lastSendTime) {
            this.stats.firstPacketTime = now;
        }

        // Send what we have - full packet or partial
        let packetData;
        let isPartialPacket = false;
        if (this.audioBuffer.length >= this.bytesPerPacket) {
            // Full packet
            packetData = this.audioBuffer.subarray(0, this.bytesPerPacket);
            this.audioBuffer = this.audioBuffer.subarray(this.bytesPerPacket);
        } else {
            // Partial packet - pad with silence (PCMU silence = 0xFF)
            const actualBytes = this.audioBuffer.length;
            const silenceBytes = this.bytesPerPacket - actualBytes;
            packetData = Buffer.alloc(this.bytesPerPacket, 0xFF);
            this.audioBuffer.copy(packetData, 0);
            this.audioBuffer = Buffer.alloc(0);
            isPartialPacket = true;
            logger.warn(`${this.logPrefix} 🔊 AUDIO QUALITY ISSUE: Sending partial packet: ${actualBytes} bytes audio + ${silenceBytes} bytes silence (${(silenceBytes / this.bytesPerPacket * 100).toFixed(1)}% silence)`);
        }

        // Send RTP packet
        const sendResult = this.sendRtpPacket(packetData, false, 'audio');
        if (!sendResult) {
            logger.warn(`${this.logPrefix} Failed to send audio packet, stopping transmission`);
            this.isSending = false;
            return;
        }

        // Update statistics
        this.stats.packetsSent++;
        this.stats.bytesSent += packetData.length;
        this.stats.lastPacketTime = now;

        // Track partial packets in stats
        if (isPartialPacket) {
            if (!this.stats.partialPacketsSent) {
                this.stats.partialPacketsSent = 0;
            }
            this.stats.partialPacketsSent++;
        }

        // Continue sending if we still have data, otherwise stop
        if (this.audioBuffer.length > 0) {
            // Schedule next packet with fixed 20ms timing
            this.sendTimer = setTimeout(() => {
                this.sendNextPacket();
            }, this.codecConfig.ptime);
        } else {
            // No more data - stop sending and wait for new audio
            this.isSending = false;
            // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED BUFFER DEBUGGING
            // logger.debug(`${this.logPrefix} Buffer empty - stopping transmission`);
        }
    }

    calculateAdaptiveDelay() {
        // DISABLE adaptive timing completely - use fixed 20ms
        // This eliminates any timing-related delays
        return this.codecConfig.ptime;
    }

    clearAudioBuffer() {
        const discardedBytes = this.audioBuffer.length;

        logger.info(`${this.logPrefix} INTERRUPTION: Immediately stopping all audio transmission (${discardedBytes} bytes discarded)`);

        // CRITICAL: Stop transmission flag FIRST to prevent any new packets
        this.isSending = false;

        // Clear ALL timers immediately - this is crucial
        if (this.sendTimer) {
            clearTimeout(this.sendTimer);
            this.sendTimer = null;
            logger.debug(`${this.logPrefix} Cleared pending sendTimer`);
        }

        if (this.waitTimer) {
            clearTimeout(this.waitTimer);
            this.waitTimer = null;
            logger.debug(`${this.logPrefix} Cleared pending waitTimer`);
        }

        // Clear the audio buffer completely - no more data to send
        this.audioBuffer = Buffer.alloc(0);

        // Reset all transmission state
        this.lastSendTime = null;

        logger.info(`${this.logPrefix} Audio transmission completely stopped due to interruption`);

        return discardedBytes;
    }

    stop() {
        logger.debug(`${this.logPrefix} Stopping transmission...`);

        this.isSending = false;

        if (this.sendTimer) {
            clearTimeout(this.sendTimer);
            this.sendTimer = null;
        }

        if (this.waitTimer) {
            clearTimeout(this.waitTimer);
            this.waitTimer = null;
        }

        if (this.keepaliveTimer) {
            clearInterval(this.keepaliveTimer);
            this.keepaliveTimer = null;
            // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
            // logger.debug(`${this.logPrefix} RTP keepalive stopped`);
        }


        // Log final statistics
        if (this.stats.firstPacketTime && this.stats.lastPacketTime) {
            const totalDuration = (this.stats.lastPacketTime - this.stats.firstPacketTime) / 1000;
            const avgPacketRate = this.stats.packetsSent / totalDuration;

            // Calculate chunk size statistics
            let chunkStats = '';
            if (this.metrics.chunkSizes && this.metrics.chunkSizes.length > 0) {
                const avgChunkSize = this.metrics.chunkSizes.reduce((a, b) => a + b, 0) / this.metrics.chunkSizes.length;
                const minChunkSize = Math.min(...this.metrics.chunkSizes);
                const maxChunkSize = Math.max(...this.metrics.chunkSizes);
                chunkStats = `\n${this.logPrefix}   Chunk sizes: avg=${avgChunkSize.toFixed(1)} min=${minChunkSize} max=${maxChunkSize} (expected=${this.bytesPerPacket})`;
            }

            logger.info(`${this.logPrefix} === Final Statistics ===`);
            logger.info(`${this.logPrefix}   Total duration: ${totalDuration.toFixed(2)}s`);
            logger.info(`${this.logPrefix}   Total packets sent: ${this.stats.packetsSent} (${avgPacketRate.toFixed(1)} pkt/s)`);
            logger.info(`${this.logPrefix}   Partial packets sent: ${this.stats.partialPacketsSent || 0} (${((this.stats.partialPacketsSent || 0) / this.stats.packetsSent * 100).toFixed(1)}%)`);
            logger.info(`${this.logPrefix}   Total bytes received: ${this.stats.bytesReceived} | sent: ${this.stats.bytesSent}`);
            logger.info(`${this.logPrefix}   Remaining buffer: ${this.audioBuffer.length} bytes (discarded)${chunkStats}`);
            logger.info(`${this.logPrefix} =======================`);
        }

        this.audioBuffer = Buffer.alloc(0);

        logger.debug(`${this.logPrefix} Stopped`);
    }
}

module.exports = AudioOutputHandler;
