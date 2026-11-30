import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  lang: 'my' | 'en';
  variant?: 'header-dark' | 'topbar' | 'drawer';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  lang,
  variant = 'topbar',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide completely when already running inside the installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const label = lang === 'my' ? 'App အဖြစ်သွင်းရန်' : 'Install App';

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const buttonClasses = (() => {
    if (variant === 'header-dark') {
      return 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-white bg-white/12 hover:bg-white/20 dark:bg-titanium-800 dark:hover:bg-titanium-700 border border-white/15 dark:border-titanium-700 rounded-lg transition-colors whitespace-nowrap shrink-0';
    }
    if (variant === 'drawer') {
      return 'w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium text-white bg-white/12 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap';
    }
    return 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-burgundy-800 dark:text-burgundy-200 bg-burgundy-50/90 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/70 border border-burgundy-200/80 dark:border-burgundy-800/80 rounded-lg transition-colors whitespace-nowrap shrink-0';
  })();

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={label}
        aria-label={label}
        className={`${buttonClasses} ${className}`.trim()}
      >
        <Download className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
        <span>{label}</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-titanium-950/60 backdrop-blur-[2px] p-4"
            onClick={() => setShowGuide(false)}
          >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 shadow-xl p-5 space-y-4 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-burgundy-50 dark:bg-burgundy-950 border border-burgundy-200 dark:border-burgundy-800 flex items-center justify-center text-burgundy-700 dark:text-burgundy-300 shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                    {lang === 'my' ? 'App အဖြစ် ထည့်သွင်းနည်း' : 'Install Lin Pos System'}
                  </h3>
                  <p className="text-[11px] text-titanium-500 dark:text-titanium-400">
                    {isIOS
                      ? 'iPhone / iPad (Safari)'
                      : lang === 'my'
                      ? 'Android / Desktop Browser'
                      : 'Android / Desktop Browser'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-titanium-400 hover:text-titanium-700 dark:hover:text-titanium-200 rounded-lg"
                aria-label={lang === 'my' ? 'ပိတ်မည်' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-titanium-700 dark:text-titanium-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-burgundy-100 dark:bg-burgundy-950 text-burgundy-800 dark:text-burgundy-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {lang === 'my' ? (
                      <>
                        Safari အောက်ခြေ (သို့) အပေါ်ဘားရှိ{' '}
                        <strong className="inline-flex items-center gap-1 text-titanium-900 dark:text-white">
                          Share <Share className="w-3.5 h-3.5 inline" />
                        </strong>{' '}
                        ခလုတ်ကို နှိပ်ပါ။
                      </>
                    ) : (
                      <>
                        Tap the{' '}
                        <strong className="inline-flex items-center gap-1 text-titanium-900 dark:text-white">
                          Share <Share className="w-3.5 h-3.5 inline" />
                        </strong>{' '}
                        button in Safari toolbar.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-burgundy-100 dark:bg-burgundy-950 text-burgundy-800 dark:text-burgundy-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    {lang === 'my' ? (
                      <>
                        အောက်သို့ဆွဲချပြီး{' '}
                        <strong className="text-titanium-900 dark:text-white">
                          Add to Home Screen
                        </strong>{' '}
                        ကို ရွေးချယ်၍ Add နှိပ်ပါ။
                      </>
                    ) : (
                      <>
                        Scroll down and tap{' '}
                        <strong className="text-titanium-900 dark:text-white">
                          Add to Home Screen
                        </strong>
                        , then tap Add.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-titanium-700 dark:text-titanium-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-burgundy-100 dark:bg-burgundy-950 text-burgundy-800 dark:text-burgundy-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {lang === 'my' ? (
                      <>
                        Chrome / Edge ညာဘက်အပေါ်ထောင့်ရှိ{' '}
                        <strong className="inline-flex items-center gap-0.5 text-titanium-900 dark:text-white">
                          Menu <MoreVertical className="w-3.5 h-3.5 inline" />
                        </strong>{' '}
                        (သို့) Address bar ရှိ Install icon ကို နှိပ်ပါ။
                      </>
                    ) : (
                      <>
                        Open the browser{' '}
                        <strong className="inline-flex items-center gap-0.5 text-titanium-900 dark:text-white">
                          Menu <MoreVertical className="w-3.5 h-3.5 inline" />
                        </strong>{' '}
                        (top-right) or click the Install icon in the address bar.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-burgundy-100 dark:bg-burgundy-950 text-burgundy-800 dark:text-burgundy-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    {lang === 'my' ? (
                      <>
                        <strong className="text-titanium-900 dark:text-white">
                          Add to Home screen / Install app
                        </strong>{' '}
                        ကို နှိပ်၍ ဖုန်း/ကွန်ပျူတာတွင် App အဖြစ် ထည့်သွင်းပါ။
                      </>
                    ) : (
                      <>
                        Tap{' '}
                        <strong className="text-titanium-900 dark:text-white">
                          Add to Home screen / Install app
                        </strong>{' '}
                        to install Lin Pos System.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-xl transition-colors"
            >
              {lang === 'my' ? 'နားလည်ပါပြီ' : 'Got it'}
            </button>
          </div>
        </div>,
          document.body
        )}
    </>
  );
};
