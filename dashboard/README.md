# Nova Sonic SIP Server Dashboard

## Features

- **Meeting List**: Browse all available meeting recordings from the output folder
- **Multi-Channel Audio Player**:
  - Play/pause synchronized across all channels
  - Individual channel mute/unmute controls
  - Volume control for each channel
  - Visual waveform for each audio channel
  - Skip forward/backward controls
- **Transcript Display**:
  - Timeline-synchronized transcript viewing
  - Auto-scrolling based on playback position
  - Click-to-seek functionality
  - Visual indicators for active transcript entries

## Setup and Installation

1. **Install Dependencies**:

   ```bash
   cd dashboard
   npm install
   ```

2. **Start the Application**:

   ```bash
   ./start.sh
   ```

   This will start both the Express server (port 3001) and the React development server (port 5173).

3. **Access the Dashboard**:
   Open your browser to `http://localhost:5173`

## How It Works

### Meeting Discovery

The application automatically scans the `../output` folder for meeting directories. Each meeting directory should contain:

- `{meeting-id}_metadata.json` - Meeting metadata with channel information
- `transcripts.txt` - Transcript log with timestamps
- `{meeting-id}_recording.wav` - 2-channel audio file

### Audio Processing

- Uses Web Audio API to separate the 2-channel WAV file into individual channels
- Each channel can be controlled independently (mute/unmute, volume)
- WaveSurfer.js provides visual waveform representation for each channel

### Transcript Synchronization

- Parses transcript timestamps and matches them to audio playback time
- Auto-scrolls to the active transcript entry during playback
- Allows clicking on transcript entries to seek to that time in the audio

### Channel Mapping

Based on the metadata, channels are typically organized as:

- Channel 0: User audio
- Channel 1: Nova Sonic AI audio

## File Structure

```
dashboard/
├── src/
│   ├── components/
│   │   ├── AudioPlayer.tsx      # Multi-channel audio player
│   │   ├── MeetingList.tsx      # Meeting selection sidebar
│   │   └── TranscriptDisplay.tsx # Synchronized transcript viewer
│   ├── types.ts                 # TypeScript type definitions
│   ├── utils.ts                 # Utility functions
│   ├── App.tsx                  # Main application component
│   ├── main.tsx                 # React entry point
│   └── index.css                # Tailwind CSS styles
├── server.js                    # Express API server
├── package.json
└── README.md
```
