import { Meeting, MeetingMetadata, TranscriptEntry, ChannelDescription } from "./types";

// Get API base URL - use Express server port for local development
export const API_BASE_URL = window.location.hostname === 'localhost' 
  ? 'http://localhost:3001' 
  : `${window.location.protocol}//${window.location.host}`;

export async function scanMeetings(): Promise<Meeting[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/meetings`);
    if (!response.ok) {
      throw new Error(`Failed to fetch meetings: ${response.statusText}`);
    }

    const meetings = await response.json();

    // Convert timestamp strings back to Date objects
    return meetings.map((meeting: any) => ({
      ...meeting,
      transcripts: meeting.transcripts.map((transcript: any) => ({
        ...transcript,
        timestamp: new Date(transcript.timestamp),
      })),
    }));
  } catch (error) {
    console.error("Error scanning meetings:", error);
    return [];
  }
}

export async function loadMeeting(meetingId: string): Promise<Meeting | null> {
  // This function is now handled by the API endpoint
  // but kept for compatibility
  const meetings = await scanMeetings();
  return meetings.find((m) => m.id === meetingId) || null;
}

export function parseTranscripts(transcriptText: string): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const lines = transcriptText.split("\n");

  for (const line of lines) {
    // Match pattern: [timestamp][username]: text
    const match = line.match(/^\[([^\]]+)\]\[([^\]]+)\]: (.+)$/);
    if (match) {
      const [, timestampStr, username, text] = match;

      try {
        const timestamp = new Date(timestampStr);

        // Check if this is an interrupted message
        const interrupted = text.includes('"interrupted" : true');

        entries.push({
          timestamp,
          username,
          text: interrupted ? "(interrupted)" : text,
          interrupted,
        });
      } catch (error) {
        console.warn("Failed to parse transcript line:", line, error);
      }
    }
  }

  return entries.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}

export function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export function formatTimestamp(date: Date): string {
  return date.toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function getParticipants(metadata: MeetingMetadata): string[] {
  const participants = new Set<string>();

  Object.values(metadata.channels.descriptions).forEach((channel) => {
    // Only include actual human participants (exclude AI assistant)
    // For SIP calls, only the "original" audioType represents the caller
    if (channel.audioType === "original") {
      participants.add(channel.username);
    }
  });

  return Array.from(participants);
}

export function getChannelColor(channelIndex: number): string {
  // Optimized for 2-channel SIP calls: caller (0) and AI assistant (1)
  const colors = [
    "bg-blue-100 border-blue-300",    // Channel 0: Caller (original)
    "bg-green-100 border-green-300",  // Channel 1: AI Assistant (ai-response)
    "bg-purple-100 border-purple-300", // Fallback for additional channels
    "bg-orange-100 border-orange-300",
  ];
  return colors[channelIndex % colors.length];
}

export function getUserColor(username: string): string {
  // Special handling for AI assistant in SIP calls
  if (username === "AI Assistant") {
    return "text-green-600"; // Consistent green for AI assistant
  }

  // Generate consistent color based on username for callers
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }

  const callerColors = [
    "text-blue-600",
    "text-purple-600",
    "text-orange-600",
    "text-red-600",
    "text-indigo-600",
  ];

  return callerColors[Math.abs(hash) % callerColors.length];
}

export function getUserBgColor(username: string): string {
  // Special handling for AI assistant in SIP calls
  if (username === "AI Assistant") {
    return "bg-green-500"; // Consistent green for AI assistant
  }

  // Generate consistent background color based on username for callers
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }

  const callerColors = [
    "bg-blue-500",
    "bg-purple-500",
    "bg-orange-500",
    "bg-red-500",
    "bg-indigo-500",
  ];

  return callerColors[Math.abs(hash) % callerColors.length];
}

export function getChannelByAudioType(metadata: MeetingMetadata, audioType: 'original' | 'ai-response'): ChannelDescription | null {
  // Helper function to find channel by audioType for SIP calls
  const channel = Object.values(metadata.channels.descriptions).find(
    (channel) => channel.audioType === audioType
  );
  return channel || null;
}

export function isAIAssistant(username: string): boolean {
  // Helper function to identify AI assistant entries
  return username === "AI Assistant";
}
