import React from 'react';
import {
  renderProceduralEvidencePlate,
  type EvidencePlateSpec,
} from './EvidencePlateRenderer.ts';

export type EvidenceMediaVariant = 'card' | 'lightbox' | 'toast' | 'compact';

export interface EvidenceCardMediaProps {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description?: string;
  readonly category?: EvidencePlateSpec['category'];
  /** Real captured 4:3 photograph dataUrl or archival exhibit image. */
  readonly dataUrl?: string | null;
  readonly capturedAtLabel?: string;
  readonly locationLabel?: string;
  readonly subjectTag?: string;
  readonly capturedBy?: string;
  readonly zoomLabel?: string;
  readonly variant?: EvidenceMediaVariant;
  /** Optional CSS filter (e.g. darkroom brightness/contrast/invert preview). */
  readonly imageFilter?: string;
  /** Preserve descriptive text directly below the rectangular 4:3 image. */
  readonly showCaption?: boolean;
  readonly onImageClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  readonly imageAriaLabel?: string;
  readonly className?: string;
}

function formatSubjectTag(tag: string): string {
  return tag
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Unified 4:3 rectangular photographic print & archival exhibit renderer (`EvidenceCardMedia.tsx`).
 *
 * - Always renders a genuine 4:3 rectangular photographic print with subtle matte archival
 *   paper border, delicate film grain sheen, and clean shadow — ZERO unexplained circles,
 *   silhouette icons, or generic placeholders.
 * - Preserves and elevates the descriptive text directly underneath photographs (`title`,
 *   `subtitle`, optional `description`, and clean unboxed `·`-separated metadata).
 */
export const EvidenceCardMedia: React.FC<EvidenceCardMediaProps> = ({
  id,
  title,
  subtitle,
  description,
  category = 'photo',
  dataUrl,
  capturedAtLabel,
  locationLabel,
  subjectTag,
  capturedBy,
  zoomLabel,
  variant = 'card',
  imageFilter,
  showCaption = true,
  onImageClick,
  imageAriaLabel,
  className = '',
}) => {
  const resolvedSrc =
    dataUrl && dataUrl.length > 0
      ? dataUrl
      : renderProceduralEvidencePlate({
          id,
          title,
          subtitle,
          category,
        });

  const metadataParts: string[] = [];
  if (capturedAtLabel) metadataParts.push(capturedAtLabel);
  if (locationLabel && (!capturedAtLabel || !capturedAtLabel.includes(locationLabel))) {
    metadataParts.push(locationLabel);
  }
  if (subjectTag) metadataParts.push(formatSubjectTag(subjectTag));
  if (zoomLabel) metadataParts.push(zoomLabel);
  if (capturedBy && variant === 'lightbox') metadataParts.push(`By ${capturedBy}`);

  const isLightPaper =
    variant === 'card' || variant === 'lightbox'
      ? category !== 'registry' || variant === 'lightbox'
      : false;

  const paperFrameClass =
    variant === 'toast'
      ? 'bg-[#141417] border border-[#D4A359]/45 p-2 rounded-[10px] shadow-2xl text-[#EFECE6]'
      : variant === 'compact'
        ? 'bg-[#EFECE6] border border-[#141417]/20 p-1.5 rounded-[7px] shadow-md text-[#141417]'
        : variant === 'lightbox'
          ? 'bg-[#EFECE6] border border-[#D8C7A8]/45 p-3 rounded-[10px] shadow-xl text-[#141417]'
          : 'rounded-[6px] text-[#141417]';

  const photoViewport = (
    <div className="relative w-full aspect-[4/3] rounded-[4px] overflow-hidden bg-[#121215] border border-[#141417]/25 shadow-inner">
      <img
        src={resolvedSrc}
        alt={title}
        referrerPolicy="no-referrer"
        style={imageFilter ? { filter: imageFilter } : undefined}
        className="w-full h-full object-cover block"
      />
      {/* Subtle archival film paper edge depth (zero blocking icons or circles) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 shadow-[inset_0_0_18px_rgba(9,9,11,0.28)]"
      />
    </div>
  );

  return (
    <div className={`${paperFrameClass} ${className}`}>
      {onImageClick ? (
        <button
          type="button"
          onClick={onImageClick}
          aria-label={imageAriaLabel ?? `Inspect full resolution view of ${title}`}
          className="block w-full text-left rounded-[4px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#9B1C1C]"
        >
          {photoViewport}
        </button>
      ) : (
        photoViewport
      )}

      {showCaption ? (
        <div
          className={
            variant === 'lightbox'
              ? 'pt-3 px-0.5'
              : variant === 'toast'
                ? 'pt-2 px-0.5'
                : 'pt-2'
          }
        >
          <div
            className={
              variant === 'lightbox'
                ? 'text-sm font-semibold tracking-[-0.015em] leading-snug text-[#141417]'
                : variant === 'toast'
                  ? 'text-xs font-semibold tracking-[-0.01em] leading-snug text-[#EFECE6] truncate'
                  : 'text-xs font-semibold leading-tight text-[#141417]'
            }
          >
            {title}
          </div>
          <div
            className={
              variant === 'lightbox'
                ? 'text-xs font-mono text-[#4B463F] mt-0.5 leading-snug'
                : variant === 'toast'
                  ? 'text-[10px] font-mono text-[#D8C7A8] mt-0.5 truncate'
                  : 'text-[10px] font-mono text-[#3A3D40] mt-0.5 leading-snug'
            }
          >
            {subtitle}
          </div>
          {description && variant === 'lightbox' ? (
            <p className="text-xs text-[#2C2925] mt-1.5 leading-relaxed">
              {description}
            </p>
          ) : null}
          {metadataParts.length > 0 && variant !== 'card' ? (
            <div
              className={`mt-1.5 text-[10px] font-mono tabular-nums truncate ${
                isLightPaper ? 'text-[#6E675C]' : 'text-[#9FB3A8]'
              }`}
            >
              {metadataParts.join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
