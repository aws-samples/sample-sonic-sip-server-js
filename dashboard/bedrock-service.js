import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

// Initialize Bedrock client - will use AWS CLI credentials for now
const bedrockClient = new BedrockRuntimeClient({
  region: 'us-east-1', // Nova Lite is available in us-east-1
});

const MODEL_ID = 'amazon.nova-lite-v1:0';

/**
 * Generate call summary prompt for any type of call
 */
function generateCallSummaryPrompt(transcripts, metadata) {
  const transcriptText = transcripts.map(t => 
    `[${t.timestamp}] ${t.username}: ${t.text}`
  ).join('\n');

  return `Analyze this call transcript and provide a comprehensive summary in JSON format.

TRANSCRIPT:
${transcriptText}

METADATA:
- Meeting ID: ${metadata.meetingId}
- Participants: ${Object.values(metadata.channels.descriptions)
    .filter(ch => ch.audioType === 'original')
    .map(ch => ch.username)
    .join(', ')}
- Languages: ${Object.values(metadata.channels.descriptions)
    .map(ch => ch.language)
    .filter((lang, index, arr) => arr.indexOf(lang) === index)
    .join(', ')}

Please analyze and return a JSON object with the following structure:
{
  "callSummary": {
    "purpose": "Brief description of the call's main purpose",
    "outcome": "What was accomplished or resolved",
    "problemResolved": true/false,
    "participants": ["list", "of", "identified", "participants"],
    "duration": "estimated duration in minutes",
    "languages": ["detected", "languages"],
    "keyTopics": ["main", "topics", "discussed"],
    "sentiment": "overall call sentiment (positive/neutral/negative)"
  }
}

Focus on:
- The main reason for the call
- Whether any problems were resolved
- Key participants who identified themselves
- Main topics or issues discussed
- Overall tone and outcome

IMPORTANT: Return ONLY the JSON object, no markdown formatting, no code blocks, no additional text or explanations.`;
}

/**
 * Generate structured data extraction prompt for any type of call
 */
function generateTFBExtractionPrompt(transcripts, metadata) {
  const transcriptText = transcripts.map(t => 
    `[${t.timestamp}] ${t.username}: ${t.text}`
  ).join('\n');

  return `Analyze this call transcript and extract any structured information that would be useful to capture. This could be booking details, appointment information, order details, contact information, or any other structured data mentioned in the call.

TRANSCRIPT:
${transcriptText}

If you find structured information worth capturing, return a JSON object with this format:
{
  "structuredData": {
    "title": "Appropriate title for the data (e.g., 'Booking Details', 'Appointment Information', 'Order Details', 'Contact Information', etc.)",
    "fields": {
      "fieldName1": "extracted value or null",
      "fieldName2": "extracted value or null",
      "fieldName3": "extracted value or null"
    }
  }
}

Guidelines:
- Choose an appropriate title that describes the type of structured data found
- Use clear, descriptive field names (e.g., "guestName", "checkInDate", "appointmentTime", "orderNumber", "customerEmail", "phoneNumber")
- Keep all fields at the same level - no nested objects
- Use null for any information not found in the transcript
- For dates, use YYYY-MM-DD format when possible
- For times, use HH:MM format when possible
- Include any reference numbers, confirmation codes, or IDs mentioned
- If multiple values exist for a field, combine them in a single string (e.g., "Room 101, Ocean View")
- If no structured data is found, return: {"structuredData": null}

IMPORTANT: Return ONLY the JSON object, no markdown formatting, no code blocks, no additional text or explanations.`;
}

/**
 * Call Amazon Bedrock Nova Lite model
 */
async function callBedrockModel(prompt) {
  try {
    const payload = {
      messages: [
        {
          role: 'user',
          content: [{ text: prompt }]
        }
      ],
      inferenceConfig: {
        maxTokens: 2000,
        temperature: 0.1, // Low temperature for consistent structured output
        topP: 0.9
      }
    };

    const command = new InvokeModelCommand({
      modelId: MODEL_ID,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify(payload)
    });

    const response = await bedrockClient.send(command);
    const responseBody = JSON.parse(new TextDecoder().decode(response.body));
    
    // Extract the text content from Nova Lite response
    const content = responseBody.output?.message?.content?.[0]?.text;
    
    if (!content) {
      throw new Error('No content in Bedrock response');
    }

    // Clean up the response - remove markdown code blocks if present
    let cleanContent = content.trim();
    
    // More robust cleanup of markdown code blocks
    // Remove ```json or ``` at the beginning and end
    cleanContent = cleanContent.replace(/^```(?:json)?\s*\n?/, '');
    cleanContent = cleanContent.replace(/\n?\s*```\s*$/, '');
    
    // Remove any remaining backticks that might be at the start/end
    cleanContent = cleanContent.replace(/^`+|`+$/g, '');
    
    // Final trim
    cleanContent = cleanContent.trim();
    
    // Parse the JSON response
    try {
      return JSON.parse(cleanContent);
    } catch (parseError) {
      console.error('JSON Parse Error:', parseError);
      console.error('Content that failed to parse:', cleanContent);
      throw new Error(`Failed to parse JSON response: ${parseError.message}`);
    }
  } catch (error) {
    console.error('Bedrock API error:', error);
    throw new Error(`Failed to analyze call: ${error.message}`);
  }
}

/**
 * Analyze call with summary
 */
export async function analyzeCallSummary(transcripts, metadata) {
  const prompt = generateCallSummaryPrompt(transcripts, metadata);
  return await callBedrockModel(prompt);
}

/**
 * Extract structured data for TFB scenarios
 */
export async function extractTFBData(transcripts, metadata) {
  const prompt = generateTFBExtractionPrompt(transcripts, metadata);
  return await callBedrockModel(prompt);
}

/**
 * Combined analysis for both summary and TFB extraction
 */
export async function analyzeCall(transcripts, metadata, analysisType = 'summary') {
  const results = {};

  // Always generate call summary
  try {
    results.summary = await analyzeCallSummary(transcripts, metadata);
  } catch (error) {
    console.error('Failed to generate call summary:', error);
    results.summary = { error: error.message };
  }

  // Generate TFB extraction if requested
  if (analysisType === 'tfb' || analysisType === 'both') {
    try {
      results.tfbData = await extractTFBData(transcripts, metadata);
    } catch (error) {
      console.error('Failed to extract TFB data:', error);
      results.tfbData = { error: error.message };
    }
  }

  return results;
}
