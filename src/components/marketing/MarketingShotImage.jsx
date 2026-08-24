/**
 * Responsive marketing screenshot — WebP 1x/2x with PNG fallback.
 * @param {{ shot: import('../../config/marketingImages').MarketingShot | { src: string, src2x?: string, fallback?: string, width: number, height: number, alt: string }, className?: string, loading?: 'lazy' | 'eager', fetchPriority?: 'high' | 'low' | 'auto' }} props
 */
export function MarketingShotImage({
  shot,
  className = 'h-auto w-full',
  loading = 'lazy',
  fetchPriority,
}) {
  const fallback = shot.fallback || shot.src.replace(/\.webp$/i, '.png')

  return (
    <picture>
      {shot.src2x ? (
        <source
          type="image/webp"
          srcSet={`${shot.src} 1x, ${shot.src2x} 2x`}
        />
      ) : (
        <source type="image/webp" srcSet={shot.src} />
      )}
      <img
        src={fallback}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        loading={loading}
        fetchPriority={fetchPriority}
        decoding="async"
        className={className}
      />
    </picture>
  )
}
