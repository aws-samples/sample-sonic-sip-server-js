// Configuration Types and Interfaces

export interface AIConfiguration {
  systemPrompt: string;
  knowledgeBase: {
    id: string;
    region?: string;
  };
  googleCalendar: {
    calendarId: string;
    serviceAccountKeyPath?: string;
    serviceAccountKey?: object; // For uploads
  };
  lastUpdated: string;
  version: string;
}

export interface TestResults {
  overall: 'success' | 'warning' | 'error';
  components: {
    knowledgeBase: ComponentTest;
    systemPrompt: ComponentTest;
  };
  timestamp: string;
}

export interface ComponentTest {
  status: 'success' | 'warning' | 'error';
  message: string;
  details?: any;
  responseTime?: number;
}

// Partial configuration types for updates
export interface SystemPromptUpdate {
  systemPrompt: string;
}

export interface KnowledgeBaseUpdate {
  knowledgeBase: {
    id: string;
    region?: string;
  };
}

export interface GoogleCalendarUpdate {
  googleCalendar: {
    calendarId: string;
    serviceAccountKeyPath?: string;
    serviceAccountKey?: object;
  };
}

export type ConfigurationUpdate = Partial<AIConfiguration>;

// API Response types
export interface ConfigurationResponse {
  success: boolean;
  data?: AIConfiguration;
  error?: string;
  message?: string;
}

export interface TestResponse {
  success: boolean;
  data?: TestResults;
  error?: string;
  message?: string;
}

export interface UploadResponse {
  success: boolean;
  data?: {
    filename: string;
    path: string;
  };
  error?: string;
  message?: string;
}

// Validation error types
export interface ValidationError {
  field: string;
  message: string;
  code: string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
}

// Service Account Key structure for validation
export interface ServiceAccountKey {
  type: string;
  project_id: string;
  private_key_id: string;
  private_key: string;
  client_email: string;
  client_id: string;
  auth_uri: string;
  token_uri: string;
  auth_provider_x509_cert_url: string;
  client_x509_cert_url: string;
}