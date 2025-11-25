'use strict';

const crypto = require('crypto');
const { AUDIO_CONFIGS } = require('../configs');
const CSEQ_FACTOR = 1000000;

class SIPHandler {
    constructor(sipIP, sipPort, rtpIP) {
        this.sipIP = sipIP;
        this.sipPort = sipPort;
        this.rtpIP = rtpIP;
    }

    buildResponse(headers, rinfo, statusLine, sdp, session, is487 = false) {
        const viaLines = this.getResponseViaLines(headers.Via, rinfo);
        const toTag = session ? session.toTag : crypto.randomBytes(8).toString('hex');
        const to = is487 ? headers.To : `${headers.To};tag=${toTag}`;
        const cseq = is487 ? headers.CSeq.replace('CANCEL', 'INVITE') : headers.CSeq;
        const route = headers['Record-Route'];

        const response = [
            statusLine,
            ...viaLines,
            `From: ${headers.From}`,
            `To: ${to}`,
            `Call-ID: ${headers['Call-ID']}`,
            `CSeq: ${cseq}`
        ];

        if (statusLine === 'SIP/2.0 200 OK' && sdp) {
            const sdpLen = Buffer.byteLength(sdp, 'utf8');

            if (route) {
                response.push(`Record-Route: ${route}`);
            }
            response.push(`Contact: <sip:service@${this.sipIP}:${this.sipPort};transport=udp>`);
            response.push('Content-Type: application/sdp');
            response.push(`Content-Length: ${sdpLen}`);
            response.push('Allow: INVITE, ACK, BYE, CANCEL, UPDATE, PRACK, OPTIONS');
            response.push('Supported: timer');
            response.push('User-Agent: SimpleSIPServer/1.0');
            response.push('');
            response.push(sdp);
        } else {
            response.push('Content-Length: 0');
            response.push('');
            response.push('');
        }

        return response.join('\r\n');
    }

    build100Trying(headers, rinfo) {
        const viaLines = this.getResponseViaLines(headers.Via, rinfo);

        const response = [
            'SIP/2.0 100 Trying',
            ...viaLines,
            `From: ${headers.From}`,
            `To: ${headers.To}`,
            `Call-ID: ${headers['Call-ID']}`,
            `CSeq: ${headers.CSeq}`,
            'Content-Length: 0',
            '',
            ''
        ].join('\r\n');

        return response;
    }

    build180Ringing(headers, rinfo, session) {
        const viaLines = this.getResponseViaLines(headers.Via, rinfo);

        const response = [
            'SIP/2.0 180 Ringing',
            ...viaLines,
            `From: ${headers.From}`,
            `To: ${headers.To};tag=${session.toTag}`,
            `Call-ID: ${headers['Call-ID']}`,
            `CSeq: ${headers.CSeq}`,
            `Contact: <sip:service@${this.sipIP}:${this.sipPort};transport=udp>`,
            'Content-Length: 0',
            '',
            ''
        ].join('\r\n');

        return response;
    }

    build200OK(headers, rinfo, session) {
        // now we have session.inviteMessage

        const sdpLines = [
            'v=0',
            `o=- ${session.sessionId} 1 IN IP4 ${this.rtpIP}`,
            's=-',
            `c=IN IP4 ${this.rtpIP}`,
            't=0 0',
            `m=audio ${session.rtpPort} RTP/AVP ${session.codecConfig.payloadType} 101`
        ];

        if (session.codecConfig.payloadType === 0) {
            sdpLines.push(`a=rtpmap:0 PCMU/${session.codecConfig.sampleRate}`);
        } else if (session.codecConfig.payloadType === 8) {
            sdpLines.push(`a=rtpmap:8 PCMA/${session.codecConfig.sampleRate}`);
        } else {
            // For any other payload type, include rtpmap
            sdpLines.push(`a=rtpmap:${session.codecConfig.payloadType} ${session.codecConfig.codec}/${session.codecConfig.sampleRate}`);
        }

        // Add telephone-event for DTMF
        sdpLines.push(`a=rtpmap:101 telephone-event/${AUDIO_CONFIGS.PCMU_RATE}`);

        // Extract and use the fmtp value from the original INVITE
        const originalFmtp = this.extractFmtpFromInvite(session.inviteMessage);

        sdpLines.push(`a=fmtp:${originalFmtp}`);

        // Use the negotiated ptime and maxptime
        if (session.codecConfig.ptime) {
            sdpLines.push(`a=ptime:${session.codecConfig.ptime}`);
        }
        if (session.codecConfig.maxptime) {
            sdpLines.push(`a=maxptime:${session.codecConfig.maxptime}`);
        }

        sdpLines.push('a=sendrecv');

        const sdp = sdpLines.join('\r\n');

        return this.buildResponse(headers, rinfo, 'SIP/2.0 200 OK', sdp, session);
    }

