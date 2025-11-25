"use strict";

const dgram = require("dgram");
const UserSession = require("../core/UserSession");
const Meeting = require("../core/Meeting");
const SIPHandler = require("./SIPHandler");
const CodecManager = require("./CodecManager");
const { getLogger } = require("../utils/logger");
const RouteManager = require("../core/RouteManager");

const logger = getLogger("app");
const sipLogger = getLogger("sip");

class SIPServer {
  constructor() {
    this.sipPort = parseInt(process.env.SIP_PORT, 10);
    this.sipIP = process.env.SIP_IP;
    this.rtpIP = process.env.RTP_IP;
    this.sipInternalIP = process.env.SIP_INTERNAL_IP;
    this.rtpInternalIP = process.env.RTP_INTERNAL_IP;
    this.initialRtpPort = parseInt(process.env.FIRST_RTP_PORT);
    this.finalRtpPort = parseInt(process.env.LAST_RTP_PORT);

    this.sipSocket = dgram.createSocket("udp4");
    this.sipSocketConnected = false;
    this.sipHandler = new SIPHandler(this.sipIP, this.sipPort, this.rtpIP);
    this.codecManager = new CodecManager();

    this.activeSessions = new Map();
    this.activeMeetings = new Map();

    this.availableRtpPorts = [];
    for (let port = this.initialRtpPort; port <= this.finalRtpPort; port += 2) {
      this.availableRtpPorts.push(port);
    }

    this.routeManager = new RouteManager(process.env.ROUTING_CONFIG_PATH);

    this.setupSockets();
  }

  getNextRtpPort() {
    // Find first available port not in use by active sessions
    for (const port of this.availableRtpPorts) {
      let inUse = false;

      for (const session of this.activeSessions.values()) {
        if (session.rtpPort === port) {
          inUse = true;
          break;
        }
      }
      if (!inUse) {
        return port;
      }
    }

    return null;
  }

  setupSockets() {
    this.sipSocket.on("message", async (msg, rinfo) => {
      await this.handleSIPMessage(msg.toString(), rinfo);
    });

    this.sipSocket.on("error", (err) => {
      logger.error("SIP socket error:", err);
    });
  }

  async start() {
    // Log startup banner
    logger.info("==========================================");
    logger.info("    SIP SERVER STARTUP CONFIGURATION");
    logger.info("==========================================");

    // Log network configuration
    logger.info("Network Configuration:");
    logger.info(
      `  SIP_IP: ${this.sipIP || "undefined (will bind to all interfaces)"}`
    );
    logger.info(`  SIP_PORT: ${this.sipPort}`);
    logger.info(
      `  RTP_IP: ${this.rtpIP || "undefined (will bind to all interfaces)"}`
    );
    logger.info(
      `  RTP_PORT_RANGE: ${this.initialRtpPort}-${this.finalRtpPort} (${this.availableRtpPorts.length} ports available)`
    );

    // Log output configuration
    logger.info("Output Configuration:");
    logger.info(`  OUTPUT_PATH: ${process.env.OUTPUT_PATH || "./output"}`);
    logger.info(`  LOG_LEVEL: ${process.env.LOG_LEVEL || "info"}`);

    // Log AI provider configuration
    logger.info("AI Provider Configuration:");
    logger.info(
      `  AWS_REGION: ${process.env.AWS_REGION || "NOT SET"}`
    );
    logger.info(
      `  AWS_REGION: ${process.env.AWS_REGION || "us-east-1 (default)"}`
    );
    logger.info(
      `  AWS_ACCESS_KEY_ID: ${process.env.AWS_ACCESS_KEY_ID ? "***SET***" : "NOT SET (using IAM role)"
      }`
    );

    logger.info("Routing Configuration:");
    logger.info(`  ${process.env.ROUTING_CONFIG_PATH}`);

    // Log additional environment variables
    logger.info("Additional Environment Variables:");
    const relevantEnvVars = [
      "NODE_ENV",
      "PUBLIC_IP",
      "CODEC_PREFERENCE",
      "MAX_SESSIONS",
      "AUDIO_BUFFER_SIZE",
    ];

    relevantEnvVars.forEach((envVar) => {
      const value = process.env[envVar];

      if (value) {
        logger.info(`  ${envVar}: ${value}`);
      }
    });

    // Log server capabilities
    logger.info("Server Capabilities:");
    logger.info(`  Max Concurrent Sessions: ${this.availableRtpPorts.length}`);
    logger.info(
      `  Supported Codecs: ${this.codecManager ? "PCMU, PCMA" : "Not initialized"
      }`
    );
    logger.info(`  Active Meetings: ${this.activeMeetings.size}`);
    logger.info(`  Active Sessions: ${this.activeSessions.size}`);

    logger.info("==========================================");

    // Test AI provider connectivity
    await RouteManager.testAllProviders();

    this.sipSocket.bind(this.sipPort, this.sipInternalIP);

    this.sipSocket.on("listening", () => {
      this.sipSocketConnected = true;

      logger.info(
        `🚀 SIP Server listening on ${this.sipInternalIP}:${this.sipPort} (UDP)`
      );
      logger.info(`📞 Ready to accept SIP calls!`);
      logger.info("==========================================");
    });
  }

