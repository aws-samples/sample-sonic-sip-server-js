import React, { useState, useEffect } from 'react';
import { FileText, Save, RotateCcw, AlertCircle, CheckCircle, Loader2 } from 'lucide-react';

interface SystemPromptEditorProps {
  initialPrompt: string;
  onSave: (prompt: string) => Promise<void>;
  isLoading?: boolean;
  error?: string | null;
}

export const SystemPromptEditor: React.FC<SystemPromptEditorProps> = ({
  initialPrompt,
  onSave,
  isLoading = false,
  error = null,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [originalPrompt, setOriginalPrompt] = useState(initialPrompt);
  const [isSaving, setIsSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  // Update state when initialPrompt changes
  useEffect(() => {
    setPrompt(initialPrompt);
    setOriginalPrompt(initialPrompt);
    setHasChanges(false);
  }, [initialPrompt]);

  // Check for changes whenever prompt updates
  useEffect(() => {
    setHasChanges(prompt !== originalPrompt);
    setValidationError(null);
    setSuccessMessage(null);
  }, [prompt, originalPrompt]);

  const validatePrompt = (promptText: string): string | null => {
    if (!promptText || promptText.trim().length === 0) {
      return 'System prompt cannot be empty';
    }
    if (promptText.trim().length < 10) {
      return 'System prompt must be at least 10 characters long';
    }
    if (promptText.length > 10000) {
      return 'System prompt cannot exceed 10,000 characters';
    }
    return null;
  };

  const handleSave = async () => {
    const validation = validatePrompt(prompt);
    if (validation) {
      setValidationError(validation);
      return;
    }

    setIsSaving(true);
    setValidationError(null);
    setSuccessMessage(null);

    try {
      await onSave(prompt.trim());
      setOriginalPrompt(prompt.trim());
      setPrompt(prompt.trim());
      setHasChanges(false);
      setSuccessMessage('System prompt saved successfully!');

      // Clear success message after 3 seconds
      setTimeout(() => {
        setSuccessMessage(null);
      }, 3000);
    } catch (saveError) {
      setValidationError(
        saveError instanceof Error ? saveError.message : 'Failed to save system prompt'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setPrompt(originalPrompt);
    setValidationError(null);
    setSuccessMessage(null);
  };

  const handlePromptChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setPrompt(e.target.value);
  };

  const characterCount = prompt.length;
  const isNearLimit = characterCount > 8000;
  const isOverLimit = characterCount > 10000;

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center">
          <div className="w-10 h-10 bg-gradient-to-br from-primary-500 via-accent-indigo to-accent-violet rounded-2xl flex items-center justify-center mr-4 shadow-nova-glow-sm">
            <FileText className="w-5 h-5 text-white icon-enhanced" />
          </div>
          <div>
            <h3 className="text-2xl font-bold text-gradient">System Prompt</h3>
            <p className="text-sm text-slate-600 mt-1">Define how the Nova Sonic AI responds to callers</p>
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
            onClick={handleReset}
            disabled={!hasChanges || isSaving || isLoading}
            className="nova-button-secondary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            Reset
          </button>
          <button
            onClick={handleSave}
            disabled={!hasChanges || isSaving || isLoading || isOverLimit}
            className="nova-button disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Save className="w-4 h-4 mr-2" />
            )}
            {isSaving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {/* Enhanced Textarea Container */}
        <div className="relative">
          <label htmlFor="system-prompt" className="block text-sm font-semibold text-slate-700 mb-4">
            AI Personality & Behavior Configuration
          </label>
          <div className="relative">
            <textarea
              id="system-prompt"
              value={prompt}
              onChange={handlePromptChange}
              disabled={isLoading || isSaving}
              placeholder="Enter the system prompt that defines how the Nova Sonic AI should behave and respond to callers..."
              className={`
                w-full h-72 resize-y min-h-[18rem] max-h-[36rem] 
                bg-gradient-to-br from-primary-900/30 via-secondary-900/20 to-primary-900/30
                border-2 border-primary-500/30 rounded-2xl px-6 py-4 
                text-slate-800 placeholder-slate-400 font-mono text-sm leading-relaxed
                backdrop-blur-xl transition-all duration-300
                focus:border-accent-indigo focus:ring-4 focus:ring-indigo-500/20 
                focus:shadow-nova-glow-sm focus:bg-gradient-to-br focus:from-primary-900/40 focus:via-secondary-900/30 focus:to-primary-900/40
                ${isOverLimit ? 'border-red-400/50 focus:border-red-400 focus:ring-red-500/20' : ''}
                ${isLoading || isSaving ? 'opacity-50 cursor-not-allowed' : ''}
              `}
            />
            
            {/* Enhanced Focus Ring Effect */}
            <div className="absolute inset-0 rounded-2xl pointer-events-none transition-opacity duration-300 opacity-0 focus-within:opacity-100">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-primary-500/10 via-accent-indigo/10 to-accent-violet/10 blur-xl"></div>
            </div>
          </div>
        </div>

        {/* Enhanced Character Count and Status */}
        <div className="flex justify-between items-center">
          <div className="flex items-center space-x-4">
            <div className="text-sm text-slate-600">
              System prompt defines the AI's personality, knowledge, and response style
            </div>
          </div>
          <div className="flex items-center space-x-4">
            <div className={`
              px-4 py-2 rounded-xl backdrop-blur-sm border font-medium text-sm
              ${isOverLimit 
                ? 'bg-gradient-to-r from-red-900/40 to-red-800/40 border-red-500/30 text-red-200' 
                : isNearLimit 
                  ? 'bg-gradient-to-r from-amber-900/40 to-orange-800/40 border-amber-500/30 text-amber-200'
                  : 'bg-gradient-to-r from-slate-50 to-gray-50 border-slate-200 text-slate-600'
              }
            `}>
              {characterCount.toLocaleString()} / 10,000 characters
            </div>
          </div>
        </div>

        {/* Enhanced Status Messages */}
        {(validationError || error) && (
          <div className="nova-card p-5 bg-gradient-to-r from-red-900/50 to-red-800/50 border-red-500/40">
            <div className="flex">
              <AlertCircle className="w-5 h-5 text-red-400 mr-3 flex-shrink-0 mt-0.5 icon-enhanced" />
              <div>
                <p className="text-sm font-medium text-red-200 mb-1">Validation Error</p>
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

        {/* Enhanced Help Section */}
        <div className="nova-card p-6 bg-gradient-to-br from-primary-900/20 via-secondary-900/15 to-primary-900/20 border-primary-500/30">
          <div className="flex items-start">
            <div className="w-8 h-8 bg-gradient-to-br from-primary-500 to-accent-violet rounded-lg flex items-center justify-center mr-4 flex-shrink-0">
              <FileText className="w-4 h-4 text-white" />
            </div>
            <div>
              <h4 className="text-lg font-semibold text-slate-700 mb-4">System Prompt Guidelines</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-primary-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Define the AI's role and personality (e.g., "You are a professional Nova Sonic assistant")</p>
                  </div>
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-primary-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Specify how to handle common scenarios (appointments, transfers, information requests)</p>
                  </div>
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-blue-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Include company-specific information and policies</p>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-purple-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Set boundaries for what the AI can and cannot do</p>
                  </div>
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-purple-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Use clear, specific instructions for consistent behavior</p>
                  </div>
                  <div className="flex items-start">
                    <div className="w-2 h-2 bg-purple-400 rounded-full mr-3 mt-2 flex-shrink-0"></div>
                    <p className="text-sm text-slate-600">Test different prompts to optimize AI responses</p>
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