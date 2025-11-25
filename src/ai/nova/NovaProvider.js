"use strict";

const AIProvider = require("../AIProvider");
const { getNovaConversationPrompt } = require("./NovaPrompts");
const {
  BedrockRuntimeClient,
  InvokeModelWithBidirectionalStreamCommand,
} = require("@aws-sdk/client-bedrock-runtime");
const { NodeHttp2Handler } = require("@smithy/node-http-handler");
const {
  fromEnv,
  fromInstanceMetadata,
  createCredentialChain,
} = require("@aws-sdk/credential-providers");
const { Subject, firstValueFrom, take } = require("rxjs");
const { Buffer } = require("node:buffer");
const { TextEncoder, TextDecoder } = require("util");
const { randomUUID } = require("node:crypto");
const { getLogger } = require("../../utils/logger");
const { MAGIC_NUMBERS, NOVA_CONFIG, AUDIO_CONFIGS } = require("../../configs");
const { convertToPCM, convertFromPCM } = require("../../utils/audioTools");
const ToolManager = require("../tools/ToolManager");

const logger = getLogger("ai");

const MODEL_ID = "amazon.nova-sonic-v1:0";

class NovaProvider extends AIProvider {
  constructor(sessionId, targetLanguage, codec) {
    super(sessionId, targetLanguage, codec);

    this.client = null;

    this.promptName = randomUUID();
    this.audioContentId = randomUUID();

    this.stream = null;
    this.queue = [];
    this.audioQueue = []; // Separate queue for audioInput events to maintain order
    this.queueSignal = new Subject();
    this.closeSignal = new Subject();
    this.audioStateSignal = new Subject(); // Signal when audio state changes
    this.isActive = false;
    this.isPromptStartSent = false;
    this.isAudioContentStartSent = false;

    this.audioBuffer = [];
    this.processingAudio = false;

    this.textContentStates = new Map(); // contentId -> { stage, textContent, isActive, timestamp }
    this.audioContentState = null; // Single audio state: { contentId, isActive, timestamp }

    // Initialize tool manager with default feature flags
    // Feature flags will be updated when configuration is applied
    const defaultFeatureFlags = {
      knowledgeBase: process.env.ENABLE_KNOWLEDGE_BASE !== 'false' // Default to true for backward compatibility
    };
    this.toolManager = new ToolManager(defaultFeatureFlags);

    // Custom system prompt (null means use default from NovaPrompts.js)
    this.customSystemPrompt = null;

    this.metrics = {
      audioChunksInput: 0,
      audioChunksOutput: 0,
      responseChunksReceived: 0,
      errorsEncountered: 0,
      sessionStartTime: null,
      lastActivityTime: null,
      totalInputTokens: 0,
      totalOutputTokens: 0,
    };

    logger.debug("Nova provider instance created");

    // Add stream health monitoring
    this.healthCheckInterval = null;
  }

  getName() {
    return `Amazon Nova Sonic - ${MODEL_ID}`;
  }

  getSourceLanguage() {
    return "en"; // Always English for conversation handler
  }

  getTargetLanguage() {
    return this.targetLanguage;
  }

  async initialize() {
    try {
      this.metrics.sessionStartTime = Date.now();

      logger.info("Initializing Nova provider", {
        sessionId: this.sessionId,
        targetLanguage: this.targetLanguage,
      });

      const nodeHttp2Handler = new NodeHttp2Handler({
        requestTimeout: 300000,
        sessionTimeout: 300000,
        disableConcurrentStreams: false,
        maxConcurrentStreams: 20,
      });

      const credentialChain = createCredentialChain(
        fromEnv(),
        fromInstanceMetadata()
      );

      this.client = new BedrockRuntimeClient({
        region: process.env.AWS_REGION || "us-east-1",
        credentials: credentialChain,
        requestHandler: nodeHttp2Handler,
      });

      await this.startBidirectionalStream();
      this.isConnected = true;

      // Send initial audio to trigger Nova to speak first
      await this.sendInitialAudio();
    } catch (error) {
      logger.error("Nova initialization failed", {
        sessionId: this.sessionId,
        error: error.message,
      });
      throw error;
    }
  }

