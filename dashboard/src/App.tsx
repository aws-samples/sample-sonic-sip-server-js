import { useState, useEffect, useCallback } from "react";
import { Meeting, PlaybackState } from "./types";
import { scanMeetings } from "./utils";
import { TabNavigation, TabType } from "./components/TabNavigation";
import { CallPlaybackView } from "./components/CallPlaybackView";
import { AIConfigView } from "./components/AIConfigView";


function App() {
  const [activeTab, setActiveTab] = useState<TabType>('call-playback');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekTime, setSeekTime] = useState<number | undefined>(undefined);
  const [playbackState, setPlaybackState] = useState<PlaybackState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    channels: [],
  });

  // Load meetings on component mount
  useEffect(() => {
    loadMeetings();
  }, []);

  const loadMeetings = async () => {
    setIsLoading(true);
    try {
      const loadedMeetings = await scanMeetings();
      setMeetings(loadedMeetings);

      // Auto-select first meeting if available
      if (loadedMeetings.length > 0 && !selectedMeeting) {
        setSelectedMeeting(loadedMeetings[0]);
      }
    } catch (error) {
      console.error("Failed to load meetings:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectMeeting = (meeting: Meeting) => {
    setSelectedMeeting(meeting);
    setCurrentTime(0);
    setSeekTime(undefined);
    setPlaybackState({
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      channels: [],
    });
  };

  const handleTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time);
    setPlaybackState((prev) => ({ ...prev, currentTime: time }));
  }, []);

  const handlePlaybackStateChange = useCallback(
    (newState: Partial<PlaybackState>) => {
      setPlaybackState((prev) => ({ ...prev, ...newState }));
    },
    []
  );

  const handleSeekToTime = useCallback(
    (time: number) => {
      const clampedTime = Math.max(0, Math.min(time, playbackState.duration));
      console.log("App handleSeekToTime:", {
        requestedTime: time,
        clampedTime,
        duration: playbackState.duration,
      });

      // Update current time immediately for UI responsiveness
      setCurrentTime(clampedTime);

      // Set seekTime to trigger AudioPlayer seeking
      setSeekTime(clampedTime);

      // Clear seekTime after a longer delay to prevent conflicts
      setTimeout(() => setSeekTime(undefined), 200);
    },
    [playbackState.duration]
  );

  const renderTabContent = () => {
    switch (activeTab) {
      case 'call-playback':
        return (
          <CallPlaybackView
            meetings={meetings}
            selectedMeeting={selectedMeeting}
            onSelectMeeting={handleSelectMeeting}
            onRefresh={loadMeetings}
            isLoading={isLoading}
            currentTime={currentTime}
            seekTime={seekTime}
            playbackState={playbackState}
            onTimeUpdate={handleTimeUpdate}
            onPlaybackStateChange={handlePlaybackStateChange}
            onSeekToTime={handleSeekToTime}
          />
        );
      case 'ai-configuration':
        return <AIConfigView />;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-gray-50 to-blue-50">
      {/* Enhanced Header */}
      <header className="nova-header">
        <div className="px-8 py-6 relative z-10">
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center">
              <div className="flex items-center space-x-4">
                {/* Enhanced Logo with glow effect */}
                <div className="enhanced-logo-container">
                  <div className="w-12 h-12 bg-gradient-to-br from-primary-500 via-accent-indigo to-accent-violet rounded-2xl flex items-center justify-center shadow-nova-glow relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent rounded-2xl" />
                    <span className="text-white font-bold text-xl relative z-10">NS</span>
                    <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-transparent via-primary-400/20 to-accent-violet/20 animate-pulse" />
                  </div>
                </div>
                
                {/* Enhanced Title Section */}
                <div className="enhanced-title-section">
                  <h1 className="text-3xl font-bold text-slate-800 relative">
                    Nova Sonic SIP Server Dashboard
                  </h1>
                  <p className="text-sm text-slate-600 mt-1 transition-all duration-300 hover:text-slate-700">
                    {activeTab === 'call-playback' 
                      ? 'Configure Amazon Nova Sonic and Replay Calls'
                      : 'Configure Nova Sonic settings and AI integrations'
                    }
                  </p>
                </div>
              </div>
            </div>
            
            {/* Enhanced Status Badge */}
            <div className="flex items-center space-x-3">
              <div className="enhanced-status-badge">
              </div>
              
              {/* System Status Indicator */}
              <div className="enhanced-system-status">
                <div className="flex items-center space-x-2 px-3 py-2 bg-gradient-to-r from-emerald-50 to-green-50 rounded-lg border border-emerald-200">
                  <div className="w-2 h-2 bg-emerald-500 rounded-full status-dot" />
                  <span className="text-xs text-emerald-700 font-medium">Online</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        
        {/* Enhanced Header Glow Effect */}
        <div className="absolute bottom-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-primary-500/50 to-transparent" />
      </header>

      {/* Tab Navigation */}
      <TabNavigation activeTab={activeTab} onTabChange={setActiveTab} />

      {/* Main Content */}
      <div className="h-[calc(100vh-160px)]">
        {renderTabContent()}
      </div>
    </div>
  );
}

export default App;
