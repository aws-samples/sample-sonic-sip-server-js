import React, { useEffect, useRef, useState, useCallback } from "react";
import { Meeting, ChannelState, PlaybackState } from "../types";
import { formatTime } from "../utils";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  SkipBack,
  SkipForward,
} from "lucide-react";

// Get API base URL from current location
const API_BASE_URL = `${window.location.protocol}//${window.location.host}`;

interface AudioPlayerProps {
  meeting: Meeting;
  onTimeUpdate: (currentTime: number) => void;
  playbackState: PlaybackState;
  onPlaybackStateChange: (state: Partial<PlaybackState>) => void;
  seekTime?: number; // New prop for external seeking
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  meeting,
  onTimeUpdate,
  playbackState,
  onPlaybackStateChange,
  seekTime,
}) => {
  const audioContext = useRef<AudioContext | null>(null);
  const audioBuffer = useRef<AudioBuffer | null>(null);
  const channelSources = useRef<AudioBufferSourceNode[]>([]);
  const gainNodes = useRef<GainNode[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const animationFrame = useRef<number>();
  const lastSeekTime = useRef<number>(-1);
  const isSeeking = useRef<boolean>(false);

  const channels = Object.values(meeting.metadata.channels.descriptions);

  // Handle external seeking
  useEffect(() => {
    if (
      seekTime !== undefined &&
      seekTime !== lastSeekTime.current &&
      isInitialized
    ) {
      console.log(
        "External seek request:",
        seekTime,
        "isSeeking:",
        isSeeking.current
      );
      lastSeekTime.current = seekTime;

      // Force the seek even if currently seeking - timestamp clicks should always work
      performSeek(seekTime, true);
    }
  }, [seekTime, isInitialized]);

  // Initialize audio context and load audio
  useEffect(() => {
    const initializeAudio = async () => {
      try {
        // Create audio context
        audioContext.current = new AudioContext();

        // Load audio file
        const audioUrl = `${API_BASE_URL}${meeting.audioFile}`;
        const response = await fetch(audioUrl);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffer.current = await audioContext.current.decodeAudioData(
          arrayBuffer
        );

        // Initialize channel states
        const channelStates: ChannelState[] = channels.map((channel) => ({
          id: `${channel.username}-${channel.audioType}`,
          muted: false,
          volume: 1,
          description: channel,
        }));

        onPlaybackStateChange({
          channels: channelStates,
          duration: audioBuffer.current.duration,
        });

        setIsInitialized(true);
      } catch (error) {
        console.error("Failed to initialize audio:", error);
      }
    };

    initializeAudio();

    return () => {
      cleanup();
    };
  }, [meeting]);

  const performSeek = async (time: number, force: boolean = false) => {
    if (!audioBuffer.current || !audioContext.current) return;

    // If already seeking and not forced, skip
    if (isSeeking.current && !force) {
      console.log("Skipping seek - already seeking and not forced");
      return;
    }

    // Clear any existing seeking timeout
    if (isSeeking.current) {
      console.log("Force seeking - interrupting current seek");
    }

    isSeeking.current = true;
    const clampedTime = Math.max(0, Math.min(time, playbackState.duration));
    const wasPlaying = playbackState.isPlaying;
    const actualDuration = audioBuffer.current.duration;

    console.log(
      "Performing seek to:",
      clampedTime,
      "was playing:",
      wasPlaying,
      "playbackState.duration:",
      playbackState.duration,
      "audioBuffer.duration:",
      actualDuration
    );

    try {
      // Stop current playback immediately
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current);
      }

      channelSources.current.forEach((source) => {
        try {
          source.stop();
        } catch (e) {
          // Source might already be stopped
        }
      });

      // Update time immediately - this ensures the UI shows the correct time right away
      setCurrentTime(clampedTime);
      onTimeUpdate(clampedTime);

      // If we were playing, restart from new position
      if (wasPlaying && clampedTime < actualDuration - 0.1) {
        console.log("Restarting playback from:", clampedTime);

        // Start playback immediately instead of using setTimeout
        try {
          await startPlaybackFromTime(clampedTime);
          isSeeking.current = false;
        } catch (error) {
          console.error("Failed to restart playback:", error);
          isSeeking.current = false;
        }
      } else {
        console.log(
          "NOT restarting playback. wasPlaying:",
          wasPlaying,
          "clampedTime:",
          clampedTime,
          "actualDuration - 0.1:",
          actualDuration - 0.1
        );
        onPlaybackStateChange({ isPlaying: false });
        isSeeking.current = false;
      }
    } catch (error) {
      console.error("Error during seek:", error);
      isSeeking.current = false;
    }
  };

  const startPlaybackFromTime = async (fromTime: number) => {
    console.log("startPlaybackFromTime called with:", fromTime);

    if (!audioBuffer.current || !audioContext.current) {
      console.log("startPlaybackFromTime: Missing audioBuffer or audioContext");
      return;
    }

    // Don't start playback if we're too close to the end
    if (fromTime >= audioBuffer.current.duration - 0.1) {
      console.log(
        "startPlaybackFromTime: Too close to end. fromTime:",
        fromTime,
        "duration:",
        audioBuffer.current.duration
      );
      onPlaybackStateChange({ isPlaying: false });
      return;
    }

    console.log(
      "startPlaybackFromTime: Starting playback from",
      fromTime,
      "duration:",
      audioBuffer.current.duration
    );

    try {
      if (audioContext.current.state === "suspended") {
        console.log("startPlaybackFromTime: Resuming suspended audio context");
        await audioContext.current.resume();
      }

      // Create new sources and gain nodes for each channel
      channelSources.current = [];
      gainNodes.current = [];

      console.log(
        "startPlaybackFromTime: Creating sources for",
        channels.length,
        "channels"
      );

      for (let i = 0; i < channels.length; i++) {
        const source = audioContext.current.createBufferSource();
        const gainNode = audioContext.current.createGain();

        // Create mono buffer for this channel
        const channelIndex = channels[i].channelIndex;
        const channelData = audioBuffer.current.getChannelData(channelIndex);
        const monoBuffer = audioContext.current.createBuffer(
          1,
          audioBuffer.current.length,
          audioBuffer.current.sampleRate
        );
        monoBuffer.copyToChannel(channelData, 0);

        source.buffer = monoBuffer;

        // Set up audio graph: source -> gain -> destination
        source.connect(gainNode);
        gainNode.connect(audioContext.current.destination);

        // Apply channel settings
        const channelState = playbackState.channels[i];
        gainNode.gain.value = channelState.muted ? 0 : channelState.volume;

        // Start playback from specified time
        source.start(0, fromTime);

        channelSources.current.push(source);
        gainNodes.current.push(gainNode);
      }

      // Set the start time for tracking
      setStartTime(audioContext.current.currentTime - fromTime);

      console.log(
        "startPlaybackFromTime: Successfully started playback, setting isPlaying to true"
      );
      onPlaybackStateChange({
        isPlaying: true,
      });
    } catch (error) {
      console.error("startPlaybackFromTime: Failed to start playback:", error);
      onPlaybackStateChange({ isPlaying: false });
    }
  };

  const cleanup = () => {
    if (animationFrame.current) {
      cancelAnimationFrame(animationFrame.current);
    }

    channelSources.current.forEach((source) => {
      try {
        source.stop();
      } catch (e) {
        // Source might already be stopped
      }
    });

    if (audioContext.current) {
      audioContext.current.close();
    }
  };

  const updateTime = useCallback(() => {
    if (playbackState.isPlaying && audioContext.current) {
      const newTime = audioContext.current.currentTime - startTime;
      if (newTime >= 0 && newTime <= playbackState.duration) {
        // Round to nearest second for synchronized updates
        const roundedTime = Math.floor(newTime);
        if (roundedTime !== Math.floor(currentTime)) {
          setCurrentTime(roundedTime);
          onTimeUpdate(roundedTime);
        }
      }

      animationFrame.current = requestAnimationFrame(updateTime);
    }
  }, [
    playbackState.isPlaying,
    playbackState.duration,
    onTimeUpdate,
    startTime,
    currentTime,
  ]);

  // Start the update loop when playing starts
  useEffect(() => {
    if (playbackState.isPlaying) {
      updateTime();
    } else {
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current);
      }
    }

    return () => {
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current);
      }
    };
  }, [playbackState.isPlaying, updateTime]);

  const play = async () => {
    if (!audioBuffer.current || !audioContext.current || isSeeking.current)
      return;
    await startPlaybackFromTime(currentTime);
  };

  const pause = () => {
    channelSources.current.forEach((source) => {
      try {
        source.stop();
      } catch (e) {
        // Source might already be stopped
      }
    });

    onPlaybackStateChange({ isPlaying: false });

    if (animationFrame.current) {
      cancelAnimationFrame(animationFrame.current);
    }
  };

  const seek = (time: number) => {
    console.log("Internal seek request:", time);
    performSeek(time);
  };

  const toggleChannelMute = (channelIndex: number) => {
    const newChannels = [...playbackState.channels];
    newChannels[channelIndex].muted = !newChannels[channelIndex].muted;

    // Update gain node if playing
    if (gainNodes.current[channelIndex]) {
      gainNodes.current[channelIndex].gain.value = newChannels[channelIndex]
        .muted
        ? 0
        : newChannels[channelIndex].volume;
    }

    onPlaybackStateChange({ channels: newChannels });
  };

  const setChannelVolume = (channelIndex: number, volume: number) => {
    const newChannels = [...playbackState.channels];
    newChannels[channelIndex].volume = volume;

    // Update gain node if playing
    if (gainNodes.current[channelIndex]) {
      gainNodes.current[channelIndex].gain.value = newChannels[channelIndex]
        .muted
        ? 0
        : volume;
    }

    onPlaybackStateChange({ channels: newChannels });
  };

  if (!isInitialized) {
    return (
      <div className="nova-card p-8">
        <div className="text-center flex items-center justify-center space-x-3 text-slate-600">
          <div className="animate-spin rounded-full h-6 w-6 border-2 border-blue-500 border-t-transparent"></div>
          <span>Loading audio...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="nova-card nova-card-interactive">
      {/* Main Controls */}
      <div className="p-6 border-b border-gray-200">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center space-x-6">
            <button
              onClick={() => seek(Math.max(0, currentTime - 10))}
              className="nova-button-icon hover-lift"
              title="Skip back 10s"
            >
              <SkipBack className="w-5 h-5" />
            </button>

            <button
              onClick={playbackState.isPlaying ? pause : play}
              className="nova-button-floating hover-glow"
              style={{ padding: '20px' }}
            >
              {playbackState.isPlaying ? (
                <Pause className="w-7 h-7" />
              ) : (
                <Play className="w-7 h-7" />
              )}
            </button>

            <button
              onClick={() =>
                seek(Math.min(playbackState.duration, currentTime + 10))
              }
              className="nova-button-icon hover-lift"
              title="Skip forward 10s"
            >
              <SkipForward className="w-5 h-5" />
            </button>
          </div>

          {/* Meeting Info - Center */}
          <div className="flex-1 text-center mx-8">
            <h2 className="text-lg font-semibold text-slate-800 mb-1">
              {meeting.metadata.meetingId}
            </h2>
            <div className="flex items-center justify-center space-x-3 text-sm text-slate-600">
              <span>{new Date(meeting.metadata.generatedAt).toLocaleString()}</span>
              <span>•</span>
              <span>{meeting.transcripts.length} entries</span>
            </div>
          </div>

          <div className="text-sm font-medium px-4 py-2 rounded-xl border bg-white border-gray-200">
            <span className="text-blue-600">{formatTime(currentTime)}</span>
            <span className="text-slate-500 mx-2">/</span>
            <span className="text-slate-700">{formatTime(playbackState.duration)}</span>
          </div>
        </div>

        {/* Enhanced Progress Bar */}
        <div className="mt-6 relative">
          <input
            type="range"
            min="0"
            max={playbackState.duration}
            value={currentTime}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="nova-progress-bar w-full h-3 bg-transparent appearance-none cursor-pointer"
            style={{
              background: `linear-gradient(to right, 
                #6366f1 0%, 
                #6366f1 ${(currentTime / playbackState.duration) * 100}%, 
                #e2e8f0 ${(currentTime / playbackState.duration) * 100}%, 
                #e2e8f0 100%)`,
              borderRadius: '8px',
              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)',
              transition: 'none' // Remove any CSS transitions that might cause lag
            }}
          />
        </div>
      </div>

      {/* Enhanced Channel Controls */}
      <div className="p-6 space-y-4">
        <h3 className="text-lg font-semibold text-slate-800 mb-4 flex items-center">
          <Volume2 className="w-5 h-5 mr-2 text-slate-600" />
          Channel Controls
        </h3>
        {channels.map((channel, index) => {
          const channelState = playbackState.channels[index];
          if (!channelState) return null;

          return (
            <div
              key={channelState.id}
              className={`p-4 hover-lift transition-all duration-300 rounded-2xl border ${
                index % 2 === 0 
                  ? 'bg-blue-50 border-blue-200' 
                  : 'bg-purple-50 border-purple-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <button
                    onClick={() => toggleChannelMute(index)}
                    className={`p-3 rounded-2xl border transition-all duration-300 ${
                      channelState.muted 
                        ? 'bg-red-100 border-red-200 opacity-50' 
                        : index % 2 === 0 
                          ? 'bg-blue-100 border-blue-200 hover:bg-blue-200' 
                          : 'bg-purple-100 border-purple-200 hover:bg-purple-200'
                    }`}
                  >
                    {channelState.muted ? (
                      <VolumeX className="w-4 h-4 text-red-600" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-blue-600" />
                    )}
                  </button>

                  <div>
                    <div className="font-semibold text-sm text-slate-700">
                      {channel.audioType === 'ai-response' ? 'Nova Sonic' : channel.username}
                    </div>
                    <div className="text-xs flex items-center space-x-2 text-slate-500">
                      <span>({channel.audioType === 'ai-response' ? 'AI Response' : 'Caller'})</span>
                      <span className="w-1 h-1 rounded-full bg-slate-400"></span>
                      <span>Channel {channel.channelIndex + 1}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  <div className="relative">
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.1"
                      value={channelState.volume}
                      onChange={(e) =>
                        setChannelVolume(index, parseFloat(e.target.value))
                      }
                      className="w-24 h-2 appearance-none cursor-pointer rounded-lg"
                      disabled={channelState.muted}
                      style={{
                        background: channelState.muted 
                          ? '#e5e7eb'
                          : `linear-gradient(to right, 
                              ${index % 2 === 0 ? '#3b82f6' : '#8b5cf6'} 0%, 
                              ${index % 2 === 0 ? '#3b82f6' : '#8b5cf6'} ${channelState.volume * 100}%, 
                              #e2e8f0 ${channelState.volume * 100}%, 
                              #e2e8f0 100%)`,
                        boxShadow: channelState.muted 
                          ? 'none' 
                          : '0 2px 4px rgba(0, 0, 0, 0.1)'
                      }}
                    />
                  </div>
                  <span className="text-xs font-medium w-10 text-right px-2 py-1 rounded-lg bg-white border border-gray-200 text-slate-700">
                    {Math.round(channelState.volume * 100)}%
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
