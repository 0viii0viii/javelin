export function LoadingScreen() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background font-sans">
      <div className="flex flex-col items-center gap-3">
        <h1 className="text-lg font-semibold text-foreground">할 일</h1>
        <div className="flex gap-1" aria-label="불러오는 중">
          <span className="size-1 animate-pulse bg-control" />
          <span className="size-1 animate-pulse bg-control [animation-delay:150ms]" />
          <span className="size-1 animate-pulse bg-control [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}
