import { memo } from 'react';

// A static dial drawn in the dotted line style of the SI canvas.
// Dashes keep the point field crisp at any resolution without a render loop.
export const TimeDial = memo(function TimeDial() {
  return (
    <svg viewBox="0 0 640 500" aria-hidden="true" className="pointer-events-none w-full select-none" fill="none">
      <g transform="translate(324 246) rotate(-18)">
        {Array.from({ length: 47 }, (_, i) => (
          <ellipse key={i} rx={183 + i * 2.5} ry={142 + i * 1.75} cy={i * 0.8}
            stroke={i % 7 === 0 ? 'var(--signal)' : 'var(--cobalt)'}
            strokeWidth={i % 7 === 0 ? 1.7 : 1.45}
            strokeDasharray={`0.1 ${4.75 + i * 0.08}`} strokeDashoffset={i * 1.49}
            strokeLinecap="round" opacity={0.88 - i * 0.017} />
        ))}
        <g transform="scale(1 .78)">
          {Array.from({ length: 60 }, (_, i) => (
            <path key={i} d={i % 5 === 0 ? 'M0 -179v19' : 'M0 -179v8'}
              transform={`rotate(${i * 6})`} stroke={i % 5 === 0 ? 'currentColor' : 'var(--cobalt)'}
              strokeWidth={i % 5 === 0 ? 3 : 1.2} />
          ))}
          <path d="M-91 -57L0 0 120 -84" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <path d="M-24 -21L175 153" stroke="var(--signal)" strokeWidth="2.5" />
          <circle r="8" fill="currentColor" />
          <circle r="3" fill="var(--signal)" />
          <circle cx="175" cy="153" r="5" fill="var(--signal)" />
        </g>
      </g>
    </svg>
  );
});

// Let the timer stay legible even when long labels wrap over the artwork.
export const TimeField = memo(function TimeField() {
  return (
    <svg className="size-full [mask-image:linear-gradient(90deg,transparent,#000)]" viewBox="0 0 320 144" preserveAspectRatio="none" fill="none" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <path key={i} d={`M0 ${12 + i * 4.5} Q160 ${-22 + i * 1.6} 340 ${28 + i * 3.3}`}
          stroke={i % 6 ? 'var(--cobalt)' : 'var(--signal)'} strokeWidth="1.6"
          strokeDasharray="0.1 5" strokeDashoffset={i * 1.3} strokeLinecap="round" opacity=".55" />
      ))}
    </svg>
  );
});
