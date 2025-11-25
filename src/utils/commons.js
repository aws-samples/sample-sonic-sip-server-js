'use strict';

const AUDIO_CONFIGS = {
    PCM_RATE: 24000,
    PCMU_RATE: 8000,
    PCMA_RATE: 8000
};

const SUPPORTED_LANGUAGES = ['en', 'de', 'es', 'it', 'fr'];

const getRandomLanguage = () => SUPPORTED_LANGUAGES[Math.floor(Math.random() * SUPPORTED_LANGUAGES.length)];

module.exports = {
    getRandomLanguage,
    AUDIO_CONFIGS,
    SUPPORTED_LANGUAGES
};
