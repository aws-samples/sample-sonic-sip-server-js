import { 
  AIConfiguration, 
  ValidationResult, 
  ValidationError, 
  ServiceAccountKey
} from '../types/config';

/**
 * Validates system prompt according to requirement 2.3
 * WHEN updating the system prompt THEN the system SHALL validate the prompt is not empty
 */
export function validateSystemPrompt(prompt: string): ValidationResult {
  const errors: ValidationError[] = [];

  if (!prompt || prompt.trim().length === 0) {
    errors.push({
      field: 'systemPrompt',
      message: 'System prompt cannot be empty',
      code: 'PROMPT_EMPTY'
    });
  }

  if (prompt && prompt.trim().length < 10) {
    errors.push({
      field: 'systemPrompt',
      message: 'System prompt must be at least 10 characters long',
      code: 'PROMPT_TOO_SHORT'
    });
  }

  if (prompt && prompt.length > 10000) {
    errors.push({
      field: 'systemPrompt',
      message: 'System prompt cannot exceed 10,000 characters',
      code: 'PROMPT_TOO_LONG'
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Validates knowledge base ID format according to requirement 3.3
 * WHEN updating the knowledge base ID THEN the system SHALL validate the ID format is correct
 */
export function validateKnowledgeBaseId(id: string): ValidationResult {
  const errors: ValidationError[] = [];

  if (!id || id.trim().length === 0) {
    errors.push({
      field: 'knowledgeBase.id',
      message: 'Knowledge base ID cannot be empty',
      code: 'KB_ID_EMPTY'
    });
    return { isValid: false, errors };
  }

  // Knowledge base ID should be alphanumeric with hyphens and underscores
  const idPattern = /^[a-zA-Z0-9_-]+$/;
  if (!idPattern.test(id.trim())) {
    errors.push({
      field: 'knowledgeBase.id',
      message: 'Knowledge base ID can only contain letters, numbers, hyphens, and underscores',
      code: 'KB_ID_INVALID_FORMAT'
    });
  }

  if (id.trim().length < 3) {
    errors.push({
      field: 'knowledgeBase.id',
      message: 'Knowledge base ID must be at least 3 characters long',
      code: 'KB_ID_TOO_SHORT'
    });
  }

  if (id.trim().length > 100) {
    errors.push({
      field: 'knowledgeBase.id',
      message: 'Knowledge base ID cannot exceed 100 characters',
      code: 'KB_ID_TOO_LONG'
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Validates Google Calendar ID format
 */
export function validateCalendarId(calendarId: string): ValidationResult {
  const errors: ValidationError[] = [];

  if (!calendarId || calendarId.trim().length === 0) {
    errors.push({
      field: 'googleCalendar.calendarId',
      message: 'Calendar ID cannot be empty',
      code: 'CALENDAR_ID_EMPTY'
    });
    return { isValid: false, errors };
  }

  // Calendar ID should be an email format or 'primary'
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (calendarId.trim() !== 'primary' && !emailPattern.test(calendarId.trim())) {
    errors.push({
      field: 'googleCalendar.calendarId',
      message: 'Calendar ID must be a valid email address or "primary"',
      code: 'CALENDAR_ID_INVALID_FORMAT'
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Validates service account key JSON according to requirement 4.4
 * WHEN uploading a service account key THEN the system SHALL validate the JSON format and required fields
 */
export function validateServiceAccountKey(keyData: any): ValidationResult {
  const errors: ValidationError[] = [];

  if (!keyData || typeof keyData !== 'object') {
    errors.push({
      field: 'googleCalendar.serviceAccountKey',
      message: 'Service account key must be a valid JSON object',
      code: 'SERVICE_KEY_INVALID_JSON'
    });
    return { isValid: false, errors };
  }

  // Required fields for Google service account key
  const requiredFields: (keyof ServiceAccountKey)[] = [
    'type',
    'project_id',
    'private_key_id',
    'private_key',
    'client_email',
    'client_id',
    'auth_uri',
    'token_uri'
  ];

  for (const field of requiredFields) {
    if (!keyData[field] || typeof keyData[field] !== 'string' || keyData[field].trim().length === 0) {
      errors.push({
        field: `googleCalendar.serviceAccountKey.${field}`,
        message: `Service account key is missing required field: ${field}`,
        code: 'SERVICE_KEY_MISSING_FIELD'
      });
    }
  }

  // Validate type field
  if (keyData.type && keyData.type !== 'service_account') {
    errors.push({
      field: 'googleCalendar.serviceAccountKey.type',
      message: 'Service account key type must be "service_account"',
      code: 'SERVICE_KEY_INVALID_TYPE'
    });
  }

  // Validate client_email format
  if (keyData.client_email) {
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(keyData.client_email)) {
      errors.push({
        field: 'googleCalendar.serviceAccountKey.client_email',
        message: 'Service account client_email must be a valid email address',
        code: 'SERVICE_KEY_INVALID_EMAIL'
      });
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Validates a complete AI configuration object
 */
export function validateConfiguration(config: Partial<AIConfiguration>): ValidationResult {
  const errors: ValidationError[] = [];

  // Validate system prompt if provided
  if (config.systemPrompt !== undefined) {
    const promptValidation = validateSystemPrompt(config.systemPrompt);
    errors.push(...promptValidation.errors);
  }

  // Validate knowledge base if provided
  if (config.knowledgeBase?.id !== undefined) {
    const kbValidation = validateKnowledgeBaseId(config.knowledgeBase.id);
    errors.push(...kbValidation.errors);
  }

  // Validate Google Calendar if provided
  if (config.googleCalendar) {
    if (config.googleCalendar.calendarId !== undefined) {
      const calendarValidation = validateCalendarId(config.googleCalendar.calendarId);
      errors.push(...calendarValidation.errors);
    }

    if (config.googleCalendar.serviceAccountKey !== undefined) {
      const keyValidation = validateServiceAccountKey(config.googleCalendar.serviceAccountKey);
      errors.push(...keyValidation.errors);
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Validates file upload for service account key
 */
export function validateServiceAccountFile(file: File): ValidationResult {
  const errors: ValidationError[] = [];

  // Check file type
  if (file.type !== 'application/json' && !file.name.endsWith('.json')) {
    errors.push({
      field: 'file',
      message: 'Service account key must be a JSON file',
      code: 'FILE_INVALID_TYPE'
    });
  }

  // Check file size (max 10KB for service account keys)
  if (file.size > 10 * 1024) {
    errors.push({
      field: 'file',
      message: 'Service account key file cannot exceed 10KB',
      code: 'FILE_TOO_LARGE'
    });
  }

  if (file.size === 0) {
    errors.push({
      field: 'file',
      message: 'Service account key file cannot be empty',
      code: 'FILE_EMPTY'
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Parses and validates JSON file content
 */
export async function parseAndValidateServiceAccountFile(file: File): Promise<ValidationResult & { data?: ServiceAccountKey }> {
  const fileValidation = validateServiceAccountFile(file);
  if (!fileValidation.isValid) {
    return fileValidation;
  }

  try {
    const text = await file.text();
    const keyData = JSON.parse(text);
    const keyValidation = validateServiceAccountKey(keyData);
    
    return {
      isValid: keyValidation.isValid,
      errors: keyValidation.errors,
      data: keyValidation.isValid ? keyData : undefined
    };
  } catch (error) {
    return {
      isValid: false,
      errors: [{
        field: 'file',
        message: 'Invalid JSON format in service account key file',
        code: 'FILE_INVALID_JSON'
      }]
    };
  }
}