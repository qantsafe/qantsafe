/* The brand mark from public/brand/mark.webp drawn as a CSS mask, so it takes the text colour (the owner's mark, applied by scripts/apply-owner-assets.mjs). */
export const MARK_V = "643b3938";

export function Mark({ size = 22, className = "" }: { size?: number; className?: string }) {
  const url = `url(/brand/mark.webp?v=${MARK_V})`;
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{ width: size, height: size, WebkitMaskImage: url, maskImage: url, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", maskPosition: "center" }}
    />
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2">
      <Mark size={26} className="text-lime" />
      <span className="qs-display text-[21px] leading-none">QantSafe</span>
    </span>
  );
}
