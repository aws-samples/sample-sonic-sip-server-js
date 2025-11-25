'use strict';

const fs = require('fs');
const path = require('path');
const { WaveFile } = require('wavefile');
const { getLogger } = require('../utils/logger');
const { AUDIO_CONFIGS } = require('../configs');

const logger = getLogger('meetingRecorder');

class MeetingRecorder {
    constructor(meetingId, meetingCreatedAt, meetingArtifactsPath = null) {
        this.meetingId = meetingId;
        this.meetingCreatedAt = meetingCreatedAt;
        this.meetingEndedAt = null;
        this.meetingArtifactsPath = meetingArtifactsPath || path.join(process.env.OUTPUT_PATH || './output', meetingId);

        // Track users and their audio buffers
        this.users = new Map(); // username -> {spokenBuffer: [], heardBuffer: []}
        this.channelMap = new Map(); // username -> {spokenChannelIndex, heardChannelIndex}
        this.participantDetails = new Map(); // username -> {callId, joinTime, languageFrom, languageTo, provider}
        this.nextChannelIndex = 0;

        // Stats
        this.stats = {
            totalSpokenPackets: 0,
            totalHeardPackets: 0,
            totalSpokenBytes: 0,
            totalHeardBytes: 0
        };

        logger.info(`MeetingRecorder initialized for meeting ${meetingId}`);
    }

    addUser(username, userDetails = {}) {
        if (this.users.has(username)) {
            logger.debug(`User ${username} already exists in MeetingRecorder`);

            return;
        }

        // Initialize buffers for this user
        this.users.set(username, {
            spokenBuffer: [],
            heardBuffer: []
        });

        // Assign consecutive channel indices
        this.channelMap.set(username, {
            spokenChannelIndex: this.nextChannelIndex++,
            heardChannelIndex: this.nextChannelIndex++
        });

        // Store participant details
        this.participantDetails.set(username, {
            callId: userDetails.callId || null,
            joinTime: userDetails.joinTime || new Date().toISOString(),
            languageFrom: userDetails.languageFrom || null,
            languageTo: userDetails.languageTo || null,
            aiProvider: userDetails.aiProvider || null
        });

        logger.info(`User ${username} added to MeetingRecorder with channels ${this.channelMap.get(username).spokenChannelIndex}-${this.channelMap.get(username).heardChannelIndex}`);
    }

    addSpokenAudio(username, pcmuData, timestamp) {
        if (!pcmuData || pcmuData.length === 0) { return; }

        const userData = this.users.get(username);

        if (!userData) {
            logger.error(`User ${username} not found in MeetingRecorder`);

            return;
        }

        // Calculate absolute timestamp relative to meeting creation
        const relativeTimestamp = timestamp - this.meetingCreatedAt.getTime();

        userData.spokenBuffer.push({
            timestamp: relativeTimestamp,
            pcmuData: Buffer.from(pcmuData)
        });

        this.stats.totalSpokenPackets++;
        this.stats.totalSpokenBytes += pcmuData.length;

        if (this.stats.totalSpokenPackets % 100 === 0) {
            logger.debug(`MeetingRecorder: ${this.stats.totalSpokenPackets} spoken packets buffered`);
        }
    }

    addHeardAudio(username, pcmuData, timestamp) {
        if (!pcmuData || pcmuData.length === 0) { return; }

        const userData = this.users.get(username);

        if (!userData) {
            logger.error(`User ${username} not found in MeetingRecorder`);

            return;
        }

        const relativeTimestamp = timestamp - this.meetingCreatedAt.getTime();

        userData.heardBuffer.push({
            timestamp: relativeTimestamp,
            pcmuData: Buffer.from(pcmuData)
        });

        this.stats.totalHeardPackets++;
        this.stats.totalHeardBytes += pcmuData.length;

        if (this.stats.totalHeardPackets % 100 === 0) {
            logger.debug(`MeetingRecorder: ${this.stats.totalHeardPackets} heard packets buffered`);
        }
    }

    generateSilence(durationMs, sampleRate = 8000) {
        const samplesNeeded = Math.floor((durationMs / 1000) * sampleRate);

        return Buffer.alloc(samplesNeeded, 0xFF); // PCMU silence is 0xFF (1 byte per sample)
    }

    // Note: convertPcmuBufferToPcm method removed - no longer needed as we maintain PCMU throughout