  async handleSIPMessage(message, rinfo) {
    this.logSIPMessage("incoming", message);
    try {
      const lines = message.split("\r\n");
      const firstLine = lines[0];
      const headers = this.parseSIPHeaders(message);

      if (firstLine.startsWith("INVITE")) {
        this.handleInvite(message, rinfo, headers);
      } else if (firstLine.startsWith("ACK")) {
        this.handleAck(message, rinfo, headers);
      } else if (firstLine.includes("BYE")) {
        await this.handleBye(rinfo, headers);
      } else if (firstLine.startsWith("CANCEL")) {
        await this.handleCancel(rinfo, headers);
      } else if (firstLine.startsWith("UPDATE")) {
        this.handleUpdate(rinfo, headers);
      }
    } catch (err) {
      logger.error(`Couldn't parse SIP message: ${err}`);
    }
  }

  handleUpdate(rinfo, headers) {
    const username = this.extractUsernameFromFrom(headers.From);
    const session = this.activeSessions.get(username);

    if (!session) {
      return;
    }

    const response = this.sipHandler.buildResponse(
      headers,
      rinfo,
      "SIP/2.0 200 OK",
      null,
      session
    );

    this.sipSocket.send(response, rinfo.port, rinfo.address);
  }

  handleInvite(message, rinfo, headers) {
    const callId = headers["Call-ID"];
    const fromTag = this.extractTag(headers.From);
    const username = this.extractUsernameFromFrom(headers.From);
    const meetingId = this.extractMeetingIdFromTo(headers.To);

    // Check if this is a retransmission for existing session
    if (this.activeSessions.has(username)) {
      const session = this.activeSessions.get(username);

      if (session.callState === "established") {
        const response200 = this.sipHandler.build200OK(headers, rinfo, session);

        session.last200OK = response200;
        this.logSIPMessage("outgoing", response200, rinfo);
        this.sipSocket.send(response200, rinfo.port, rinfo.address);

        return;
      }

      if (
        session.fromTag === fromTag &&
        (session.callState === "ringing" || session.callState === "active")
      ) {
        if (session.callState === "ringing" && session.last180) {
          this.logSIPMessage("outgoing", session.last180, rinfo);
          this.sipSocket.send(session.last180, rinfo.port, rinfo.address);
        } else if (session.callState === "active" && session.last200OK) {
          this.logSIPMessage("outgoing", session.last200OK, rinfo);
          this.sipSocket.send(session.last200OK, rinfo.port, rinfo.address);
        }

        return;
      }
    }

    const rtpPort = this.getNextRtpPort();

    if (!rtpPort) {
      this.send503ServiceUnavailable(headers, rinfo);

      return;
    }

    const sdpStart = message.indexOf("\r\n\r\n") + 4;
    const sdp = message.substring(sdpStart);
    const codecConfig = this.negotiateCodecConfig(sdp);

    if (!codecConfig) {
      setTimeout(() => {
        this.send488NotAcceptable(headers, rinfo, null);
      }, 100);

      return;
    }

    let activeMeeting = this.activeMeetings.get(meetingId);

    if (!activeMeeting) {
      activeMeeting = new Meeting(meetingId);
      this.activeMeetings.set(meetingId, activeMeeting);
    }

    try {
      const userConfig = this.routeManager.getUserConfig(username);
      const remoteRtpHost = this.extractHostFromSdp(sdp);
      const remoteRtpPort = this.extractPortFromSdp(sdp);

      const session = new UserSession(
        callId,
        fromTag,
        rtpPort,
        this.rtpInternalIP,
        username,
        activeMeeting,
        codecConfig,
        userConfig,
        remoteRtpHost,
        remoteRtpPort,
        message
      );

      this.activeSessions.set(username, session);
      activeMeeting.addUser(session);

      logger.info(
        `New session created for user: ${username}, Call ID: ${callId}, Meeting: ${meetingId}, RTP port: ${rtpPort}, Active sessions: ${this.activeSessions.size}`
      );

      const response100 = this.sipHandler.build100Trying(headers, rinfo);

      this.logSIPMessage("outgoing", response100, rinfo);
      this.sipSocket.send(response100, rinfo.port, rinfo.address);

      setTimeout(() => {
        const response180 = this.sipHandler.build180Ringing(
          headers,
          rinfo,
          session
        );

        session.last180 = response180;
        this.logSIPMessage("outgoing", response180, rinfo);
        this.sipSocket.send(response180, rinfo.port, rinfo.address);
        session.callState = "ringing";
      }, 100);

      setTimeout(() => {
        const response200 = this.sipHandler.build200OK(headers, rinfo, session);

        session.last200OK = response200;
        this.logSIPMessage("outgoing", response200, rinfo);
        this.sipSocket.send(response200, rinfo.port, rinfo.address);
        session.callState = "active";
      }, 1000);
    } catch (error) {
      logger.error(`Error creating session: ${error.message}`);
      this.send488NotAcceptable(headers, rinfo, null);

      if (activeMeeting.isEmpty()) {
        activeMeeting.end();
        this.activeMeetings.delete(activeMeeting.meetingId);
      }
    }
  }

