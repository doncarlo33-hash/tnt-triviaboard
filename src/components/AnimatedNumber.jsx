import { useEffect, useRef, useState } from 'react';

export default function AnimatedNumber({ value }) {
  const [displayValue, setDisplayValue] = useState(value);
  const [deltaBadge, setDeltaBadge] = useState(null);
  const displayValueRef = useRef(value);
  const previousValueRef = useRef(value);
  const requestRef = useRef(null);
  const badgeTimerRef = useRef(null);

  useEffect(() => {
    const prevTarget = previousValueRef.current;
    if (value === prevTarget) {
      return undefined;
    }

    const diff = value - prevTarget;
    previousValueRef.current = value;

    if (badgeTimerRef.current) {
      window.clearTimeout(badgeTimerRef.current);
    }
    setDeltaBadge({ id: `${value}-${Date.now()}`, amount: diff });
    badgeTimerRef.current = window.setTimeout(() => {
      setDeltaBadge(null);
    }, 1500);

    const startValue = displayValueRef.current;
    const endValue = value;
    const duration = 700;
    let startTime = null;

    const animate = (time) => {
      if (startTime === null) startTime = time;
      const progress = time - startTime;
      const percentage = Math.min(progress / duration, 1);
      const ease = percentage === 1 ? 1 : 1 - Math.pow(2, -10 * percentage);
      const currentVal = Math.round(startValue + (endValue - startValue) * ease);

      displayValueRef.current = currentVal;
      setDisplayValue(currentVal);

      if (progress < duration) {
        requestRef.current = requestAnimationFrame(animate);
      } else {
        displayValueRef.current = endValue;
        setDisplayValue(endValue);
        requestRef.current = null;
      }
    };

    requestRef.current = requestAnimationFrame(animate);

    return () => {
      if (requestRef.current !== null) {
        cancelAnimationFrame(requestRef.current);
        requestRef.current = null;
      }
    };
  }, [value]);

  useEffect(() => {
    return () => {
      if (badgeTimerRef.current) {
        window.clearTimeout(badgeTimerRef.current);
      }
    };
  }, []);

  return (
    <span className="animated-number-container">
      {displayValue}
      {deltaBadge && deltaBadge.amount !== 0 && (
        <span key={deltaBadge.id} className={`score-delta ${deltaBadge.amount > 0 ? "positive" : "negative"}`}>
          {deltaBadge.amount > 0 ? `+${deltaBadge.amount}` : deltaBadge.amount}
        </span>
      )}
    </span>
  );
}