    alignAudioToMeetingDuration(audioBuffer, meetingDurationMs, sampleRate = 8000) {
        if (audioBuffer.length === 0) {
            // Return complete silence for the entire meeting duration
            return this.generateSilence(meetingDurationMs, sampleRate);
        }

        // Sort chunks by timestamp
        const sortedChunks = [...audioBuffer].sort((a, b) => a.timestamp - b.timestamp);

        /*
         * For sliding window audio, use continuous concatenation approach
         * This avoids artificial gaps caused by buffering delays
         */
        const alignedChunks = [];
        let currentTimeMs = 0;

        for (const chunk of sortedChunks) {
            // Skip chunks beyond meeting duration
            if (currentTimeMs >= meetingDurationMs) {
                break;
            }

            /*
             * Add silence gap only if there's a significant timing gap (>50ms)
             * This accounts for sliding window buffering delays
             */
            const expectedStartTime = Math.max(0, chunk.timestamp - 60); // Account for 60ms sliding window delay

            if (expectedStartTime > currentTimeMs + 50) {
                const silenceDuration = expectedStartTime - currentTimeMs;
                const silence = this.generateSilence(silenceDuration, sampleRate);

                alignedChunks.push(silence);
                currentTimeMs = expectedStartTime;
            }

            // Calculate actual chunk duration from data size (PCMU: 1 byte per sample)
            const chunkDurationMs = chunk.pcmuData.length / (sampleRate / 1000);

            // Add chunk data, truncating if necessary
            if (currentTimeMs + chunkDurationMs <= meetingDurationMs) {
                // Chunk fits completely
                alignedChunks.push(chunk.pcmuData);
                currentTimeMs += chunkDurationMs;
            } else {
                // Truncate chunk to fit
                const availableDuration = meetingDurationMs - currentTimeMs;

                if (availableDuration > 0) {
                    const samplesNeeded = Math.floor((availableDuration / 1000) * sampleRate);
                    const bytesNeeded = samplesNeeded; // PCMU: 1 byte per sample

                    if (bytesNeeded > 0 && bytesNeeded <= chunk.pcmuData.length) {
                        const truncatedChunk = chunk.pcmuData.slice(0, bytesNeeded);

                        alignedChunks.push(truncatedChunk);
                    }
                }
                currentTimeMs = meetingDurationMs;
                break;
            }
        }

        // Add final silence to reach exact meeting duration
        if (currentTimeMs < meetingDurationMs) {
            const finalSilenceDuration = meetingDurationMs - currentTimeMs;
            const finalSilence = this.generateSilence(finalSilenceDuration, sampleRate);

            alignedChunks.push(finalSilence);
        }

        return Buffer.concat(alignedChunks);
    }