  async handleBye(rinfo, headers) {
    const callId = headers["Call-ID"];
    const fromTag = this.extractTag(headers.From || "");
    const toTag = this.extractTag(headers.To || "");
    const username = this.extractUsernameFromFrom(headers.From);

    let session = null;
    for (const [key, sess] of this.activeSessions) {
      if (sess.callId === callId) {
        session = sess;
        this.activeSessions.delete(key);
        break;
      }
    }

    const response = this.sipHandler.buildResponse(
      headers,
      rinfo,
      "SIP/2.0 200 OK",
      null,
      session
    );

    this.logSIPMessage("outgoing", response, rinfo);
    this.sipSocket.send(response, rinfo.port, rinfo.address);

    if (!session || session.fromTag !== fromTag || session.toTag !== toTag) {
      logger.warn("BYE for unknown or mismatched session", {
        callId,
        fromTag,
        toTag,
      });

      return;
    }

    session.callState = "idle";
    await session.cleanup();
    this.activeSessions.delete(username);
    logger.info(
      `Session ended: ${callId}, Active sessions: ${this.activeSessions.size}`
    );

    // Remove user from meeting and clean up if empty
    if (session.meeting) {
      const meetingIsEmpty = session.meeting.removeUser(callId);

      if (meetingIsEmpty) {
        session.meeting.end();
        this.activeMeetings.delete(session.meeting.meetingId);
        logger.info(
          `Meeting ${session.meeting.meetingId} removed. Active meetings: ${this.activeMeetings.size}`
        );
      }
    }

    // Server keeps running even with no active sessions
    logger.debug(
      `Active meetings: ${this.activeMeetings.size}, Active sessions: ${this.activeSessions.size}`
    );
  }

  handleAck(message, rinfo, headers) {
    const callId = headers["Call-ID"];
    const fromTag = this.extractTag(headers.From || "");
    const toTag = this.extractTag(headers.To || "");
    const username = this.extractUsernameFromFrom(headers.From);

    const session = this.activeSessions.get(username);

    if (session && session.fromTag === fromTag && session.toTag === toTag) {
      session.callState = "established";
      session.startAudioHandler(); // Start sending RTP packets (silence initially)
      logger.info(`Call established: ${callId}`);
    } else {
      logger.warn("ACK for unknown session", { callId, fromTag, toTag });
    }
  }

  async handleCancel(rinfo, headers) {
    const callId = headers["Call-ID"];
    const username = this.extractUsernameFromFrom(headers.From);
    const session = this.activeSessions.get(username);

    const response = this.sipHandler.buildResponse(
      headers,
      rinfo,
      "SIP/2.0 200 OK",
      null,
      session
    );

    this.logSIPMessage("outgoing", response, rinfo);
    this.sipSocket.send(response, rinfo.port, rinfo.address);

    const inviteResponse = this.sipHandler.build487RequestTerminated(
      headers,
      rinfo,
      session
    );

    this.logSIPMessage("outgoing", inviteResponse, rinfo);
    this.sipSocket.send(inviteResponse, rinfo.port, rinfo.address);

    if (session) {
      session.callState = "idle";
      await session.cleanup();
      this.activeSessions.delete(username);
      logger.info(
        `Session cancelled: ${callId}, Active sessions: ${this.activeSessions.size}`
      );

      // Remove user from meeting and clean up if empty
      if (session.meeting) {
        const meetingIsEmpty = session.meeting.removeUser(callId);

        if (meetingIsEmpty) {
          session.meeting.end();
          this.activeMeetings.delete(session.meeting.meetingId);
          logger.info(
            `Meeting ${session.meeting.meetingId} removed after cancel. Active meetings: ${this.activeMeetings.size}`
          );
        }
      }
    }
  }

