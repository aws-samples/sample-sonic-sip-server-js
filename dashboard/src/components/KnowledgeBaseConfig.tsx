import React, { useState, useEffect } from 'react';
import { Database, Save, RotateCcw, AlertCircle, CheckCircle, Loader2, TestTube } from 'lucide-react';

interface KnowledgeBaseConfigProps {
  initialConfig: {
    id: string;
    region?: string;
  };
  onSave: (config: { id: string; region?: string }) => Promise<void>;
  isLoading?: boolean;
  error?: string | null;
}

interface TestResult {
  status: 'success' | 'warning' | 'error';
  message: string;
  details?: string;
}

export const KnowledgeBaseConfig: React.FC<KnowledgeBaseConfigProps> = ({
  initialConfig,
  onSave,
  isLoading = false,
  error = null,
}) => {
  // Ensure we have a valid config object with defaults
  const safeInitialConfig = initialConfig || { id: '', region: 'us-east-1' };
  
  const [config, setConfig] = useState(safeInitialConfig);
  const [originalConfig, setOriginalConfig] = useState(safeInitialConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  // Update state when initialConfig changes
  useEffect(() => {
    const safeConfig = initialConfig || { id: '', region: 'us-east-1' };
    setConfig(safeConfig);
    setOriginalConfig(safeConfig);
    setHasChanges(false);
  }, [initialConfig]);

  // Check for changes whenever config updates
  useEffect(() => {
    const configChanged = JSON.stringify(config) !== JSON.stringify(originalConfig);
    setHasChanges(configChanged);
    setValidationError(null);
    setSuccessMessage(null);
    setTestResult(null);
  }, [config, originalConfig]);

  const validateConfig = (configData: { id: string; region?: string }): string | null => {
    if (!configData.id || configData.id.trim().length === 0) {
      return 'Knowledge Base ID is required';
    }

    // Basic validation for AWS Knowledge Base ID format
    const idPattern = /^[A-Z0-9]{10}$/;
    if (!idPattern.test(configData.id.trim())) {
      return 'Knowledge Base ID must be a 10-character alphanumeric string (e.g., ABCD123456)';
    }

    if (configData.region && configData.region.trim().length > 0) {
      // Basic AWS region validation
      const regionPattern = /^[a-z0-9-]+$/;
      if (!regionPattern.test(configData.region.trim())) {
        return 'AWS region must contain only lowercase letters, numbers, and hyphens';
      }
    }

    return null;
  };

  const handleSave = async () => {
    const trimmedConfig = {
      id: config.id.trim(),
      region: config.region?.trim() || undefined,
    };

    const validation = validateConfig(trimmedConfig);
    if (validation) {
      setValidationError(validation);
      return;
    }

    setIsSaving(true);
    setValidationError(null);
    setSuccessMessage(null);
    setTestResult(null);

    try {
      await onSave(trimmedConfig);
      setOriginalConfig(trimmedConfig);
      setConfig(trimmedConfig);
      setHasChanges(false);
      setSuccessMessage('Knowledge Base configuration saved successfully!');

      // Clear success message after 3 seconds
      setTimeout(() => {
        setSuccessMessage(null);
      }, 3000);
    } catch (saveError) {
      setValidationError(
        saveError instanceof Error ? saveError.message : 'Failed to save Knowledge Base configuration'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setConfig(originalConfig);
    setValidationError(null);
    setSuccessMessage(null);
    setTestResult(null);
  };

  const handleTest = async () => {
    const trimmedConfig = {
      id: config.id.trim(),
      region: config.region?.trim() || undefined,
    };

    const validation = validateConfig(trimmedConfig);
    if (validation) {
      setValidationError(validation);
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    setValidationError(null);

    try {
      const response = await fetch('/api/config/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          knowledgeBase: trimmedConfig,
        }),
      });

      if (!response.ok) {
        throw new Error(`Test failed: ${response.statusText}`);
      }

      const testResults = await response.json();
      const kbResult = testResults.components?.knowledgeBase;

      if (kbResult) {
        setTestResult({
          status: kbResult.status,
          message: kbResult.message,
          details: kbResult.details,
        });
      } else {
        setTestResult({
          status: 'error',
          message: 'Unable to test Knowledge Base configuration',
        });
      }
    } catch (testError) {
      setTestResult({
        status: 'error',
        message: testError instanceof Error ? testError.message : 'Test failed',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setConfig(prev => ({ ...prev, id: e.target.value }));
  };

  const handleRegionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setConfig(prev => ({ ...prev, region: e.target.value }));
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center">
          <div className="w-10 h-10 bg-gradient-to-br from-primary-500 via-accent-indigo to-accent-violet rounded-2xl flex items-center justify-center mr-4 shadow-nova-glow-sm">
            <Database className="w-5 h-5 text-white icon-enhanced" />
          </div>
          <div>
            <h3 className="text-2xl font-bold text-gradient">Knowledge Base Configuration</h3>
            <p className="text-sm text-slate-600 mt-1">Connect your AWS Bedrock Knowledge Base for enhanced AI responses</p>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          {hasChanges && (
            <div className="flex items-center px-4 py-2 bg-gradient-to-r from-amber-900/40 to-orange-800/40 border border-amber-500/30 rounded-xl backdrop-blur-sm">
              <div className="w-2 h-2 bg-amber-400 rounded-full mr-2 animate-pulse"></div>
              <span className="text-sm text-amber-200 font-medium">Unsaved changes</span>
            </div>
          )}
          <button
            onClick={handleTest}
            disabled={isTesting || isSaving || isLoading || !config.id.trim()}
            className="nova-button-secondary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isTesting ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <TestTube className="w-4 h-4 mr-2" />
            )}
            {isTesting ? 'Testing...' : 'Test Connection'}
          </button>
          <button
            onClick={handleReset}
            disabled={!hasChanges || isSaving || isLoading}
            className="nova-button-secondary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            Reset
          </button>
          <button
            onClick={handleSave}
            disabled={!hasChanges || isSaving || isLoading}
            className="nova-button disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Save className="w-4 h-4 mr-2" />
            )}
            {isSaving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </div>

      <div className="space-y-8">
        {/* Enhanced Form Fields */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-4">
            <label htmlFor="knowledge-base-id" className="block text-sm font-semibold text-slate-700 mb-3">
              Knowledge Base ID *
            </label>
            <div className="relative">
              <input
                type="text"
                id="knowledge-base-id"
                value={config.id}
                onChange={handleIdChange}
                disabled={isLoading || isSaving}
                placeholder="e.g., ABCD123456"
                className={`
                  w-full px-6 py-4 
                  bg-gradient-to-br from-primary-900/30 via-secondary-900/20 to-primary-900/30
                  border-2 border-primary-500/30 rounded-2xl 
                  text-white placeholder-secondary-400 font-mono text-base
                  backdrop-blur-xl transition-all duration-300
                  focus:border-accent-indigo focus:ring-4 focus:ring-indigo-500/20 
                  focus:shadow-nova-glow-sm focus:bg-gradient-to-br focus:from-primary-900/40 focus:via-secondary-900/30 focus:to-primary-900/40
                  ${validationError && validationError.includes('ID') ? 'border-red-400/50 focus:border-red-400 focus:ring-red-500/20' : ''}
                  ${isLoading || isSaving ? 'opacity-50 cursor-not-allowed' : ''}
                `}
              />
              
              {/* Enhanced Focus Ring Effect */}
              <div className="absolute inset-0 rounded-2xl pointer-events-none transition-opacity duration-300 opacity-0 focus-within:opacity-100">
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-primary-500/10 via-accent-indigo/10 to-accent-violet/10 blur-xl"></div>
              </div>
            </div>
            <div className="flex items-start">
              <div className="w-2 h-2 bg-primary-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
              <p className="text-sm text-secondary-400">
                10-character alphanumeric AWS Bedrock Knowledge Base ID found in your AWS console
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <label htmlFor="aws-region" className="block text-sm font-semibold text-slate-700 mb-3">
              AWS Region
            </label>
            <div className="relative">
              <input
                type="text"
                id="aws-region"
                value={config.region || ''}
                onChange={handleRegionChange}
                disabled={isLoading || isSaving}
                placeholder="e.g., us-east-1"
                className={`
                  w-full px-6 py-4 
                  bg-gradient-to-br from-primary-900/30 via-secondary-900/20 to-primary-900/30
                  border-2 border-primary-500/30 rounded-2xl 
                  text-white placeholder-secondary-400 font-mono text-base
                  backdrop-blur-xl transition-all duration-300
                  focus:border-accent-indigo focus:ring-4 focus:ring-indigo-500/20 
                  focus:shadow-nova-glow-sm focus:bg-gradient-to-br focus:from-primary-900/40 focus:via-secondary-900/30 focus:to-primary-900/40
                  ${validationError && validationError.includes('region') ? 'border-red-400/50 focus:border-red-400 focus:ring-red-500/20' : ''}
                  ${isLoading || isSaving ? 'opacity-50 cursor-not-allowed' : ''}
                `}
              />
              
              {/* Enhanced Focus Ring Effect */}
              <div className="absolute inset-0 rounded-2xl pointer-events-none transition-opacity duration-300 opacity-0 focus-within:opacity-100">
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-primary-500/10 via-accent-indigo/10 to-accent-violet/10 blur-xl"></div>
              </div>
            </div>
            <div className="flex items-start">
              <div className="w-2 h-2 bg-accent-violet rounded-full mr-3 mt-2 flex-shrink-0"></div>
              <p className="text-sm text-secondary-400">
                AWS region where your Knowledge Base is located (optional, defaults to us-east-1)
              </p>
            </div>
          </div>
        </div>

        {/* Enhanced Status Messages */}
        {(validationError || error) && (
          <div className="nova-card p-5 bg-gradient-to-r from-red-900/50 to-red-800/50 border-red-500/40">
            <div className="flex">
              <AlertCircle className="w-5 h-5 text-red-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              <div>
                <p className="text-sm font-medium text-red-200 mb-1">Configuration Error</p>
                <p className="text-sm text-red-300">{validationError || error}</p>
              </div>
            </div>
          </div>
        )}

        {successMessage && (
          <div className="nova-card p-5 bg-gradient-to-r from-green-900/50 to-emerald-800/50 border-green-500/40">
            <div className="flex">
              <CheckCircle className="w-5 h-5 text-green-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              <div>
                <p className="text-sm font-medium text-green-200 mb-1">Success</p>
                <p className="text-sm text-green-300">{successMessage}</p>
              </div>
            </div>
          </div>
        )}

        {testResult && (
          <div className={`nova-card p-5 ${
            testResult.status === 'success' ? 'bg-gradient-to-r from-green-900/50 to-emerald-800/50 border-green-500/40' :
            testResult.status === 'warning' ? 'bg-gradient-to-r from-yellow-900/50 to-amber-800/50 border-yellow-500/40' :
            'bg-gradient-to-r from-red-900/50 to-red-800/50 border-red-500/40'
          }`}>
            <div className="flex">
              {testResult.status === 'success' ? (
                <CheckCircle className="w-5 h-5 text-green-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              ) : testResult.status === 'warning' ? (
                <AlertCircle className="w-5 h-5 text-yellow-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              )}
              <div>
                <p className={`text-sm font-medium mb-1 ${
                  testResult.status === 'success' ? 'text-green-200' :
                  testResult.status === 'warning' ? 'text-yellow-200' :
                  'text-red-200'
                }`}>
                  Connection Test {testResult.status === 'success' ? 'Successful' : testResult.status === 'warning' ? 'Warning' : 'Failed'}
                </p>
                <p className={`text-sm ${
                  testResult.status === 'success' ? 'text-green-300' :
                  testResult.status === 'warning' ? 'text-yellow-300' :
                  'text-red-300'
                }`}>
                  {testResult.message}
                </p>
                {testResult.details && (
                  <p className={`text-sm mt-2 ${
                    testResult.status === 'success' ? 'text-green-300' :
                    testResult.status === 'warning' ? 'text-yellow-300' :
                    'text-red-300'
                  }`}>
                    {testResult.details}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Enhanced Help Section */}
        <div className="nova-card p-6 bg-gradient-to-br from-primary-900/20 via-secondary-900/15 to-primary-900/20 border-primary-500/30">
          <div className="flex items-start">
            <div className="w-8 h-8 bg-gradient-to-br from-primary-500 to-accent-violet rounded-lg flex items-center justify-center mr-4 flex-shrink-0">
              <Database className="w-4 h-4 text-white" />
            </div>
            <div className="flex-1">
              <h4 className="text-lg font-semibold text-slate-700 mb-4">Knowledge Base Setup Guide</h4>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h5 className="text-sm font-medium text-accent-indigo mb-2">Configuration Steps</h5>
                  <div className="space-y-3">
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-blue-700">1</span>
                      </div>
                      <p className="text-sm text-slate-600">Find your Knowledge Base ID in the AWS Bedrock console</p>
                    </div>
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-blue-700">2</span>
                      </div>
                      <p className="text-sm text-slate-600">Ensure your AWS credentials have access to the Knowledge Base</p>
                    </div>
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-blue-700">3</span>
                      </div>
                      <p className="text-sm text-slate-600">Test the connection to verify everything is working</p>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  <h5 className="text-sm font-medium text-accent-violet mb-2">Best Practices</h5>
                  <div className="space-y-3">
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-purple-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-purple-700">1</span>
                      </div>
                      <p className="text-sm text-slate-600">Keep your Knowledge Base updated with relevant information</p>
                    </div>
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-purple-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-purple-700">2</span>
                      </div>
                      <p className="text-sm text-slate-600">Use clear, structured content for better AI responses</p>
                    </div>
                    <div className="flex items-start">
                      <div className="w-6 h-6 bg-purple-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-purple-700">3</span>
                      </div>
                      <p className="text-sm text-slate-600">Regularly test the connection after AWS changes</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};