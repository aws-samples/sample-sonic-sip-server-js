import React, { useState, useEffect } from 'react';
import { Calendar, Save, AlertCircle, CheckCircle } from 'lucide-react';

interface CalendarConfigProps {
  initialConfig: {
    calendarId: string;
    serviceAccountKeyPath: string;
  };
  onSave: (config: { calendarId: string; serviceAccountKeyPath: string }) => Promise<void>;
  isLoading?: boolean;
  error?: string | null;
}

export const CalendarConfig: React.FC<CalendarConfigProps> = ({
  initialConfig,
  onSave,
  isLoading = false,
  error = null,
}) => {
  // Ensure we have a valid config object with defaults
  const safeInitialConfig = initialConfig || { calendarId: '', serviceAccountKeyPath: '' };
  
  const [config, setConfig] = useState(safeInitialConfig);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const safeConfig = initialConfig || { calendarId: '', serviceAccountKeyPath: '' };
    setConfig(safeConfig);
  }, [initialConfig]);

  const handleSave = async () => {
    if (!config.calendarId.trim()) {
      setValidationError('Calendar ID is required');
      return;
    }

    try {
      await onSave(config);
      setSuccessMessage('Configuration saved successfully!');
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center">
          <Calendar className="w-5 h-5 text-primary-600 mr-2" />
          <h3 className="text-lg font-medium text-gray-900">Google Calendar Configuration</h3>
        </div>
        <button
          onClick={handleSave}
          disabled={isLoading}
          className="inline-flex items-center px-3 py-1.5 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-primary-600 hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 disabled:opacity-50"
        >
          <Save className="w-4 h-4 mr-1" />
          Save
        </button>
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="calendar-id" className="block text-sm font-medium text-gray-700 mb-2">
            Google Calendar ID *
          </label>
          <input
            type="email"
            id="calendar-id"
            value={config.calendarId}
            onChange={(e) => setConfig(prev => ({ ...prev, calendarId: e.target.value }))}
            disabled={isLoading}
            placeholder="e.g., your-calendar@gmail.com"
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Service Account Key Path
          </label>
          <input
            type="text"
            value={config.serviceAccountKeyPath}
            onChange={(e) => setConfig(prev => ({ ...prev, serviceAccountKeyPath: e.target.value }))}
            disabled={isLoading}
            placeholder="Path to service account key file"
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
          />
        </div>

        {(validationError || error) && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md">
            <div className="flex">
              <AlertCircle className="w-5 h-5 text-red-400 mr-2 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{validationError || error}</p>
            </div>
          </div>
        )}

        {successMessage && (
          <div className="p-3 bg-green-50 border border-green-200 rounded-md">
            <div className="flex">
              <CheckCircle className="w-5 h-5 text-green-400 mr-2 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-green-700">{successMessage}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};