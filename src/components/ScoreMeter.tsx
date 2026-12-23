import { useEffect } from 'react';
import { Star } from 'lucide-react';
import type { ScoreSummary } from '../services/scoreService';

type Props = {
  summary: ScoreSummary;
  songTitle?: string;
  songArtist?: string;
  onClose: () => void;
  onPlayAgain?: () => void;
};

function getBadge(score: number, voiceDetected: boolean): { label: string; color: string } {
  if (!voiceDetected || score === 0) return { label: 'NO VOICE DETECTED', color: '#fca5a5' };
  if (score >= 95) return { label: 'PERFECT!', color: '#fde047' };
  if (score >= 85) return { label: 'GREAT!', color: '#4ade80' };
  if (score >= 70) return { label: 'GOOD', color: '#93c5fd' };
  if (score >= 50) return { label: 'OKAY', color: '#c4b5fd' };
  return { label: 'TRY AGAIN', color: '#fca5a5' };
}

export default function ScoreResultModal({
  summary, songTitle, songArtist, onClose, onPlayAgain
}: Props) {
  const badge = getBadge(summary.score, summary.voiceDetected);

  useEffect(() => {
    import('../services/rewardSound')
      .then(({ playRewardForScore }) => {
        playRewardForScore(summary.score, summary.voiceDetected);
      })
      .catch(() => {});
  }, [summary.score, summary.voiceDetected]);

  return (
    <div className="score-result-backdrop" onClick={onClose}>
      <div className="score-result-modal" onClick={e => e.stopPropagation()}>
        <div className="score-result-icon" style={{ borderColor: badge.color, color: badge.color }}>
          <Star size={26} />
        </div>
        <div className="eyebrow">SONG COMPLETE</div>
        {songTitle && <h2>{songTitle}</h2>}
        {songArtist && <p>{songArtist}</p>}

        <div className="score-result-number" style={{ color: badge.color }}>
          {summary.score}
        </div>
        <div className="score-result-badge" style={{ borderColor: badge.color, color: badge.color }}>
          {badge.label}
        </div>

        <div className="score-result-stats">
          <div>
            <small>WORDS HIT</small>
            <strong>{summary.wordsHit} / {summary.wordsTotal}</strong>
          </div>
          <div>
            <small>MIC</small>
            <strong>{summary.micUsed ? 'USED' : 'OFF'}</strong>
          </div>
          <div>
            <small>VOICE</small>
            <strong>{summary.voiceDetected ? 'DETECTED' : 'NONE'}</strong>
          </div>
        </div>

        {!summary.voiceDetected && (
          <div className="score-result-note">
            Hindi na-detect ang boses mo. Siguraduhing naka-ON ang mic at kumanta nang malakas para makakuha ng score.
          </div>
        )}

        <div className="score-result-actions">
          {onPlayAgain && (
            <button className="primary-btn" onClick={onPlayAgain}>
              SING AGAIN
            </button>
          )}
          <button className="secondary-btn" onClick={onClose}>
            CLOSE
          </button>
        </div>
      </div>
    </div>
  );
}