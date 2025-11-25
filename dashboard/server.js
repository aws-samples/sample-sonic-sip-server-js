import express from 'express';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readdir, readFile, stat, writeFile } from 'fs/promises';
import cors from 'cors';
import { analyzeCall } from './bedrock-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = 3001;

// Multer setup removed - no longer needed for Google Calendar file uploads

// Simple configuration management for the dashboard
const CONFIG_FILE_PATH = join(__dirname, '../config.json');

// Get default configuration from environment variables
function getDefaultConfiguration() {
  return {
    systemPrompt: null,
    knowledgeBase: {
      id: process.env.KNOWLEDGE_BASE_ID || '',
      region: process.env.AWS_REGION || 'us-east-1'
    },
    lastUpdated: new Date().toISOString(),
    version: '1.0.0'
  };
}

// Load configuration from file or environment
async function loadConfiguration() {
  try {
    const configContent = await readFile(CONFIG_FILE_PATH, 'utf-8');
    const fileConfig = JSON.parse(configContent);

    // Merge with environment defaults, excluding deprecated Google Calendar fields
    const defaultConfig = getDefaultConfiguration();
    const cleanedFileConfig = { ...fileConfig };

    // Remove deprecated Google Calendar configuration if present
    delete cleanedFileConfig.googleCalendar;

    return {
      ...defaultConfig,
      ...cleanedFileConfig,
      knowledgeBase: {
        ...defaultConfig.knowledgeBase,
        ...(cleanedFileConfig.knowledgeBase || {})
      }
    };
  } catch (error) {
    if (error.code === 'ENOENT') {
      // File doesn't exist, return environment defaults
      return getDefaultConfiguration();
    }
    throw error;
  }
}

// Save configuration to file
async function saveConfiguration(config) {
  const configData = JSON.stringify(config, null, 2);
  await writeFile(CONFIG_FILE_PATH, configData, 'utf-8');
}

// Get public configuration (mask sensitive data)
function getPublicConfiguration(config) {
  const publicConfig = { ...config };

  // Remove any deprecated Google Calendar fields if they exist
  delete publicConfig.googleCalendar;

  return publicConfig;
}

// Test configuration connectivity
async function testConfiguration(config) {
  const results = {
    overall: 'success',
    components: {
      knowledgeBase: { status: 'success', message: 'Not configured' },
      systemPrompt: { status: 'success', message: 'Valid' }
    },
    timestamp: new Date().toISOString()
  };

  // Test system prompt
  if (config.systemPrompt) {
    if (typeof config.systemPrompt === 'string' && config.systemPrompt.trim().length > 0) {
      results.components.systemPrompt = {
        status: 'success',
        message: `System prompt configured (${config.systemPrompt.length} characters)`
      };
    } else {
      results.components.systemPrompt = {
        status: 'error',
        message: 'System prompt is empty or invalid'
      };
      results.overall = 'error';
    }
  } else {
    results.components.systemPrompt = {
      status: 'warning',
      message: 'System prompt not configured, using default'
    };
    if (results.overall === 'success') results.overall = 'warning';
  }

  // Test knowledge base configuration
  if (config.knowledgeBase?.id) {
    results.components.knowledgeBase = {
      status: 'success',
      message: `Knowledge base configured (ID: ${config.knowledgeBase.id})`
    };
  } else {
    results.components.knowledgeBase = {
      status: 'warning',
      message: 'Knowledge base not configured'
    };
    if (results.overall === 'success') results.overall = 'warning';
  }

  return results;
}

// Enable CORS for the React app
app.use(cors({
  origin: ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:5175', 'http://localhost:5176'] // Support multiple Vite ports
}));

// Parse JSON bodies
app.use(express.json());

// Serve static files from the output directory
app.use('/output', express.static(join(__dirname, '../output')));

// Serve built React app in production
app.use(express.static(join(__dirname, 'dist')));

