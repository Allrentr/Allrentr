import { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Navbar } from '@/components/Navbar';
import { AdPopup, PromoPopupItem } from '@/components/AdPopup';
import { useAuth } from '@/contexts/AuthContext';
import { useAllSectionVisibility } from '@/hooks/useSectionVisibility';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import {
  Trash2,
  Edit,
  Upload,
  Eye,
  RotateCcw,
  ArrowLeft,
  Clock,
  Repeat,
  AlertTriangle,
  Copy,
  Check,
  Image as ImageIcon,
  Megaphone,
  Calendar,
} from 'lucide-react';
import {
  BannerDisplayMode,
  PromoTargetPages,
  clearAllPromoImpressions,
  fromDatetimeLocalValue,
  isMissingColumnError,
  toDatetimeLocalValue,
} from '@/lib/promoScheduling';

const MIGRATION_SQL = `ALTER TABLE public.banners
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS display_mode TEXT NOT NULL DEFAULT 'carousel',
  ADD COLUMN IF NOT EXISTS slide_duration INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS max_impressions INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS repeat_interval_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS start_delay_seconds INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS target_pages TEXT NOT NULL DEFAULT 'listings',
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS max_impressions INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS repeat_interval_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS start_delay_seconds INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS target_pages TEXT NOT NULL DEFAULT 'listings',
  ADD COLUMN IF NOT EXISTS auto_close BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cta_text TEXT DEFAULT 'Learn More',
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;`;

interface Banner {
  id: string;
  title: string;
  description?: string | null;
  image_url: string;
  link_url: string | null;
  active: boolean;
  display_order: number;
  display_mode?: BannerDisplayMode | string | null;
  slide_duration?: number | null;
  max_impressions?: number | null;
  repeat_interval_minutes?: number | null;
  start_delay_seconds?: number | null;
  target_pages?: PromoTargetPages | string | null;
  start_at?: string | null;
  end_at?: string | null;
}

interface Ad {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  video_url: string | null;
  link_url: string | null;
  cta_text?: string | null;
  display_duration: number;
  auto_close?: boolean | null;
  max_impressions?: number | null;
  repeat_interval_minutes?: number | null;
  start_delay_seconds?: number | null;
  target_pages?: PromoTargetPages | string | null;
  start_at?: string | null;
  end_at?: string | null;
  active: boolean;
}

const emptyBannerForm = {
  id: '',
  title: '',
  description: '',
  image_url: '',
  link_url: '',
  active: true,
  display_order: 0,
  display_mode: 'carousel' as BannerDisplayMode,
  slide_duration: 6,
  max_impressions: 1,
  repeat_interval_minutes: 60,
  start_delay_seconds: 2,
  target_pages: 'listings' as PromoTargetPages,
  start_at: '',
  end_at: '',
};

const emptyAdForm = {
  id: '',
  title: '',
  description: '',
  image_url: '',
  video_url: '',
  link_url: '',
  cta_text: 'Learn More',
  display_duration: 5,
  auto_close: true,
  max_impressions: 1,
  repeat_interval_minutes: 60,
  start_delay_seconds: 2,
  target_pages: 'listings' as PromoTargetPages,
  start_at: '',
  end_at: '',
  active: true,
};

const targetPageLabel: Record<string, string> = {
  all: 'All Pages',
  listings: 'Listings',
  landing: 'Landing',
};

const displayModeLabel: Record<string, string> = {
  carousel: 'Carousel',
  popup: 'Popup',
  both: 'Carousel + Popup',
};

const formatFrequency = (maxImp?: number | null, repeatMin?: number | null) => {
  const max = maxImp ?? 1;
  const gap = repeatMin ?? 60;
  const countText = max === 0 ? 'Unlimited times' : `${max}x max`;
  const gapText = gap === 0 ? 'every visit' : `every ${gap}m`;
  return `${countText} · ${gapText}`;
};

