import React, { useState } from 'react';
import type { Color, PieceStyle } from '../types/chess';
import { formatClock } from '../lib/pgn';
import { ChessPiece } from './ChessPieces';

interface PlayerBarProps {
  name: string;
  rating?: number;
  avatarUrl?: string;
  color: Color;
  result: string;
  clockSec?: number;
  capturedPieces: string[];
  materialLead: number; // positive if this side is ahead
  accuracy?: number;
  isTurn?: boolean;
  pieceStyle: PieceStyle;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  name,
  rating,
  avatarUrl,
  color,
  result,
  clockSec,
  capturedPieces,
  materialLead,
  accuracy,
  isTurn,
  pieceStyle,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (name.trim().charAt(0) || (color === 'w' ? 'W' : 'B')).toUpperCase();
  const isWinner = (color === 'w' && result === '1-0') || (color === 'b' && result === '0-1');
  const isDraw = result === '1/2-1/2';
  const lowTime = clockSec !== undefined && clockSec <= 15;
  const enemyPrefix = color === 'w' ? 'b' : 'w';
  const showAvatar = Boolean(avatarUrl) && !imgFailed;

  React.useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  return (
    <div className="player-bar">
      <div className="player-bar-left">
        <div
          className={`player-avatar ${color === 'w' ? 'is-white' : 'is-black'} ${isTurn ? 'is-turn' : ''} ${showAvatar ? 'has-img' : ''}`}
        >
          {showAvatar ? (
            <img
              src={avatarUrl}
              alt={name}
              className="player-avatar-img"
              onError={() => setImgFailed(true)}
            />
          ) : (
            initial
          )}
        </div>
        <div className="player-meta">
          <div className="player-name-row">
            <span className="player-name">{name}</span>
            {rating !== undefined && <span className="player-rating tabular">{rating}</span>}
            {isWinner && <span className="player-result-tag">Won</span>}
            {isDraw && <span className="player-result-tag is-muted">Draw</span>}
          </div>
          <div className="player-sub-row">
            {capturedPieces.length > 0 && (
              <div className="captured-tray" aria-label="Captured pieces">
                {capturedPieces.slice(0, 12).map((p, idx) => (
                  <span key={`${p}-${idx}`} className="captured-icon">
                    <ChessPiece piece={`${enemyPrefix}${p.toUpperCase()}`} style={pieceStyle} className="captured-svg" />
                  </span>
                ))}
                {materialLead > 0 && <span className="material-lead tabular">+{materialLead}</span>}
              </div>
            )}
            {accuracy !== undefined && (
              <span className="player-mini-acc tabular">{accuracy.toFixed(1)}%</span>
            )}
          </div>
        </div>
      </div>

      {clockSec !== undefined && (
        <div className={`player-clock tabular ${lowTime ? 'is-low' : ''} ${isTurn ? 'is-active' : ''}`}>
          {formatClock(clockSec)}
        </div>
      )}
    </div>
  );
};