  send486BusyHere(headers, rinfo) {
    const response = this.sipHandler.build486BusyHere(headers, rinfo);

    this.logSIPMessage("outgoing", response, rinfo);
    this.sipSocket.send(response, rinfo.port, rinfo.address);
  }

  send503ServiceUnavailable(headers, rinfo) {
    const response = this.sipHandler.build503ServiceUnavailable(headers, rinfo);

    this.logSIPMessage("outgoing", response, rinfo);
    this.sipSocket.send(response, rinfo.port, rinfo.address);
  }

  send488NotAcceptable(headers, rinfo, session) {
    const response = this.sipHandler.build488NotAcceptable(
      headers,
      rinfo,
      session
    );

    this.logSIPMessage("outgoing", response, rinfo);
    this.sipSocket.send(response, rinfo.port, rinfo.address);
  }

  parseSIPHeaders(message) {
    const headers = {};
    const lines = message.split("\r\n");
    let currentKey = null;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];

      if (line === "") {
        break;
      }
      if (line.startsWith(" ") || line.startsWith("\t")) {
        if (currentKey) {
          headers[currentKey] = `${headers[currentKey]} ${line.trim()}`;
        }
      } else {
        const colonIndex = line.indexOf(":");

        if (colonIndex > 0) {
          currentKey = line.substring(0, colonIndex).trim();
          const value = line.substring(colonIndex + 1).trim();

          if (headers[currentKey]) {
            if (!Array.isArray(headers[currentKey])) {
              headers[currentKey] = [headers[currentKey]];
            }
            headers[currentKey].push(value);
          } else {
            headers[currentKey] = value;
          }
        }
      }
    }

    return headers;
  }

  extractTag(header) {
    const tagMatch = header.match(/tag=([^;]+)/);

    return tagMatch ? tagMatch[1] : null;
  }

  extractUsernameFromFrom(from) {
    if (!from) {
      return null;
    }

    // Look for the SIP URI between < and >
    const uriMatch = from.match(/<sip:([^@]+)@[^>]+>/);

    if (uriMatch && uriMatch[1]) {
      return uriMatch[1];
    }

    // Fallback: try to find username without angle brackets
    const altMatch = from.match(/sip:([^@]+)@/);

    if (altMatch && altMatch[1]) {
      return altMatch[1];
    }

    return null;
  }

  extractMeetingIdFromTo(to) {
    if (!to) {
      return null;
    }

    // Look for the SIP URI between < and > and extract username part
    const uriMatch = to.match(/<sip:([^@]+)@[^>]+>/);

    if (uriMatch && uriMatch[1]) {
      return uriMatch[1];
    }

    // Fallback: try to find username without angle brackets
    const altMatch = to.match(/sip:([^@]+)@/);

    if (altMatch && altMatch[1]) {
      return altMatch[1];
    }

    return null;
  }

  extractHostFromSdp(sdp) {
    const match = sdp.match(/c=IN IP4 ([^\r\n]+)/);

    return match ? match[1] : null;
  }

  extractPortFromSdp(sdp) {
    const match = sdp.match(/m=audio (\d+)/);

    return match ? parseInt(match[1], 10) : null;
  }

  negotiateCodecConfig(sdp) {
    const offeredCodecs = this.codecManager.parseOfferedCodecs(sdp);

    return this.codecManager.negotiateCodec(offeredCodecs);
  }

  logSIPMessage(direction, message) {
    const timestamp = new Date().toISOString();
    const header = `=== SIP ${direction.toUpperCase()} MESSAGE | ${timestamp} ===`;
    const footer = "==========================================";

    sipLogger.debug(`\n${header}\n${message}\n${footer}\n`);
  }

  async close() {
    logger.info("Shutting down SIP server...");

    // Clean up all sessions
    for (const session of this.activeSessions.values()) {
      await session.cleanup();
    }

    // End all meetings
    for (const meeting of this.activeMeetings.values()) {
      meeting.end();
    }

    if (this.sipSocket) {
      try {
        this.sipSocket.close();
      } catch {
        // Ignore close errors
      }
    }
  }
}

module.exports = SIPServer;