const AdEditor = () => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { sections, toggleVisibility } = useAllSectionVisibility();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [ads, setAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [previewItem, setPreviewItem] = useState<PromoPopupItem | null>(null);

  const [bannerForm, setBannerForm] = useState(emptyBannerForm);
  const [adForm, setAdForm] = useState(emptyAdForm);

  const bannerCarouselVisible =
    sections?.find((s) => s.section_name === 'banner_carousel')?.is_visible ?? true;
  const adPopupVisible =
    sections?.find((s) => s.section_name === 'ad_popup')?.is_visible ?? true;

  const fetchBanners = useCallback(async () => {
    const { data, error } = await supabase
      .from('banners')
      .select('*')
      .order('display_order', { ascending: true });

    if (error) {
      console.error('Error fetching banners:', error);
      return;
    }

    const rows = (data || []) as Banner[];
    setBanners(rows);
    if (rows.length > 0 && !('display_mode' in rows[0])) {
      setNeedsMigration(true);
    }
  }, []);

  const fetchAds = useCallback(async () => {
    const { data, error } = await supabase
      .from('ads')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching ads:', error);
      return;
    }

    const rows = (data || []) as Ad[];
    setAds(rows);
    if (rows.length > 0 && !('max_impressions' in rows[0])) {
      setNeedsMigration(true);
    }
  }, []);

  useEffect(() => {
    if (!user || !isAdmin) {
      navigate('/');
      return;
    }
    fetchBanners();
    fetchAds();
  }, [user, isAdmin, navigate, fetchBanners, fetchAds]);

  const uploadImage = async (file: File, onSuccess: (url: string) => void) => {
    setLoading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;
      const filePath = `${user?.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('ad-content')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('ad-content').getPublicUrl(filePath);

      onSuccess(publicUrl);
      toast({ title: 'Image uploaded successfully' });
    } catch (error: any) {
      console.error('Upload error:', error);
      toast({
        title: 'Upload failed',
        description: error?.message || 'Could not upload image',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const saveBanner = async () => {
    if (!bannerForm.title.trim() || !bannerForm.image_url.trim()) {
      toast({ title: 'Title and image are required', variant: 'destructive' });
      return;
    }

    setLoading(true);
    try {
      const basePayload = {
        title: bannerForm.title.trim(),
        image_url: bannerForm.image_url.trim(),
        link_url: bannerForm.link_url.trim() || null,
        active: bannerForm.active,
        display_order: bannerForm.display_order,
      };

      const fullPayload = {
        ...basePayload,
        description: bannerForm.description.trim() || null,
        display_mode: bannerForm.display_mode,
        slide_duration: Math.max(1, Number(bannerForm.slide_duration) || 6),
        max_impressions: Math.max(0, Number(bannerForm.max_impressions) || 0),
        repeat_interval_minutes: Math.max(0, Number(bannerForm.repeat_interval_minutes) || 0),
        start_delay_seconds: Math.max(0, Number(bannerForm.start_delay_seconds) || 0),
        target_pages: bannerForm.target_pages,
        start_at: fromDatetimeLocalValue(bannerForm.start_at),
        end_at: fromDatetimeLocalValue(bannerForm.end_at),
      };

      const attemptSave = async (payload: Record<string, any>) => {
        if (bannerForm.id) {
          return (supabase.from('banners') as any).update(payload).eq('id', bannerForm.id);
        }
        return (supabase.from('banners') as any).insert({
          ...payload,
          created_by: user?.id,
        });
      };

      let { error } = await attemptSave(fullPayload);
      let usedFallback = false;

      if (error && isMissingColumnError(error)) {
        setNeedsMigration(true);
        usedFallback = true;
        ({ error } = await attemptSave(basePayload));
      }

      if (error) throw error;

      toast({
        title: bannerForm.id ? 'Banner updated' : 'Banner created',
        description: usedFallback
          ? 'Basic banner saved! Run the SQL migration shown above to save popup/timing settings.'
          : 'Your banner settings are live.',
      });

      setBannerForm(emptyBannerForm);
      fetchBanners();
    } catch (error: any) {
      console.error('Save error:', error);
      toast({
        title: 'Failed to save banner',
        description: error?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const saveAd = async () => {
    if (!adForm.title.trim() || (!adForm.image_url.trim() && !adForm.video_url.trim())) {
      toast({ title: 'Title and an image or video URL are required', variant: 'destructive' });
      return;
    }

    setLoading(true);
    try {
      const basePayload = {
        title: adForm.title.trim(),
        description: adForm.description.trim() || null,
        image_url: adForm.image_url.trim() || null,
        video_url: adForm.video_url.trim() || null,
        link_url: adForm.link_url.trim() || null,
        display_duration: adForm.auto_close
          ? Math.max(1, Number(adForm.display_duration) || 5)
          : Math.max(0, Number(adForm.display_duration) || 0),
        active: adForm.active,
      };

      const fullPayload = {
        ...basePayload,
        cta_text: adForm.cta_text.trim() || 'Learn More',
        auto_close: adForm.auto_close,
        max_impressions: Math.max(0, Number(adForm.max_impressions) || 0),
        repeat_interval_minutes: Math.max(0, Number(adForm.repeat_interval_minutes) || 0),
        start_delay_seconds: Math.max(0, Number(adForm.start_delay_seconds) || 0),
        target_pages: adForm.target_pages,
        start_at: fromDatetimeLocalValue(adForm.start_at),
        end_at: fromDatetimeLocalValue(adForm.end_at),
      };

      const attemptSave = async (payload: Record<string, any>) => {
        if (adForm.id) {
          return (supabase.from('ads') as any).update(payload).eq('id', adForm.id);
        }
        return (supabase.from('ads') as any).insert({
          ...payload,
          created_by: user?.id,
        });
      };

      let { error } = await attemptSave(fullPayload);
      let usedFallback = false;

      if (error && isMissingColumnError(error)) {
        setNeedsMigration(true);
        usedFallback = true;
        ({ error } = await attemptSave(basePayload));
      }

      if (error) throw error;

      toast({
        title: adForm.id ? 'Popup ad updated' : 'Popup ad created',
        description: usedFallback
          ? 'Basic ad saved! Run the SQL migration shown above to save frequency/schedule settings.'
          : 'Your popup ad settings are live.',
      });

      setAdForm(emptyAdForm);
      fetchAds();
    } catch (error: any) {
      console.error('Save error:', error);
      toast({
        title: 'Failed to save ad',
        description: error?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const toggleBannerActive = async (banner: Banner) => {
    const { error } = await supabase
      .from('banners')
      .update({ active: !banner.active })
      .eq('id', banner.id);
    if (error) {
      toast({ title: 'Update failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `Banner ${!banner.active ? 'activated' : 'paused'}` });
    fetchBanners();
  };

  const toggleAdActive = async (ad: Ad) => {
    const { error } = await supabase
      .from('ads')
      .update({ active: !ad.active })
      .eq('id', ad.id);
    if (error) {
      toast({ title: 'Update failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `Ad ${!ad.active ? 'activated' : 'paused'}` });
    fetchAds();
  };

  const deleteBanner = async (id: string) => {
    if (!confirm('Are you sure you want to delete this banner?')) return;
    setLoading(true);
    try {
      const { error } = await supabase.from('banners').delete().eq('id', id);
      if (error) throw error;
      toast({ title: 'Banner deleted successfully' });
      fetchBanners();
    } catch (error: any) {
      console.error('Delete error:', error);
      toast({ title: 'Failed to delete banner', description: error?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const deleteAd = async (id: string) => {
    if (!confirm('Are you sure you want to delete this ad?')) return;
    setLoading(true);
    try {
      const { error } = await supabase.from('ads').delete().eq('id', id);
      if (error) throw error;
      toast({ title: 'Ad deleted successfully' });
      fetchAds();
    } catch (error: any) {
      console.error('Delete error:', error);
      toast({ title: 'Failed to delete ad', description: error?.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const editBanner = (banner: Banner) => {
    setBannerForm({
      id: banner.id,
      title: banner.title,
      description: banner.description || '',
      image_url: banner.image_url,
      link_url: banner.link_url || '',
      active: banner.active,
      display_order: banner.display_order,
      display_mode: (banner.display_mode as BannerDisplayMode) || 'carousel',
      slide_duration: banner.slide_duration ?? 6,
      max_impressions: banner.max_impressions ?? 1,
      repeat_interval_minutes: banner.repeat_interval_minutes ?? 60,
      start_delay_seconds: banner.start_delay_seconds ?? 2,
      target_pages: (banner.target_pages as PromoTargetPages) || 'listings',
      start_at: toDatetimeLocalValue(banner.start_at),
      end_at: toDatetimeLocalValue(banner.end_at),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const editAd = (ad: Ad) => {
    setAdForm({
      id: ad.id,
      title: ad.title,
      description: ad.description || '',
      image_url: ad.image_url || '',
      video_url: ad.video_url || '',
      link_url: ad.link_url || '',
      cta_text: ad.cta_text || 'Learn More',
      display_duration: ad.display_duration ?? 5,
      auto_close: ad.auto_close !== false,
      max_impressions: ad.max_impressions ?? 1,
      repeat_interval_minutes: ad.repeat_interval_minutes ?? 60,
      start_delay_seconds: ad.start_delay_seconds ?? 2,
      target_pages: (ad.target_pages as PromoTargetPages) || 'listings',
      start_at: toDatetimeLocalValue(ad.start_at),
      end_at: toDatetimeLocalValue(ad.end_at),
      active: ad.active,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(MIGRATION_SQL);
      setCopiedSql(true);
      toast({ title: 'SQL copied! Paste it in Supabase SQL Editor and run.' });
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      toast({ title: 'Could not copy automatically', variant: 'destructive' });
    }
  };

  const handleResetPopupHistory = () => {
    clearAllPromoImpressions();
    toast({
      title: 'Popup history cleared',
      description: 'You will now see eligible popup ads/banners again in this browser.',
    });
  };

  const openBannerPreview = (b: {
    id?: string;
    title: string;
    description?: string | null;
    image_url: string;
    link_url?: string | null;
    slide_duration?: number | null;
    start_delay_seconds?: number | null;
    max_impressions?: number | null;
    repeat_interval_minutes?: number | null;
    target_pages?: string | null;
  }) => {
    setPreviewItem({
      storageKey: `preview_banner_${b.id || 'draft'}`,
      source: 'banner',
      id: b.id || 'draft',
      title: b.title || 'Banner Preview',
      description: b.description || null,
      image_url: b.image_url || null,
      video_url: null,
      link_url: b.link_url || null,
      cta_text: 'Explore Now',
      display_duration: Number(b.slide_duration ?? 6),
      auto_close: Number(b.slide_duration ?? 6) > 0,
      start_delay_seconds: 0,
      max_impressions: Number(b.max_impressions ?? 1),
      repeat_interval_minutes: Number(b.repeat_interval_minutes ?? 60),
      target_pages: b.target_pages || 'listings',
    });
  };

  const openAdPreview = (a: {
    id?: string;
    title: string;
    description?: string | null;
    image_url?: string | null;
    video_url?: string | null;
    link_url?: string | null;
    cta_text?: string | null;
    display_duration?: number | null;
    auto_close?: boolean | null;
    max_impressions?: number | null;
    repeat_interval_minutes?: number | null;
    target_pages?: string | null;
  }) => {
    const duration = Number(a.display_duration ?? 5);
    setPreviewItem({
      storageKey: `preview_ad_${a.id || 'draft'}`,
      source: 'ad',
      id: a.id || 'draft',
      title: a.title || 'Ad Preview',
      description: a.description || null,
      image_url: a.image_url || null,
      video_url: a.video_url || null,
      link_url: a.link_url || null,
      cta_text: a.cta_text || 'Learn More',
      display_duration: duration,
      auto_close: a.auto_close !== false && duration > 0,
      start_delay_seconds: 0,
      max_impressions: Number(a.max_impressions ?? 1),
      repeat_interval_minutes: Number(a.repeat_interval_minutes ?? 60),
      target_pages: a.target_pages || 'listings',
    });
  };

  if (!user || !isAdmin) return null;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <AdPopup previewItem={previewItem} onPreviewClose={() => setPreviewItem(null)} />

      <div className="container mx-auto px-4 pt-28 pb-20 max-w-6xl">
        {/* Header */}
        <div className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <Button
              variant="ghost"
              size="sm"
              className="mb-2 -ml-2 gap-1.5"
              onClick={() => navigate('/admin')}
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Admin Dashboard
            </Button>
            <h1 className="text-3xl sm:text-4xl font-serif font-bold text-foreground mb-1">
              Banners &amp; Popup Ads Manager
            </h1>
            <p className="text-muted-foreground text-sm sm:text-base">
              Control carousel banners, popup ads, how many times they show, duration, delay, and schedule.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 self-start md:self-auto"
            onClick={handleResetPopupHistory}
          >
            <RotateCcw className="w-4 h-4" />
            Reset My Popup Count
          </Button>
        </div>

        {/* Global ON/OFF Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <Card className="p-4 flex items-center justify-between border-primary/20">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
                <ImageIcon className="w-5 h-5" />
              </div>
              <div>
                <p className="font-semibold text-sm">Banner Carousel</p>
                <p className="text-xs text-muted-foreground">
                  {banners.filter((b) => b.active).length} active banner(s) on Listings page
                </p>
              </div>
            </div>
            <Switch
              checked={bannerCarouselVisible}
              disabled={toggleVisibility.isPending}
              onCheckedChange={(checked) =>
                toggleVisibility.mutate(
                  { sectionName: 'banner_carousel', isVisible: checked },
                  {
                    onSuccess: () =>
                      toast({
                        title: `Banner Carousel ${checked ? 'enabled' : 'disabled'}`,
                      }),
                    onError: (err: any) =>
                      toast({ title: 'Update failed', description: err?.message, variant: 'destructive' }),
                  }
                )
              }
            />
          </Card>

          <Card className="p-4 flex items-center justify-between border-primary/20">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
                <Megaphone className="w-5 h-5" />
              </div>
              <div>
                <p className="font-semibold text-sm">Popup Ads &amp; Popup Banners</p>
                <p className="text-xs text-muted-foreground">
                  {ads.filter((a) => a.active).length} active ad(s) ·{' '}
                  {banners.filter((b) => b.active && (b.display_mode === 'popup' || b.display_mode === 'both')).length}{' '}
                  popup banner(s)
                </p>
              </div>
            </div>
            <Switch
              checked={adPopupVisible}
              disabled={toggleVisibility.isPending}
              onCheckedChange={(checked) =>
                toggleVisibility.mutate(
                  { sectionName: 'ad_popup', isVisible: checked },
                  {
                    onSuccess: () =>
                      toast({
                        title: `Popup Ads ${checked ? 'enabled' : 'disabled'}`,
                      }),
                    onError: (err: any) =>
                      toast({ title: 'Update failed', description: err?.message, variant: 'destructive' }),
                  }
                )
              }
            />
          </Card>
        </div>

        {/* One-time SQL migration notice (only shown when new columns aren't in DB yet) */}
        {needsMigration && (
          <Card className="p-5 mb-6 border-amber-500/40 bg-amber-500/5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-sm text-amber-700 dark:text-amber-400">
                    One-time Database Update Needed for Timing &amp; Frequency Settings
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Basic banners &amp; ads already work! To save <strong>display mode (carousel/popup)</strong>,{' '}
                    <strong>max times shown</strong>, <strong>repeat gap</strong>, <strong>start delay</strong>,{' '}
                    <strong>target pages</strong>, and <strong>schedule dates</strong>, run this SQL once in your{' '}
                    <strong>Supabase SQL Editor</strong>.
                  </p>
                </div>
              </div>
              <Button onClick={handleCopySql} size="sm" variant="outline" className="gap-1.5 shrink-0">
                {copiedSql ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                {copiedSql ? 'Copied' : 'Copy SQL'}
              </Button>
            </div>
            <pre className="mt-3 p-3 rounded-lg bg-muted/60 border text-[11px] font-mono overflow-x-auto leading-relaxed">
              {MIGRATION_SQL}
            </pre>
          </Card>
        )}

        <Tabs defaultValue="banners" className="space-y-6">
          <TabsList className="grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="banners" className="gap-2">
              <ImageIcon className="w-4 h-4" />
              Banners ({banners.length})
            </TabsTrigger>
            <TabsTrigger value="ads" className="gap-2">
              <Megaphone className="w-4 h-4" />
              Popup Ads ({ads.length})
            </TabsTrigger>
          </TabsList>

          {/* ================= BANNERS TAB ================= */}
          <TabsContent value="banners" className="space-y-6">
            <Card className="p-6 shadow-card">
              <h2 className="text-xl font-semibold mb-4">
                {bannerForm.id ? 'Edit Banner' : 'Create New Banner'}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <Label htmlFor="banner-title">Title *</Label>
                  <Input
                    id="banner-title"
                    value={bannerForm.title}
                    onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })}
                    placeholder="e.g. Festive Rental Offer — 20% Off"
                  />
                </div>

                <div className="md:col-span-2">
                  <Label htmlFor="banner-desc">Description / Subtitle (Optional)</Label>
                  <Textarea
                    id="banner-desc"
                    rows={2}
                    value={bannerForm.description}
                    onChange={(e) => setBannerForm({ ...bannerForm, description: e.target.value })}
                    placeholder="Short message shown under the banner title"
                  />
                </div>

                <div className="md:col-span-2 space-y-2">
                  <Label>Banner Image *</Label>
                  {bannerForm.image_url && (
                    <img
                      src={bannerForm.image_url}
                      alt="Banner preview"
                      className="w-full h-48 object-cover rounded-lg border"
                    />
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="relative border-2 border-dashed rounded-lg p-3 hover:border-primary transition-all flex items-center justify-center">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            uploadImage(file, (url) =>
                              setBannerForm((prev) => ({ ...prev, image_url: url }))
                            );
                          }
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Upload className="w-4 h-4 text-primary" />
                        Click to upload image
                      </div>
                    </div>
                    <Input
                      value={bannerForm.image_url}
                      onChange={(e) => setBannerForm({ ...bannerForm, image_url: e.target.value })}
                      placeholder="Or paste image URL (https://...)"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="banner-link">Click Link URL (Optional)</Label>
                  <Input
                    id="banner-link"
                    value={bannerForm.link_url}
                    onChange={(e) => setBannerForm({ ...bannerForm, link_url: e.target.value })}
                    placeholder="https://allrentr.com/listings"
                  />
                </div>

                <div>
                  <Label>Where to Show Banner</Label>
                  <Select
                    value={bannerForm.display_mode}
                    onValueChange={(val) =>
                      setBannerForm({ ...bannerForm, display_mode: val as BannerDisplayMode })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="carousel">Carousel Only (Listings Banner)</SelectItem>
                      <SelectItem value="popup">Popup Only</SelectItem>
                      <SelectItem value="both">Both (Carousel + Popup)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="banner-duration">
                    {bannerForm.display_mode === 'carousel'
                      ? 'Slide Duration (seconds)'
                      : 'Display / Slide Duration (seconds)'}
                  </Label>
                  <Input
                    id="banner-duration"
                    type="number"
                    min={1}
                    max={120}
                    value={bannerForm.slide_duration}
                    onChange={(e) =>
                      setBannerForm({ ...bannerForm, slide_duration: parseInt(e.target.value) || 6 })
                    }
                  />
                </div>

                <div>
                  <Label htmlFor="banner-order">Display Order (0 shows first)</Label>
                  <Input
                    id="banner-order"
                    type="number"
                    value={bannerForm.display_order}
                    onChange={(e) =>
                      setBannerForm({ ...bannerForm, display_order: parseInt(e.target.value) || 0 })
                    }
                  />
                </div>

                {(bannerForm.display_mode === 'popup' || bannerForm.display_mode === 'both') && (
                  <div className="md:col-span-2 rounded-xl border bg-muted/30 p-4 space-y-4">
                    <p className="text-sm font-semibold flex items-center gap-2">
                      <Clock className="w-4 h-4 text-primary" />
                      Popup Display Controls
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <Label htmlFor="banner-max-imp" className="text-xs">
                          Max Times to Show (0 = unlimited)
                        </Label>
                        <Input
                          id="banner-max-imp"
                          type="number"
                          min={0}
                          value={bannerForm.max_impressions}
                          onChange={(e) =>
                            setBannerForm({
                              ...bannerForm,
                              max_impressions: Math.max(0, parseInt(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label htmlFor="banner-repeat" className="text-xs">
                          Repeat Gap (minutes)
                        </Label>
                        <Input
                          id="banner-repeat"
                          type="number"
                          min={0}
                          value={bannerForm.repeat_interval_minutes}
                          onChange={(e) =>
                            setBannerForm({
                              ...bannerForm,
                              repeat_interval_minutes: Math.max(0, parseInt(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label htmlFor="banner-delay" className="text-xs">
                          Start Delay (seconds)
                        </Label>
                        <Input
                          id="banner-delay"
                          type="number"
                          min={0}
                          value={bannerForm.start_delay_seconds}
                          onChange={(e) =>
                            setBannerForm({
                              ...bannerForm,
                              start_delay_seconds: Math.max(0, parseInt(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Popup Target Page</Label>
                        <Select
                          value={bannerForm.target_pages}
                          onValueChange={(val) =>
                            setBannerForm({ ...bannerForm, target_pages: val as PromoTargetPages })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="listings">Listings Page</SelectItem>
                            <SelectItem value="landing">Landing Page</SelectItem>
                            <SelectItem value="all">All Pages</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <Label htmlFor="banner-start" className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Start Date/Time (Optional)
                  </Label>
                  <Input
                    id="banner-start"
                    type="datetime-local"
                    value={bannerForm.start_at}
                    onChange={(e) => setBannerForm({ ...bannerForm, start_at: e.target.value })}
                  />
                </div>

                <div>
                  <Label htmlFor="banner-end" className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> End Date/Time (Optional)
                  </Label>
                  <Input
                    id="banner-end"
                    type="datetime-local"
                    value={bannerForm.end_at}
                    onChange={(e) => setBannerForm({ ...bannerForm, end_at: e.target.value })}
                  />
                </div>

                <div className="md:col-span-2 flex items-center space-x-2 pt-1">
                  <Switch
                    checked={bannerForm.active}
                    onCheckedChange={(checked) => setBannerForm({ ...bannerForm, active: checked })}
                  />
                  <Label>Active (visible on website)</Label>
                </div>

                <div className="md:col-span-2 flex flex-wrap gap-2">
                  <Button onClick={saveBanner} disabled={loading}>
                    {bannerForm.id ? 'Update Banner' : 'Create Banner'}
                  </Button>
                  {bannerForm.image_url && (
                    <Button
                      variant="outline"
                      type="button"
                      className="gap-1.5"
                      onClick={() => openBannerPreview(bannerForm)}
                    >
                      <Eye className="w-4 h-4" />
                      Preview Popup
                    </Button>
                  )}
                  {bannerForm.id && (
                    <Button variant="ghost" onClick={() => setBannerForm(emptyBannerForm)}>
                      Cancel Edit
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            {/* Banners List */}
            <Card className="p-6 shadow-card">
              <h2 className="text-xl font-semibold mb-4">Existing Banners ({banners.length})</h2>
              <div className="space-y-4">
                {banners.length === 0 ? (
                  <p className="text-muted-foreground text-center py-8">
                    No banners yet. Create your first banner above so the Banner Carousel shows on Listings page!
                  </p>
                ) : (
                  banners.map((banner) => (
                    <div
                      key={banner.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 border rounded-xl"
                    >
                      <img
                        src={banner.image_url}
                        alt={banner.title}
                        className="w-full sm:w-28 h-24 object-cover rounded-lg border shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold truncate">{banner.title}</h3>
                          <Badge variant={banner.active ? 'default' : 'secondary'}>
                            {banner.active ? 'Active' : 'Paused'}
                          </Badge>
                          <Badge variant="outline">
                            {displayModeLabel[banner.display_mode || 'carousel'] || 'Carousel'}
                          </Badge>
                        </div>
                        {banner.description && (
                          <p className="text-xs text-muted-foreground line-clamp-1">{banner.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>Order: {banner.display_order}</span>
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {banner.slide_duration ?? 6}s
                          </span>
                          {(banner.display_mode === 'popup' || banner.display_mode === 'both') && (
                            <span className="flex items-center gap-1">
                              <Repeat className="w-3 h-3" />{' '}
                              {formatFrequency(banner.max_impressions, banner.repeat_interval_minutes)}
                            </span>
                          )}
                          {banner.end_at && (
                            <span>Ends: {new Date(banner.end_at).toLocaleDateString()}</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Switch
                          checked={banner.active}
                          onCheckedChange={() => toggleBannerActive(banner)}
                          aria-label="Toggle banner active"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openBannerPreview(banner)}
                          title="Preview as popup"
                        >
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => editBanner(banner)}>
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => deleteBanner(banner.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </TabsContent>

          {/* ================= POPUP ADS TAB ================= */}
          <TabsContent value="ads" className="space-y-6">
            <Card className="p-6 shadow-card">
              <h2 className="text-xl font-semibold mb-4">
                {adForm.id ? 'Edit Popup Ad' : 'Create New Popup Ad'}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <Label htmlFor="ad-title">Title *</Label>
                  <Input
                    id="ad-title"
                    value={adForm.title}
                    onChange={(e) => setAdForm({ ...adForm, title: e.target.value })}
                    placeholder="e.g. First Step Login"
                  />
                </div>

                <div className="md:col-span-2">
                  <Label htmlFor="ad-description">Description</Label>
                  <Textarea
                    id="ad-description"
                    rows={2}
                    value={adForm.description}
                    onChange={(e) => setAdForm({ ...adForm, description: e.target.value })}
                    placeholder="Ad message"
                  />
                </div>

                <div className="md:col-span-2 space-y-2">
                  <Label>Ad Image</Label>
                  {adForm.image_url && (
                    <img
                      src={adForm.image_url}
                      alt="Ad preview"
                      className="w-full h-48 object-cover rounded-lg border"
                    />
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="relative border-2 border-dashed rounded-lg p-3 hover:border-primary transition-all flex items-center justify-center">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            uploadImage(file, (url) =>
                              setAdForm((prev) => ({ ...prev, image_url: url }))
                            );
                          }
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Upload className="w-4 h-4 text-primary" />
                        Click to upload ad image
                      </div>
                    </div>
                    <Input
                      value={adForm.image_url}
                      onChange={(e) => setAdForm({ ...adForm, image_url: e.target.value })}
                      placeholder="Or paste image URL (https://...)"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="ad-video">Video URL (YouTube / Shorts / Embed)</Label>
                  <Input
                    id="ad-video"
                    value={adForm.video_url}
                    onChange={(e) => setAdForm({ ...adForm, video_url: e.target.value })}
                    placeholder="https://youtube.com/watch?v=..."
                  />
                </div>

                <div>
                  <Label htmlFor="ad-link">Click Link URL</Label>
                  <Input
                    id="ad-link"
                    value={adForm.link_url}
                    onChange={(e) => setAdForm({ ...adForm, link_url: e.target.value })}
                    placeholder="https://allrentr.com/signup"
                  />
                </div>

                <div>
                  <Label htmlFor="ad-cta">Button Text</Label>
                  <Input
                    id="ad-cta"
                    value={adForm.cta_text}
                    onChange={(e) => setAdForm({ ...adForm, cta_text: e.target.value })}
                    placeholder="Learn More"
                  />
                </div>

                <div>
                  <Label>Show On Pages</Label>
                  <Select
                    value={adForm.target_pages}
                    onValueChange={(val) =>
                      setAdForm({ ...adForm, target_pages: val as PromoTargetPages })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="listings">Listings Page</SelectItem>
                      <SelectItem value="landing">Landing Page</SelectItem>
                      <SelectItem value="all">All Pages (except Admin &amp; Auth)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Timing & Frequency Box */}
                <div className="md:col-span-2 rounded-xl border bg-muted/30 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold flex items-center gap-2">
                      <Clock className="w-4 h-4 text-primary" />
                      Timing &amp; Frequency Settings (kitne baar &amp; kitni der)
                    </p>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={adForm.auto_close}
                        onCheckedChange={(checked) => setAdForm({ ...adForm, auto_close: checked })}
                      />
                      <Label className="text-xs">Auto-close after timer</Label>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <Label htmlFor="ad-duration" className="text-xs">
                        Kitni der dikhe (seconds)
                      </Label>
                      <Input
                        id="ad-duration"
                        type="number"
                        min={adForm.auto_close ? 1 : 0}
                        max={300}
                        disabled={!adForm.auto_close}
                        value={adForm.display_duration}
                        onChange={(e) =>
                          setAdForm({
                            ...adForm,
                            display_duration: Math.max(0, parseInt(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="ad-max-imp" className="text-xs">
                        Kitne baar dikhe (0 = unlimited)
                      </Label>
                      <Input
                        id="ad-max-imp"
                        type="number"
                        min={0}
                        value={adForm.max_impressions}
                        onChange={(e) =>
                          setAdForm({
                            ...adForm,
                            max_impressions: Math.max(0, parseInt(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="ad-repeat" className="text-xs">
                        Repeat gap (minutes, 0 = har bar)
                      </Label>
                      <Input
                        id="ad-repeat"
                        type="number"
                        min={0}
                        value={adForm.repeat_interval_minutes}
                        onChange={(e) =>
                          setAdForm({
                            ...adForm,
                            repeat_interval_minutes: Math.max(0, parseInt(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="ad-delay" className="text-xs">
                        Page khulne ke baad delay (sec)
                      </Label>
                      <Input
                        id="ad-delay"
                        type="number"
                        min={0}
                        value={adForm.start_delay_seconds}
                        onChange={(e) =>
                          setAdForm({
                            ...adForm,
                            start_delay_seconds: Math.max(0, parseInt(e.target.value) || 0),
                          })
                        }
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor="ad-start" className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Start Date/Time (Optional)
                  </Label>
                  <Input
                    id="ad-start"
                    type="datetime-local"
                    value={adForm.start_at}
                    onChange={(e) => setAdForm({ ...adForm, start_at: e.target.value })}
                  />
                </div>

                <div>
                  <Label htmlFor="ad-end" className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> End Date/Time (Optional)
                  </Label>
                  <Input
                    id="ad-end"
                    type="datetime-local"
                    value={adForm.end_at}
                    onChange={(e) => setAdForm({ ...adForm, end_at: e.target.value })}
                  />
                </div>

                <div className="md:col-span-2 flex items-center space-x-2 pt-1">
                  <Switch
                    checked={adForm.active}
                    onCheckedChange={(checked) => setAdForm({ ...adForm, active: checked })}
                  />
                  <Label>Active</Label>
                </div>

                <div className="md:col-span-2 flex flex-wrap gap-2">
                  <Button onClick={saveAd} disabled={loading}>
                    {adForm.id ? 'Update Ad' : 'Create Ad'}
                  </Button>
                  {(adForm.image_url || adForm.video_url) && (
                    <Button
                      variant="outline"
                      type="button"
                      className="gap-1.5"
                      onClick={() => openAdPreview(adForm)}
                    >
                      <Eye className="w-4 h-4" />
                      Preview Popup
                    </Button>
                  )}
                  {adForm.id && (
                    <Button variant="ghost" onClick={() => setAdForm(emptyAdForm)}>
                      Cancel Edit
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            {/* Ads List */}
            <Card className="p-6 shadow-card">
              <h2 className="text-xl font-semibold mb-4">Existing Popup Ads ({ads.length})</h2>
              <div className="space-y-4">
                {ads.length === 0 ? (
                  <p className="text-muted-foreground text-center py-8">No ads yet</p>
                ) : (
                  ads.map((ad) => (
                    <div
                      key={ad.id}
                      className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 border rounded-xl"
                    >
                      {ad.image_url && (
                        <img
                          src={ad.image_url}
                          alt={ad.title}
                          className="w-full sm:w-28 h-24 object-cover rounded-lg border shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold truncate">{ad.title}</h3>
                          <Badge variant={ad.active ? 'default' : 'secondary'}>
                            {ad.active ? 'Active' : 'Paused'}
                          </Badge>
                          <Badge variant="outline">
                            {targetPageLabel[ad.target_pages || 'listings'] || 'Listings'}
                          </Badge>
                        </div>
                        {ad.description && (
                          <p className="text-xs text-muted-foreground line-clamp-1">{ad.description}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />{' '}
                            {ad.auto_close === false || ad.display_duration === 0
                              ? 'Manual close'
                              : `${ad.display_duration}s`}
                          </span>
                          <span className="flex items-center gap-1">
                            <Repeat className="w-3 h-3" />{' '}
                            {formatFrequency(ad.max_impressions, ad.repeat_interval_minutes)}
                          </span>
                          <span>Delay: {ad.start_delay_seconds ?? 2}s</span>
                          {ad.end_at && <span>Ends: {new Date(ad.end_at).toLocaleDateString()}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Switch
                          checked={ad.active}
                          onCheckedChange={() => toggleAdActive(ad)}
                          aria-label="Toggle ad active"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openAdPreview(ad)}
                          title="Preview popup"
                        >
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => editAd(ad)}>
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => deleteAd(ad.id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

export default AdEditor;
