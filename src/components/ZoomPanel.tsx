import { ZOOM_STEPS } from '../hooks/useZoom';
import { KEY } from '../lib/keys';

interface Props {
  zoom: number;
  setZoom: (z: number) => void;
  step: (dir: -1 | 1) => void;
  reset: () => void;
}

/**
 * 화면 배율 — 단계가 7개뿐이라 슬라이더 대신 눈금을 그대로 늘어놓는다.
 * 네이티브 range 는 둥근 손잡이가 딸려 와서 이 디자인과 맞지 않기도 하다.
 */
export function ZoomPanel({ zoom, setZoom, step, reset }: Props) {
  const i = ZOOM_STEPS.indexOf(zoom as (typeof ZOOM_STEPS)[number]);

  return (
    <div className="px-1 pb-1">
      <p className="mb-3 text-xs text-muted-foreground">글자·체크박스·아이콘이 함께 커집니다.</p>

      <div className="mb-2.5 flex items-center gap-2">
        <button
          type="button"
          className="grid h-7 w-8 place-items-center border border-input text-base text-foreground hover:border-foreground disabled:opacity-30 disabled:hover:border-input"
          aria-label="작게"
          disabled={i <= 0}
          onClick={() => step(-1)}
        >
          −
        </button>
        <span className="flex-1 text-center text-lg tabular-nums">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="grid h-7 w-8 place-items-center border border-input text-base text-foreground hover:border-foreground disabled:opacity-30 disabled:hover:border-input"
          aria-label="크게"
          disabled={i >= ZOOM_STEPS.length - 1}
          onClick={() => step(1)}
        >
          +
        </button>
      </div>

      <div className="mb-3 flex gap-px" role="group" aria-label="화면 배율">
        {ZOOM_STEPS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === zoom}
            className={`h-6 flex-1 border text-2xs tabular-nums ${
              s === zoom
                ? 'border-foreground bg-foreground text-background'
                : 'border-input text-faint hover:text-foreground'
            }`}
            onClick={() => setZoom(s)}
          >
            {Math.round(s * 100)}
          </button>
        ))}
      </div>

      <button
        type="button"
        className="w-full border border-input py-1.5 text-xs text-muted-foreground hover:border-foreground hover:text-foreground"
        onClick={reset}
      >
        기본 크기로 ({KEY.mod}0)
      </button>

      <p className="mt-2.5 text-2xs text-faint">
        {KEY.mod}+ / {KEY.mod}− 로도 조절할 수 있어요.
      </p>
    </div>
  );
}
