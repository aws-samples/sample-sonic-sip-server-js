import React, { useState } from "react";
import { Meeting } from "../types";
import {
  Brain,
  Loader2,
  AlertCircle,
  Clock,
  Users,
  MessageSquare,
  CheckCircle,
  XCircle,
} from "lucide-react";

// Get API base URL from current location
const API_BASE_URL = `${window.location.protocol}//${window.location.host}`;

interface PostCallAnalyticsProps {
  meeting: Meeting;
}

export const PostCallAnalytics: React.FC<PostCallAnalyticsProps> = ({
  meeting,
}) => {
  const [analysisResults, setAnalysisResults] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Helper function to render dynamic structured data
  const renderStructuredField = (key: string, value: any): JSX.Element => {
    if (value === null || value === undefined) {
      return (
        <div key={key}>
          <span className="font-medium text-gray-700 capitalize">
            {key.replace(/([A-Z])/g, " $1")}:
          </span>
          <span className="text-gray-400 ml-2">Not specified</span>
        </div>
      );
    }

    return (
      <div key={key}>
        <span className="font-medium text-gray-700 capitalize">
          {key.replace(/([A-Z])/g, " $1")}:
        </span>
        <span className="text-gray-600 ml-2">{String(value)}</span>
      </div>
    );
  };

  const analyzeCall = async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/analyze-call`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          meetingId: meeting.id,
          analysisType: "both",
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage;
        try {
          const errorData = JSON.parse(errorText);
          errorMessage =
            errorData.error || errorData.details || "Failed to analyze call";
        } catch {
          errorMessage = `HTTP ${response.status}: ${errorText}`;
        }
        throw new Error(errorMessage);
      }

      const results = await response.json();
      setAnalysisResults(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error occurred");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="waveform-container nova-card nova-card-interactive">
      <div className="mb-6">
        <h3 className="text-xl font-semibold text-slate-800 flex items-center">
          <Brain className="w-6 h-6 mr-3 text-purple-600" />
          Post-Call Analytics
        </h3>
        <p className="text-sm text-secondary-400 mt-2">
          AI-powered analysis of call content and outcomes • Click to analyze
        </p>
      </div>

      <div className="space-y-6">
        {/* Analysis Control */}
        <div className="flex justify-center">
          <button
            onClick={analyzeCall}
            disabled={isLoading}
            className="nova-button disabled:opacity-50 flex items-center space-x-2"
          >
            <Brain className="w-5 h-5" />
            <span>Analyze Call</span>
          </button>
        </div>

        {/* Content Area - Only show when there's content */}
        {(isLoading || error || analysisResults) && (
          <div className="w-full min-h-[140px] bg-gradient-to-b from-primary-900/20 to-secondary-900/20 rounded-2xl border border-primary-600/30 backdrop-blur-sm relative overflow-hidden">
            <div className="p-6 h-full overflow-y-auto">
              {/* Loading State */}
              {isLoading && (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-purple-600 mr-2" />
                  <span className="text-slate-600">
                    Analyzing call with Amazon Bedrock...
                  </span>
                </div>
              )}

              {/* Error State */}
              {error && (
                <div className="flex items-center p-4 bg-red-50 border border-red-200 rounded-lg">
                  <AlertCircle className="w-5 h-5 text-red-600 mr-2" />
                  <span className="text-red-700">{error}</span>
                </div>
              )}

              {/* Results */}
              {analysisResults && !isLoading && (
                <div className="space-y-6">
                  <div className="text-sm text-slate-500 text-center">
                    Analyzed at:{" "}
                    {new Date(analysisResults.analyzedAt).toLocaleString()}
                  </div>

                  {/* Call Summary */}
                  {analysisResults.results.summary && (
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-6">
                      <h4 className="font-semibold text-blue-900 mb-4 flex items-center">
                        <MessageSquare className="w-5 h-5 mr-2" />
                        Call Summary
                      </h4>
                      {analysisResults.results.summary.error ? (
                        <div className="text-red-600 text-sm">
                          Error: {analysisResults.results.summary.error}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {analysisResults.results.summary.callSummary && (
                            <div className="space-y-3">
                              <div>
                                <span className="font-medium text-slate-700">
                                  Purpose:
                                </span>
                                <p className="text-slate-600 mt-1">
                                  {
                                    analysisResults.results.summary.callSummary
                                      .purpose
                                  }
                                </p>
                              </div>
                              <div>
                                <span className="font-medium text-slate-700">
                                  Outcome:
                                </span>
                                <p className="text-slate-600 mt-1">
                                  {
                                    analysisResults.results.summary.callSummary
                                      .outcome
                                  }
                                </p>
                              </div>
                              <div className="flex items-center space-x-2">
                                <span className="font-medium text-slate-700">
                                  Problem Resolved:
                                </span>
                                {analysisResults.results.summary.callSummary
                                  .problemResolved ? (
                                  <CheckCircle className="w-5 h-5 text-green-600" />
                                ) : (
                                  <XCircle className="w-5 h-5 text-red-600" />
                                )}
                              </div>
                              <div className="flex items-center space-x-2">
                                <Users className="w-4 h-4 text-slate-500" />
                                <span className="font-medium text-slate-700">
                                  Participants:
                                </span>
                              </div>
                              <ul className="text-slate-600 ml-6 space-y-1">
                                {analysisResults.results.summary.callSummary.participants?.map(
                                  (participant: string, idx: number) => (
                                    <li key={idx}>• {participant}</li>
                                  )
                                )}
                              </ul>
                              <div className="flex items-center space-x-2">
                                <Clock className="w-4 h-4 text-slate-500" />
                                <span className="font-medium text-slate-700">
                                  Duration:
                                </span>
                                <span className="text-slate-600">
                                  {
                                    analysisResults.results.summary.callSummary
                                      .duration
                                  }
                                </span>
                              </div>
                              <div>
                                <span className="font-medium text-slate-700">
                                  Sentiment:
                                </span>
                                <span
                                  className={`ml-2 px-2 py-1 rounded text-sm ${
                                    analysisResults.results.summary.callSummary
                                      .sentiment === "positive"
                                      ? "bg-green-100 text-green-800"
                                      : analysisResults.results.summary
                                          .callSummary.sentiment === "negative"
                                      ? "bg-red-100 text-red-800"
                                      : "bg-gray-100 text-gray-800"
                                  }`}
                                >
                                  {
                                    analysisResults.results.summary.callSummary
                                      .sentiment
                                  }
                                </span>
                              </div>
                            </div>
                          )}
                          {analysisResults.results.summary.callSummary
                            ?.keyTopics && (
                            <div>
                              <span className="font-medium text-slate-700">
                                Key Topics:
                              </span>
                              <div className="flex flex-wrap gap-2 mt-2">
                                {analysisResults.results.summary.callSummary.keyTopics.map(
                                  (topic: string, idx: number) => (
                                    <span
                                      key={idx}
                                      className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm"
                                    >
                                      {topic}
                                    </span>
                                  )
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Structured Data */}
                  {analysisResults.results.tfbData && (
                    <div className="bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-lg p-6">
                      {analysisResults.results.tfbData.error ? (
                        <div>
                          <h4 className="font-semibold text-green-900 mb-4 flex items-center">
                            <CheckCircle className="w-5 h-5 mr-2" />
                            Structured Data
                          </h4>
                          <div className="text-red-600 text-sm">
                            Error: {analysisResults.results.tfbData.error}
                          </div>
                        </div>
                      ) : analysisResults.results.tfbData.structuredData ? (
                        <div>
                          <h4 className="font-semibold text-green-900 mb-4 flex items-center">
                            <CheckCircle className="w-5 h-5 mr-2" />
                            {analysisResults.results.tfbData.structuredData.title}
                          </h4>
                          <div className="space-y-3">
                            {Object.entries(
                              analysisResults.results.tfbData.structuredData.fields
                            ).map(([key, value]) =>
                              renderStructuredField(key, value)
                            )}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <h4 className="font-semibold text-green-900 mb-4 flex items-center">
                            <CheckCircle className="w-5 h-5 mr-2" />
                            Structured Data
                          </h4>
                          <div className="text-slate-600 italic">
                            No structured data found in this call.
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            
            {/* Subtle overlay for depth - matching CombinedWaveform */}
            <div className="absolute inset-0 bg-gradient-to-t from-transparent via-transparent to-white/5 pointer-events-none rounded-2xl" />
          </div>
        )}
      </div>

      {/* Enhanced Summary - matching CombinedWaveform */}
      <div className="mt-6 pt-6 border-t border-gray-200">
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-600 flex items-center">
            <div className="w-2 h-2 bg-gradient-to-r from-purple-500 to-blue-500 rounded-full mr-2 animate-pulse" />
            AI-powered call analysis
          </span>
          <span className="text-slate-700 font-medium">
            {analysisResults ? "Analysis complete" : "Ready to analyze"}
          </span>
        </div>
      </div>
    </div>
  );
};
