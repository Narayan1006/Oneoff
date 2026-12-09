import { useEffect, useState } from 'react';
import { apiClient, type ApiClient } from '../api/client';

interface AdminPreviewImageProps {
  componentId: string;
  alt: string;
  client?: ApiClient;
  className?: string;
}

/**
 * Loads an admin component preview (including UPCOMING components) using
 * Authorization headers via ApiClient and renders an object URL that is
 * revoked on unmount or componentId change.
 */
export function AdminPreviewImage({
  componentId,
  alt,
  client = apiClient,
  className = 'h-full w-full object-cover',
}: AdminPreviewImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let createdUrl: string | null = null;

    client
      .requestRaw(`/api/admin/components/${componentId}/preview`, {
        method: 'GET',
        signal: controller.signal,
      })
      .then((res) => res.blob())
      .then((blob) => {
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setObjectUrl(null);
        }
      });

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [componentId, client]);

  if (!objectUrl) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-surface-muted px-2 text-center font-mono text-xs text-ink-muted">
        Preview
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
}
