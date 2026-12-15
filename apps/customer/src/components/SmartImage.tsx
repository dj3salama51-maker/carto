import { useEffect, useState } from 'react';

interface SmartImageProps {
  src?: string;
  alt: string;
  emoji: string;
  className: string;
  fit?: 'cover' | 'contain';
}

/**
 * Renders a store or product image with smooth fallback to a styled emoji backdrop.
 */
export function SmartImage({
  src,
  alt,
  emoji,
  className,
  fit = 'cover',
}: SmartImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-[#111834] via-violet-900 to-teal-700 flex items-center justify-center text-4xl select-none`}
      >
        {emoji}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`${className} ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
    />
  );
}
