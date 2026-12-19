import { useEffect, useRef, type TextareaHTMLAttributes } from 'react';

interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
}

/**
 * Starts at 2 lines high when blank, automatically expands as text grows,
 * and keeps vertical manual resize (`resize-y`) available.
 */
export function AutoGrowTextarea({
  value,
  className = '',
  rows = 2,
  ...props
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Reset height briefly to measure actual scrollHeight, respecting min-height from rows=2
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={rows}
      value={value}
      className={`${className} resize-y overflow-y-hidden`}
      {...props}
    />
  );
}