// API endpoint to scan for meetings
app.get('/api/meetings', async (req, res) => {
  try {
    const outputPath = join(__dirname, '../output');
    const entries = await readdir(outputPath, { withFileTypes: true });
    const meetings = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const meetingPath = join(outputPath, entry.name);

        try {
          // Check if this directory contains meeting files
          const files = await readdir(meetingPath);
          const hasMetadata = files.includes('meeting_metadata.json');
          const hasTranscripts = files.includes('transcripts.txt');
          const hasAudio = files.includes('meeting_recording.wav');

          if (hasMetadata && hasTranscripts && hasAudio) {
            // Load metadata
            const metadataFile = 'meeting_metadata.json';
            const metadataPath = join(meetingPath, metadataFile);
            const metadataContent = await readFile(metadataPath, 'utf-8');

            let metadata;
            try {
              metadata = JSON.parse(metadataContent);
            } catch (jsonError) {
              console.error(`Failed to parse metadata JSON in ${entry.name}:`, jsonError.message);
              console.error('Metadata content preview:', metadataContent.substring(0, 200));
              continue;
            }

            // Load transcripts
            const transcriptsPath = join(meetingPath, 'transcripts.txt');
            const transcriptsContent = await readFile(transcriptsPath, 'utf-8');
            const { transcripts, meetingStartTime } = parseTranscripts(transcriptsContent);

            // Find audio file - SIP server creates meeting_recording.wav
            const audioFile = 'meeting_recording.wav';

            meetings.push({
              id: entry.name,
              path: `/output/${entry.name}`,
              metadata: {
                ...metadata,
                meetingStartTime: meetingStartTime // Add the actual start time
              },
              transcripts,
              audioFile: `/output/${entry.name}/${audioFile}`
            });
          }
        } catch (error) {
          console.error(`Failed to process meeting directory ${entry.name}:`, error.message);
          console.error('Full error:', error);
        }
      }
    }

    res.json(meetings);
  } catch (error) {
    console.error('Error scanning meetings:', error);
    res.status(500).json({ error: 'Failed to scan meetings' });
  }
});

// Helper function to detect role based on username
function detectRole(username) {
  // AI Assistant entries are ASSISTANT role
  if (username === 'AI Assistant') {
    return 'ASSISTANT';
  }

  // Handle various caller username formats as USER role:
  // - Phone numbers (e.g., "15102489762", "+1-510-248-9762")
  // - Caller IDs (e.g., "caller-123", "caller_456")
  // - SIP usernames (e.g., "user@domain.com")
  // - Any other format that's not the AI Assistant

  // Phone number patterns (digits, possibly with separators)
  const phonePattern = /^[\+]?[\d\-\(\)\s\.]+$/;
  if (phonePattern.test(username)) {
    return 'USER';
  }

  // Caller ID patterns (caller-xxx, caller_xxx)
  const callerIdPattern = /^caller[-_]\w+$/i;
  if (callerIdPattern.test(username)) {
    return 'USER';
  }

  // SIP username patterns (user@domain)
  const sipPattern = /^[^@]+@[^@]+$/;
  if (sipPattern.test(username)) {
    return 'USER';
  }

  // Default to USER for any other format (human caller)
  return 'USER';
}

// Helper function to parse transcripts
function parseTranscripts(transcriptText) {
  const entries = [];
  const lines = transcriptText.split('\n');
  let meetingStartTime = null;
  let currentAiProvider = null;

  // Look for the "Started at:" line to get the actual meeting start time
  for (const line of lines) {
    if (line.startsWith('Started at:')) {
      const startTimeMatch = line.match(/Started at: (.+)/);
      if (startTimeMatch) {
        meetingStartTime = new Date(startTimeMatch[1]).toISOString();
      }
      continue;
    }

    // Check for AI provider metadata lines (e.g., "Generated by Amazon Nova Sonic - amazon.nova-sonic-v1:0")
    const aiProviderMatch = line.match(/^Generated by (.+?) - (.+)$/);
    if (aiProviderMatch) {
      const [, providerName, modelVersion] = aiProviderMatch;
      currentAiProvider = providerName;
      // Skip metadata lines - don't add them to transcript entries
      continue;
    }

    // Match pattern: [timestamp][username]: text
    const match = line.match(/^\[([^\]]+)\]\[([^\]]+)\]: (.+)$/);
    if (match) {
      const [, timestampStr, username, text] = match;

      try {
        const timestamp = new Date(timestampStr);

        // Check if this is an interrupted message
        const interrupted = text.includes('"interrupted" : true');

        // Detect role based on username
        const role = detectRole(username);

        const entry = {
          timestamp: timestamp.toISOString(),
          username,
          text: interrupted ? '(interrupted)' : text,
          role,
          interrupted
        };

        // Add AI provider information for ASSISTANT entries if available
        if (role === 'ASSISTANT' && currentAiProvider) {
          entry.aiProvider = currentAiProvider;
        }

        entries.push(entry);
      } catch (error) {
        console.warn('Failed to parse transcript line:', line, error.message);
      }
    }
  }

  const sortedEntries = entries.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  return {
    transcripts: sortedEntries,
    meetingStartTime: meetingStartTime || (sortedEntries.length > 0 ? sortedEntries[0].timestamp : new Date().toISOString())
  };
}

