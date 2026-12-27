import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { X, ExternalLink, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSectionVisibility } from '@/hooks/useSectionVisibility';
import {
  canShowPromo,
  matchesTargetPage,
  normalizeVideoEmbedUrl,
  recordPromoImpression,
} from '@/lib/promoScheduling';

export interface PromoPopupItem {
  storageKey: string;
  source: 'ad' | 'banner';
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  video_url: string | null;
  link_url: string | null;
  cta_text?: string | null;
  display_duration: number;
  auto_close: boolean;
  start_delay_seconds: number;
  max_impressions: number;
  repeat_interval_minutes: number;
  target_pages: string;
  start_at?: string | null;
  end_at?: string | null;
}

interface AdPopupProps {
  /** Optional preview item rendered directly (used by Admin editor) */
  previewItem?: PromoPopupItem | null;
  onPreviewClose?: () => void;
}

export const AdPopup = ({ previewItem, onPreviewClose }: AdPopupProps = {}) => {
  const location = useLocation();
  const { isVisible } = useSectionVisibility('ad_popup');
  const [open, setOpen] = useState(false);
  const [currentItem, setCurrentItem] = useState<PromoPopupItem | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [shouldAutoClose, setShouldAutoClose] = useState(true);
  const delayTimerRef = useRef<number | null>(null);
  const isPreview = Boolean(previewItem);

  const handleClose = useCallback(() => {
    setOpen(false);
    if (isPreview) {
      onPreviewClose?.();
    }
  }, [isPreview, onPreviewClose]);

  // Handle preview mode from AdEditor
  useEffect(() => {
    if (!previewItem) return;
    setCurrentItem(previewItem);
    const duration = Math.max(0, Number(previewItem.display_duration) || 0);
    const autoClose = previewItem.auto_close !== false && duration > 0;
    setShouldAutoClose(autoClose);
    setTimeLeft(autoClose ? duration : 0);
    setOpen(true);
  }, [previewItem]);

  // Normal live fetching on route change
  useEffect(() => {
    if (isPreview) return;
    if (!isVisible) {
      setOpen(false);
      return;
    }

    if (delayTimerRef.current) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }

    // Quick exit if no promo could match this route (e.g. /admin, /login)
    if (!matchesTargetPage('all', location.pathname)) {
      setOpen(false);
      return;
    }

    let cancelled = false;

    const fetchEligiblePromos = async () => {
      try {
        const [{ data: adsData }, { data: bannersData }] = await Promise.all([
          supabase.from('ads').select('*').eq('active', true),
          supabase.from('banners').select('*').eq('active', true),
        ]);

        if (cancelled) return;

        const nowMs = Date.now();
        const candidates: PromoPopupItem[] = [];

        ((adsData || []) as any[]).forEach((ad) => {
          const item: PromoPopupItem = {
            storageKey: `ad_${ad.id}`,
            source: 'ad',
            id: ad.id,
            title: ad.title,
            description: ad.description || null,
            image_url: ad.image_url || null,
            video_url: ad.video_url || null,
            link_url: ad.link_url || null,
            cta_text: ad.cta_text || 'Learn More',
            display_duration: Number(ad.display_duration ?? 5),
            auto_close: ad.auto_close !== false && Number(ad.display_duration ?? 5) > 0,
            start_delay_seconds: Math.max(0, Number(ad.start_delay_seconds ?? 1)),
            max_impressions: Number(ad.max_impressions ?? 1),
            repeat_interval_minutes: Number(ad.repeat_interval_minutes ?? 60),
            target_pages: ad.target_pages || 'listings',
            start_at: ad.start_at || null,
            end_at: ad.end_at || null,
          };

          if (
            matchesTargetPage(item.target_pages, location.pathname) &&
            canShowPromo(item.storageKey, item, nowMs)
          ) {
            candidates.push(item);
          }
        });

        ((bannersData || []) as any[]).forEach((banner) => {
          const mode = banner.display_mode || 'carousel';
          if (mode !== 'popup' && mode !== 'both') return;

          const item: PromoPopupItem = {
            storageKey: `banner_${banner.id}`,
            source: 'banner',
            id: banner.id,
            title: banner.title,
            description: banner.description || null,
            image_url: banner.image_url || null,
            video_url: null,
            link_url: banner.link_url || null,
            cta_text: 'Explore Now',
            display_duration: Number(banner.slide_duration ?? 6),
            auto_close: Number(banner.slide_duration ?? 6) > 0,
            start_delay_seconds: Math.max(0, Number(banner.start_delay_seconds ?? 2)),
            max_impressions: Number(banner.max_impressions ?? 1),
            repeat_interval_minutes: Number(banner.repeat_interval_minutes ?? 60),
            target_pages: banner.target_pages || 'listings',
            start_at: banner.start_at || null,
            end_at: banner.end_at || null,
          };

          if (
            matchesTargetPage(item.target_pages, location.pathname) &&
            canShowPromo(item.storageKey, item, nowMs)
          ) {
            candidates.push(item);
          }
        });

        if (candidates.length === 0) return;

        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        const delayMs = Math.max(0, chosen.start_delay_seconds * 1000);

        delayTimerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          recordPromoImpression(chosen.storageKey);
          setCurrentItem(chosen);
          setShouldAutoClose(chosen.auto_close);
          setTimeLeft(chosen.auto_close ? Math.max(1, chosen.display_duration) : 0);
          setOpen(true);
        }, delayMs);
      } catch (error) {
        console.error('Error fetching popup promo:', error);
      }
    };

    fetchEligiblePromos();

    return () => {
      cancelled = true;
      if (delayTimerRef.current) {
        window.clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
    };
  }, [location.pathname, isVisible, isPreview]);

  // Countdown timer for auto-close
  useEffect(() => {
    if (!open || !currentItem || !shouldAutoClose) return;

    if (timeLeft > 0) {
      const timer = window.setTimeout(() => {
        setTimeLeft((prev) => prev - 1);
      }, 1000);
      return () => window.clearTimeout(timer);
    }

    handleClose();
  }, [timeLeft, open, currentItem, shouldAutoClose, handleClose]);

  const handleItemClick = () => {
    if (currentItem?.link_url) {
      window.open(currentItem.link_url, '_blank', 'noopener,noreferrer');
    }
  };

  if (!currentItem) return null;

  const embedUrl = normalizeVideoEmbedUrl(currentItem.video_url);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleClose();
        } else {
          setOpen(true);
        }
      }}
    >
      <DialogContent className="max-w-3xl p-0 overflow-hidden border-0 bg-transparent shadow-2xl">
        <DialogTitle className="sr-only">
          {currentItem.title || 'Advertisement'}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {currentItem.description || 'Promotional advertisement content'}
        </DialogDescription>
        <div
          className="relative rounded-2xl overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #0B090A 0%, #161A1D 50%, #660708 100%)',
            animation: 'fadeIn 0.5s ease-out',
          }}
        >
          {/* Animated background accent */}
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 20% 50%, #E5383B 0%, transparent 50%), radial-gradient(circle at 80% 50%, #BA181B 0%, transparent 50%)',
              animation: 'pulse 3s ease-in-out infinite',
            }}
          />

          {/* Sparkle effect overlay */}
          <div className="absolute top-4 right-20 text-[#E5383B] opacity-60 animate-bounce pointer-events-none z-20">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="absolute bottom-8 left-8 text-[#BA181B] opacity-40 animate-pulse pointer-events-none z-20">
            <Sparkles className="w-4 h-4" />
          </div>

          {/* Close button */}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close popup"
            className="absolute top-4 right-4 z-20 rounded-full transition-all duration-300 hover:scale-110 hover:rotate-90"
            style={{
              background: 'rgba(11, 9, 10, 0.8)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(229, 56, 59, 0.3)',
            }}
            onClick={handleClose}
          >
            <X className="w-5 h-5 text-[#F5F3F4]" />
          </Button>

          {/* Timer badge */}
          {shouldAutoClose && timeLeft > 0 && (
            <div
              className="absolute top-4 left-4 z-20 rounded-full px-4 py-2 font-bold text-sm shadow-lg"
              style={{
                background: 'linear-gradient(135deg, #A4161A, #BA181B)',
                color: '#F5F3F4',
                border: '2px solid rgba(229, 56, 59, 0.5)',
                boxShadow: '0 0 20px rgba(229, 56, 59, 0.4)',
                animation: timeLeft <= 3 ? 'shake 0.5s infinite' : 'none',
              }}
            >
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#E5383B] animate-pulse" />
                {timeLeft}s
              </span>
            </div>
          )}

          {isPreview && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 rounded-full px-3 py-1 bg-amber-500 text-black text-xs font-bold shadow">
              PREVIEW
            </div>
          )}

          {/* Main content container */}
          <div className="relative z-10">
            <div
              className={`relative group ${currentItem.link_url ? 'cursor-pointer' : ''} overflow-hidden`}
              onClick={handleItemClick}
            >
              {embedUrl ? (
                <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                  <iframe
                    src={embedUrl}
                    title={currentItem.title}
                    className="absolute top-0 left-0 w-full h-full"
                    allowFullScreen
                    allow="autoplay; encrypted-media"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B090A] via-transparent to-transparent opacity-60 pointer-events-none" />
                </div>
              ) : currentItem.image_url ? (
                <div className="relative">
                  <img
                    src={currentItem.image_url}
                    alt={currentItem.title}
                    className="w-full h-auto max-h-[60vh] object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B090A] via-transparent to-transparent opacity-70" />
                </div>
              ) : (
                <div
                  className="w-full h-64 flex items-center justify-center"
                  style={{ background: 'linear-gradient(135deg, #660708, #A4161A)' }}
                >
                  <Sparkles className="w-16 h-16 text-[#F5F3F4] opacity-50" />
                </div>
              )}

              {currentItem.link_url && (
                <div className="absolute inset-0 bg-gradient-to-t from-[#BA181B] via-transparent to-transparent opacity-0 group-hover:opacity-30 transition-opacity duration-300 pointer-events-none" />
              )}
            </div>

            <div
              className="p-6 sm:p-8 relative"
              style={{
                background: 'linear-gradient(to bottom, rgba(11, 9, 10, 0.95), rgba(22, 26, 29, 0.98))',
                backdropFilter: 'blur(10px)',
              }}
            >
              <div
                className="absolute top-0 left-0 right-0 h-1"
                style={{
                  background: 'linear-gradient(90deg, transparent, #E5383B, #BA181B, #A4161A, transparent)',
                }}
              />

              <h3
                className="text-2xl sm:text-3xl font-bold mb-3 tracking-tight"
                style={{
                  background: 'linear-gradient(135deg, #F5F3F4, #D3D3D3)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  textShadow: '0 0 30px rgba(229, 56, 59, 0.3)',
                }}
              >
                {currentItem.title}
              </h3>

              {currentItem.description && (
                <p className="text-base leading-relaxed mb-6" style={{ color: '#B1A7A6' }}>
                  {currentItem.description}
                </p>
              )}

              {currentItem.link_url && (
                <Button
                  className="w-full py-6 text-lg font-semibold rounded-xl transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] group overflow-hidden relative"
                  style={{
                    background: 'linear-gradient(135deg, #A4161A, #BA181B, #E5383B)',
                    color: '#F5F3F4',
                    border: '2px solid rgba(229, 56, 59, 0.5)',
                    boxShadow: '0 10px 40px rgba(229, 56, 59, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
                  }}
                  onClick={handleItemClick}
                >
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {currentItem.cta_text || 'Learn More'}
                    <ExternalLink className="w-5 h-5 transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1" />
                  </span>
                </Button>
              )}
            </div>
          </div>
        </div>

        <style>{`
          @keyframes fadeIn {
            from { opacity: 0; transform: scale(0.95); }
            to { opacity: 1; transform: scale(1); }
          }
          @keyframes pulse {
            0%, 100% { opacity: 0.2; }
            50% { opacity: 0.4; }
          }
          @keyframes shake {
            0%, 100% { transform: translateX(0); }
            25% { transform: translateX(-2px); }
            75% { transform: translateX(2px); }
          }
        `}</style>
      </DialogContent>
    </Dialog>
  );
};
