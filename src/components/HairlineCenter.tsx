import React, { useEffect, useRef } from 'react';
import type { ThemeMode } from '../types/chess';

interface Props {
  theme: ThemeMode;
  className?: string;
}

function getEmbedUrl(theme: ThemeMode): string {
  const rel = `hairline/embed.html?theme=${theme}`;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(rel);
  }
  return `./${rel}`;
}

export const HairlineCenter: React.FC<Props> = ({ theme, className = '' }) => {
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ type: 'HL_THEME', theme }, '*');
  }, [theme]);

  return (
    <div className={`hairline-wrap ${className}`}>
      <iframe
        ref={frameRef}
        src={getEmbedUrl(theme)}
        title="Interactive central chessboard tension diagram"
        className="hairline-iframe"
        sandbox="allow-scripts allow-same-origin"
      />
    </div>
  );
};
