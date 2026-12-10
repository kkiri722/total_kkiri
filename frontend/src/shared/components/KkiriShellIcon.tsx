interface KkiriShellIconProps {
  className?: string;
  strokeWidth?: number;
}

/**
 * Custom KKIRI scallop shell icon (replaces spiral shell for clear 14-16px legibility).
 */
export function KkiriShellIcon({
  className = 'h-4 w-4',
  strokeWidth = 1.75,
}: KkiriShellIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Scallop fan body with subtle tint so it pops at small sizes */}
      <path
        d="M12 3.2c-5.2 0-9.2 3.4-9.2 7.8 0 3.1 2.2 5.4 5 6.8l.9 1.6h6.6l.9-1.6c2.8-1.4 5-3.7 5-6.8 0-4.4-4-7.8-9.2-7.8Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Hinge base */}
      <path
        d="M8.7 19.4h6.6l-.8 1.4a1.2 1.2 0 0 1-1.05.6h-2.9a1.2 1.2 0 0 1-1.05-.6l-.8-1.4Z"
        fill="currentColor"
        fillOpacity="0.32"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      {/* Radiating scallop ridges */}
      <path
        d="M12 18.8V4.4M12 18.8 7.5 6.2M12 18.8l4.5-12.6"
        stroke="currentColor"
        strokeWidth={Math.max(1.3, strokeWidth - 0.2)}
        strokeLinecap="round"
      />
    </svg>
  );
}
