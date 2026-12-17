/** Three dots in an assistant bubble while something loads. What is loading is only for screen readers, except the AI's own status. */
export function TypingBubble({ label = 'One moment', visibleText }: { label?: string; visibleText?: string | null }) {
  return (
    <div data-testid="assistant-typing" role="status" className="flex items-center gap-2 py-0.5">
      <span className="flex items-center gap-1" aria-hidden="true">
        {[0, 150, 300].map((d) => (
          <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-muted/70" style={{ animationDelay: `${d}ms` }} />
        ))}
      </span>
      <span className={visibleText ? 'text-[12px] text-ink-muted' : 'sr-only'} data-testid={visibleText ? 'assistant-status' : undefined}>
        {visibleText || label}
      </span>
    </div>
  );
}
