import React from "react";
import { Meeting } from "../types";
import { formatTimestamp, getParticipants } from "../utils";
import { Calendar, Users, RefreshCw, PhoneCall, Clock, MessageSquare } from "lucide-react";

interface MeetingListProps {
  meetings: Meeting[];
  selectedMeeting: Meeting | null;
  onSelectMeeting: (meeting: Meeting) => void;
  onRefresh: () => void;
  isLoading: boolean;
}

export const MeetingList: React.FC<MeetingListProps> = ({
  meetings,
  selectedMeeting,
  onSelectMeeting,
  onRefresh,
  isLoading,
}) => {
  return (
    <div className="w-80 bg-gradient-to-b from-secondary-900/95 to-secondary-800/95 backdrop-blur-sm border-r border-primary-500/20 flex flex-col">
      <div className="p-6 border-b border-primary-500/20">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-slate-800 flex items-center gap-3">
            <PhoneCall className="w-6 h-6 icon-enhanced" />
            Call History
          </h2>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            className="p-3 text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-all duration-300 disabled:opacity-50 hover:scale-110"
            title="Refresh meetings"
          >
            <RefreshCw
              className={`w-5 h-5 icon-enhanced ${isLoading ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {meetings.length === 0 ? (
          <div className="p-6 text-center text-secondary-400">
            {isLoading ? "Loading meetings..." : "No meetings found"}
          </div>
        ) : (
          <div className="p-4 space-y-4">
            {meetings.map((meeting) => {
              const participants = getParticipants(meeting.metadata);
              const isSelected = selectedMeeting?.id === meeting.id;
              const meetingDate = new Date(meeting.metadata.generatedAt);
              const isRecent = Date.now() - meetingDate.getTime() < 24 * 60 * 60 * 1000; // Within 24 hours

              return (
                <button
                  key={meeting.id}
                  onClick={() => onSelectMeeting(meeting)}
                  className={`w-full p-5 text-left nova-card nova-card-interactive transition-all duration-300 ${
                    isSelected
                      ? "ring-2 ring-primary-400/60 shadow-[0_0_30px_rgba(59,130,246,0.4)]"
                      : ""
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      {/* Meeting Title with Status Indicator */}
                      <div className="flex items-center gap-3 mb-3">
                        <div className="relative">
                          <h3 className="font-semibold text-slate-800 truncate text-base">
                            {meeting.metadata.meetingId}
                          </h3>
                          {isRecent && (
                            <div className="absolute -top-1 -right-1 w-2 h-2 bg-accent-cyan rounded-full animate-pulse shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
                          )}
                        </div>
                        {isSelected && (
                          <div className="w-2 h-2 bg-primary-400 rounded-full animate-pulse shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                        )}
                      </div>

                      {/* Meeting Details */}
                      <div className="space-y-2">
                        <div className="flex items-center text-sm text-slate-600">
                          <Calendar className="w-4 h-4 mr-3" />
                          <span className="font-medium">
                            {formatTimestamp(meetingDate)}
                          </span>
                        </div>

                        <div className="flex items-center text-sm text-slate-600">
                          <Users className="w-4 h-4 mr-3" />
                          <span className="font-medium">
                            {participants.length} participant{participants.length !== 1 ? "s" : ""}
                          </span>
                        </div>

                        <div className="flex items-center text-sm text-slate-600">
                          <MessageSquare className="w-4 h-4 mr-3" />
                          <span className="font-medium">
                            {meeting.transcripts.length} transcript entries
                          </span>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <div className="mt-4 flex items-center justify-between">
                        <div className={`px-3 py-1 rounded-full text-xs font-semibold ${
                          isRecent 
                            ? "bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/30" 
                            : "bg-primary-500/20 text-primary-400 border border-primary-500/30"
                        }`}>
                          {isRecent ? "Recent" : "Archived"}
                        </div>
                        
                        <Clock className="w-4 h-4 text-secondary-400 icon-glow" />
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
