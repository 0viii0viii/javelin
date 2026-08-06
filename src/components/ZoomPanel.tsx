import { ZOOM_STEPS } from '../hooks/useZoom';
import { KEY } from '../lib/keys';

interface Props {
  zoom: number;
  setZoom: (z: number) => void;
  step: (dir: -1 | 1) => void;
  reset: () => void;
}

/** 화면 배율 조절 — 미리보기 한 줄로 결과를 바로 확인할 수 있게. */
export function ZoomPanel({ zoom, setZoom, step, reset }: Props) {
  const i = ZOOM_STEPS.indexOf(zoom as (typeof ZOOM_STEPS)[number]);

  return (
    <div className="zoom-panel">
      <p className="zoom-desc">글자·체크박스·아이콘이 함께 커집니다.</p>

      <div className="zoom-row">
        <button
          type="button"
          className="zoom-step"
          aria-label="작게"
          disabled={i <= 0}
          onClick={() => step(-1)}
        >
          －
        </button>
        <span className="zoom-value">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="zoom-step"
          aria-label="크게"
          disabled={i >= ZOOM_STEPS.length - 1}
          onClick={() => step(1)}
        >
          ＋
        </button>
      </div>

      <input
        type="range"
        className="zoom-range"
        min={0}
        max={ZOOM_STEPS.length - 1}
        step={1}
        value={i === -1 ? 0 : i}
        aria-label="화면 배율"
        onChange={(e) => setZoom(ZOOM_STEPS[Number(e.target.value)])}
      />

      <button type="button" className="zoom-reset" onClick={reset}>
        기본 크기로 ({KEY.mod}0)
      </button>

      <p className="zoom-note">
        {KEY.mod}+ / {KEY.mod}− 로도 조절할 수 있어요.
      </p>
    </div>
  );
}
