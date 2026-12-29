/** The product mark: a teal square with a D. Decorative; the name beside it carries the meaning. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.5 }}
      className="flex shrink-0 items-center justify-center rounded-btn bg-brand font-bold text-white"
    >
      D
    </span>
  );
}