    async saveMultiChannelRecording() {
        if (!this.meetingEndedAt) {
            logger.error('Meeting must be ended before saving multi-channel recording');

            return null;
        }

        // Calculate exact meeting duration from createdAt to endedAt
        const meetingDurationMs = this.meetingEndedAt.getTime() - this.meetingCreatedAt.getTime();

        logger.info(`Saving multi-channel recording for meeting ${this.meetingId}, duration: ${(meetingDurationMs / 1000).toFixed(2)}s`);

        const outputDir = this.meetingArtifactsPath;

        // Create directory if needed (should already exist, but just in case)
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const usernames = Array.from(this.users.keys()).sort(); // Consistent ordering
        const totalChannels = usernames.length * 2;

        // Prepare aligned audio data for each channel
        const channelData = [];

        // Generate comprehensive metadata
        const metadata = this._generateComprehensiveMetadata(meetingDurationMs, totalChannels, usernames);

        // Process each user's audio
        for (const username of usernames) {
            const userData = this.users.get(username);
            const channelInfo = this.channelMap.get(username);

            // Align spoken audio (PCMU)
            const alignedSpoken = this.alignAudioToMeetingDuration(
                userData.spokenBuffer,
                meetingDurationMs,
                AUDIO_CONFIGS.PCMU_RATE
            );

            // Align heard audio (PCMU)
            const alignedHeard = this.alignAudioToMeetingDuration(
                userData.heardBuffer,
                meetingDurationMs,
                AUDIO_CONFIGS.PCMU_RATE
            );

            // Store channel data
            channelData[channelInfo.spokenChannelIndex] = alignedSpoken;
            channelData[channelInfo.heardChannelIndex] = alignedHeard;

            // Channel data is added to metadata in _generateComprehensiveMetadata

            logger.info(`Aligned audio for ${username}: spoken=${alignedSpoken.length} bytes, heard=${alignedHeard.length} bytes`);
        }

        /*
         * Create interleaved multi-channel PCMU data
         * Use maximum channel length to avoid truncating any channel
         */
        const maxChannelLength = Math.max(...channelData.map((ch) => ch ? ch.length : 0));
        const samplesPerChannel = maxChannelLength; // PCMU: 1 byte per sample
        const interleavedData = new Uint8Array(samplesPerChannel * totalChannels);


        for (let sample = 0; sample < samplesPerChannel; sample++) {
            for (let channel = 0; channel < totalChannels; channel++) {
                const channelBuffer = channelData[channel];

                // Check if we have valid data at this sample position
                if (channelBuffer && sample < channelBuffer.length) {
                    interleavedData[sample * totalChannels + channel] = channelBuffer[sample];
                } else {
                    // Fill with PCMU silence if no data available
                    interleavedData[sample * totalChannels + channel] = 0xFF;
                }
            }
        }

        // Save multi-channel WAV file (PCMU format)
        const wavPath = path.join(outputDir, `${this.meetingId}_recording.wav`);
        const wav = new WaveFile();

        // Use fromScratch with μ-law encoding (8m = 8-bit μ-law)
        wav.fromScratch(
            totalChannels, // Number of channels
            AUDIO_CONFIGS.PCMU_RATE, // Sample rate (8000 Hz for PCMU)
            '8m', // 8m = 8-bit μ-law encoding
            interleavedData // Interleaved samples
        );

        fs.writeFileSync(wavPath, Buffer.from(wav.toBuffer()));

        // Save metadata
        const metadataPath = path.join(outputDir, `${this.meetingId}_metadata.json`);

        fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));

        logger.info(`Multi-channel recording saved: ${wavPath} (${totalChannels} channels)`);
        logger.info(`Metadata saved: ${metadataPath}`);
        logger.info(`Recording statistics:`, this.stats);

        return {
            wavFile: wavPath,
            metadataFile: metadataPath,
            channels: totalChannels,
            durationMs: meetingDurationMs,
            stats: this.stats
        };
    }

    setMeetingEndedAt(endedAt) {
        this.meetingEndedAt = endedAt;
    }

    _generateComprehensiveMetadata(meetingDurationMs, totalChannels, usernames) {
        // Create channel descriptions and mapping
        const channelDescriptions = {};
        const channelArray = [];
        const channelMapping = {};
        const participants = [];
        const participantDetails = {};

        // Build channel descriptions and participant info
        for (const username of usernames) {
            const channelInfo = this.channelMap.get(username);
            const details = this.participantDetails.get(username);

            // Add participant to list
            participants.push(username);
            participantDetails[username] = {
                callId: details.callId,
                joinTime: details.joinTime,
                languageFrom: details.languageFrom,
                languageTo: details.languageTo,
                aiProvider: details.aiProvider
            };

            // Spoken channel (original audio)
            const spokenKey = `${username}-original`;
            const spokenDesc = {
                channelIndex: channelInfo.spokenChannelIndex,
                username,
                audioType: 'original',
                direction: 'input',
                language: 'source',
                description: `${username}'s original audio`
            };

            channelDescriptions[spokenKey] = spokenDesc;
            channelArray[channelInfo.spokenChannelIndex] = spokenDesc;
            channelMapping[spokenKey] = channelInfo.spokenChannelIndex;

            // Heard channel (AI response audio)
            const heardKey = `${username}-ai-response`;
            const heardDesc = {
                channelIndex: channelInfo.heardChannelIndex,
                username,
                audioType: 'ai-response',
                direction: 'output',
                language: 'target',
                description: `${username}'s AI response audio`
            };

            channelDescriptions[heardKey] = heardDesc;
            channelArray[channelInfo.heardChannelIndex] = heardDesc;
            channelMapping[heardKey] = channelInfo.heardChannelIndex;
        }

        return {
            // Meeting ID and basic meeting info
            meetingId: this.meetingId,
            generatedAt: new Date().toISOString(),
            version: '2.0',

            // Meeting duration/timing information
            startTime: this.meetingCreatedAt.toISOString(),
            endTime: this.meetingEndedAt.toISOString(),
            durationMs: meetingDurationMs,

            // Audio format info
            audioFormat: {
                format: 'wav',
                encoding: 'PCMU',
                sampleRate: AUDIO_CONFIGS.PCMU_RATE,
                channels: totalChannels,
                bitsPerSample: 8,
                channelLayout: 'interleaved',
                description: 'Multi-channel PCMU WAV file with original and AI response audio streams'
            },

            files: {
                audio: `${this.meetingId}_recording.wav`,
                metadata: `${this.meetingId}_metadata.json`
            },

            // Channel mapping (which audio channel belongs to which participant)
            channels: {
                total: totalChannels,
                descriptions: channelDescriptions,
                byIndex: channelArray,
                mapping: channelMapping
            },

            // Participant list and their details + language settings
            participantCount: participants.length,
            participants,
            participantDetails
        };
    }

    clear() {
        for (const userData of this.users.values()) {
            userData.spokenBuffer = [];
            userData.heardBuffer = [];
        }
        logger.debug(`MeetingRecorder buffers cleared for meeting ${this.meetingId}`);
    }
}

module.exports = MeetingRecorder;