    build486BusyHere(headers, rinfo) {
        return this.buildResponse(headers, rinfo, 'SIP/2.0 486 Busy Here', null, null);
    }

    build503ServiceUnavailable(headers, rinfo) {
        return this.buildResponse(headers, rinfo, 'SIP/2.0 503 Service Unavailable', null, null);
    }

    build488NotAcceptable(headers, rinfo, session) {
        return this.buildResponse(headers, rinfo, 'SIP/2.0 488 Not Acceptable Here', null, session);
    }

    build487RequestTerminated(headers, rinfo, session) {
        return this.buildResponse(headers, rinfo, 'SIP/2.0 487 Request Terminated', null, session, true);
    }

    buildACK(headers, session) {
        const toHeader = headers.To + (session ? `;tag=${session.toTag}` : '');

        const ack = [
            `ACK sip:service@${this.sipIP}:${this.sipPort} SIP/2.0`,
            `Via: SIP/2.0/UDP ${this.sipIP}:${this.sipPort};branch=z9hG4bK${crypto.randomBytes(8).toString('hex')}`,
            `From: ${headers.From}`,
            `To: ${toHeader}`,
            `Call-ID: ${headers['Call-ID']}`,
            `CSeq: ${headers.CSeq.split(' ')[0]} ACK`,
            'Content-Length: 0',
            '',
            ''
        ].join('\r\n');

        return ack;
    }

    buildBYE(session, remoteHost, remotePort) {
        const branch = crypto.randomBytes(8).toString('hex');
        const cseqNumber = Math.floor(Math.random() * CSEQ_FACTOR);

        const bye = [
            `BYE sip:${remoteHost}:${remotePort} SIP/2.0`,
            `Via: SIP/2.0/UDP ${this.sipIP}:${this.sipPort};branch=z9hG4bK${branch}`,
            `From: <sip:service@${this.sipIP}>;tag=${session.toTag}`,
            `To: ${session.fromHeader}`,
            `Call-ID: ${session.callId}`,
            `CSeq: ${cseqNumber} BYE`,
            'Content-Length: 0',
            '',
            ''
        ].join('\r\n');

        return bye;
    }

    getResponseViaLines(via, rinfo) {
        let viaArray = via;

        if (typeof viaArray === 'string') {
            viaArray = [viaArray];
        } else if (!Array.isArray(viaArray)) {
            return [];
        }

        const processedTop = this.processSingleVia(viaArray[0], rinfo);
        const viaLines = [`Via: ${processedTop}`];

        for (let i = 1; i < viaArray.length; i++) {
            viaLines.push(`Via: ${viaArray[i]}`);
        }

        return viaLines;
    }

    processSingleVia(originalVia, rinfo) {
        const parts = originalVia.split(';').map((p) => p.trim());
        const transportAndSentBy = parts[0];
        const sentByMatch = transportAndSentBy.match(/SIP\/2.0\/UDP (.+)/);

        if (!sentByMatch) { return originalVia; }

        const sentBy = sentByMatch[1];
        const [sentHost] = sentBy.split(':');

        const newParams = [];

        for (let i = 1; i < parts.length; i++) {
            if (!parts[i].startsWith('rport')) {
                newParams.push(parts[i]);
            }
        }

        const isNAT = rinfo.address !== sentHost;

        if (isNAT) {
            newParams.push(`received=${rinfo.address}`);
        }
        newParams.push(`rport=${rinfo.port}`);

        return `${transportAndSentBy};${newParams.join(';')}`;
    }

    extractFmtpFromInvite(inviteMessage) {
        const sdpStart = inviteMessage.indexOf('\r\n\r\n') + 4;
        const sdp = inviteMessage.substring(sdpStart);

        // First find the payload type for telephone-event
        const telephoneEventMatch = sdp.match(/a=rtpmap:(\d+)\s+telephone-event\/\d+/);

        if (telephoneEventMatch && telephoneEventMatch[1]) {
            const payloadType = telephoneEventMatch[1];

            // Look for corresponding fmtp line with the found payload type
            const fmtpRegex = new RegExp(`a=fmtp:${payloadType}\\s+([^\\r\\n]+)`);
            const fmtpMatch = sdp.match(fmtpRegex);

            if (fmtpMatch && fmtpMatch[1]) {
                return `${payloadType} ${fmtpMatch[1].trim()}`;
            }
        }

        // If no fmtp found, return default
        return '101 0-16';
    }
}

module.exports = SIPHandler;
