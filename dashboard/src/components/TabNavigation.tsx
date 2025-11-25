import React from 'react';
import { PhoneCall, Settings } from 'lucide-react';

export type TabType = 'call-playback' | 'ai-configuration';

interface TabNavigationProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
}

export const TabNavigation: React.FC<TabNavigationProps> = ({
  activeTab,
  onTabChange,
}) => {
  const tabs = [
    {
      id: 'call-playback' as TabType,
      label: 'Call Playback',
      icon: PhoneCall,
      description: 'Review and analyze call recordings',
    },
    {
      id: 'ai-configuration' as TabType,
      label: 'AI Configuration',
      icon: Settings,
      description: 'Configure Nova Sonic settings',
    },
  ];

  return (
    <div className="enhanced-nav-container">
      <div className="px-8">
        <nav className="flex space-x-1" aria-label="Tabs">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`
                  enhanced-tab group relative overflow-hidden
                  ${isActive ? 'enhanced-tab-active' : 'enhanced-tab-inactive'}
                `}
                aria-current={isActive ? 'page' : undefined}
              >
                {/* Enhanced background gradient overlay */}
                <div className={`
                  absolute inset-0 transition-all duration-500 ease-out
                  ${isActive 
                    ? 'bg-gradient-to-t from-blue-100/50 via-blue-50/30 to-transparent opacity-100' 
                    : 'bg-gradient-to-t from-slate-100/30 via-transparent to-transparent opacity-0 group-hover:opacity-100'
                  }
                `} />
                
                {/* Enhanced shimmer effect for active tab */}
                {isActive && (
                  <div className="absolute inset-0 shimmer-effect opacity-30" />
                )}
                
                {/* Enhanced border indicator */}
                <div className={`
                  absolute bottom-0 left-0 right-0 h-1 transition-all duration-300 ease-out
                  ${isActive 
                    ? 'bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500' 
                    : 'bg-transparent group-hover:bg-gradient-to-r group-hover:from-blue-400/50 group-hover:to-indigo-400/50'
                  }
                `} />
                
                {/* Content container with enhanced styling */}
                <div className="relative z-10 flex items-center px-6 py-4">
                  <Icon
                    className={`
                      -ml-0.5 mr-3 h-5 w-5 transition-all duration-300 ease-out icon-enhanced
                      ${isActive
                        ? 'text-slate-700 transform scale-110'
                        : 'text-slate-500 group-hover:text-slate-700 group-hover:scale-105'
                      }
                    `}
                    aria-hidden="true"
                  />
                  <div className="flex flex-col items-start">
                    <span className={`
                      font-semibold text-sm transition-all duration-300 ease-out
                      ${isActive 
                        ? 'text-slate-800 font-bold' 
                        : 'text-slate-600 group-hover:text-slate-800'
                      }
                    `}>
                      {tab.label}
                    </span>
                    <span className={`
                      text-xs transition-all duration-300 ease-out
                      ${isActive 
                        ? 'text-slate-600' 
                        : 'text-slate-500 group-hover:text-slate-600'
                      }
                    `}>
                      {tab.description}
                    </span>
                  </div>
                </div>
                
                {/* Enhanced glow effect for active tab */}
                {isActive && (
                  <div className="absolute inset-0 bg-gradient-to-t from-primary-500/10 to-transparent pointer-events-none" />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};