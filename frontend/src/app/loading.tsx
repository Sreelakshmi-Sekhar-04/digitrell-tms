export default function Loading() {
  return (
    <div className="p-6" role="status" aria-label="Loading">
      <div className="h-6 w-48 animate-pulse rounded-lg bg-slate-200" />
      <div className="mt-4 h-32 animate-pulse rounded-[14px] bg-slate-100" />
    </div>
  );
}
