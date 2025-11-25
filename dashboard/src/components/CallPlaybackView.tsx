import React from 'react';
import { Meeting, PlaybackState } from '../types';
import { AudioPlayer } from './AudioPlayer';
import { TranscriptDisplay } from './TranscriptDisplay';
import { CombinedWaveform } from './CombinedWaveform';
import { PostCallAnalytics } from './PostCallAnalytics';
import { Headphones } from 'lucide-react';

interface CallPlaybackViewProps {
  meetings: Meeting[];
  selectedMeeting: Meeting | null;
  onSelectMeeting: (meeting: Meeting) => void;
  onRefresh: () => void;
  isLoading: boolean;
  currentTime: number;
  seekTime: number | undefined;
  playbackState: PlaybackState;
  onTimeUpdate: (time: number) => void;
  onPlaybackStateChange: (newState: Partial<PlaybackState>) => void;
  onSeekToTime: (time: number) => void;
}

export const CallPlaybackView: React.FC<CallPlaybackViewProps> = ({
  meetings,
  selectedMeeting,
  onSelectMeeting,
  onRefresh,
  isLoading,
  currentTime,
  seekTime,
  playbackState,
  onTimeUpdate,
  onPlaybackStateChange,
  onSeekToTime,
}) => {
  return (
    <div className="flex flex-col h-full">
      {/* Main Content Area */}
      <div className="flex-1 flex flex-col">
        {selectedMeeting ? (
          <>
            {/* Hero Section - Audio Controls with Meeting Info + Transcripts */}
            <div className="nova-header p-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                {/* Audio Controls with Integrated Meeting Info - Left (50%) */}
                <div className="lg:col-span-1">
                  <div style={{ height: '400px' }}>
                    <AudioPlayer
                      meeting={selectedMeeting}
                      onTimeUpdate={onTimeUpdate}
                      playbackState={playbackState}
                      onPlaybackStateChange={onPlaybackStateChange}
                      seekTime={seekTime}
                    />
                  </div>
                </div>

                {/* Transcripts Panel - Right (50%) */}
                <div className="lg:col-span-1">
                  <div className="nova-card flex flex-col" style={{ height: '400px' }}>
                    <TranscriptDisplay
                      meeting={selectedMeeting}
                      transcripts={selectedMeeting.transcripts}
                      currentTime={currentTime}
                      meetingStartTime={
                        new Date(
                          (selectedMeeting.metadata as any).meetingStartTime ||
                            selectedMeeting.metadata.generatedAt
                        )
                      }
                      onSeekToTime={onSeekToTime}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Main Content - 2 Column Layout */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-6 p-6 pb-48" style={{ height: 'calc(100vh - 580px)' }}>
              {/* Left Column (50%) - Audio Visualization */}
              <div className="min-h-0">
                <div className="nova-card-interactive hover-lift h-full">
                  <CombinedWaveform
                    meeting={selectedMeeting}
                    currentTime={currentTime}
                    duration={playbackState.duration}
                    onSeekToTime={onSeekToTime}
                  />
                </div>
              </div>

              {/* Right Column (50%) - Post Call Analytics */}
              <div className="min-h-0">
                <PostCallAnalytics meeting={selectedMeeting} />
              </div>
            </div>
          </>
        ) : (
          /* No Meeting Selected State */
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center nova-card p-12">
              <Headphones className="w-16 h-16 text-slate-400 mx-auto mb-6" />
              <h3 className="text-xl font-medium text-slate-800 mb-3">
                No Meeting Selected
              </h3>
              <p className="text-slate-600 max-w-sm">
                {meetings.length === 0
                  ? 'No meetings found. Make sure there are meeting recordings in the output folder.'
                  : 'Select a meeting from the sidebar to start reviewing the recording and transcripts.'}
              </p>
              {meetings.length === 0 && (
                <button
                  onClick={onRefresh}
                  disabled={isLoading}
                  className="nova-button mt-6 disabled:opacity-50"
                >
                  {isLoading ? 'Scanning...' : 'Scan for Meetings'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Fixed Bottom Drawer - Meeting History */}
      <div className="fixed bottom-0 left-0 right-0 border-t border-gray-200 bg-white shadow-lg z-10">
        <div className="px-6 py-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center">
              <div className="w-5 h-5 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center mr-2">
                <span className="text-white text-xs">📁</span>
              </div>
              Recent Calls
            </h3>
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="nova-button-ghost !py-1 !px-2 text-xs"
            >
              {isLoading ? 'Loading...' : 'Refresh'}
            </button>
          </div>
          
          {/* Horizontal Meeting Cards */}
          <div className="flex space-x-4 overflow-x-auto pb-3 px-1 horizontal-meeting-scroll" style={{ height: '140px' }}>
            {meetings.length === 0 ? (
              <div className="text-center text-slate-500 py-8 w-full flex items-center justify-center">
                {isLoading ? "Loading meetings..." : "No meetings found"}
              </div>
            ) : (
              meetings.map((meeting) => {
                const isSelected = selectedMeeting?.id === meeting.id;
                const meetingDate = new Date(meeting.metadata.generatedAt);
                const isRecent = Date.now() - meetingDate.getTime() < 24 * 60 * 60 * 1000;

                return (
                  <button
                    key={meeting.id}
                    onClick={() => onSelectMeeting(meeting)}
                    className={`flex-shrink-0 w-64 p-4 nova-card nova-card-interactive transition-all duration-300 h-full ${
                      isSelected
                        ? "ring-2 ring-blue-400 shadow-lg meeting-card-selected"
                        : ""
                    }`}
                  >
                    <div className="text-left h-full flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="font-semibold text-slate-800 truncate text-sm">
                            {meeting.metadata.meetingId}
                          </h4>
                          {isRecent && (
                            <div className="w-2 h-2 bg-cyan-500 rounded-full animate-pulse status-dot" />
                          )}
                        </div>
                        
                        <div className="text-xs text-slate-600 space-y-1.5">
                          <div className="font-medium">{meetingDate.toLocaleDateString()}</div>
                          <div className="flex items-center justify-between">
                            <span className="truncate max-w-[120px]">{Object.values(meeting.metadata.channels.descriptions).find(ch => ch.audioType === 'original')?.username || 'Unknown'}</span>
                            <span className="text-slate-500">{meeting.transcripts.length} entries</span>
                          </div>
                        </div>
                      </div>
                      
                      <div className={`mt-3 px-3 py-1.5 rounded-full text-xs font-medium text-center ${
                        isRecent 
                          ? "bg-cyan-100 text-cyan-700" 
                          : "bg-blue-100 text-blue-700"
                      }`}>
                        {isRecent ? "Recent" : "Archived"}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};