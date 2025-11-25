'use strict';

const dgram = require('dgram');
const rtpParser = require('rtp-parser');
const { getLogger } = require('../utils/logger');

const rtpLogger = getLogger('rtpReceive');
const audioLogger = getLogger('audio');

class AudioInputHandler {
    constructor(
        username, meetingId, rtpPort, rtpInternalIP,
        codecConfig, remoteRtpHost, remoteRtpPort
    ) {
        this.username = username;
        this.meetingId = meetingId;
        this.rtpPort = rtpPort;
        this.rtpInternalIP = rtpInternalIP;
        this.codecConfig = codecConfig;
        this.remoteRtpHost = remoteRtpHost;
        this.remoteRtpPort = remoteRtpPort;

        // Create contextual prefix for all log messages
        this.logPrefix = `[${this.meetingId}|${this.username}|${this.remoteRtpHost}:${this.remoteRtpPort}]`;

        // RTP socket
        this.rtpSocket = dgram.createSocket('udp4');

        // Simple packet buffering for ordering
        this.packetBuffer = new Map(); // Map<sequenceNumber, parsedRtp>
        this.expectedSequenceNumber = null;
        this.maxBufferSize = 5; // Only buffer a few packets

        // Basic statistics
        this.rtpPacketCount = 0;
        this.lostPackets = 0;
        this.lastPacketTime = null;
        this.packetTimingDeltas = [];

        // Callbacks
        this.onAudioCallback = null;
        this.isActive = false;

        audioLogger.info(`${this.logPrefix} AudioInputHandler initialized with codec: ${this.codecConfig.codec}, PT: ${this.codecConfig.payloadType}, `
            + `Rate: ${this.codecConfig.sampleRate}Hz`);
    }

    async initialize() {
        return new Promise((resolve, reject) => {
            audioLogger.info(`${this.logPrefix} [RTP] Initializing RTP Listener at ${this.rtpInternalIP}:${this.rtpPort}`);
            rtpLogger.info(`${this.logPrefix} Initializing RTP Listener at ${this.rtpInternalIP}:${this.rtpPort}`);

            this.rtpSocket.on('message', (pcmuData) => {
                if (this.isActive) {
                    this.handleRTPPacket(pcmuData);
                }
            });

            this.rtpSocket.on('error', (err) => {
                audioLogger.error(`${this.logPrefix} [RTP] RTP socket error:`, err);
                rtpLogger.error(`${this.logPrefix} RTP socket error:`, err);
                reject(err);
            });

            this.rtpSocket.bind(this.rtpPort, this.rtpInternalIP, () => {
                rtpLogger.info(`${this.logPrefix} [RTP] RTP socket bound on ${this.rtpInternalIP}:${this.rtpPort}`);
                audioLogger.info(`${this.logPrefix} RTP socket bound on ${this.rtpInternalIP}:${this.rtpPort}`);
                resolve();
            });
        });
    }

    start() {
        this.isActive = true;
        audioLogger.info(`${this.logPrefix} AudioInputHandler started, listening for RTP packets`);
    }

    stop() {
        this.isActive = false;
        audioLogger.info(`${this.logPrefix} AudioInputHandler stopped`);
    }

    onAudioReceived(callback) {
        this.onAudioCallback = callback;
    }

    async handleRTPPacket(packet) {
        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
        // rtpLogger.debug(`${this.logPrefix} RTP packet received`, {
        //     packetLength: packet.length
        // });

        if (packet.length < rtpParser.FIXED_HEADER_LENGTH) {
            rtpLogger.warn(`${this.logPrefix} Packet too small for RTP header`, {
                packetLength: packet.length,
                minLength: rtpParser.FIXED_HEADER_LENGTH
            });

            return;
        }

        let parsedRtp;

        try {
            parsedRtp = rtpParser.parseRtpPacket(packet);
        } catch (error) {
            rtpLogger.error(`${this.logPrefix} Failed to parse RTP packet:`, {
                error: error.message,
                packetLength: packet.length
            });

            return;
        }

        this.rtpPacketCount++;

        // Simple packet processing with basic ordering
        await this.processPacket(parsedRtp);
    }

