import { useEffect, useState } from "react";
import { prefersReducedMotion, useInView } from "./useInView.js";

interface CounterProps {
  target: number;
  label: string;
  suffix?: string;
}

export function Counter({ target, label, suffix = "" }: CounterProps) {
  const { ref, inView } = useInView<HTMLDivElement>(0.4);
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (prefersReducedMotion()) {
      setValue(target);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const duration = 900;
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - started) / duration));
      setValue(Math.round(target * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [inView, target]);

  return (
    <div className="stat" ref={ref}>
      <div className="stat-value">
        {value}
        {suffix && <span className="stat-suffix">{suffix}</span>}
      </div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function Reveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div ref={ref} className={`reveal ${inView ? "is-visible" : ""} ${className}`.trim()}>
      {children}
    </div>
  );
}
