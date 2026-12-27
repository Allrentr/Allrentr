import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export type CategoryGroupType = 'item' | 'property';

export interface AppCategory {
  id: string;
  name: string;
  slug: string;
  group_type: CategoryGroupType;
  icon: string;
  display_order: number;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export const LEGACY_ITEM_CATEGORY_SLUGS = [
  'electronics',
  'vehicles',
  'furniture',
  'tools',
  'sports',
  'books',
  'clothing',
  'other',
];

export const DEFAULT_CATEGORIES: AppCategory[] = [
  { id: 'default-electronics', name: 'Electronics', slug: 'electronics', group_type: 'item', icon: 'Monitor', display_order: 1, active: true },
  { id: 'default-vehicles', name: 'Vehicles', slug: 'vehicles', group_type: 'item', icon: 'Car', display_order: 2, active: true },
  { id: 'default-furniture', name: 'Furniture', slug: 'furniture', group_type: 'item', icon: 'Sofa', display_order: 3, active: true },
  { id: 'default-tools', name: 'Tools', slug: 'tools', group_type: 'item', icon: 'Hammer', display_order: 4, active: true },
  { id: 'default-sports', name: 'Sports', slug: 'sports', group_type: 'item', icon: 'Trophy', display_order: 5, active: true },
  { id: 'default-books', name: 'Books', slug: 'books', group_type: 'item', icon: 'BookOpen', display_order: 6, active: true },
  { id: 'default-clothing', name: 'Clothing', slug: 'clothing', group_type: 'item', icon: 'Shirt', display_order: 7, active: true },
  { id: 'default-other', name: 'Other', slug: 'other', group_type: 'item', icon: 'Box', display_order: 99, active: true },
  { id: 'default-pg', name: 'PG / Hostel', slug: 'pg', group_type: 'property', icon: 'Hotel', display_order: 1, active: true },
  { id: 'default-room', name: 'Single Room', slug: 'room', group_type: 'property', icon: 'DoorOpen', display_order: 2, active: true },
  { id: 'default-flat', name: 'Flat / Apartment', slug: 'flat', group_type: 'property', icon: 'Building2', display_order: 3, active: true },
  { id: 'default-house', name: 'Independent House', slug: 'house', group_type: 'property', icon: 'Home', display_order: 4, active: true },
  { id: 'default-office', name: 'Office Space', slug: 'office', group_type: 'property', icon: 'Briefcase', display_order: 5, active: true },
  { id: 'default-shop', name: 'Shop', slug: 'shop', group_type: 'property', icon: 'Store', display_order: 6, active: true },
  { id: 'default-warehouse', name: 'Warehouse', slug: 'warehouse', group_type: 'property', icon: 'Package', display_order: 7, active: true },
];

export function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

export function isCategoryConstraintError(error: any): boolean {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return String(error.code || '') === '23514' || msg.includes('valid_category');
}

export function useCategories(options?: { includeInactive?: boolean }) {
  const includeInactive = options?.includeInactive ?? false;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['categories', includeInactive ? 'all' : 'active'],
    queryFn: async (): Promise<{ categories: AppCategory[]; tableMissing: boolean }> => {
      let req = (supabase.from('categories' as any) as any)
        .select('*')
        .order('display_order', { ascending: true })
        .order('name', { ascending: true });

      if (!includeInactive) {
        req = req.eq('active', true);
      }

      const { data, error } = await req;

      if (error) {
        if (isMissingTableError(error)) {
          return { categories: DEFAULT_CATEGORIES, tableMissing: true };
        }
        console.error('Error fetching categories:', error);
        return { categories: DEFAULT_CATEGORIES, tableMissing: false };
      }

      const rows = (data || []) as AppCategory[];
      if (rows.length === 0 && !includeInactive) {
        return { categories: DEFAULT_CATEGORIES, tableMissing: false };
      }

      return { categories: rows, tableMissing: false };
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    const channel = supabase
      .channel('categories-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['categories'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const categories = query.data?.categories ?? DEFAULT_CATEGORIES;
  const tableMissing = query.data?.tableMissing ?? false;

  const itemCategories = categories.filter((c) => c.group_type === 'item');
  const propertyCategories = categories.filter((c) => c.group_type === 'property');
  const propertySlugs = propertyCategories.map((c) => c.slug);

  return {
    categories,
    itemCategories,
    propertyCategories,
    propertySlugs,
    tableMissing,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

