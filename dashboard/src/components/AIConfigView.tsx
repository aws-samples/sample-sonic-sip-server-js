import React, { useState, useEffect } from 'react';
import { Settings, AlertCircle, CheckCircle, Loader2, RotateCcw } from 'lucide-react';
import { SystemPromptEditor } from './SystemPromptEditor';
import { KnowledgeBaseConfig } from './KnowledgeBaseConfig';
interface AIConfiguration {
  systemPrompt: string;
  features?: {
    knowledgeBase?: {
      enabled?: boolean;
      id?: string;
      region?: string;
    };
  };
  knowledgeBase: {
    id: string;
    region?: string;
  };
  lastUpdated: string;
  version: string;
}

interface ConfigState {
  original: AIConfiguration | null;
  current: AIConfiguration | null;
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  successMessage: string | null;
  hasChanges: boolean;
}

export const AIConfigView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'system-prompt' | 'knowledge-base' | 'quick-actions'>('system-prompt');
  const [configState, setConfigState] = useState<ConfigState>({
    original: null,
    current: null,
    isLoading: true,
    isSaving: false,
    error: null,
    successMessage: null,
    hasChanges: false,
  });

  // Load configuration on component mount
  useEffect(() => {
    loadConfiguration();
  }, []);

  // Check for changes whenever current config updates
  useEffect(() => {
    if (configState.original && configState.current) {
      const hasChanges = JSON.stringify(configState.original) !== JSON.stringify(configState.current);
      setConfigState(prev => ({ ...prev, hasChanges }));
    }
  }, [configState.original, configState.current]);

  const loadConfiguration = async () => {
    setConfigState(prev => ({ ...prev, isLoading: true, error: null }));
    
    try {
      const response = await fetch('/api/config');
      if (!response.ok) {
        throw new Error(`Failed to load configuration: ${response.statusText}`);
      }
      
      const config = await response.json();
      setConfigState(prev => ({
        ...prev,
        original: config,
        current: { ...config },
        isLoading: false,
      }));
    } catch (error) {
      setConfigState(prev => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Failed to load configuration',
        isLoading: false,
      }));
    }
  };



  const handleSystemPromptSave = async (newPrompt: string) => {
    if (!configState.current) return;

    const updatedConfig = {
      ...configState.current,
      systemPrompt: newPrompt,
    };

    // Update state first
    setConfigState(prev => ({ ...prev, current: updatedConfig }));
    
    // Save the updated config directly (don't rely on state)
    setConfigState(prev => ({ ...prev, isSaving: true, error: null, successMessage: null }));

    try {
      const response = await fetch('/api/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updatedConfig),
      });

      if (!response.ok) {
        throw new Error(`Failed to save configuration: ${response.statusText}`);
      }

      const responseData = await response.json();
      const savedConfig = responseData.config || responseData;
      
      setConfigState(prev => ({
        ...prev,
        original: savedConfig,
        current: { ...savedConfig },
        isSaving: false,
        successMessage: responseData.message || 'Configuration saved successfully!',
        hasChanges: false,
      }));

      setTimeout(() => {
        setConfigState(prev => ({ ...prev, successMessage: null }));
      }, 3000);
    } catch (error) {
      setConfigState(prev => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Failed to save configuration',
        isSaving: false,
      }));
    }
  };

  const handleKnowledgeBaseSave = async (newKnowledgeBaseConfig: { id: string; region?: string }) => {
    if (!configState.current) return;

    const updatedConfig = {
      ...configState.current,
      knowledgeBase: {
        ...configState.current.knowledgeBase,
        ...newKnowledgeBaseConfig,
      },
      features: {
        ...configState.current.features,
        knowledgeBase: {
          enabled: configState.current.features?.knowledgeBase?.enabled ?? true,
          ...configState.current.features?.knowledgeBase,
          ...newKnowledgeBaseConfig,
        },
      },
    };

    // Update state first
    setConfigState(prev => ({ ...prev, current: updatedConfig }));
    
    // Save the updated config directly (don't rely on state)
    setConfigState(prev => ({ ...prev, isSaving: true, error: null, successMessage: null }));

    try {
      const response = await fetch('/api/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updatedConfig),
      });

      if (!response.ok) {
        throw new Error(`Failed to save configuration: ${response.statusText}`);
      }

      const responseData = await response.json();
      const savedConfig = responseData.config || responseData;
      
      setConfigState(prev => ({
        ...prev,
        original: savedConfig,
        current: { ...savedConfig },
        isSaving: false,
        successMessage: responseData.message || 'Configuration saved successfully!',
        hasChanges: false,
      }));

      setTimeout(() => {
        setConfigState(prev => ({ ...prev, successMessage: null }));
      }, 3000);
    } catch (error) {
      setConfigState(prev => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Failed to save configuration',
        isSaving: false,
      }));
    }
  };





  if (configState.isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center nova-card p-12">
          <Loader2 className="w-12 h-12 text-primary-400 mx-auto mb-6 animate-spin" />
          <h3 className="text-xl font-medium text-slate-800 mb-3">
            Loading Configuration
          </h3>
          <p className="text-slate-600">
            Please wait while we load your AI configuration settings...
          </p>
        </div>
      </div>
    );
  }

  if (configState.error && !configState.current) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center nova-card p-12">
          <AlertCircle className="w-16 h-16 text-red-400 mx-auto mb-6" />
          <h3 className="text-xl font-medium text-slate-800 mb-3">
            Configuration Error
          </h3>
          <p className="text-slate-600 max-w-sm mb-6">
            {configState.error}
          </p>
          <button
            onClick={loadConfiguration}
            className="nova-button"
          >
            Retry Loading
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col">
      {/* Status Messages */}
      {(configState.error || configState.successMessage) && (
        <div className="px-8 py-4">
          {configState.error && (
            <div className="nova-card p-4 bg-gradient-to-r from-red-900/50 to-red-800/50 border-red-500/40 mb-4">
              <div className="flex">
                <AlertCircle className="w-5 h-5 text-red-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
                <div>
                  <p className="text-sm font-medium text-red-200 mb-1">Configuration Error</p>
                  <p className="text-sm text-red-300">{configState.error}</p>
                </div>
              </div>
            </div>
          )}

          {configState.successMessage && (
            <div className="nova-card p-4 bg-gradient-to-r from-green-900/50 to-emerald-800/50 border-green-500/40">
              <div className="flex">
                <CheckCircle className="w-5 h-5 text-green-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
                <div>
                  <p className="text-sm font-medium text-green-200 mb-1">Success</p>
                  <p className="text-sm text-green-300">{configState.successMessage}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab Navigation */}
      <div className="px-8 py-4 bg-white border-b border-slate-200">
        <div className="flex space-x-1">
          <button
            onClick={() => setActiveTab('system-prompt')}
            className={`px-6 py-3 rounded-xl font-medium transition-all duration-200 ${
              activeTab === 'system-prompt'
                ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-lg'
                : 'text-slate-600 hover:text-slate-800 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center">
              <span className="mr-2">🤖</span>
              System Prompt
            </div>
          </button>
          
          <button
            onClick={() => setActiveTab('knowledge-base')}
            className={`px-6 py-3 rounded-xl font-medium transition-all duration-200 ${
              activeTab === 'knowledge-base'
                ? 'bg-gradient-to-r from-purple-500 to-violet-600 text-white shadow-lg'
                : 'text-slate-600 hover:text-slate-800 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center">
              <span className="mr-2">📚</span>
              Knowledge Base
            </div>
          </button>
          
          <button
            onClick={() => setActiveTab('quick-actions')}
            className={`px-6 py-3 rounded-xl font-medium transition-all duration-200 ${
              activeTab === 'quick-actions'
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-lg'
                : 'text-slate-600 hover:text-slate-800 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center">
              <span className="mr-2">⚡</span>
              Quick Actions
            </div>
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 p-8 overflow-y-auto bg-gradient-to-br from-slate-50 to-gray-100">
        <div className="max-w-4xl mx-auto">
          {configState.current ? (
            <>
              {/* System Prompt Tab */}
              {activeTab === 'system-prompt' && (
                <div className="space-y-6">
                  <div className="nova-card p-6">
                    <div className="flex items-center mb-6">
                      <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-2xl flex items-center justify-center mr-4">
                        <span className="text-white text-xl">🤖</span>
                      </div>
                      <div>
                        <h3 className="text-2xl font-semibold text-slate-800">System Prompt Configuration</h3>
                        <p className="text-slate-600">Define your AI's personality and behavior</p>
                      </div>
                    </div>
                    
                    <SystemPromptEditor
                      initialPrompt={configState.current.systemPrompt || ''}
                      onSave={handleSystemPromptSave}
                      isLoading={configState.isLoading}
                      error={configState.error}
                    />
                  </div>
                </div>
              )}

              {/* Knowledge Base Tab */}
              {activeTab === 'knowledge-base' && (
                <div className="space-y-6">
                  <div className="nova-card p-6">
                    <div className="flex items-center mb-6">
                      <div className="w-12 h-12 bg-gradient-to-br from-purple-500 to-violet-600 rounded-2xl flex items-center justify-center mr-4">
                        <span className="text-white text-xl">📚</span>
                      </div>
                      <div>
                        <h3 className="text-2xl font-semibold text-slate-800">Knowledge Base Configuration</h3>
                        <p className="text-slate-600">Connect to AWS Bedrock Knowledge Base</p>
                      </div>
                    </div>
                    
                    {configState.current.features?.knowledgeBase?.enabled !== false ? (
                      <KnowledgeBaseConfig
                        initialConfig={configState.current.knowledgeBase || { id: '', region: 'us-east-1' }}
                        onSave={handleKnowledgeBaseSave}
                        isLoading={configState.isLoading}
                        error={configState.error}
                      />
                    ) : (
                      <div className="text-center py-12">
                        <AlertCircle className="w-16 h-16 text-amber-400 mx-auto mb-4" />
                        <h4 className="text-lg font-medium text-slate-800 mb-2">Knowledge Base Disabled</h4>
                        <p className="text-slate-600">Knowledge Base integration is currently disabled in your configuration.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Actions Tab */}
              {activeTab === 'quick-actions' && (
                <div className="space-y-6">
                  <div className="nova-card p-6">
                    <div className="flex items-center mb-6">
                      <div className="w-12 h-12 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-2xl flex items-center justify-center mr-4">
                        <span className="text-white text-xl">⚡</span>
                      </div>
                      <div>
                        <h3 className="text-2xl font-semibold text-slate-800">Quick Actions</h3>
                        <p className="text-slate-600">Test connections and manage configuration</p>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-4">
                        <h4 className="text-lg font-medium text-slate-800">Configuration Management</h4>
                        <button 
                          onClick={loadConfiguration}
                          disabled={configState.isLoading}
                          className="w-full nova-button-secondary flex items-center justify-center"
                        >
                          <RotateCcw className="w-4 h-4 mr-2" />
                          Reload Configuration
                        </button>
                      </div>
                      
                      <div className="space-y-4">
                        <h4 className="text-lg font-medium text-slate-800">Testing & Validation</h4>
                        <button 
                          className="w-full nova-button-ghost"
                          disabled={!configState.current?.knowledgeBase?.id}
                        >
                          Test Knowledge Base
                        </button>
                      </div>
                    </div>
                    
                    {/* Configuration Overview */}
                    <div className="mt-8 pt-6 border-t border-slate-200">
                      <h4 className="text-lg font-medium text-slate-800 mb-4">Configuration Status</h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="text-center p-4 bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl border border-green-200">
                          <div className="text-2xl font-bold text-green-600">
                            {configState.current.systemPrompt ? '✓' : '⚠'}
                          </div>
                          <div className="text-sm text-slate-700 mt-1">System Prompt</div>
                          <div className="text-xs text-slate-500 mt-1">
                            {configState.current.systemPrompt ? 
                              `${configState.current.systemPrompt.length} chars` : 
                              'Not configured'
                            }
                          </div>
                        </div>
                        
                        <div className="text-center p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200">
                          <div className="text-2xl font-bold text-blue-600">
                            {configState.current.knowledgeBase?.id ? '✓' : '⚠'}
                          </div>
                          <div className="text-sm text-slate-700 mt-1">Knowledge Base</div>
                          <div className="text-xs text-slate-500 mt-1">
                            {configState.current.knowledgeBase?.id || 'Not configured'}
                          </div>
                        </div>
                        
                        <div className="text-center p-4 bg-gradient-to-r from-purple-50 to-violet-50 rounded-xl border border-purple-200">
                          <div className="text-2xl font-bold text-purple-600">
                            {configState.current.lastUpdated ? 
                              new Date(configState.current.lastUpdated).toLocaleDateString() : 
                              'Never'
                            }
                          </div>
                          <div className="text-sm text-slate-700 mt-1">Last Updated</div>
                          <div className="text-xs text-slate-500 mt-1">
                            {configState.current.version || 'v1.0.0'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-16">
              <div className="nova-card-elevated p-12 max-w-md mx-auto">
                <div className="w-20 h-20 bg-gradient-to-br from-slate-400 to-slate-600 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <Settings className="w-10 h-10 text-white" />
                </div>
                <h3 className="text-2xl font-semibold text-slate-800 mb-4">
                  No Configuration Available
                </h3>
                <p className="text-slate-600 mb-6">
                  Unable to load configuration data. Please check your connection and try again.
                </p>
                <button
                  onClick={loadConfiguration}
                  className="nova-button"
                >
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Retry Loading
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};