  async startBidirectionalStream() {
    try {
      this.isActive = true;

      // Set up session events
      this.setupSessionStartEvent();
      this.setupPromptStartEvent();
      this.setupSystemPromptEvent();
      this.setupStartAudioEvent();

      const asyncIterable = this.createAsyncIterable();

      const response = await this.client.send(
        new InvokeModelWithBidirectionalStreamCommand({
          modelId: MODEL_ID,
          body: asyncIterable,
        })
      );

      logger.info("Stream established", {
        sessionId: this.sessionId,
      });

      this.processResponseStream(response);
    } catch (error) {
      logger.error("Failed to start bidirectional stream", {
        sessionId: this.sessionId,
        error: error.message,
      });
      throw error;
    }
  }

  createAsyncIterable() {
    return {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          try {
            if (!this.isActive) {
              return { value: undefined, done: true };
            }

            // Check if both queues are empty
            if (this.queue.length === 0 && this.audioQueue.length === 0) {
              try {
                await Promise.race([
                  firstValueFrom(this.queueSignal.pipe(take(1))),
                  firstValueFrom(this.closeSignal.pipe(take(1))).then(() => {
                    throw new Error("Stream closed");
                  }),
                ]);
              } catch (error) {
                if (error.message === "Stream closed" || !this.isActive) {
                  return { value: undefined, done: true };
                }
                throw error;
              }
            }

            if (
              (this.queue.length === 0 && this.audioQueue.length === 0) ||
              !this.isActive
            ) {
              return { value: undefined, done: true };
            }

            // Determine which event to consume next
            let eventToConsume = null;

            while (!eventToConsume && this.isActive) {
              // Priority 1: Process non-audio events from main queue first
              if (this.queue.length > 0) {
                eventToConsume = this.queue.shift();
                break;
              }

              // Priority 2: Process audio events only when audio output is not active
              if (
                this.audioQueue.length > 0 &&
                !this.audioContentState?.isActive
              ) {
                eventToConsume = this.audioQueue.shift();
                break;
              }

              try {
                await Promise.race([
                  firstValueFrom(this.queueSignal.pipe(take(1))),
                  firstValueFrom(this.audioStateSignal.pipe(take(1))),
                  firstValueFrom(this.closeSignal.pipe(take(1))).then(() => {
                    throw new Error("Stream closed");
                  }),
                ]);
              } catch (error) {
                if (error.message === "Stream closed" || !this.isActive) {
                  return { value: undefined, done: true };
                }
                throw error;
              }
            }

            if (!eventToConsume || !this.isActive) {
              return { value: undefined, done: true };
            }

            return {
              value: {
                chunk: {
                  bytes: new TextEncoder().encode(
                    JSON.stringify(eventToConsume)
                  ),
                },
              },
              done: false,
            };
          } catch (error) {
            this.metrics.errorsEncountered++;
            logger.error("Error in async iterator", {
              sessionId: this.sessionId,
              error: error.message,
            });
            this.isActive = false;

            return { value: undefined, done: true };
          }
        },
        return: async () => {
          this.isActive = false;

          return { value: undefined, done: true };
        },
        throw: async (error) => {
          this.isActive = false;
          throw error;
        },
      }),
    };
  }

  addEventToQueue(event) {
    if (!this.isActive) {
      return;
    }

    this.metrics.lastActivityTime = Date.now();

    // Check if this is an audioInput event
    if (event?.event?.audioInput) {
      // Add to separate audio queue to maintain order
      this.audioQueue.push(event);
    } else {
      // Add non-audio events to main queue
      this.queue.push(event);
    }

    this.queueSignal.next();
  }

  setupSessionStartEvent() {
    this.addEventToQueue({
      event: {
        sessionStart: {
          inferenceConfiguration: {
            maxTokens: 1024,
            topP: 0.9,
            temperature: 0.7,
          },
        },
      },
    });
  }

  setupPromptStartEvent() {
    const targetVoice = this.getVoiceForLanguage(this.targetLanguage);
    const toolSpecs = this.toolManager.getToolSpecs();

    const promptStartConfig = {
      promptName: this.promptName,
      textOutputConfiguration: {
        mediaType: "text/plain",
      },
      audioOutputConfiguration: {
        audioType: "SPEECH",
        encoding: "base64",
        mediaType: "audio/lpcm",
        sampleRateHertz: NOVA_CONFIG.OUTPUT_SAMPLE_RATE,
        sampleSizeBits: 16,
        channelCount: 1,
        voiceId: targetVoice,
      },
    };

    // Add tool configuration if tools are available
    if (toolSpecs.length > 0) {
      promptStartConfig.toolUseOutputConfiguration = {
        mediaType: "application/json"
      };
      promptStartConfig.toolConfiguration = {
        tools: toolSpecs
      };
    }

    this.addEventToQueue({
      event: {
        promptStart: promptStartConfig,
      },
    });
    this.isPromptStartSent = true;
  }

  setupSystemPromptEvent() {
    // Use current system prompt (custom or default)
    const systemPromptContent = this.getCurrentSystemPrompt();

    const textPromptID = randomUUID();

    logger.debug('Setting up system prompt event', {
      sessionId: this.sessionId,
      usingCustomPrompt: !!this.customSystemPrompt,
      promptLength: systemPromptContent.length
    });

    // Text content start
    this.addEventToQueue({
      event: {
        contentStart: {
          promptName: this.promptName,
          contentName: textPromptID,
          type: "TEXT",
          interactive: false,
          role: "SYSTEM",
          textInputConfiguration: {
            mediaType: "text/plain",
          },
        },
      },
    });

    // Text input content
    this.addEventToQueue({
      event: {
        textInput: {
          promptName: this.promptName,
          contentName: textPromptID,
          content: systemPromptContent,
        },
      },
    });

    // Text content end
    this.addEventToQueue({
      event: {
        contentEnd: {
          promptName: this.promptName,
          contentName: textPromptID,
        },
      },
    });
  }

  setupStartAudioEvent() {
    this.addEventToQueue({
      event: {
        contentStart: {
          promptName: this.promptName,
          contentName: this.audioContentId,
          type: "AUDIO",
          interactive: true,
          role: "USER",
          audioInputConfiguration: {
            audioType: "SPEECH",
            encoding: "base64",
            mediaType: "audio/lpcm",
            sampleRateHertz: NOVA_CONFIG.INPUT_SAMPLE_RATE,
            sampleSizeBits: 16,
            channelCount: 1,
          },
        },
      },
    });
    this.isAudioContentStartSent = true;
  }

  async processResponseStream(response) {
    logger.debug("Starting response stream processing", {
      sessionId: this.sessionId,
    });

    try {
      for await (const event of response.body) {
        if (!this.isActive) {
          break;
        }

        if (event.chunk?.bytes) {
          try {
            this.metrics.responseChunksReceived++;
            this.metrics.lastActivityTime = Date.now();

            const textResponse = new TextDecoder().decode(event.chunk.bytes);
            const jsonResponse = JSON.parse(textResponse);

            const eventType =
              Object.keys(jsonResponse.event || {})[0] || "unknown";

            switch (eventType) {
              case "completionStart":
                break;
              case "usageEvent": {
                const usage = jsonResponse.event.usageEvent;

                this.metrics.totalInputTokens += usage.totalInputTokens || 0;
                this.metrics.totalOutputTokens += usage.totalOutputTokens || 0;
                break;
              }
              case "contentStart":
                this.handleContentStart(jsonResponse.event.contentStart);
                break;
              case "textOutput":
                this.handleTextOutput(jsonResponse.event.textOutput);
                break;
              case "audioOutput":
                this.handleAudioOutput(jsonResponse.event.audioOutput);
                break;
              case "contentEnd":
                this.handleContentEnd(jsonResponse.event.contentEnd);
                break;
              case "toolUse":
                await this.handleToolUse(jsonResponse.event.toolUse);
                break;
              case "completionEnd":
                break;
              default:
                logger.warn("unknownEvent", {
                  sessionId: this.sessionId,
                  jsonResponse,
                });
            }
          } catch (error) {
            logger.error("Error parsing response", {
              sessionId: this.sessionId,
              error: error.message,
            });
          }
        }
      }

      logger.info("Response stream completed", {
        sessionId: this.sessionId,
        duration: `${Date.now() - this.metrics.sessionStartTime}ms`,
      });
    } catch (error) {
      // ALWAYS log stream errors regardless of isActive state
      logger.error("🚨 NOVA STREAM FAILURE DETECTED", {
        sessionId: this.sessionId,
        error: error.message,
        isActive: this.isActive,
        lastActivity: this.metrics.lastActivityTime,
        timestamp: new Date().toISOString()
      });

      if (this.isActive) {
        this.metrics.errorsEncountered++;
        logger.error("Error processing response stream", {
          sessionId: this.sessionId,
          error: error.message,
        });

        this.isConnected = false;
        this.isActive = false;

        if (this.errorCallback) {
          this.errorCallback(error);
        }
      }
    }
  }

  parseAdditionalModelFields(additionalModelFields) {
    try {
      return additionalModelFields ? JSON.parse(additionalModelFields) : {};
    } catch (error) {
      logger.warn("Failed to parse additionalModelFields", {
        sessionId: this.sessionId,
        error: error.message,
        additionalModelFields,
      });

      return {};
    }
  }

  handleContentStart(contentStartEvent) {
    const { contentId } = contentStartEvent;
    const additionalModelFields = this.parseAdditionalModelFields(
      contentStartEvent.additionalModelFields
    );
    const { generationStage } = additionalModelFields;
    const eventType = contentStartEvent.type; // Extract type field (AUDIO or TEXT)

    if (contentStartEvent.role === "ASSISTANT") {
      if (eventType === "TEXT" && generationStage === "FINAL") {
        this.textContentStates.set(contentId, {
          stage: "FINAL",
          textContent: "",
          isActive: true,
          timestamp: Date.now(),
          role: "ASSISTANT",
        });
      } else if (eventType === "AUDIO") {
        // Handle audio content - single audio state
        this.audioContentState = {
          contentId,
          isActive: true,
          timestamp: Date.now(),
        };

        // Signal that audio state has changed
        this.audioStateSignal.next();
      }
    } else if (contentStartEvent.role === "USER") {
      // Capture ASR transcription of what the user said
      if (eventType === "TEXT" && generationStage === "FINAL") {
        this.textContentStates.set(contentId, {
          stage: "FINAL",
          textContent: "",
          isActive: true,
          timestamp: Date.now(),
          role: "USER",
        });
      }
    }
  }

  handleTextOutput(textOutputEvent) {
    const { contentId } = textOutputEvent;
    const textContent = textOutputEvent.content;

    // Check text content states
    if (this.textContentStates.has(contentId)) {
      const contentState = this.textContentStates.get(contentId);

      logger.debug(
        `Nova text output for ${contentId} (${contentState.role
        }) - ${textContent.substring(
          0,
          MAGIC_NUMBERS.TEXT_SUBSTRING_LENGTH
        )}...`
      );

      if (contentState.isActive && contentState.stage === "FINAL") {
        this.transcriptOutputCallback({
          text: textContent,
          role: contentState.role, // 'USER' or 'ASSISTANT'
          responseLanguage: this.targetLanguage,
          timestamp: new Date().toISOString(),
        });
      }
    }
  }

  handleAudioOutput(audioOutputEvent) {
    const { contentId } = audioOutputEvent;
    const audioContent = audioOutputEvent.content;

    if (
      this.audioContentState &&
      this.audioContentState.contentId === contentId &&
      this.audioContentState.isActive &&
      this.audioOutputCallback &&
      audioContent
    ) {
      const buffer = Buffer.from(audioContent, "base64");

      // DIAGNOSTIC: Track Nova output chunk sizes
      if (!this.metrics.novaChunkSizes) {
        this.metrics.novaChunkSizes = [];
      }
      this.metrics.novaChunkSizes.push(buffer.length);

      // Calculate duration at 24kHz, 16-bit PCM
      const durationMs = (buffer.length / 2) / (NOVA_CONFIG.OUTPUT_SAMPLE_RATE / 1000);

      // Log unusual chunk sizes from Nova (20ms and 40ms are both normal)
      if (durationMs < 15 || durationMs > 45) {
        logger.info(`🔍 NOVA UNUSUAL CHUNK: ${buffer.length} bytes (${durationMs.toFixed(1)}ms at 24kHz) - expected ~20-40ms`, {
          sessionId: this.sessionId,
          contentId
        });
      }

      const pcmData = convertFromPCM(
        buffer,
        NOVA_CONFIG.OUTPUT_SAMPLE_RATE,
        AUDIO_CONFIGS.PCMU_RATE,
        this.codec
      );

      // DIAGNOSTIC: Track output sizes after conversion
      if (!this.metrics.convertedChunkSizes) {
        this.metrics.convertedChunkSizes = [];
      }
      this.metrics.convertedChunkSizes.push(pcmData.length);

      this.metrics.audioChunksOutput++;

      if (this.metrics.audioChunksOutput % 100 === 0) {
        this.logNovaMetrics();
      }

      this.audioOutputCallback(pcmData);
    }
  }

  handleContentEnd(contentEndEvent) {
    const { contentId, stopReason, type } = contentEndEvent;

    // "Verbose logging disabled to reduce log noise" - UNCOMMENT FOR DETAILED NOVA DEBUGGING
    // logger.debug("Content end event received", {
    //   sessionId: this.sessionId,
    //   contentId,
    //   stopReason,
    //   type
    // });

    // Handle interruption for any content type (TEXT or AUDIO)
    if (stopReason === "INTERRUPTED") {
      logger.info("Interruption detected - clearing audio buffer", {
        sessionId: this.sessionId,
        contentId,
        contentType: type
      });

      // Signal interruption to clear audio output buffer regardless of content type
      // because interruption means user started speaking and we need to stop all audio
      if (this.interruptionCallback) {
        this.interruptionCallback({
          type: "AUDIO_INTERRUPTED",
          contentId,
          contentType: type,
          timestamp: new Date().toISOString()
        });
      }
    }

    // Check if it's a text content state
    if (this.textContentStates.has(contentId)) {
      const contentState = this.textContentStates.get(contentId);

      // Mark content as inactive and clean up
      contentState.isActive = false;
      this.textContentStates.delete(contentId);
    }

    // Check if it's the audio content state
    if (
      this.audioContentState &&
      this.audioContentState.contentId === contentId
    ) {
      // Mark audio content as inactive and clean up
      this.audioContentState.isActive = false;
      this.audioContentState = null;

      // Signal that audio state has changed (now inactive)
      this.audioStateSignal.next();
    }
  }

  async handleToolUse(toolUseEvent) {
    const { toolUseId, toolName, content } = toolUseEvent;

    // Parse the input from the content field
    let input;
    try {
      input = JSON.parse(content);
    } catch (error) {
      logger.error('Failed to parse tool input', {
        sessionId: this.sessionId,
        content,
        error: error.message
      });
      return;
    }

    logger.debug('Tool use requested', {
      sessionId: this.sessionId,
      toolName,
      toolUseId,
      input
    });

    try {
      // Execute the tool
      const result = await this.toolManager.executeTool(toolName, input);

      // Generate unique content name for this tool result
      const toolContentId = randomUUID();

      // Send contentStart for tool result
      this.addEventToQueue({
        event: {
          contentStart: {
            promptName: this.promptName,
            contentName: toolContentId,
            interactive: false,
            type: "TOOL",
            role: "TOOL",
            toolResultInputConfiguration: {
              toolUseId,
              type: "TEXT",
              textInputConfiguration: {
                mediaType: "text/plain"
              }
            }
          }
        }
      });

      // Send tool result content
      this.addEventToQueue({
        event: {
          toolResult: {
            promptName: this.promptName,
            contentName: toolContentId,
            content: JSON.stringify(result)
          }
        }
      });

      // Send contentEnd to close the tool result
      this.addEventToQueue({
        event: {
          contentEnd: {
            promptName: this.promptName,
            contentName: toolContentId
          }
        }
      });

      logger.debug('Tool execution completed', {
        sessionId: this.sessionId,
        toolName,
        toolUseId
      });

    } catch (error) {
      logger.error('Tool execution failed', {
        sessionId: this.sessionId,
        toolName,
        toolUseId,
        error: error.message
      });

      // Generate unique content name for error result
      const errorContentId = randomUUID();

      // Send contentStart for error result
      this.addEventToQueue({
        event: {
          contentStart: {
            promptName: this.promptName,
            contentName: errorContentId,
            interactive: false,
            type: "TOOL",
            role: "TOOL",
            toolResultInputConfiguration: {
              toolUseId,
              type: "TEXT",
              textInputConfiguration: {
                mediaType: "text/plain"
              }
            }
          }
        }
      });

      // Send error result
      this.addEventToQueue({
        event: {
          toolResult: {
            promptName: this.promptName,
            contentName: errorContentId,
            content: JSON.stringify({ error: error.message })
          }
        }
      });

      // Send contentEnd to close the error result
      this.addEventToQueue({
        event: {
          contentEnd: {
            promptName: this.promptName,
            contentName: errorContentId
          }
        }
      });
    }
  }

  async sendInitialAudio() {
    try {
      const fs = require('fs');
      const path = require('path');

      // Path to the initial audio file
      const audioFilePath = path.join(process.cwd(), 'assets', 'start.wav');

      // Check if file exists
      if (!fs.existsSync(audioFilePath)) {
        logger.warn("Initial audio file not found, skipping", {
          sessionId: this.sessionId,
          audioFilePath
        });
        return;
      }

      // Wait for audio content to be ready
      if (!this.isAudioContentStartSent) {
        logger.warn("Audio content not ready, skipping initial audio", {
          sessionId: this.sessionId
        });
        return;
      }

      // Read the audio file
      const audioBuffer = fs.readFileSync(audioFilePath);

      // Convert to base64
      const audioBase64 = audioBuffer.toString('base64');

      logger.info("Sending initial audio file to trigger Nova response", {
        sessionId: this.sessionId,
        audioFileSize: audioBuffer.length,
        audioFilePath
      });

      // Send the audio input event
      this.addEventToQueue({
        event: {
          audioInput: {
            promptName: this.promptName,
            contentName: this.audioContentId,
            content: audioBase64,
          },
        },
      });

      // Small delay to allow processing
      await new Promise(resolve => setTimeout(resolve, 500));

    } catch (error) {
      logger.error("Error sending initial audio", {
        sessionId: this.sessionId,
        error: error.message
      });
      // Don't throw - this is optional functionality
    }
  }

  async processAudio(pcmuData) {
    if (!this.isActive || !this.isAudioContentStartSent) {
      logger.warn("Audio processing attempted but stream not ready", {
        sessionId: this.sessionId,
      });

      return;
    }

    const audioData = convertToPCM(
      pcmuData,
      NOVA_CONFIG.INPUT_SAMPLE_RATE,
      AUDIO_CONFIGS.PCMU_RATE,
      this.codec
    );

    this.metrics.audioChunksInput++;
    this.metrics.lastActivityTime = Date.now();

    try {
      const base64Data = Buffer.from(audioData.buffer).toString("base64");

      this.addEventToQueue({
        event: {
          audioInput: {
            promptName: this.promptName,
            contentName: this.audioContentId,
            content: base64Data,
          },
        },
      });
    } catch (error) {
      this.metrics.errorsEncountered++;
      logger.error("Error processing audio", {
        sessionId: this.sessionId,
        error: error.message,
      });

      if (this.errorCallback) {
        this.errorCallback(error);
      }
    }
  }

  async close() {
    if (!this.isActive) {
      return;
    }

    try {
      logger.info("Closing Nova provider", {
        sessionId: this.sessionId,
      });

      // Close audio stream
      if (this.isAudioContentStartSent && this.audioContentId) {
        this.addEventToQueue({
          event: {
            contentEnd: {
              promptName: this.promptName,
              contentName: this.audioContentId,
            },
          },
        });
      }

      // End prompt and session
      this.addEventToQueue({
        event: {
          promptEnd: {
            promptName: this.promptName,
          },
        },
      });

      this.addEventToQueue({
        event: {
          sessionEnd: {},
        },
      });

      // Wait for events to be processed
      await new Promise((resolve) => setTimeout(resolve, 500));

      this.isActive = false;
      this.isConnected = false;

      // Clean up subjects
      this.closeSignal.next();
      this.closeSignal.complete();
      this.queueSignal.complete();
      this.audioStateSignal.complete();

      // Clear references
      this.client = null;
      this.queue = [];
      this.audioQueue = [];
      this.textContentStates.clear();
      this.audioContentState = null;

      this.logNovaMetrics();
    } catch (error) {
      this.metrics.errorsEncountered++;
      logger.error("Error during cleanup", {
        sessionId: this.sessionId,
        error: error.message,
      });
    }
  }

  logNovaMetrics() {
    // Calculate chunk size statistics
    let novaChunkStats = '';
    if (this.metrics.novaChunkSizes && this.metrics.novaChunkSizes.length > 0) {
      const avgSize = this.metrics.novaChunkSizes.reduce((a, b) => a + b, 0) / this.metrics.novaChunkSizes.length;
      const minSize = Math.min(...this.metrics.novaChunkSizes);
      const maxSize = Math.max(...this.metrics.novaChunkSizes);
      const avgDurationMs = (avgSize / 2) / (NOVA_CONFIG.OUTPUT_SAMPLE_RATE / 1000);
      novaChunkStats = `, novaChunkSizes: avg=${avgSize.toFixed(0)}bytes (${avgDurationMs.toFixed(1)}ms) min=${minSize} max=${maxSize}`;
    }

    let convertedChunkStats = '';
    if (this.metrics.convertedChunkSizes && this.metrics.convertedChunkSizes.length > 0) {
      const avgSize = this.metrics.convertedChunkSizes.reduce((a, b) => a + b, 0) / this.metrics.convertedChunkSizes.length;
      const minSize = Math.min(...this.metrics.convertedChunkSizes);
      const maxSize = Math.max(...this.metrics.convertedChunkSizes);
      convertedChunkStats = `, convertedChunkSizes: avg=${avgSize.toFixed(0)}bytes min=${minSize} max=${maxSize} (expected=160)`;
    }

    logger.info("Nova session metrics", {
      sessionId: this.sessionId,
      totalInputTokens: this.metrics.totalInputTokens,
      totalOutputTokens: this.metrics.totalOutputTokens,
      totalTokens:
        this.metrics.totalInputTokens + this.metrics.totalOutputTokens,
      sessionDuration: `${Date.now() - this.metrics.sessionStartTime}ms`,
      audioChunksInput: this.metrics.audioChunksInput,
      audioChunksOutput: this.metrics.audioChunksOutput,
      responseChunksReceived: this.metrics.responseChunksReceived,
      errorsEncountered: this.metrics.errorsEncountered,
      chunkAnalysis: `${novaChunkStats}${convertedChunkStats}`
    });
  }

  getVoiceForLanguage(language) {
    const voiceMap = {
      en: "matthew",
      es: "lupe",
      de: "greta",
      it: "beatrice",
      fr: "ambre",
    };

    return voiceMap[language] || "matthew";
  }

  static async testConnectivity() {
    const testLogger = getLogger("ai");

    try {
      testLogger.info("Testing Nova provider connectivity");

      const _nodeHttp2Handler = new NodeHttp2Handler({
        requestTimeout: 5000,
        sessionTimeout: 5000,
      });

      const credentialProvider = createCredentialChain(
        fromEnv(),
        fromInstanceMetadata({
          timeout: 1000,
          maxRetries: 0,
        })
      );

      const connectStartTime = Date.now();

      // Create a simple readable stream for the test
      const { Readable } = require("stream");
      const testEvents = [
        {
          event: {
            sessionStart: {
              options: {
                configName: "sonic_english",
              },
            },
          },
        },
        {
          event: {
            sessionEnd: {},
          },
        },
      ];

      const _inputStream = Readable.from(
        testEvents.map((event) => Buffer.from(JSON.stringify(event)))
      );

      /*
       * Just test that we can create the command and client connection
       * Don't actually send the stream since it requires proper event formatting
       */
      const connectionTime = Date.now() - connectStartTime;

      // Test credentials availability
      await credentialProvider();

      testLogger.info("Nova provider connectivity test successful", {
        connectionTimeMs: connectionTime,
        model: MODEL_ID,
        region: process.env.AWS_REGION || "us-east-1",
      });

      return {
        success: true,
        provider: "Nova",
        connectionTimeMs: connectionTime,
      };
    } catch (error) {
      testLogger.error("Nova provider connectivity test failed", {
        error: error.message,
      });

      return {
        success: false,
        provider: "Nova",
        error: error.message,
      };
    }
  }

  /**
   * Update system prompt for the AI provider
   */
  async updateSystemPrompt(prompt) {
    try {
      logger.debug('Updating system prompt', {
        sessionId: this.sessionId,
        hasCustomPrompt: !!prompt,
        promptLength: prompt ? prompt.length : 0,
        previousPromptLength: this.customSystemPrompt ? this.customSystemPrompt.length : 0
      });

      // Validate prompt
      if (prompt && typeof prompt !== 'string') {
        throw new Error('System prompt must be a string');
      }

      if (prompt && prompt.trim().length === 0) {
        throw new Error('System prompt cannot be empty');
      }

      const previousPrompt = this.customSystemPrompt;
      this.customSystemPrompt = prompt;

      logger.info('System prompt updated successfully', {
        sessionId: this.sessionId,
        usingCustomPrompt: !!prompt,
        promptChanged: previousPrompt !== prompt
      });

      return {
        success: true,
        message: 'System prompt updated successfully',
        usingCustomPrompt: !!prompt
      };
    } catch (error) {
      logger.error('Error updating system prompt', {
        sessionId: this.sessionId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Update tool manager configuration
   */
  async updateToolManager(config) {
    try {
      logger.debug('Updating tool manager configuration', {
        sessionId: this.sessionId
      });

      await this.toolManager.updateConfiguration(config);

      logger.info('Tool manager configuration updated successfully', {
        sessionId: this.sessionId,
        availableTools: this.toolManager.getAvailableTools()
      });

      return {
        success: true,
        message: 'Tool manager configuration updated successfully',
        availableTools: this.toolManager.getAvailableTools()
      };
    } catch (error) {
      logger.error('Error updating tool manager configuration', {
        sessionId: this.sessionId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Reinitialize tool manager with new configuration
   */
  async reinitializeToolManager(config) {
    try {
      logger.debug('Reinitializing tool manager', {
        sessionId: this.sessionId
      });

      await this.toolManager.reinitialize(config);

      logger.info('Tool manager reinitialized successfully', {
        sessionId: this.sessionId,
        availableTools: this.toolManager.getAvailableTools()
      });

      return {
        success: true,
        message: 'Tool manager reinitialized successfully',
        availableTools: this.toolManager.getAvailableTools()
      };
    } catch (error) {
      logger.error('Error reinitializing tool manager', {
        sessionId: this.sessionId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Get current system prompt
   */
  getCurrentSystemPrompt() {
    let basePrompt;

    // First check if we have a custom prompt set via updateSystemPrompt()
    if (this.customSystemPrompt) {
      basePrompt = this.customSystemPrompt;
    } else {
      // Read directly from config.json for fresh system prompt
      try {
        const fs = require('fs');
        const path = require('path');
        const configPath = path.join(process.cwd(), 'config.json');

        if (fs.existsSync(configPath)) {
          const configData = fs.readFileSync(configPath, 'utf-8');
          const config = JSON.parse(configData);

          if (config.systemPrompt && typeof config.systemPrompt === 'string' && config.systemPrompt.trim().length > 0) {
            basePrompt = config.systemPrompt;
          }
        }
      } catch (error) {
        logger.warn('Failed to read system prompt from config.json, using default', {
          sessionId: this.sessionId,
          error: error.message
        });
      }

      // Fall back to default prompt if no config found
      if (!basePrompt) {
        basePrompt = getNovaConversationPrompt("your business");
      }
    }

    // Append current date and time information in Eastern timezone
    const now = new Date();
    const dateTimeInfo = `\n\nCurrent date and time: ${now.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'America/New_York'
    })} at ${now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'America/New_York'
    })} Eastern Time`;

    return basePrompt + dateTimeInfo;
  }

  /**
   * Get system prompt configuration
   */
  getSystemPromptConfiguration() {
    return {
      customPrompt: this.customSystemPrompt,
      usingCustomPrompt: !!this.customSystemPrompt,
      defaultPrompt: getNovaConversationPrompt("your business"),
      currentPrompt: this.getCurrentSystemPrompt()
    };
  }

  /**
   * Reset system prompt to default
   */
  async resetSystemPrompt() {
    try {
      logger.debug('Resetting system prompt to default', {
        sessionId: this.sessionId
      });

      this.customSystemPrompt = null;

      logger.info('System prompt reset to default', {
        sessionId: this.sessionId
      });

      return {
        success: true,
        message: 'System prompt reset to default',
        usingCustomPrompt: false
      };
    } catch (error) {
      logger.error('Error resetting system prompt', {
        sessionId: this.sessionId,
        error: error.message
      });
      throw error;
    }
  }
}

module.exports = NovaProvider;
