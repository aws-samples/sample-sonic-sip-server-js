import React, { useEffect, useRef, useState } from "react";
import { Meeting } from "../types";
import { formatTime } from "../utils";
import { RadioIcon, User } from "lucide-react";

// Get API base URL from current location
const API_BASE_URL = `${window.location.protocol}//${window.location.host}`;

interface CombinedWaveformProps {
  meeting: Meeting;
  currentTime: number;
  duration: number;
  onSeekToTime: (time: number) => void;
}

export const CombinedWaveform: React.FC<CombinedWaveformProps> = ({
  meeting,
  currentTime,
  duration,
  onSeekToTime,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const audioBuffer = useRef<AudioBuffer | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);

  const channels = Object.values(meeting.metadata.channels.descriptions);

  useEffect(() => {
    const loadAudio = async () => {
      try {
        console.log("Loading audio for visualization...");

        audioContext.current = new AudioContext();
        const audioUrl = `${API_BASE_URL}${meeting.audioFile}`;
        const response = await fetch(audioUrl);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffer.current = await audioContext.current.decodeAudioData(
          arrayBuffer
        );

        setIsLoaded(true);
        drawVisualization();
      } catch (error) {
        console.error("Failed to load audio:", error);
      }
    };

    loadAudio();

    return () => {
      if (audioContext.current) {
        audioContext.current.close();
      }
    };
  }, [meeting]);

  const drawVisualization = () => {
    if (!canvasRef.current || !audioBuffer.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const barWidth = 4;
    const barSpacing = 2;
    const numBars = Math.floor(width / (barWidth + barSpacing));

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Draw each channel as rounded bars
    channels.forEach((channel, channelIndex) => {
      const audioChannelIndex = channel.channelIndex;
      const channelData = audioBuffer.current!.getChannelData(audioChannelIndex);
      const samplesPerBar = Math.floor(channelData.length / numBars);
      const colors = getChannelColor(channelIndex, channel);

      for (let i = 0; i < numBars; i++) {
        const startSample = i * samplesPerBar;
        const endSample = Math.min(startSample + samplesPerBar, channelData.length);

        // Get RMS value for this bar
        let sum = 0;
        for (let j = startSample; j < endSample; j++) {
          sum += channelData[j] * channelData[j];
        }
        const rms = Math.sqrt(sum / (endSample - startSample));

        // Convert to bar height with enhanced scaling
        const barHeight = Math.max(2, rms * height * 2.5);
        const x = i * (barWidth + barSpacing);
        const y = height - barHeight;

        // Create gradient for each bar
        const gradient = ctx.createLinearGradient(0, y, 0, height);
        gradient.addColorStop(0, colors.start);
        gradient.addColorStop(1, colors.end);

        // Draw rounded bar with enhanced styling
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, [3, 3, 0, 0]); // Rounded top corners
        ctx.fill();

        // Add highlight overlay on top 30% of bar
        const highlightGradient = ctx.createLinearGradient(0, y, 0, y + barHeight * 0.3);
        highlightGradient.addColorStop(0, "rgba(255, 255, 255, 0.3)");
        highlightGradient.addColorStop(1, "rgba(255, 255, 255, 0)");
        
        ctx.fillStyle = highlightGradient;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight * 0.3, [3, 3, 0, 0]);
        ctx.fill();

        // Add glow effect for active bars (current playback position)
        if (duration > 0) {
          const barTime = (i / numBars) * duration;
          const timeDiff = Math.abs(barTime - currentTime);
          
          if (timeDiff < duration * 0.02) { // Within 2% of current time
            ctx.shadowColor = colors.start;
            ctx.shadowBlur = 12;
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barHeight, [3, 3, 0, 0]);
            ctx.fill();
            ctx.shadowBlur = 0; // Reset shadow
          }
        }

        // Add enhanced hover effect
        if (hoveredBar === i) {
          ctx.shadowColor = "#60a5fa";
          ctx.shadowBlur = 15;
          
          // Create enhanced hover gradient
          const hoverGradient = ctx.createLinearGradient(0, y, 0, height);
          hoverGradient.addColorStop(0, "#60a5fa");
          hoverGradient.addColorStop(1, "#3b82f6");
          
          ctx.fillStyle = hoverGradient;
          ctx.beginPath();
          ctx.roundRect(x, y - 2, barWidth, barHeight + 2, [3, 3, 0, 0]); // Slightly taller on hover
          ctx.fill();
          ctx.shadowBlur = 0; // Reset shadow
        }
      }
    });

    // Draw enhanced progress indicator
    if (duration > 0) {
      const progressX = (currentTime / duration) * width;
      
      // Create gradient for progress line
      const progressGradient = ctx.createLinearGradient(0, 0, 0, height);
      progressGradient.addColorStop(0, "#6366f1");
      progressGradient.addColorStop(0.5, "#8b5cf6");
      progressGradient.addColorStop(1, "#3b82f6");
      
      // Draw progress line with glow
      ctx.strokeStyle = progressGradient;
      ctx.lineWidth = 3;
      ctx.shadowColor = "#6366f1";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(progressX, 0);
      ctx.lineTo(progressX, height);
      ctx.stroke();
      ctx.shadowBlur = 0; // Reset shadow
    }
  };

  // Redraw when currentTime or hover state changes
  useEffect(() => {
    if (isLoaded) {
      drawVisualization();
    }
  }, [currentTime, isLoaded, hoveredBar]);

  // Handle canvas sizing
  useEffect(() => {
    const resizeCanvas = () => {
      if (canvasRef.current && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        canvasRef.current.width = rect.width;
        canvasRef.current.height = 120;
        if (isLoaded) {
          drawVisualization();
        }
      }
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    return () => window.removeEventListener("resize", resizeCanvas);
  }, [isLoaded]);

  // Handle clicks for seeking
  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || duration === 0) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const progress = x / rect.width;
    const time = progress * duration;

    onSeekToTime(time);
  };

  // Handle mouse movement for hover effects
  const handleCanvasMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const barWidth = 4;
    const barSpacing = 2;
    const barIndex = Math.floor(x / (barWidth + barSpacing));
    
    setHoveredBar(barIndex);
  };

  const handleCanvasMouseLeave = () => {
    setHoveredBar(null);
  };

  const getChannelColor = (index: number, channel: any): { start: string; end: string } => {
    // AI responses get a lighter pink-purple color
    if (channel.audioType === 'ai-response') {
      return { start: "#f0abfc", end: "#e879f9" }; // Light pink-purple gradient
    }
    
    // Original/caller channels get blue variations
    const colors = [
      { start: "#3b82f6", end: "#2563eb" }, // Blue gradient
      { start: "#6366f1", end: "#4f46e5" }, // Indigo gradient  
      { start: "#06b6d4", end: "#0891b2" }  // Cyan gradient
    ];
    return colors[index % colors.length];
  };

  const getChannelIcon = () => {
    return <User className="w-4 h-4 icon-enhanced text-primary-400" />;
  };

  return (
    <div className="waveform-container nova-card nova-card-interactive">
      <div className="mb-6">
        <h3 className="text-xl font-semibold text-slate-800 flex items-center">
          <RadioIcon className="w-6 h-6 mr-3 text-blue-600" />
          Multi-Channel Audio Visualization
        </h3>
        <p className="text-sm text-secondary-400 mt-2">
          Organic waveform bars showing each channel's activity • Click to seek
        </p>
      </div>

      <div className="space-y-6">
        {/* Enhanced Channel Legend */}
        <div className="flex flex-wrap gap-6">
          {channels.map((channel, index) => (
            <div key={index} className="flex items-center space-x-3 text-sm">
              <div
                className="w-5 h-5 rounded-lg shadow-glow-blue"
                style={{ 
                  background: `linear-gradient(135deg, ${getChannelColor(index, channel).start}, ${getChannelColor(index, channel).end})`,
                  boxShadow: `0 0 8px ${getChannelColor(index, channel).start}40`
                }}
              />
              <span className="flex items-center space-x-2 text-slate-700">
                {getChannelIcon()}
                <span className="font-medium">
                  {channel.audioType === 'ai-response' ? 'Nova Sonic' : channel.username}
                </span>
                <span className="text-slate-500 text-xs">
                  ({channel.audioType === 'ai-response' ? 'AI Response' : 'Caller'})
                </span>
              </span>
            </div>
          ))}
        </div>

        {/* Enhanced Canvas Visualization */}
        <div
          ref={containerRef}
          className="w-full h-[140px] bg-gradient-to-b from-primary-900/20 to-secondary-900/20 rounded-2xl border border-primary-600/30 backdrop-blur-sm relative overflow-hidden"
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full cursor-pointer hover:scale-[1.01] transition-transform duration-300"
            onClick={handleCanvasClick}
            onMouseMove={handleCanvasMouseMove}
            onMouseLeave={handleCanvasMouseLeave}
          />
          
          {/* Subtle overlay for depth */}
          <div className="absolute inset-0 bg-gradient-to-t from-transparent via-transparent to-white/5 pointer-events-none rounded-2xl" />
        </div>

        {/* Enhanced Time markers */}
        <div className="flex justify-between text-sm font-medium">
          <span className="text-slate-500">0:00</span>
          <span className="text-blue-600 bg-white px-3 py-1 rounded-full border border-gray-200">
            {formatTime(currentTime)}
          </span>
          <span className="text-secondary-400">{formatTime(duration)}</span>
        </div>
      </div>

      {/* Enhanced Summary */}
      <div className="mt-6 pt-6 border-t border-gray-200">
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-600 flex items-center">
            <div className="w-2 h-2 bg-gradient-to-r from-blue-500 to-purple-500 rounded-full mr-2 animate-pulse" />
            Organic waveform visualization
          </span>
          <span className="text-slate-700 font-medium">
            {channels.filter((c) => c.audioType === "original").length} speakers • {" "}
            {channels.filter((c) => c.audioType === "ai-response").length} AI responses
          </span>
        </div>
      </div>
    </div>
  );
};