    /**
     * Simple packet processing with basic ordering
     */
    async processPacket(parsedRtp) {
        const { sequenceNumber } = parsedRtp;

        // DIAGNOSTIC: Track packet timing and jitter
        const now = Date.now();
        if (this.lastPacketTime) {
            const delta = now - this.lastPacketTime;
            this.packetTimingDeltas.push(delta);

            // Expected delta is 20ms for PCMU at 8kHz
            const expectedDelta = 20;
            const jitter = Math.abs(delta - expectedDelta);

            if (jitter > 50) {
                audioLogger.warn(`${this.logPrefix} ⚠️ HIGH INPUT JITTER: ${jitter}ms (delta: ${delta}ms, expected: ${expectedDelta}ms)`, {
                    sequenceNumber,
                    bufferSize: this.packetBuffer.size
                });
            }
        }
        this.lastPacketTime = now;

        // Initialize expected sequence number on first packet
        if (this.expectedSequenceNumber === null) {
            this.expectedSequenceNumber = sequenceNumber;
        }

        // DIAGNOSTIC: Detect out-of-order or lost packets
        const sequenceDiff = (sequenceNumber - this.expectedSequenceNumber) & 0xFFFF;
        if (sequenceDiff > 0 && sequenceDiff < 100) {
            audioLogger.warn(`${this.logPrefix} ⚠️ PACKET GAP DETECTED: expected seq ${this.expectedSequenceNumber}, got ${sequenceNumber} (gap: ${sequenceDiff})`, {
                bufferSize: this.packetBuffer.size
            });
            this.lostPackets += sequenceDiff;
        }

        // Add packet to buffer
        this.packetBuffer.set(sequenceNumber, parsedRtp);

        // Keep buffer size manageable
        if (this.packetBuffer.size > this.maxBufferSize) {
            // Process oldest packets if buffer gets too full
            audioLogger.warn(`${this.logPrefix} ⚠️ INPUT BUFFER FULL: forcing processing of oldest packets (buffer size: ${this.packetBuffer.size})`);
            await this.processOldestPackets();
        }

        // Try to process packets in order
        await this.processOrderedPackets();
    }

    /**
     * Process packets in sequence order
     */
    async processOrderedPackets() {
        while (this.packetBuffer.has(this.expectedSequenceNumber)) {
            const packet = this.packetBuffer.get(this.expectedSequenceNumber);

            this.packetBuffer.delete(this.expectedSequenceNumber);

            await this.processAudioPacket(packet);
            this.expectedSequenceNumber = (this.expectedSequenceNumber + 1) & 0xFFFF;
        }
    }

    /**
     * Process oldest packets when buffer is full
     */
    async processOldestPackets() {
        // Get all sequence numbers and sort them
        const sequenceNumbers = Array.from(this.packetBuffer.keys()).sort((a, b) => {
            // Handle wraparound for 16-bit sequence numbers
            const diff = a - b;

            if (diff > 32768) { return -1; }
            if (diff < -32768) { return 1; }

            return diff;
        });

        // Process oldest packet to make room
        if (sequenceNumbers.length > 0) {
            const oldest = sequenceNumbers[0];
            const packet = this.packetBuffer.get(oldest);

            this.packetBuffer.delete(oldest);
            await this.processAudioPacket(packet);
        }
    }

    /**
     * Process individual audio packet - convert and dispatch directly
     */
    async processAudioPacket(parsedRtp) {
        // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
        // rtpLogger.debug(`${this.logPrefix} Processing RTP packet ${parsedRtp.sequenceNumber}, payload size: ${parsedRtp.payload.length}`);

        try {
            // Pass raw PCMU payload directly - no conversion here
            const pcmuData = parsedRtp.payload;

            if (pcmuData && this.onAudioCallback) {
                await this.onAudioCallback(pcmuData);

                // Verbose logging disabled to reduce log noise - UNCOMMENT FOR DETAILED RTP DEBUGGING
                // rtpLogger.debug(`${this.logPrefix} RTP audio processed successfully`, {
                //     sequenceNumber: parsedRtp.sequenceNumber,
                //     pcmuPayloadSize: pcmuData.length,
                //     codec: this.codecConfig.codec
                // });
            }
        } catch (error) {
            rtpLogger.error(`${this.logPrefix} Audio processing failed`, {
                error: error.message,
                sequenceNumber: parsedRtp.sequenceNumber,
                payloadSize: parsedRtp.payload.length
            });
        }
    }

    async cleanup() {
        // Clear packet buffer
        if (this.packetBuffer) {
            this.packetBuffer.clear();
        }

        // Close RTP socket
        if (this.rtpSocket) {
            try {
                this.rtpSocket.close();
                audioLogger.info(`${this.logPrefix} RTP socket closed`);
            } catch (err) {
                audioLogger.warn(`${this.logPrefix} RTP socket already closed: ${err.message}`);
            }
        }
    }

    getStatistics() {
        // Calculate jitter statistics
        let jitterStats = {};
        if (this.packetTimingDeltas.length > 0) {
            const avgDelta = this.packetTimingDeltas.reduce((a, b) => a + b, 0) / this.packetTimingDeltas.length;
            const minDelta = Math.min(...this.packetTimingDeltas);
            const maxDelta = Math.max(...this.packetTimingDeltas);
            jitterStats = {
                avgInterPacketTime: avgDelta.toFixed(1),
                minInterPacketTime: minDelta,
                maxInterPacketTime: maxDelta,
                expectedInterPacketTime: 20
            };
        }

        return {
            packets: {
                received: this.rtpPacketCount,
                lost: this.lostPackets,
                lossRate: this.rtpPacketCount > 0 ? `${(this.lostPackets / this.rtpPacketCount * 100).toFixed(2)}%` : '0%',
                buffered: this.packetBuffer.size
            },
            buffer: {
                size: this.packetBuffer.size,
                maxSize: this.maxBufferSize
            },
            timing: jitterStats
        };
    }
}

module.exports = AudioInputHandler;