// API endpoint to analyze call with Bedrock
app.post('/api/analyze-call', async (req, res) => {
  try {
    const { meetingId, analysisType = 'summary' } = req.body;

    if (!meetingId) {
      return res.status(400).json({ error: 'Meeting ID is required' });
    }

    // Find the meeting data
    const outputPath = join(__dirname, '../output');
    const meetingPath = join(outputPath, meetingId);

    try {
      // Check if meeting directory exists
      await stat(meetingPath);

      // Load meeting files
      const files = await readdir(meetingPath);
      const metadataFile = 'meeting_metadata.json';
      const hasTranscripts = files.includes('transcripts.txt');

      const hasMetadata = files.includes('meeting_metadata.json');
      if (!hasMetadata || !hasTranscripts) {
        return res.status(404).json({ error: 'Meeting files not found' });
      }

      // Load metadata
      const metadataPath = join(meetingPath, metadataFile);
      const metadataContent = await readFile(metadataPath, 'utf-8');
      const metadata = JSON.parse(metadataContent);

      // Load transcripts
      const transcriptsPath = join(meetingPath, 'transcripts.txt');
      const transcriptsContent = await readFile(transcriptsPath, 'utf-8');
      const { transcripts } = parseTranscripts(transcriptsContent);

      // Convert transcript timestamps back to objects for analysis
      const transcriptsForAnalysis = transcripts.map(t => ({
        ...t,
        timestamp: new Date(t.timestamp)
      }));

      // Analyze with Bedrock
      console.log(`Analyzing call ${meetingId} with type: ${analysisType}`);

      let analysisResults;
      try {
        analysisResults = await analyzeCall(transcriptsForAnalysis, metadata, analysisType);
        console.log('Bedrock analysis successful:', analysisResults);
      } catch (error) {
        console.error('Bedrock analysis failed:', error.message);
        analysisResults = {
          error: 'Analysis failed',
          details: error.message,
          note: 'This likely means AWS credentials are not configured for local development'
        };
      }

      res.json({
        meetingId,
        analysisType,
        results: analysisResults,
        analyzedAt: new Date().toISOString()
      });

    } catch (fileError) {
      console.error('File access error:', fileError);
      return res.status(404).json({ error: 'Meeting not found' });
    }

  } catch (error) {
    console.error('Analysis error:', error);
    res.status(500).json({
      error: 'Failed to analyze call',
      details: error.message
    });
  }
});

// Configuration API endpoints

// GET /api/config - Retrieve current configuration
app.get('/api/config', async (req, res) => {
  try {
    const config = await loadConfiguration();
    // For the configuration UI, return the full config so users can edit paths
    res.json(config);
  } catch (error) {
    console.error('Error retrieving configuration:', error);
    res.status(500).json({
      error: 'Failed to retrieve configuration',
      details: error.message
    });
  }
});

// POST /api/config - Update configuration
app.post('/api/config', async (req, res) => {
  try {
    const updates = req.body;
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      return res.status(400).json({ error: 'Configuration updates must be an object' });
    }

    // Load current configuration
    const currentConfig = await loadConfiguration();

    // Remove any Google Calendar fields from updates
    const cleanedUpdates = { ...updates };
    delete cleanedUpdates.googleCalendar;

    // Merge updates with current configuration
    const updatedConfig = {
      ...currentConfig,
      ...cleanedUpdates,
      knowledgeBase: {
        ...currentConfig.knowledgeBase,
        ...(cleanedUpdates.knowledgeBase || {})
      },
      lastUpdated: new Date().toISOString()
    };

    // Save updated configuration
    await saveConfiguration(updatedConfig);

    // Return public version (with sensitive data masked)
    const publicConfig = getPublicConfiguration(updatedConfig);

    res.json({
      success: true,
      message: 'Configuration updated successfully',
      config: publicConfig
    });
  } catch (error) {
    console.error('Error updating configuration:', error);
    res.status(500).json({
      error: 'Failed to update configuration',
      details: error.message
    });
  }
});

// POST /api/config/test - Test configuration
app.post('/api/config/test', async (req, res) => {
  try {
    const testConfig = req.body;
    let configToTest;

    if (testConfig && Object.keys(testConfig).length > 0) {
      // Test provided configuration
      configToTest = testConfig;
    } else {
      // Test current configuration
      configToTest = await loadConfiguration();
    }

    const testResults = await testConfiguration(configToTest);
    res.json(testResults);
  } catch (error) {
    console.error('Error testing configuration:', error);
    res.status(500).json({
      error: 'Failed to test configuration',
      details: error.message
    });
  }
});

// Removed Google Calendar endpoints - return 404 for deprecated endpoints
app.post('/api/config/upload-key', (req, res) => {
  res.status(404).json({
    error: 'Endpoint not found',
    message: 'Google Calendar integration has been removed. This endpoint is no longer available.'
  });
});

// Handle other deprecated Google Calendar endpoints using middleware
app.use('/api/calendar', (req, res) => {
  res.status(404).json({
    error: 'Endpoint not found',
    message: 'Google Calendar integration has been removed. Calendar endpoints are no longer available.'
  });
});

// Serve React app at root
app.get('/', (req, res) => {
  res.sendFile(join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Meeting API server running on http://localhost:${PORT}`);
  console.log(`Serving files from: ${join(__dirname, '../output')}`);
});

// Export functions for testing
export { detectRole, parseTranscripts };
