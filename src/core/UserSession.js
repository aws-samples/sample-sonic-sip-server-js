"use strict";

const crypto = require("crypto");
const AudioOutputHandler = require("../audio/AudioOutputHandler");
const AudioInputHandler = require("../audio/AudioInputHandler");
const { MAGIC_NUMBERS } = require("../configs");
const { getLogger } = require("../utils/logger");
const { getConfigurationCoordinator } = require("./ConfigurationCoordinator");

const logger = getLogger("session");
const audioLogger = getLogger("audio");

class UserSession {
  constructor(
    callId,
    fromTag,
    rtpPort,
    rtpInternalIP,
    username,
    meeting,
    codecConfig,
    userConfig,
    remoteRtpHost,
    remoteRtpPort,
    inviteMessage
  ) {
    this.callId = callId;
    this.fromTag = fromTag;
    this.rtpPort = rtpPort;
    this.rtpInternalIP = rtpInternalIP;
    this.callState = "idle";
    this.remoteRtpPort = remoteRtpPort;
    this.remoteRtpHost = remoteRtpHost;
    this.username = username;
    this.meeting = meeting;
    this.codecConfig = codecConfig;
    this.inviteMessage = inviteMessage;

    this.last180 = null;
    this.last200OK = null;

    this.toTag = crypto.randomBytes(8).toString("hex");
    this.sessionId = Math.floor(
      Math.random() * MAGIC_NUMBERS.SESSION_ID_MULTIPLIER
    ).toString();
    this.aiProvider = new userConfig.provider(
      this.callId,
      userConfig.languageTo,
      this.codecConfig.codec
    );

    // Create contextual prefix for all log messages
    this.logPrefix = `[${this.meeting?.meetingId || "no-meeting"}|${this.username
      }|${this.remoteRtpHost}:${this.remoteRtpPort
      }|${this.aiProvider.getName()}]`;
    logger.debug(`${this.logPrefix} Creating session for user ${username}`);

    /*
     * Create audio handlers
     */
    this.audioInputHandler = new AudioInputHandler(
      this.username,
      this.meeting.meetingId,
      this.rtpPort,
      this.rtpInternalIP,
      this.codecConfig,
      this.remoteRtpHost,
      this.remoteRtpPort
    );

    // AudioOutputHandler uses the same socket as AudioInputHandler
    this.audioOutputHandler = null; // Will be initialized after input handler

    this.setupAudioHandlers();
  }

  async setupAudioHandlers() {
    // Initialize AI provider
    await this.aiProvider.initialize();
    this.aiProvider.onAudioOutput((pcmuData) =>
      this.onAIResponseAudio(pcmuData)
    );
    this.aiProvider.onTranscriptOutput((transcript) =>
      this.onTranscription(transcript)
    );
    this.aiProvider.onInterruption((interruptionEvent) =>
      this.onInterruption(interruptionEvent)
    );
    this.aiProvider.onError((error) =>
      this.onAIProviderError(error)
    );

    // Register AI provider with configuration coordinator
    try {
      const configCoordinator = getConfigurationCoordinator();
      await configCoordinator.registerAIProvider(this.aiProvider);

      // If the AI provider has a tool manager, register it too
      if (this.aiProvider.toolManager) {
        configCoordinator.registerToolManager(this.aiProvider.toolManager);
      }

      logger.debug(`${this.logPrefix} AI provider registered with configuration coordinator`);
    } catch (error) {
      logger.warn(`${this.logPrefix} Failed to register AI provider with configuration coordinator: ${error.message}`);
    }

    // Initialize audio input handler
    await this.audioInputHandler.initialize();

    // Set up callback for received audio - send directly to Nova Sonic
    this.audioInputHandler.onAudioReceived(async (pcmuData) => {
      if (this.meeting) {
        await this.meeting.processUserAudio(this, pcmuData);
      }
    });

    // Create audio output handler using the same RTP socket
    const { rtpSocket } = this.audioInputHandler;

    this.audioOutputHandler = new AudioOutputHandler(
      this.username,
      this.meeting.meetingId,
      rtpSocket,
      this.codecConfig,
      this.remoteRtpHost,
      this.remoteRtpPort
    );

    logger.info(`${this.logPrefix} Audio handlers initialized`);
  }

  startAudioHandler() {
    // Start both input and output handlers
    this.audioInputHandler.start();
    this.audioOutputHandler.start();

    // Update call state to allow audio processing
    if (this.callState === "active") {
      this.callState = "established";
    }
  }

  async onAIResponseAudio(pcmuData) {
    if (this.callState === "established") {
      this.audioOutputHandler.addAudioPacket(pcmuData, this.callState);

      await this.meeting.onAIResponseAudio(this, pcmuData);
    }
  }

  async onTranscription(transcript) {
    if (this.meeting) {
      await this.meeting.appendToTranscription(this, transcript);
    }
  }

  async onInterruption(interruptionEvent) {
    logger.info(`${this.logPrefix} Interruption detected: ${interruptionEvent.type}`, {
      contentId: interruptionEvent.contentId,
      timestamp: interruptionEvent.timestamp
    });

    // Clear audio output buffer immediately
    if (this.audioOutputHandler && interruptionEvent.type === "AUDIO_INTERRUPTED") {
      const discardedBytes = this.audioOutputHandler.clearAudioBuffer();

      logger.info(`${this.logPrefix} Audio interruption handled - ${discardedBytes} bytes discarded from buffer`);

      // Notify meeting about interruption
      if (this.meeting) {
        await this.meeting.onInterruption(this, interruptionEvent);
      }
    }
  }

  async onAIProviderError(error) {
    logger.error(`${this.logPrefix} *** AI PROVIDER FAILED ***`, {
      error: error.message,
      stack: error.stack,
      timestamp: new Date().toISOString(),
      callState: this.callState,
      aiProviderConnected: this.aiProvider?.isConnected,
      aiProviderActive: this.aiProvider?.isActive
    });

    // Log prominently to console as well so it's very visible
    console.error(`\n🚨 AI PROVIDER FAILURE - ${this.logPrefix}`);
    console.error(`Error: ${error.message}`);
    console.error(`Time: ${new Date().toISOString()}`);
    console.error(`Call will continue but AI responses will stop\n`);
  }

  async cleanup() {
    // Unregister AI provider from configuration coordinator
    if (this.aiProvider) {
      try {
        const configCoordinator = getConfigurationCoordinator();
        configCoordinator.unregisterAIProvider(this.aiProvider);

        // If the AI provider has a tool manager, unregister it too
        if (this.aiProvider.toolManager) {
          configCoordinator.unregisterToolManager(this.aiProvider.toolManager);
        }

        logger.debug(`${this.logPrefix} AI provider unregistered from configuration coordinator`);
      } catch (error) {
        logger.warn(`${this.logPrefix} Failed to unregister AI provider from configuration coordinator: ${error.message}`);
      }
    }

    // Stop audio handlers
    if (this.audioOutputHandler) {
      this.audioOutputHandler.stop();
    }

    if (this.audioInputHandler) {
      this.audioInputHandler.stop();
      await this.audioInputHandler.cleanup();
    }

    if (this.aiProvider) {
      try {
        await this.aiProvider.close();
      } catch (err) {
        logger.warn(`${this.logPrefix} AI provider already closed ${err}`);
      }
    }
  }
}

module.exports = UserSession;
