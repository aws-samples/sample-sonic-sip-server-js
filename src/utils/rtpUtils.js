'use strict';

const { MAGIC_NUMBERS } = require('../configs');

/**
 * Simple RTP packet builder utility
 * Provides a clean interface for creating RTP packets without manual bit manipulation
 */

/**
 * Builds an RTP packet with the given parameters
 * @param {Object} options - RTP packet options
 * @param {number} options.payloadType - RTP payload type (0-127)
 * @param {number} options.sequenceNumber - RTP sequence number (0-65535)
 * @param {number} options.timestamp - RTP timestamp (0-4294967295)
 * @param {number} options.ssrc - Synchronization source identifier
 * @param {Buffer} options.payload - Audio payload data
 * @param {boolean} [options.marker=false] - Marker bit
 * @param {number} [options.version=2] - RTP version
 * @param {boolean} [options.padding=false] - Padding bit
 * @param {boolean} [options.extension=false] - Extension bit
 * @param {number} [options.csrcCount=0] - CSRC count
 * @returns {Buffer} Complete RTP packet ready to send
 */
function buildRtpPacket(options) {
    const {
        payloadType,
        sequenceNumber,
        timestamp,
        ssrc,
        payload,
        marker = false,
        version = 2,
        padding = false,
        extension = false,
        csrcCount = 0
    } = options;

    // Validate required parameters
    if (payloadType === undefined || sequenceNumber === undefined
        || timestamp === undefined || ssrc === undefined || !payload) {
        throw new Error('Missing required RTP packet parameters');
    }

    // Validate parameter ranges
    if (payloadType < 0 || payloadType > 127) {
        throw new Error(`Invalid payload type: ${payloadType}. Must be 0-127`);
    }
    if (sequenceNumber < 0 || sequenceNumber > 65535) {
        throw new Error(`Invalid sequence number: ${sequenceNumber}. Must be 0-65535`);
    }
    if (timestamp < 0 || timestamp > 4294967295) {
        throw new Error(`Invalid timestamp: ${timestamp}. Must be 0-4294967295`);
    }

    // Create RTP header (fixed 12 bytes for basic RTP)
    const rtpHeader = Buffer.allocUnsafe(12);

    // Byte 0: Version (2 bits) + Padding (1 bit) + Extension (1 bit) + CSRC count (4 bits)
    rtpHeader[0] = (version << MAGIC_NUMBERS.RTP_VERSION_SHIFT)
        | (padding ? MAGIC_NUMBERS.RTP_PADDING_FLAG : 0)
        | (extension ? MAGIC_NUMBERS.RTP_EXTENSION_FLAG : 0)
        | (csrcCount & MAGIC_NUMBERS.RTP_CSRC_MASK);

    // Byte 1: Marker (1 bit) + Payload type (7 bits)
    rtpHeader[1] = (marker ? MAGIC_NUMBERS.RTP_MARKER_FLAG : 0) | (payloadType & MAGIC_NUMBERS.RTP_PAYLOAD_TYPE_MASK);

    // Bytes 2-3: Sequence number (16 bits, big endian)
    rtpHeader.writeUInt16BE(sequenceNumber, 2);

    // Bytes 4-7: Timestamp (32 bits, big endian)
    rtpHeader.writeUInt32BE(timestamp, 4);

    // Bytes 8-11: SSRC (32 bits, big endian)
    rtpHeader.writeUInt32BE(ssrc, 8);

    // Combine header and payload
    return Buffer.concat([rtpHeader, payload]);
}

/**
 * Extracts RTP header information from a packet for logging/debugging
 * This is a lightweight alternative to full parsing when you just need header info
 * @param {Buffer} packet - RTP packet
 * @returns {Object} RTP header information
 */
function extractRtpHeader(packet) {
    if (!packet || packet.length < 12) {
        throw new Error('Invalid RTP packet: too short');
    }

    return {
        version: (packet[0] >> MAGIC_NUMBERS.RTP_VERSION_SHIFT) & MAGIC_NUMBERS.RTP_VERSION_MASK,
        padding: !!(packet[0] & MAGIC_NUMBERS.RTP_PADDING_FLAG),
        extension: !!(packet[0] & MAGIC_NUMBERS.RTP_EXTENSION_FLAG),
        csrcCount: packet[0] & MAGIC_NUMBERS.RTP_CSRC_MASK,
        marker: !!(packet[1] & MAGIC_NUMBERS.RTP_MARKER_FLAG),
        payloadType: packet[1] & MAGIC_NUMBERS.RTP_PAYLOAD_TYPE_MASK,
        sequenceNumber: packet.readUInt16BE(2),
        timestamp: packet.readUInt32BE(4),
        ssrc: packet.readUInt32BE(8),
        headerLength: 12, // Basic header length (no extensions/CSRC for now)
        totalLength: packet.length
    };
}

module.exports = {
    buildRtpPacket,
    extractRtpHeader
};
