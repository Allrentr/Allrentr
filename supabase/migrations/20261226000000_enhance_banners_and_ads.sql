-- Enhance banners and ads tables with popup scheduling, frequency, and timing controls

-- 1. Extend public.banners
ALTER TABLE public.banners
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS display_mode TEXT NOT NULL DEFAULT 'carousel',
  ADD COLUMN IF NOT EXISTS slide_duration INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS max_impressions INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS repeat_interval_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS start_delay_seconds INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS target_pages TEXT NOT NULL DEFAULT 'listings',
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;

-- 2. Extend public.ads
ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS max_impressions INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS repeat_interval_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS start_delay_seconds INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS target_pages TEXT NOT NULL DEFAULT 'listings',
  ADD COLUMN IF NOT EXISTS auto_close BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cta_text TEXT DEFAULT 'Learn More',
  ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_at TIMESTAMPTZ;

-- 3. Ensure section_visibility rows exist for banner_carousel and ad_popup
INSERT INTO public.section_visibility (section_name, is_visible, updated_by)
SELECT 'ad_popup', true, (SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.section_visibility WHERE section_name = 'ad_popup')
  AND EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin' LIMIT 1);

INSERT INTO public.section_visibility (section_name, is_visible, updated_by)
SELECT 'banner_carousel', true, (SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM public.section_visibility WHERE section_name = 'banner_carousel')
  AND EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin' LIMIT 1);

