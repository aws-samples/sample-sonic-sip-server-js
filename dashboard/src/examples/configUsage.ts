// Example usage of configuration types and utilities
// This file demonstrates how to use the configuration system

import {
  AIConfiguration,
  TestResults,
  ValidationResult
} from '../types/config';

import {
  validateSystemPrompt,
  validateKnowledgeBaseId,
  validateCalendarId,
  validateConfiguration
} from '../utils/configValidation';

import {
  getCurrentConfiguration,
  updateSystemPrompt,
  updateKnowledgeBase,
  updateGoogleCalendar,
  testConfiguration,
  uploadServiceAccountKey
} from '../utils/configApi';

// Example configuration object
const exampleConfig: AIConfiguration = {
  systemPrompt: "You are a helpful AI conversation handler. Be polite and professional.",
  knowledgeBase: {
    id: "my-knowledge-base-123",
    region: "us-east-1"
  },
  googleCalendar: {
    calendarId: "primary",
    serviceAccountKeyPath: "/path/to/service-account.json"
  },
  lastUpdated: new Date().toISOString(),
  version: "1.0.0"
};

// Example validation usage
export function validateExampleConfig(): ValidationResult {
  return validateConfiguration(exampleConfig);
}

// Example API usage functions
export async function loadCurrentConfig(): Promise<AIConfiguration> {
  try {
    return await getCurrentConfiguration();
  } catch (error) {
    console.error('Failed to load configuration:', error);
    throw error;
  }
}

export async function updatePrompt(newPrompt: string): Promise<AIConfiguration> {
  // Validate before sending
  const validation = validateSystemPrompt(newPrompt);
  if (!validation.isValid) {
    throw new Error(`Invalid prompt: ${validation.errors.map(e => e.message).join(', ')}`);
  }

  try {
    return await updateSystemPrompt(newPrompt);
  } catch (error) {
    console.error('Failed to update system prompt:', error);
    throw error;
  }
}

export async function updateKnowledgeBaseConfig(kbId: string): Promise<AIConfiguration> {
  // Validate before sending
  const validation = validateKnowledgeBaseId(kbId);
  if (!validation.isValid) {
    throw new Error(`Invalid knowledge base ID: ${validation.errors.map(e => e.message).join(', ')}`);
  }

  try {
    return await updateKnowledgeBase({ id: kbId });
  } catch (error) {
    console.error('Failed to update knowledge base:', error);
    throw error;
  }
}

export async function updateCalendarConfig(
  calendarId: string,
  serviceAccountFile?: File
): Promise<AIConfiguration> {
  // Validate calendar ID
  const calendarValidation = validateCalendarId(calendarId);
  if (!calendarValidation.isValid) {
    throw new Error(`Invalid calendar ID: ${calendarValidation.errors.map(e => e.message).join(', ')}`);
  }

  try {
    let serviceAccountKeyPath: string | undefined;

    // Upload service account key if provided
    if (serviceAccountFile) {
      const uploadResult = await uploadServiceAccountKey(serviceAccountFile);
      serviceAccountKeyPath = uploadResult.path;
    }

    return await updateGoogleCalendar({
      calendarId,
      serviceAccountKeyPath
    });
  } catch (error) {
    console.error('Failed to update calendar configuration:', error);
    throw error;
  }
}

export async function testCurrentConfig(): Promise<TestResults> {
  try {
    return await testConfiguration();
  } catch (error) {
    console.error('Failed to test configuration:', error);
    throw error;
  }
}

// Example of handling validation errors
export function handleValidationErrors(validation: ValidationResult): string[] {
  if (validation.isValid) {
    return [];
  }

  return validation.errors.map(error => {
    switch (error.code) {
      case 'PROMPT_EMPTY':
        return 'System prompt cannot be empty. Please enter a prompt.';
      case 'PROMPT_TOO_SHORT':
        return 'System prompt is too short. Please enter at least 10 characters.';
      case 'KB_ID_EMPTY':
        return 'Knowledge base ID is required.';
      case 'KB_ID_INVALID_FORMAT':
        return 'Knowledge base ID can only contain letters, numbers, hyphens, and underscores.';
      case 'CALENDAR_ID_EMPTY':
        return 'Calendar ID is required.';
      case 'CALENDAR_ID_INVALID_FORMAT':
        return 'Calendar ID must be a valid email address or "primary".';
      case 'SERVICE_KEY_MISSING_FIELD':
        return 'Service account key is missing required fields.';
      case 'SERVICE_KEY_INVALID_TYPE':
        return 'Service account key must be of type "service_account".';
      case 'FILE_INVALID_TYPE':
        return 'Please upload a JSON file for the service account key.';
      case 'FILE_TOO_LARGE':
        return 'Service account key file is too large. Maximum size is 10KB.';
      case 'FILE_EMPTY':
        return 'Service account key file cannot be empty.';
      default:
        return error.message;
    }
  });
}