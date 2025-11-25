import React, { useState } from 'react';
import { TestTube, AlertCircle, CheckCircle, Loader2, Activity, Database, FileText } from 'lucide-react';

interface TestResult {
  status: 'success' | 'warning' | 'error';
  message: string;
  details?: string;
  responseTime?: number;
}

interface TestResults {
  overall: 'success' | 'warning' | 'error';
  components: {
    knowledgeBase: TestResult;
    systemPrompt: TestResult;
  };
  timestamp: string;
}

interface ConfigTestPanelProps {
  isLoading?: boolean;
  error?: string | null;
}

export const ConfigTestPanel: React.FC<ConfigTestPanelProps> = ({
  isLoading = false,
  error = null,
}) => {
  const [isTesting, setIsTesting] = useState(false);
  const [testResults, setTestResults] = useState<TestResults | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const runAllTests = async () => {
    setIsTesting(true);
    setTestError(null);
    setTestResults(null);

    try {
      const response = await fetch('/api/config/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}), // Test current configuration
      });

      if (!response.ok) {
        throw new Error(`Test failed: ${response.statusText}`);
      }

      const results = await response.json();
      setTestResults(results);
    } catch (testError) {
      setTestError(
        testError instanceof Error ? testError.message : 'Failed to run configuration tests'
      );
    } finally {
      setIsTesting(false);
    }
  };

  const getStatusIcon = (status: 'success' | 'warning' | 'error') => {
    switch (status) {
      case 'success':
        return <CheckCircle className="w-5 h-5 text-green-500" />;
      case 'warning':
        return <AlertCircle className="w-5 h-5 text-yellow-500" />;
      case 'error':
        return <AlertCircle className="w-5 h-5 text-red-500" />;
    }
  };

  const getStatusColor = (status: 'success' | 'warning' | 'error') => {
    switch (status) {
      case 'success':
        return 'text-green-700';
      case 'warning':
        return 'text-yellow-700';
      case 'error':
        return 'text-red-700';
    }
  };

  const getStatusBgColor = (status: 'success' | 'warning' | 'error') => {
    switch (status) {
      case 'success':
        return 'bg-green-50 border-green-200';
      case 'warning':
        return 'bg-yellow-50 border-yellow-200';
      case 'error':
        return 'bg-red-50 border-red-200';
    }
  };

  const getComponentIcon = (component: string) => {
    switch (component) {
      case 'knowledgeBase':
        return <Database className="w-5 h-5 text-gray-400" />;
      case 'systemPrompt':
        return <FileText className="w-5 h-5 text-gray-400" />;
      default:
        return <Activity className="w-5 h-5 text-gray-400" />;
    }
  };

  const getComponentName = (component: string) => {
    switch (component) {
      case 'knowledgeBase':
        return 'Knowledge Base';
      case 'systemPrompt':
        return 'System Prompt';
      default:
        return component;
    }
  };

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center">
          <TestTube className="w-5 h-5 text-primary-600 mr-2" />
          <h3 className="text-lg font-medium text-gray-900">Configuration Testing</h3>
        </div>
        <button
          onClick={runAllTests}
          disabled={isTesting || isLoading}
          className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-primary-600 hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isTesting ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <TestTube className="w-4 h-4 mr-2" />
          )}
          {isTesting ? 'Testing...' : 'Test All Components'}
        </button>
      </div>

      <div className="space-y-4">
        {/* Overall Status */}
        {testResults && (
          <div className={`p-4 border rounded-md ${getStatusBgColor(testResults.overall)}`}>
            <div className="flex items-center">
              {getStatusIcon(testResults.overall)}
              <div className="ml-3">
                <h4 className={`text-sm font-medium ${getStatusColor(testResults.overall)}`}>
                  Overall System Status: {testResults.overall.charAt(0).toUpperCase() + testResults.overall.slice(1)}
                </h4>
                <p className={`text-sm mt-1 ${getStatusColor(testResults.overall)}`}>
                  Test completed at {new Date(testResults.timestamp).toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Error Message */}
        {(testError || error) && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md">
            <div className="flex">
              <AlertCircle className="w-5 h-5 text-red-400 mr-2 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{testError || error}</p>
            </div>
          </div>
        )}

        {/* Component Test Results */}
        {testResults && (
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-gray-900">Component Test Results</h4>
            
            {Object.entries(testResults.components).map(([componentKey, result]) => (
              <div
                key={componentKey}
                className={`p-4 border rounded-md ${getStatusBgColor(result.status)}`}
              >
                <div className="flex items-start">
                  <div className="flex items-center mr-3">
                    {getComponentIcon(componentKey)}
                    {getStatusIcon(result.status)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <h5 className={`text-sm font-medium ${getStatusColor(result.status)}`}>
                        {getComponentName(componentKey)}
                      </h5>
                      {result.responseTime && (
                        <span className="text-xs text-gray-500">
                          {result.responseTime}ms
                        </span>
                      )}
                    </div>
                    <p className={`text-sm mt-1 ${getStatusColor(result.status)}`}>
                      {result.message}
                    </p>
                    {result.details && (
                      <p className={`text-xs mt-2 ${getStatusColor(result.status)} opacity-75`}>
                        {result.details}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Initial State */}
        {!testResults && !testError && !isTesting && (
          <div className="text-center py-8">
            <Activity className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <h4 className="text-sm font-medium text-gray-900 mb-2">
              System Health Check
            </h4>
            <p className="text-sm text-gray-600 max-w-sm mx-auto mb-4">
              Test all configuration components to verify they are working correctly. 
              This will check connectivity to external services and validate settings.
            </p>
            <p className="text-xs text-gray-500">
              Click "Test All Components" to run a comprehensive system check
            </p>
          </div>
        )}

        {/* Testing State */}
        {isTesting && (
          <div className="text-center py-8">
            <Loader2 className="w-8 h-8 text-primary-600 mx-auto mb-4 animate-spin" />
            <h4 className="text-sm font-medium text-gray-900 mb-2">
              Running Configuration Tests
            </h4>
            <p className="text-sm text-gray-600">
              Testing system prompt and knowledge base connectivity...
            </p>
          </div>
        )}

        {/* Help Text */}
        <div className="bg-blue-50 border border-blue-200 rounded-md p-4">
          <h4 className="text-sm font-medium text-blue-900 mb-2">About Configuration Testing</h4>
          <ul className="text-sm text-blue-800 space-y-1">
            <li>• System Prompt: Validates prompt format and content</li>
            <li>• Knowledge Base: Tests connection to AWS Bedrock Knowledge Base</li>
          </ul>
        </div>
      </div>
    </div>
  );
};