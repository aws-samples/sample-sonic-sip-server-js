# Configuration Types and Utilities

This directory contains TypeScript types and utilities for managing Nova Sonic SIP server configuration.

## Files

### `config.ts`
Contains all TypeScript interfaces and types for the configuration system:

- `AIConfiguration` - Main configuration interface
- `TestResults` - Interface for configuration test results
- `ComponentTest` - Interface for individual component test results
- `ValidationResult` - Interface for validation results
- `ValidationError` - Interface for validation errors
- `ServiceAccountKey` - Interface for Google service account keys
- Update interfaces for partial configuration updates
- API response interfaces

### `../utils/configValidation.ts`
Contains validation functions for configuration data:

- `validateSystemPrompt()` - Validates system prompt (requirement 2.3)
- `validateKnowledgeBaseId()` - Validates knowledge base ID format (requirement 3.3)
- `validateCalendarId()` - Validates Google Calendar ID format
- `validateServiceAccountKey()` - Validates service account key structure (requirement 4.4)
- `validateConfiguration()` - Validates complete configuration object
- `validateServiceAccountFile()` - Validates uploaded service account files
- `parseAndValidateServiceAccountFile()` - Parses and validates JSON files

### `../utils/configApi.ts`
Contains API client functions for configuration endpoints:

- `getCurrentConfiguration()` - GET /api/config
- `updateConfiguration()` - POST /api/config
- `updateSystemPrompt()` - Updates only system prompt
- `updateKnowledgeBase()` - Updates only knowledge base config
- `updateGoogleCalendar()` - Updates only calendar config
- `testConfiguration()` - POST /api/config/test
- `uploadServiceAccountKey()` - POST /api/config/upload-key
- Error handling utilities

## Usage Examples

See `../examples/configUsage.ts` for complete usage examples.

### Basic Validation
```typescript
import { validateSystemPrompt } from '../utils/configValidation';

const result = validateSystemPrompt("Your AI prompt here");
if (!result.isValid) {
  console.error('Validation errors:', result.errors);
}
```

### API Calls
```typescript
import { getCurrentConfiguration, updateSystemPrompt } from '../utils/configApi';

// Load current config
const config = await getCurrentConfiguration();

// Update system prompt
const updatedConfig = await updateSystemPrompt("New prompt");
```

### Error Handling
```typescript
import { ConfigurationApiError } from '../utils/configApi';

try {
  await updateSystemPrompt("New prompt");
} catch (error) {
  if (error instanceof ConfigurationApiError) {
    console.error('Configuration error:', error.message);
  }
}
```

## Requirements Mapping

This implementation addresses the following requirements:

- **Requirement 2.3**: System prompt validation (not empty)
- **Requirement 3.3**: Knowledge base ID format validation
- **Requirement 4.4**: Service account key JSON validation and required fields

## Type Safety

All functions are fully typed with TypeScript to provide:
- Compile-time type checking
- IntelliSense support in IDEs
- Clear API contracts
- Runtime validation with detailed error messages