'use strict';

const { WaveFile } = require('wavefile');
const { MAGIC_NUMBERS } = require('../configs');

/**
 * Simplified audio conversion using wavefile library
 * Converts from PCMU/PCMA at 8kHz to PCM at 24kHz for AI processing
 *
 * @param {Buffer} encodedData - PCMU or PCMA encoded audio data
 * @param {number} outputRate - Target sample rate (24000)
 * @param {number} inputRate - Source sample rate (8000)
 * @param {string} codec - 'PCMU' or 'PCMA'
 * @returns {Buffer} PCM audio data at target rate
 */
const convertToPCM = (encodedData, outputRate, inputRate, codec) => {
    try {
        const wav = new WaveFile();

        // Create WaveFile from encoded data with proper sample rate
        if (codec === 'PCMU') {
            wav.fromScratch(1, inputRate, '8m', new Uint8Array(encodedData));
            wav.fromMuLaw(); // Decode mu-law to PCM
        } else if (codec === 'PCMA') {
            wav.fromScratch(1, inputRate, '8a', new Uint8Array(encodedData));
            wav.fromALaw(); // Decode A-law to PCM
        } else {
            throw new Error(`Unsupported codec: ${codec}`);
        }

        // Ensure the sample rate is properly set after decoding
        wav.fmt.sampleRate = inputRate;

        // Resample to target rate if needed
        if (inputRate !== outputRate) {
            wav.toSampleRate(outputRate, { method: 'sinc' });
        }

        // Convert to Buffer - handle different sample formats from wavefile
        const { samples } = wav.data;
        let buffer;

        if (samples instanceof Int16Array) {
            // Already 16-bit samples, convert directly
            buffer = Buffer.alloc(samples.length * 2);
            for (let i = 0; i < samples.length; i++) {
                buffer.writeInt16LE(samples[i], i * 2);
            }
        } else if (samples instanceof Uint8Array) {
            // Check if this is actually 16-bit data stored as bytes
            if (wav.fmt.bitsPerSample === 16) {
                // This is 16-bit PCM data stored as bytes - convert properly
                buffer = Buffer.alloc(samples.length);
                for (let i = 0; i < samples.length; i += 2) {
                    const sample = samples[i] | (samples[i + 1] << 8);

                    buffer.writeInt16LE(sample < 32768 ? sample : sample - MAGIC_NUMBERS.AUDIO_CONVERSION_OFFSET, i);
                }
            } else {
                // This is 8-bit data, need to convert to 16-bit
                buffer = Buffer.alloc(samples.length * 2);
                for (let i = 0; i < samples.length; i++) {
                    const sample = (samples[i] - MAGIC_NUMBERS.EIGHT_BIT_BIAS)
                        * MAGIC_NUMBERS.EIGHT_BIT_TO_SIXTEEN_BIT_MULTIPLIER; // Convert 8-bit to 16-bit

                    buffer.writeInt16LE(sample, i * 2);
                }
            }
        } else {
            // Regular array fallback
            buffer = Buffer.alloc(samples.length * 2);
            for (let i = 0; i < samples.length; i++) {
                const sample = typeof samples[i] === 'number' ? samples[i] : samples[i] & 0xFFFF;

                buffer.writeInt16LE(sample, i * 2);
            }
        }

        return buffer;
    } catch (error) {
        throw new Error(`Audio conversion to PCM failed: ${error.message}`);
    }
};

/**
 * Simplified audio conversion using wavefile library
 * Converts from PCM at 24kHz to PCMU/PCMA at 8kHz for RTP transmission
 *
 * @param {Buffer} pcmData - PCM audio data
 * @param {number} inputRate - Source sample rate (24000)
 * @param {number} outputRate - Target sample rate (8000)
 * @param {string} codec - 'PCMU' or 'PCMA'
 * @returns {Buffer} Encoded audio data at target rate
 */
