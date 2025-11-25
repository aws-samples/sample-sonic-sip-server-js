import {
  AIConfiguration,
  ConfigurationResponse,
  TestResponse,
  UploadResponse,
  ConfigurationUpdate,
  SystemPromptUpdate,
  KnowledgeBaseUpdate,
  GoogleCalendarUpdate
} from '../types/config';

// Base API configuration
const API_BASE = '/api';
const CONFIG_ENDPOINT = `${API_BASE}/config`;

/**
 * Generic API request handler with error handling
 */
async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const defaultHeaders = {
    'Content-Type': 'application/json',
  };

  const config: RequestInit = {
    ...options,
    headers: {
      ...defaultHeaders,
      ...options.headers,
    },
  };

  try {
    const response = await fetch(url, config);
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || `HTTP ${response.status}: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('An unexpected error occurred');
  }
}

/**
 * Fetches the current AI configuration
 * GET /api/config
 */
export async function getCurrentConfiguration(): Promise<AIConfiguration> {
  const response = await apiRequest<ConfigurationResponse>(CONFIG_ENDPOINT, {
    method: 'GET',
  });

  if (!response.success || !response.data) {
    throw new Error(response.error || 'Failed to fetch configuration');
  }

  return response.data;
}

/**
 * Updates the AI configuration
 * POST /api/config
 */
export async function updateConfiguration(
  updates: ConfigurationUpdate
): Promise<AIConfiguration> {
  const response = await apiRequest<ConfigurationResponse>(CONFIG_ENDPOINT, {
    method: 'POST',
    body: JSON.stringify(updates),
  });

  if (!response.success || !response.data) {
    throw new Error(response.error || 'Failed to update configuration');
  }

  return response.data;
}

/**
 * Updates only the system prompt
 * POST /api/config
 */
export async function updateSystemPrompt(
  systemPrompt: string
): Promise<AIConfiguration> {
  const update: SystemPromptUpdate = { systemPrompt };
  return updateConfiguration(update);
}

/**
 * Updates only the knowledge base configuration
 * POST /api/config
 */
export async function updateKnowledgeBase(
  knowledgeBase: { id: string; region?: string }
): Promise<AIConfiguration> {
  const update: KnowledgeBaseUpdate = { knowledgeBase };
  return updateConfiguration(update);
}

/**
 * Updates only the Google Calendar configuration
 * POST /api/config
 */
export async function updateGoogleCalendar(
  googleCalendar: {
    calendarId: string;
    serviceAccountKeyPath?: string;
    serviceAccountKey?: object;
  }
): Promise<AIConfiguration> {
  const update: GoogleCalendarUpdate = { googleCalendar };
  return updateConfiguration(update);
}

/**
 * Tests the current configuration
 * POST /api/config/test
 */
export async function testConfiguration(): Promise<import('../types/config').TestResults> {
  const response = await apiRequest<TestResponse>(`${CONFIG_ENDPOINT}/test`, {
    method: 'POST',
  });

  if (!response.success || !response.data) {
    throw new Error(response.error || 'Failed to test configuration');
  }

  return response.data;
}

/**
 * Tests a specific configuration without saving it
 * POST /api/config/test
 */
export async function testConfigurationWithUpdates(
  updates: ConfigurationUpdate
): Promise<import('../types/config').TestResults> {
  const response = await apiRequest<TestResponse>(`${CONFIG_ENDPOINT}/test`, {
    method: 'POST',
    body: JSON.stringify(updates),
  });

  if (!response.success || !response.data) {
    throw new Error(response.error || 'Failed to test configuration');
  }

  return response.data;
}

/**
 * Uploads a service account key file
 * POST /api/config/upload-key
 */
export async function uploadServiceAccountKey(
  file: File
): Promise<{ filename: string; path: string }> {
  const formData = new FormData();
  formData.append('serviceAccountKey', file);

  const response = await apiRequest<UploadResponse>(`${CONFIG_ENDPOINT}/upload-key`, {
    method: 'POST',
    headers: {
      // Don't set Content-Type for FormData, let the browser set it with boundary
    },
    body: formData,
  });

  if (!response.success || !response.data) {
    throw new Error(response.error || 'Failed to upload service account key');
  }

  return response.data;
}

/**
 * Uploads service account key and updates calendar configuration in one step
 */
export async function uploadAndUpdateCalendarConfig(
  file: File,
  calendarId: string
): Promise<AIConfiguration> {
  // First upload the key file
  const uploadResult = await uploadServiceAccountKey(file);
  
  // Then update the calendar configuration with the new key path
  return updateGoogleCalendar({
    calendarId,
    serviceAccountKeyPath: uploadResult.path,
  });
}

/**
 * Error handling utility for API calls
 */
export class ConfigurationApiError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public details?: any
  ) {
    super(message);
    this.name = 'ConfigurationApiError';
  }
}

/**
 * Wrapper for API calls with consistent error handling
 */
export async function withErrorHandling<T>(
  apiCall: () => Promise<T>
): Promise<T> {
  try {
    return await apiCall();
  } catch (error) {
    if (error instanceof Error) {
      throw new ConfigurationApiError(error.message);
    }
    throw new ConfigurationApiError('An unexpected error occurred');
  }
}

/**
 * Utility to check if the configuration API is available
 */
export async function checkApiHealth(): Promise<boolean> {
  try {
    await getCurrentConfiguration();
    return true;
  } catch (error) {
    return false;
  }
}