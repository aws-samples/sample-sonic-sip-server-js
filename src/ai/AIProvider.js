'use strict';

class AIProvider {
    constructor(sessionId, targetLanguage, codec) {
        if (new.target === AIProvider) {
            throw new Error('AIProvider is an abstract class and cannot be instantiated directly');
        }

        this.sessionId = sessionId;
        this.targetLanguage = targetLanguage;
        this.codec = codec;
        this.isConnected = false;

        this.audioOutputCallback = null;
        this.transcriptOutputCallback = null;
        this.errorCallback = null;
        this.interruptionCallback = null;
    }

    getName() {
        throw new Error('getName() method must be implemented by subclass');
    }

    async initialize() {
        throw new Error('initialize() method must be implemented by subclass');
    }

    async processAudio(_audioData) {
        throw new Error('processAudio() method must be implemented by subclass');
    }

    async close() {
        throw new Error('close() method must be implemented by subclass');
    }

    onAudioOutput(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Audio output callback must be a function');
        }
        this.audioOutputCallback = callback;
    }

    onTranscriptOutput(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Transcript output callback must be a function');
        }
        this.transcriptOutputCallback = callback;
    }

    onError(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Error callback must be a function');
        }
        this.errorCallback = callback;
    }

    onInterruption(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Interruption callback must be a function');
        }
        this.interruptionCallback = callback;
    }

    getLanguageName(code) {
        const languages = {
            en: 'English',
            it: 'Italian',
            es: 'Spanish',
            de: 'German',
            fr: 'French'
        };

        return languages[code] || code;
    }
}

module.exports = AIProvider;