const convertFromPCM = (pcmData, inputRate, outputRate, codec) => {
    try {
        const wav = new WaveFile();

        // Convert Buffer to Int16Array for wavefile
        const samples = new Int16Array(pcmData.length / 2);

        for (let i = 0; i < samples.length; i++) {
            samples[i] = pcmData.readInt16LE(i * 2);
        }

        // Create WaveFile from PCM data with proper sample rate
        wav.fromScratch(1, inputRate, '16', samples);
        wav.fmt.sampleRate = inputRate; // Ensure sample rate is set

        // Resample to target rate if needed
        if (inputRate !== outputRate) {
            const inputDurationMs = (samples.length / inputRate) * 1000;
            wav.toSampleRate(outputRate);
            const outputSamples = wav.data.samples.length;
            const outputDurationMs = (outputSamples / outputRate) * 1000;

            // DIAGNOSTIC: Track resampling (only log occasionally to avoid spam)
            if (Math.random() < 0.01) { // 1% sample rate
                console.log(`🔍 RESAMPLING: ${inputRate}Hz → ${outputRate}Hz, ${samples.length} samples (${inputDurationMs.toFixed(1)}ms) → ${outputSamples} samples (${outputDurationMs.toFixed(1)}ms)`);
            }
        }

        // Encode to target format
        if (codec === 'PCMU') {
            wav.toMuLaw();
        } else if (codec === 'PCMA') {
            wav.toALaw();
        } else {
            throw new Error(`Unsupported codec: ${codec}`);
        }

        // Return as Buffer - handle both Uint8Array and regular array
        const encodedSamples = wav.data.samples;

        if (encodedSamples instanceof Uint8Array) {
            return Buffer.from(encodedSamples);
        }


        // Convert array to Buffer
        return Buffer.from(encodedSamples);
    } catch (error) {
        throw new Error(`Audio conversion from PCM failed: ${error.message}`);
    }
};

const analyzePCMUData = (pcmuData) => {
    /*
     * PCMU uses μ-law encoding where values range from 0x00 to 0xFF
     * Silence is typically around 0xFF (255) or 0x7F (127)
     * Active speech has more variation in values
     */

    const samples = pcmuData.length;
    let min = 255;
    let max = 0;
    let sum = 0;
    let silentSamples = 0;
    let zeroSamples = 0;

    // Calculate statistics
    for (let i = 0; i < samples; i++) {
        const sample = pcmuData[i];

        sum += sample;
        if (sample < min) { min = sample; }
        if (sample > max) { max = sample; }

        // PCMU silence is typically 0xFF (255) or 0x7F (127)
        if (sample === MAGIC_NUMBERS.PCMU_SILENCE_VALUE || sample === MAGIC_NUMBERS.PCMU_ALTERNATE_SILENCE_VALUE) {
            silentSamples++;
        }
        if (sample === MAGIC_NUMBERS.ZERO_VALUE) {
            zeroSamples++;
        }
    }

    const avg = Math.round(sum / samples);
    const range = max - min;

    // Calculate RMS (Root Mean Square) for energy level
    let sumSquares = 0;

    for (let i = 0; i < samples; i++) {
        const diff = pcmuData[i] - 127; // Center around mid-point

        sumSquares += diff * diff;
    }
    const rms = Math.round(Math.sqrt(sumSquares / samples));

    // Detect if this is likely silence or active speech
    const silenceRatio = silentSamples / samples;
    const isSilence = silenceRatio > MAGIC_NUMBERS.SILENCE_THRESHOLD || range < 10;
    const isLikelyVoice = range > 50 && rms > 20;

    // Sample first and last few bytes for pattern detection
    const firstBytes = Array.from(pcmuData.slice(0, 4)).map((b) => `0x${b.toString(16).padStart(2, '0')}`);
    const lastBytes = Array.from(pcmuData.slice(MAGIC_NUMBERS.SLICE_NEGATIVE_OFFSET)).map((b) => `0x${b.toString(16).padStart(2, '0')}`);

    return {
        samples,
        min,
        max,
        avg,
        range,
        rms,
        silentSamples,
        silenceRatio: `${(silenceRatio * 100).toFixed(1)}%`,
        zeroSamples,
        isSilence,
        isLikelyVoice,
        firstBytes: firstBytes.join(' '),
        lastBytes: lastBytes.join(' '),

        // PCMU-specific validation
        isValidPCMU: samples === this.bytesPerPacket && min >= 0 && max <= MAGIC_NUMBERS.MAX_PCMU_VALUE
    };
};

module.exports = {
    convertToPCM,
    convertFromPCM,
    analyzePCMUData
};
