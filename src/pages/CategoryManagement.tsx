import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Navbar } from '@/components/Navbar';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import {
  AppCategory,
  CategoryGroupType,
  useCategories,
} from '@/hooks/useCategories';
import {
  CATEGORY_ICON_NAMES,
  getCategoryIcon,
  slugifyCategory,
} from '@/lib/categoryIcons';
import {
  ArrowLeft,
  Plus,
  Edit,
  Trash2,
  Search,
  AlertTriangle,
  Copy,
  Check,
  FolderKanban,
  Package,
  Building2,
} from 'lucide-react';

const MIGRATION_SQL = `CREATE TABLE IF NOT EXISTS public.categories (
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

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view active categories" ON public.categories;
CREATE POLICY "Anyone can view active categories"
ON public.categories FOR SELECT
USING (active = true OR public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can manage categories" ON public.categories;
CREATE POLICY "Admins can manage categories"
ON public.categories FOR ALL
USING (public.has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

ALTER TABLE public.listings DROP CONSTRAINT IF EXISTS valid_category;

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
ON CONFLICT (slug) DO NOTHING;`;

const emptyForm = {
  id: '',
  name: '',
  slug: '',
  group_type: 'item' as CategoryGroupType,
  icon: 'Box',
  display_order: 0,
  active: true,
};

