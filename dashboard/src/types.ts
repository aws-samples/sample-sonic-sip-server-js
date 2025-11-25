export interface Meeting {
  id: string;
  path: string;
  metadata: MeetingMetadata;
  transcripts: TranscriptEntry[];
  audioFile: string;
}

export interface MeetingMetadata {
  meetingId: string;
  generatedAt: string;
  meetingStartTime?: string; // Add optional meeting start time
  version: string;
  audioFormat: {
    format: string;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    channelLayout: string;
    description: string;
  };
  files: {
    audio: string;
    metadata: string;
  };
  channels: {
    total: number;
    descriptions: Record<string, ChannelDescription>;
  };
}

export interface ChannelDescription {
  channelIndex: number;
  username: string;
  audioType: 'original' | 'ai-response';
  direction: 'input' | 'output';
  language: string;
  description: string;
}

export interface TranscriptEntry {
  timestamp: Date;
  username: string;
  text: string;
  role?: 'USER' | 'ASSISTANT'; // Add role field for new transcript format
  aiProvider?: string;
  interrupted?: boolean;
}

export interface ChannelState {
  id: string;
  muted: boolean;
  volume: number;
  description: ChannelDescription;
}

export interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  channels: ChannelState[];
}

// Re-export configuration types for convenience
export * from './types/config';
