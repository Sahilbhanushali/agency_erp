"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AssetViewer } from "@/components/posts/asset-viewer";
import { getMediaUrl } from "@/lib/utils";
import PostTimingBadge from "./postTimingBadge";

interface Post {
  id: string;
  title: string;
  scheduledAt?: string;
  assets: Array<{
    id: string;
    filename: string;
    url: string;
    /** Stored type: a MIME type or "link". */
    type?: string | null;
    contentType?: string;
    isReference?: boolean;
    createdAt?: string | Date;
  }>;
}

interface AssetsDialogProps {
  viewingAssets: string | null;
  setViewingAssets: (postId: string | null) => void;
  posts: Post[];
  /** Kept for existing callers; the viewer plays videos itself. */
  handleVideoPlay?: (postId: string, assetId: string) => void;
  /** Open on this asset instead of the first one. */
  initialAssetId?: string | null;
}

/**
 * A post's assets, one at a time, each shown with the right viewer (image, video, Google
 * Drive, PDF, presentation, link).
 *
 * It used to render through MediaRenderer with the raw stored URL, so uploads failed in
 * production, Drive links and videos showed as broken images, and the position carried
 * over between posts — opening asset 3 of one post and then a post with one asset showed
 * nothing at all.
 */
export default function AssetsDialog({ viewingAssets, setViewingAssets, posts, initialAssetId }: AssetsDialogProps) {
  const post = posts.find((p) => p.id === viewingAssets);
  const assets = post?.assets ?? [];
  const [index, setIndex] = useState(0);

  // Every time the dialog opens (or switches post), start at the requested asset.
  useEffect(() => {
    if (!viewingAssets) return;
    const start = initialAssetId ? assets.findIndex((a) => a.id === initialAssetId) : 0;
    setIndex(start >= 0 ? start : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the target changes
  }, [viewingAssets, initialAssetId]);

  const current = assets[Math.min(index, Math.max(assets.length - 1, 0))];
  const step = (delta: number) => setIndex((i) => (i + delta + assets.length) % assets.length);

  return (
    <Dialog open={viewingAssets !== null} onOpenChange={(open) => !open && setViewingAssets(null)}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
            <span className="truncate">Assets: {post?.title}</span>
            {post && <PostTimingBadge post={post} />}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {assets.length > 0 ? `${index + 1} of ${assets.length}` : "Nothing uploaded yet"}
          </DialogDescription>
        </DialogHeader>

        {current ? (
          <div className="space-y-3">
            <div className="relative flex min-h-[300px] items-center justify-center rounded-xl bg-muted/30">
              <AssetViewer asset={current} />
              {assets.length > 1 && (
                <>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label="Previous asset"
                    onClick={() => step(-1)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full shadow"
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label="Next asset"
                    onClick={() => step(1)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full shadow"
                  >
                    <ChevronRight />
                  </Button>
                </>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-muted-foreground" title={current.filename}>
                {current.filename}
              </span>
              <a
                href={current.type === "link" ? current.url : getMediaUrl(current.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
              >
                Open <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : (
          <div className="py-10 text-center text-sm text-muted-foreground">
            No assets have been uploaded for this post yet.
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setViewingAssets(null)} className="h-8 text-xs">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
