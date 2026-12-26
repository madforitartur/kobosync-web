/** Ícone dos Audiobooks: auscultadores com ondas de som sobre um quadrado arredondado com gradiente. */
export function AudiobookIcon({ size = 80, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden text-on-primary shadow-lg ${className}`}
      style={{ width: size, height: size, borderRadius: size * 0.28, background: "linear-gradient(145deg, var(--color-primary) 0%, color-mix(in srgb, var(--color-primary) 55%, #7c5cff) 100%)" }}
    >
      <span className="absolute inset-0" style={{ background: "radial-gradient(circle at 25% 15%, rgba(255,255,255,.28), transparent 55%)" }} />
      <span className="absolute inset-[6%] rounded-[inherit] border border-white/15" />
      <svg viewBox="0 0 48 48" width={size * 0.62} height={size * 0.62} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className="relative">
        <path d="M9 28v-4a15 15 0 0 1 30 0v4" strokeWidth="3" />
        <rect x="7" y="27" width="8" height="12" rx="3.5" fill="currentColor" stroke="none" />
        <rect x="33" y="27" width="8" height="12" rx="3.5" fill="currentColor" stroke="none" />
        <path d="M19.5 24.5v7M24 21v14M28.5 24.5v7" strokeWidth="2.6" opacity=".9" />
      </svg>
    </span>
  );
}
