"use strict";

const fs = require("fs");
const path = require("path");
const { getLogger } = require("../utils/logger");
const MeetingRecorder = require("../audio/MeetingRecorder");
const { MAGIC_NUMBERS } = require("../configs");

const logger = getLogger("meeting");

class Meeting {
  constructor(meetingId) {
    this.meetingId = meetingId;
    this.userSession = null; // Single user session
    this.createdAt = new Date();
    this.meetingStartTime = Date.now();
    this.endedAt = null;

    // Define the artifacts path for this meeting with timestamp
    const timestamp = this.createdAt
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, MAGIC_NUMBERS.TIMESTAMP_SLICE_LENGTH);

    this.meetingArtifactsPath = path.join(
      process.env.OUTPUT_PATH || './output',
      `${timestamp}_${this.meetingId}`
    );

    // Ensure the artifacts directory exists
    if (!fs.existsSync(this.meetingArtifactsPath)) {
      fs.mkdirSync(this.meetingArtifactsPath, { recursive: true });
      logger.info(
        `Created artifacts directory for meeting ${this.meetingId}: ${this.meetingArtifactsPath}`
      );
    } else {
      logger.debug(
        `Using existing artifacts directory for meeting ${this.meetingId}: ${this.meetingArtifactsPath}`
      );
    }

    this.transcriptionBuffer = [];

    // Single-channel meeting recorder - pass the artifacts path
    this.meetingRecorder = new MeetingRecorder(
      meetingId,
      this.createdAt,
      this.meetingArtifactsPath
    );
  }

  addUser(userSession) {
    this.userSession = userSession;

    // Add user to meeting recorder with participant details
    const userDetails = {
      callId: userSession.callId,
      joinTime: new Date().toISOString(),
      languageFrom: userSession.aiProvider?.getSourceLanguage?.() || null,
      languageTo: userSession.aiProvider?.getTargetLanguage?.() || null,
      aiProvider: userSession.aiProvider?.getName?.() || null,
    };

    this.meetingRecorder.addUser(userSession.username, userDetails);

    logger.info(
      `User ${userSession.username} added to meeting ${this.meetingId}`
    );
  }

  removeUser(callId) {
    if (this.userSession) {
      logger.info(
        `User ${this.userSession.username} removed from meeting ${this.meetingId}`
      );
      this.userSession = null;
      return true; // Meeting is always empty after removing the only user
    }
    return false;
  }

  getUserSessions() {
    return this.userSession ? [this.userSession] : [];
  }

  isEmpty() {
    return this.userSession === null;
  }

  /**
   * Process audio from user and send to Nova Sonic AI
   */
  async processUserAudio(userSession, pcmuData) {
    // Don't process if user is not established or no PCMU data
    if (
      userSession.callState !== "established" ||
      !pcmuData ||
      pcmuData.length === 0
    ) {
      return;
    }

    const timestamp = Date.now();

    // Record the audio that the user spoke
    this.meetingRecorder.addSpokenAudio(
      userSession.username,
      pcmuData,
      timestamp
    );

    // Send audio directly to Nova Sonic AI provider
    try {
      await userSession.aiProvider.processAudio(pcmuData);
    } catch (error) {
      logger.error(
        `Failed to send audio to Nova Sonic for user ${userSession.username}:`,
        error
      );
    }
  }

  async appendToTranscription(userSession, transcript) {
    this.transcriptionBuffer.push({
      username: userSession.username,
      providerName: userSession.aiProvider.getName(),
      ...transcript,
    });
  }

  async onAIResponseAudio(userSession, pcmuData) {
    logger.debug(
      `Received response audio from Nova Sonic for ${userSession.username}, size: ${pcmuData.length} bytes`
    );

    const timestamp = Date.now();

    // Record the audio as "heard" audio for the user
    this.meetingRecorder.addHeardAudio(
      userSession.username,
      pcmuData,
      timestamp
    );
  }

  async onInterruption(userSession, interruptionEvent) {
    logger.info(
      `Meeting ${this.meetingId}: Interruption detected for user ${userSession.username}`,
      {
        type: interruptionEvent.type,
        contentId: interruptionEvent.contentId,
        timestamp: interruptionEvent.timestamp
      }
    );

    // Add interruption event to transcription buffer
    this.transcriptionBuffer.push({
      username: userSession.username,
      providerName: userSession.aiProvider.getName(),
      text: "(interrupted)",
      role: "ASSISTANT",
      interrupted: true,
      timestamp: interruptionEvent.timestamp,
      interruptionType: interruptionEvent.type
    });

    // Could add additional meeting-level interruption handling here
    // such as analytics, metrics, or special recording markers
  }

  getMeetingMetrics() {
    return {
      meetingId: this.meetingId,
      createdAt: this.createdAt,
      endedAt: this.endedAt,
      hasUser: this.userSession !== null,
    };
  }

  async end() {
    this.endedAt = new Date();
    const durationSeconds = Math.round((this.endedAt - this.createdAt) / 1000);

    // Save transcription
    this.saveMeetingTranscription();

    // Save recording
    this.meetingRecorder.setMeetingEndedAt(this.endedAt);
    const audioResult = await this.meetingRecorder.saveMultiChannelRecording();

    if (audioResult) {
      logger.info(`Recording saved: ${audioResult.wavFile}`);
    }

    logger.info(
      `Meeting ${this.meetingId} ended after ${durationSeconds} seconds`
    );
    logger.info(`Audio metrics:`, this.getMeetingMetrics());
  }

  saveMeetingTranscription() {
    let transcriptContent = "Call Transcription Log\n";

    transcriptContent += `Started at: ${this.createdAt}\n`;
    transcriptContent += `Ended at: ${this.endedAt}\n`;
    transcriptContent += `--------------------------------------\n\n`;

    this.transcriptionBuffer.forEach((entry) => {
      const speaker = entry.role === 'USER' ? entry.username : 'AI Assistant';
      transcriptContent += `[${entry.timestamp}][${speaker}]: ${entry.text}\n`;
      if (entry.role === 'ASSISTANT') {
        transcriptContent += `Generated by ${entry.providerName}\n`;
      }
      transcriptContent += "\n";
    });

    const transcriptsPath = path.join(
      this.meetingArtifactsPath,
      "transcripts.txt"
    );

    fs.writeFileSync(transcriptsPath, transcriptContent, "utf8");

    logger.debug(
      `Transcriptions saved for meeting ${this.meetingId}: ${transcriptsPath}`
    );
  }
}

module.exports = Meeting;
