-- Create dynamic categories table for admin-managed listing categories
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  group_type TEXT NOT NULL DEFAULT 'item' CHECK (group_type IN ('item', 'property')),
  icon TEXT NOT NULL DEFAULT 'Box',
  display_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view active categories" ON public.categories;
CREATE POLICY "Anyone can view active categories"
ON public.categories
FOR SELECT
USING (active = true OR public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can manage categories" ON public.categories;
CREATE POLICY "Admins can manage categories"
ON public.categories
FOR ALL
USING (public.has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- Updated at trigger (reuses existing helper)
DROP TRIGGER IF EXISTS update_categories_updated_at ON public.categories;
CREATE TRIGGER update_categories_updated_at
BEFORE UPDATE ON public.categories
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Drop hardcoded category CHECK constraint on listings so custom categories can be saved directly
ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS valid_category;

-- Seed default Rental Item categories
INSERT INTO public.categories (name, slug, group_type, icon, display_order, active)
VALUES
  ('Electronics', 'electronics', 'item', 'Monitor', 1, true),
  ('Vehicles', 'vehicles', 'item', 'Car', 2, true),
  ('Furniture', 'furniture', 'item', 'Sofa', 3, true),
  ('Tools', 'tools', 'item', 'Hammer', 4, true),
  ('Sports', 'sports', 'item', 'Trophy', 5, true),
  ('Books', 'books', 'item', 'BookOpen', 6, true),
  ('Clothing', 'clothing', 'item', 'Shirt', 7, true),
  ('Other', 'other', 'item', 'Box', 99, true),
  ('PG / Hostel', 'pg', 'property', 'Hotel', 1, true),
  ('Single Room', 'room', 'property', 'DoorOpen', 2, true),
  ('Flat / Apartment', 'flat', 'property', 'Building2', 3, true),
  ('Independent House', 'house', 'property', 'Home', 4, true),
  ('Office Space', 'office', 'property', 'Briefcase', 5, true),
  ('Shop', 'shop', 'property', 'Store', 6, true),
  ('Warehouse', 'warehouse', 'property', 'Package', 7, true)
ON CONFLICT (slug) DO NOTHING;

