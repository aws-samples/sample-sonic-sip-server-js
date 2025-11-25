import React, { useEffect, useRef, useMemo } from "react";
import { TranscriptEntry, Meeting } from "../types";
import { MessageCircle, AlertCircle, Bot, Phone } from "lucide-react";

interface TranscriptDisplayProps {
  meeting: Meeting;
  transcripts: TranscriptEntry[];
  currentTime: number;
  meetingStartTime: Date;
  onSeekToTime: (time: number) => void;
}

export const TranscriptDisplay: React.FC<TranscriptDisplayProps> = ({
  meeting,
  transcripts,
  currentTime,
  meetingStartTime,
  onSeekToTime,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeEntryRef = useRef<HTMLDivElement>(null);

  const channels = Object.values(meeting.metadata.channels.descriptions);

  // Map username to channel index for consistent coloring
  const getUserChannelIndex = (username: string): number => {
    // Find the ai-response channel for this username
    const channelIndex = channels.findIndex(
      (channel) =>
        channel.username === username && channel.audioType === "ai-response"
    );
    return channelIndex >= 0 ? channelIndex : 0;
  };

  const getUserChannelColor = (username: string): string => {
    const channelIndex = getUserChannelIndex(username);
    const colors = [
      "text-primary-400",
      "text-accent-cyan",
      "text-accent-indigo", 
      "text-accent-violet",
    ];
    return colors[channelIndex % colors.length];
  };

  const getUserChannelBgColor = (username: string): string => {
    const channelIndex = getUserChannelIndex(username);
    const colors = [
      "bg-gradient-to-br from-primary-500 to-primary-600 shadow-glow-blue",
      "bg-gradient-to-br from-cyan-500 to-cyan-600 shadow-glow-blue",
      "bg-gradient-to-br from-indigo-500 to-indigo-600 shadow-glow-indigo",
      "bg-gradient-to-br from-violet-500 to-violet-600 shadow-glow-purple",
    ];
    return colors[channelIndex % colors.length];
  };

  // Calculate which transcript entry should be active based on current playback time
  const activeEntryIndex = useMemo(() => {
    if (transcripts.length === 0) return -1;

    // Current playback time in seconds since meeting start (no offset for testing)
    const adjustedCurrentTime = currentTime + 0; // No offset for testing
    const currentPlaybackTimeMs =
      meetingStartTime.getTime() + adjustedCurrentTime * 1000;
    const currentPlaybackTime = new Date(currentPlaybackTimeMs);

    // Find the last transcript entry that occurred before or at the current time
    let activeIndex = -1;
    for (let i = 0; i < transcripts.length; i++) {
      if (transcripts[i].timestamp <= currentPlaybackTime) {
        activeIndex = i;
      } else {
        break;
      }
    }

    return activeIndex;
  }, [transcripts, currentTime, meetingStartTime]);

  // Auto-scroll to active entry
  useEffect(() => {
    if (activeEntryRef.current && containerRef.current) {
      const container = containerRef.current;
      const activeEntry = activeEntryRef.current;

      const containerRect = container.getBoundingClientRect();
      const entryRect = activeEntry.getBoundingClientRect();

      // Check if the active entry is not fully visible
      if (
        entryRect.top < containerRect.top ||
        entryRect.bottom > containerRect.bottom
      ) {
        activeEntry.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }, [activeEntryIndex]);

  const handleEntryClick = (entry: TranscriptEntry) => {
    // Calculate the time offset from meeting start in seconds
    const timeOffsetMs = entry.timestamp.getTime() - meetingStartTime.getTime();
    const adjustedTimeOffsetMs = Math.max(0, timeOffsetMs - 0); // No offset needed anymore, but you can add if needed
    const timeOffsetSeconds = adjustedTimeOffsetMs / 1000;

    console.log("Transcript clicked:", {
      entryTime: entry.timestamp.toISOString(),
      meetingStart: meetingStartTime.toISOString(),
      originalOffsetMs: timeOffsetMs,
      adjustedOffsetMs: adjustedTimeOffsetMs,
      seekToSeconds: timeOffsetSeconds,
    });

    onSeekToTime(Math.max(0, timeOffsetSeconds - 1)); // scrub to 1s before to add a buffer
  };

  const getRelativeTime = (timestamp: Date): string => {
    const offsetMs = timestamp.getTime() - meetingStartTime.getTime();
    // No offset for testing
    const adjustedOffsetMs = Math.max(0, offsetMs - 0);
    const offsetSeconds = Math.floor(adjustedOffsetMs / 1000);
    const minutes = Math.floor(offsetSeconds / 60);
    const seconds = offsetSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  };

  const getFormattedTimestamp = (timestamp: Date): string => {
    return timestamp.toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short",
    });
  };

  const getUserIcon = (interrupted: boolean, username: string) => {
    if (interrupted) {
      return <AlertCircle className="w-4 h-4" />;
    }

    // Check if this is an AI response based on the channel info
    const channel = Object.values(meeting.metadata.channels.descriptions).find(
      ch => ch.username === username
    );
    
    // AI responses (Nova Sonic) get bot icon, callers (phone numbers) get phone icon
    if (channel?.audioType === 'ai-response') {
      return <Bot className="w-4 h-4" />;
    } else {
      return <Phone className="w-4 h-4" />;
    }
  };

  if (transcripts.length === 0) {
    return (
      <div className="nova-card p-12">
        <div className="text-center text-slate-500">
          <MessageCircle className="w-12 h-12 mx-auto mb-4 opacity-60" />
          <h3 className="text-lg font-semibold text-slate-800 mb-2">No transcripts available</h3>
          <p className="text-sm">Transcripts will appear here once the meeting starts</p>
        </div>
      </div>
    );
  }

  return (
    <div className="nova-card flex flex-col h-full">
      <div className="p-6 border-b border-primary-500/20">
        <h3 className="text-lg font-semibold text-slate-800 flex items-center">
          <MessageCircle className="w-5 h-5 mr-2" />
          Transcripts
        </h3>
        <p className="text-sm text-slate-500 mt-1">
          {transcripts.length} entries • Click to jump to timestamp
        </p>
      </div>

      <div ref={containerRef} className="flex-1 overflow-y-auto p-6 space-y-4">
        {transcripts.map((entry, index) => {
          const isActive = index === activeEntryIndex;
          const isPast = index < activeEntryIndex;

          return (
            <div
              key={index}
              ref={isActive ? activeEntryRef : null}
              onClick={() => handleEntryClick(entry)}
              className={`transcript-item cursor-pointer ${
                isActive ? "active" : ""
              } ${isPast ? "opacity-75" : ""}`}
            >
              <div className="flex items-start space-x-4">
                <div className="flex-shrink-0">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-white shadow-nova transition-all duration-300 ${
                      entry.interrupted
                        ? "bg-red-500 shadow-glow-purple"
                        : getUserChannelBgColor(entry.username)
                    }`}
                  >
                    {getUserIcon(entry.interrupted || false, entry.username)}
                  </div>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <span
                        className={`font-semibold text-base ${getUserChannelColor(
                          entry.username
                        )}`}
                      >
                        {entry.username}
                      </span>
                      {entry.interrupted && (
                        <span className="text-xs bg-red-500/20 text-red-300 px-3 py-1 rounded-full border border-red-500/30 backdrop-blur-sm">
                          interrupted
                        </span>
                      )}
                    </div>

                    <div className="flex items-center space-x-2 text-xs text-slate-500">
                      <span className="font-medium">{getRelativeTime(entry.timestamp)}</span>
                      <span>•</span>
                      <span>{getFormattedTimestamp(entry.timestamp)}</span>
                    </div>
                  </div>

                  <div className="mt-2">
                    <p
                      className={`text-sm leading-relaxed ${
                        entry.interrupted
                          ? "text-slate-500 italic"
                          : "text-slate-800"
                      }`}
                    >
                      {entry.text}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Progress indicator */}
      <div className="p-4 border-t border-gray-200 bg-gradient-to-r from-gray-50 to-slate-50">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="font-medium">
            {activeEntryIndex >= 0
              ? `Entry ${activeEntryIndex + 1}`
              : "Before start"}{" "}
            of {transcripts.length}
          </span>
          <span>
            {activeEntryIndex >= 0 &&
              activeEntryIndex < transcripts.length - 1 && (
                <>
                  Next:{" "}
                  <span className="text-blue-600 font-medium">
                    {getRelativeTime(transcripts[activeEntryIndex + 1].timestamp)}
                  </span>
                </>
              )}
          </span>
        </div>

        <div className="mt-3 w-full bg-gray-200 rounded-full h-2 overflow-hidden">
          <div
            className="bg-gradient-to-r from-blue-500 to-purple-600 h-2 rounded-full transition-all duration-500"
            style={{
              width: `${
                transcripts.length > 0
                  ? ((activeEntryIndex + 1) / transcripts.length) * 100
                  : 0
              }%`,
            }}
          />
        </div>
      </div>
    </div>
  );
};