const CategoryManagement = () => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { categories, tableMissing, isLoading, refetch } = useCategories({
    includeInactive: true,
  });

  const [form, setForm] = useState(emptyForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [groupFilter, setGroupFilter] = useState<'all' | CategoryGroupType>('all');
  const [search, setSearch] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!user || !isAdmin) {
      navigate('/');
    }
  }, [user, isAdmin, navigate]);

  // Fetch how many listings use each category slug
  useEffect(() => {
    const fetchCounts = async () => {
      try {
        const { data } = await supabase
          .from('listings')
          .select('category, description');
        const counts: Record<string, number> = {};
        (data || []).forEach((row: any) => {
          let slug = row.category || 'other';
          if (typeof row.description === 'string' && row.description.startsWith('__cat:')) {
            const match = row.description.match(/^__cat:([^__]+)__/);
            if (match) slug = match[1];
          }
          counts[slug] = (counts[slug] || 0) + 1;
        });
        setUsageCounts(counts);
      } catch (err) {
        console.error('Failed to load category counts:', err);
      }
    };
    if (user && isAdmin) fetchCounts();
  }, [user, isAdmin]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((c) => {
      const matchesGroup = groupFilter === 'all' || c.group_type === groupFilter;
      const matchesSearch =
        !q || c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q);
      return matchesGroup && matchesSearch;
    });
  }, [categories, groupFilter, search]);

  const invalidateCategories = async () => {
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
    await refetch();
  };

  const handleNameChange = (name: string) => {
    setForm((prev) => ({
      ...prev,
      name,
      slug: !prev.id && !slugTouched ? slugifyCategory(name) : prev.slug,
    }));
  };

  const handleSave = async () => {
    const name = form.name.trim();
    const slug = slugifyCategory(form.slug || name);

    if (!name) {
      toast({ title: 'Category name is required', variant: 'destructive' });
      return;
    }
    if (!slug) {
      toast({ title: 'Valid slug is required (letters/numbers)', variant: 'destructive' });
      return;
    }
    if (tableMissing) {
      toast({
        title: 'Database table missing',
        description: 'Run the SQL migration shown above in Supabase SQL Editor first.',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        slug,
        group_type: form.group_type,
        icon: form.icon || 'Box',
        display_order: Number(form.display_order) || 0,
        active: form.active,
      };

      if (form.id) {
        const { error } = await (supabase.from('categories' as any) as any)
          .update(payload)
          .eq('id', form.id);
        if (error) throw error;
        toast({ title: 'Category updated', description: `"${name}" is now updated across the website.` });
      } else {
        const { error } = await (supabase.from('categories' as any) as any)
          .insert({ ...payload, created_by: user?.id });
        if (error) throw error;
        toast({ title: 'Category created', description: `"${name}" is now visible to users.` });
      }

      setForm(emptyForm);
      setSlugTouched(false);
      await invalidateCategories();
    } catch (error: any) {
      console.error('Save category error:', error);
      toast({
        title: 'Failed to save category',
        description:
          error?.code === '23505'
            ? `A category with slug "${slug}" already exists.`
            : error?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (category: AppCategory) => {
    setForm({
      id: category.id.startsWith('default-') ? '' : category.id,
      name: category.name,
      slug: category.slug,
      group_type: category.group_type,
      icon: category.icon || 'Box',
      display_order: category.display_order ?? 0,
      active: category.active,
    });
    setSlugTouched(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleActive = async (category: AppCategory) => {
    if (tableMissing || category.id.startsWith('default-')) {
      toast({
        title: 'Run SQL migration first',
        description: 'Create the categories table in Supabase to edit default categories.',
        variant: 'destructive',
      });
      return;
    }
    const { error } = await (supabase.from('categories' as any) as any)
      .update({ active: !category.active })
      .eq('id', category.id);
    if (error) {
      toast({ title: 'Update failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: `${category.name} ${!category.active ? 'enabled' : 'hidden'}` });
    await invalidateCategories();
  };

  const handleDelete = async (category: AppCategory) => {
    if (tableMissing || category.id.startsWith('default-')) {
      toast({
        title: 'Run SQL migration first',
        description: 'Create the categories table in Supabase to delete categories.',
        variant: 'destructive',
      });
      return;
    }
    const count = usageCounts[category.slug] || 0;
    const msg =
      count > 0
        ? `Delete "${category.name}"? ${count} existing listing(s) currently use this category (they will remain saved, just this option will be removed from dropdowns).`
        : `Are you sure you want to delete "${category.name}"?`;
    if (!confirm(msg)) return;

    const { error } = await (supabase.from('categories' as any) as any)
      .delete()
      .eq('id', category.id);
    if (error) {
      toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Category deleted' });
    if (form.id === category.id) {
      setForm(emptyForm);
      setSlugTouched(false);
    }
    await invalidateCategories();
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

  if (!user || !isAdmin) return null;

  const SelectedIcon = getCategoryIcon(form.icon);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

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
            <h1 className="text-3xl sm:text-4xl font-serif font-bold text-foreground mb-1 flex items-center gap-3">
              <FolderKanban className="w-8 h-8 text-primary" />
              Category Management
            </h1>
            <p className="text-muted-foreground text-sm sm:text-base">
              Create, edit, reorder, hide, or delete categories for Rental Items and Properties. Changes reflect immediately for users.
            </p>
          </div>
          <div className="flex gap-2">
            <Badge variant="outline" className="gap-1.5 py-1.5 px-3">
              <Package className="w-3.5 h-3.5 text-primary" />
              {categories.filter((c) => c.group_type === 'item').length} Items
            </Badge>
            <Badge variant="outline" className="gap-1.5 py-1.5 px-3">
              <Building2 className="w-3.5 h-3.5 text-primary" />
              {categories.filter((c) => c.group_type === 'property').length} Properties
            </Badge>
          </div>
        </div>

        {/* One-time SQL Setup Banner */}
        {tableMissing && (
          <Card className="p-5 mb-6 border-amber-500/40 bg-amber-500/5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-sm text-amber-700 dark:text-amber-400">
                    One-time Database Setup Required
                  </p>
                  <p className="text-xs text-muted-foreground">
                    The <strong>categories</strong> table hasn't been created in Supabase yet. Copy &amp; run this SQL once in your{' '}
                    <strong>Supabase SQL Editor</strong> — it creates the table, adds all existing categories, and unlocks custom categories on listings.
                  </p>
                </div>
              </div>
              <Button onClick={handleCopySql} size="sm" variant="outline" className="gap-1.5 shrink-0">
                {copiedSql ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                {copiedSql ? 'Copied' : 'Copy SQL'}
              </Button>
            </div>
            <pre className="mt-3 p-3 rounded-lg bg-muted/60 border text-[11px] font-mono overflow-x-auto leading-relaxed max-h-60">
              {MIGRATION_SQL}
            </pre>
          </Card>
        )}

        {/* Create / Edit Form */}
        <Card className="p-6 shadow-card mb-8">
          <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
            {form.id ? <Edit className="w-5 h-5 text-primary" /> : <Plus className="w-5 h-5 text-primary" />}
            {form.id ? 'Edit Category' : 'Create New Category'}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label htmlFor="cat-name">Category Name *</Label>
              <Input
                id="cat-name"
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Cameras & Lenses"
              />
            </div>

            <div>
              <Label htmlFor="cat-slug">Slug (auto-generated)</Label>
              <Input
                id="cat-slug"
                value={form.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setForm({ ...form, slug: e.target.value });
                }}
                placeholder="e.g. cameras_lenses"
              />
            </div>

            <div>
              <Label>Type</Label>
              <Select
                value={form.group_type}
                onValueChange={(val) =>
                  setForm({ ...form, group_type: val as CategoryGroupType })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="item">Rental Item</SelectItem>
                  <SelectItem value="property">Property / Accommodation</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="cat-order">Display Order</Label>
              <Input
                id="cat-order"
                type="number"
                value={form.display_order}
                onChange={(e) =>
                  setForm({ ...form, display_order: parseInt(e.target.value) || 0 })
                }
              />
            </div>

            {/* Icon Picker */}
            <div className="md:col-span-2 lg:col-span-4 space-y-2">
              <Label className="flex items-center gap-2">
                Icon:
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
                  <SelectedIcon className="w-3.5 h-3.5" />
                  {form.icon}
                </span>
              </Label>
              <div className="grid grid-cols-6 sm:grid-cols-9 md:grid-cols-11 lg:grid-cols-12 gap-2">
                {CATEGORY_ICON_NAMES.map((iconName) => {
                  const IconComp = getCategoryIcon(iconName);
                  const selected = form.icon === iconName;
                  return (
                    <button
                      key={iconName}
                      type="button"
                      title={iconName}
                      onClick={() => setForm({ ...form, icon: iconName })}
                      className={`h-10 rounded-lg border flex items-center justify-center transition-all ${
                        selected
                          ? 'border-primary bg-primary text-primary-foreground shadow-sm scale-105'
                          : 'border-border hover:border-primary/50 hover:bg-muted'
                      }`}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.active}
                  onCheckedChange={(checked) => setForm({ ...form, active: checked })}
                />
                <Label>Active (visible in user dropdown &amp; filters)</Label>
              </div>

              <div className="flex gap-2">
                {form.id && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setForm(emptyForm);
                      setSlugTouched(false);
                    }}
                  >
                    Cancel Edit
                  </Button>
                )}
                <Button onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving...' : form.id ? 'Update Category' : 'Create Category'}
                </Button>
              </div>
            </div>
          </div>
        </Card>

        {/* Categories List */}
        <Card className="p-6 shadow-card">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <Tabs
              value={groupFilter}
              onValueChange={(v) => setGroupFilter(v as 'all' | CategoryGroupType)}
            >
              <TabsList>
                <TabsTrigger value="all">All ({categories.length})</TabsTrigger>
                <TabsTrigger value="item">
                  Items ({categories.filter((c) => c.group_type === 'item').length})
                </TabsTrigger>
                <TabsTrigger value="property">
                  Properties ({categories.filter((c) => c.group_type === 'property').length})
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search categories..."
                className="pl-9"
              />
            </div>
          </div>

          {isLoading ? (
            <p className="text-center text-muted-foreground py-8">Loading categories...</p>
          ) : filteredCategories.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">No categories found.</p>
          ) : (
            <div className="space-y-3">
              {filteredCategories.map((cat) => {
                const IconComp = getCategoryIcon(cat.icon);
                const count = usageCounts[cat.slug] || 0;
                return (
                  <div
                    key={cat.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border transition-all ${
                      cat.active ? 'bg-card' : 'bg-muted/40 opacity-75'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <IconComp className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold truncate">{cat.name}</h3>
                          <Badge variant={cat.group_type === 'item' ? 'default' : 'secondary'}>
                            {cat.group_type === 'item' ? 'Item' : 'Property'}
                          </Badge>
                          {!cat.active && <Badge variant="outline">Hidden</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Slug: <code className="font-mono">{cat.slug}</code> · Order: {cat.display_order} ·{' '}
                          {count} listing{count === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Switch
                        checked={cat.active}
                        onCheckedChange={() => handleToggleActive(cat)}
                        aria-label={`Toggle ${cat.name}`}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleEdit(cat)}
                        title="Edit category"
                      >
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleDelete(cat)}
                        title="Delete category"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default CategoryManagement;

